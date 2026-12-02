use serde::{Deserialize, Serialize};
use std::{io, path::Path, sync::Mutex};
use tauri::{Manager, WebviewWindow};

#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AccountReaders {
    cursor: bool,
    grok_bot: bool,
    deepseek: bool,
    claude: bool,
}

impl AccountReaders {
    pub(crate) fn enabled(self, id: &str) -> bool {
        match id {
            "claude" => self.claude,
            "cursor" => self.cursor,
            "grok-bot" => self.grok_bot,
            "deepseek" => self.deepseek,
            _ => false,
        }
    }

    pub(crate) fn read_if_enabled<T>(self, id: &str, read: impl FnOnce() -> T) -> Option<T> {
        self.enabled(id).then(read)
    }
}

// Hold this while a credential read is in flight so that a saved opt-out
// cannot race a new read using a stale copy of its old value.
pub(crate) static ACCESS: Mutex<()> = Mutex::new(());

fn read(path: &Path) -> io::Result<AccountReaders> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(io::Error::from),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(AccountReaders::default()),
        Err(error) => Err(error),
    }
}

fn settings_path() -> Result<std::path::PathBuf, String> {
    Ok(agent_hud_runtime::local_tools_directory()?.join("account-readers.json"))
}

pub(crate) fn current() -> AccountReaders {
    settings_path()
        .ok()
        .and_then(|path| read(&path).ok())
        .unwrap_or_default()
}

#[tauri::command]
pub(crate) async fn constella_account_readers(
    window: WebviewWindow,
    settings: Option<AccountReaders>,
) -> Result<AccountReaders, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("额度读取设置仅在星汇主窗口中可用。".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let path = settings_path()?;
        let _guard = ACCESS.lock().map_err(|_| "额度读取设置暂不可用。")?;
        if let Some(settings) = settings {
            super::store::write(&path, &settings).map_err(|_| "无法保存额度读取设置。")?;
            crate::constella_hud::invalidate_accounts();
            Ok(settings)
        } else {
            read(&path).map_err(|_| "无法读取额度读取设置。".into())
        }
    })
    .await
    .map_err(|_| "额度读取设置暂不可用。".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_settings_and_missing_fields_default_to_off() {
        let dir = tempfile::tempdir().unwrap();
        let missing = read(&dir.path().join("account-readers.json")).unwrap();
        let partial: AccountReaders = serde_json::from_str(r#"{"cursor":true}"#).unwrap();
        for id in ["cursor", "grok-bot", "deepseek", "claude"] {
            assert!(!missing.enabled(id));
            assert_eq!(partial.enabled(id), id == "cursor");
        }
    }

    #[test]
    fn disabled_readers_do_not_call_the_credential_reader() {
        let settings: AccountReaders = serde_json::from_str(r#"{"deepseek":true}"#).unwrap();
        for id in ["cursor", "grok-bot", "claude"] {
            assert_eq!(
                settings.read_if_enabled(id, || panic!("credential read")),
                None::<()>
            );
        }
        assert_eq!(
            settings.read_if_enabled("deepseek", || "fake reading"),
            Some("fake reading")
        );
    }
}
