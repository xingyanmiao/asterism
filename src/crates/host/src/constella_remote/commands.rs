use super::{Connection, Credentials, Pairing, Remote, RemoteStatus};
use std::sync::Arc;
use tauri::{Manager, WebviewWindow};

async fn change<T: Send + 'static>(
    window: WebviewWindow,
    perform: impl FnOnce(&Arc<Remote>) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("飞书远程设置仅在星汇主窗口中可用。".into());
    }
    let remote = Arc::clone(&window.state::<Arc<Remote>>());
    tauri::async_runtime::spawn_blocking(move || {
        let _changes = remote.changes.lock().unwrap();
        perform(&remote)
    })
    .await
    .map_err(|_| "暂时无法操作飞书远程设置。")?
}

#[tauri::command]
pub(crate) async fn constella_remote_status(window: WebviewWindow) -> Result<RemoteStatus, String> {
    change(window, |remote| Ok(remote.state.lock().unwrap().status())).await
}

#[tauri::command]
pub(crate) async fn constella_remote_set_enabled(
    window: WebviewWindow,
    enabled: bool,
) -> Result<RemoteStatus, String> {
    change(window, move |remote| {
        {
            let mut state = remote.state.lock().unwrap();
            if state.settings.enabled == enabled && state.connection != Connection::Error {
                return Ok(state.status());
            }
            let mut settings = state.settings.clone();
            settings.enabled = enabled;
            remote.persist(&mut state, settings)?;
            state.reset_recipient();
            if !enabled {
                state.pairing = None;
                state.delivery_error = None;
                state.approvals.clear();
                state.generation += 1;
                state.outbox = None;
                state.connection = Connection::Off;
                state.error = None;
                return Ok(remote.publish(&state));
            }
        }
        Ok(remote.restart(Credentials::load()))
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_remote_save_credentials(
    window: WebviewWindow,
    app_id: String,
    app_secret: String,
) -> Result<RemoteStatus, String> {
    change(window, move |remote| {
        let credentials = Credentials {
            app_id: app_id.trim().into(),
            app_secret: app_secret.trim().into(),
            lark: false,
        };
        if credentials.app_id.is_empty()
            || credentials.app_secret.is_empty()
            || credentials.app_id.len() > 1024
            || credentials.app_secret.len() > 4096
        {
            return Err("请输入有效的飞书 App ID 和 App Secret。".into());
        }
        {
            let mut state = remote.state.lock().unwrap();
            // Feishu open IDs are scoped to the app that issued them.
            if state
                .app_id
                .as_deref()
                .is_some_and(|id| id != credentials.app_id)
                || (state.app_id.is_none() && state.settings.paired_open_id.is_some())
            {
                if state.settings.paired_open_id.is_some() {
                    let mut settings = state.settings.clone();
                    settings.paired_open_id = None;
                    settings.paired_name = None;
                    remote.persist(&mut state, settings)?;
                }
                state.pairing = None;
                state.approvals.clear();
                state.reset_recipient();
                remote.publish(&state);
            }
        }
        credentials.save()?;
        Ok(remote.restart(Ok(Some(credentials))))
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_remote_clear_credentials(
    window: WebviewWindow,
) -> Result<RemoteStatus, String> {
    change(window, |remote| {
        Credentials::clear()?;
        remote.state.lock().unwrap().pairing = None;
        Ok(remote.restart(Ok(None)))
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_remote_new_pairing_code(
    window: WebviewWindow,
) -> Result<Pairing, String> {
    change(window, |remote| {
        let mut state = remote.state.lock().unwrap();
        if state.settings.paired_open_id.is_some() {
            return Err("请先解除当前配对。".into());
        }
        let pairing = Pairing::new()?;
        state.pairing = Some(pairing.clone());
        remote.publish(&state);
        let owner = Arc::clone(remote);
        let deadline = pairing.deadline;
        std::thread::spawn(move || {
            std::thread::sleep(deadline.saturating_duration_since(std::time::Instant::now()));
            let mut state = owner.state.lock().unwrap();
            if state
                .pairing
                .as_ref()
                .is_some_and(|current| current.deadline == deadline)
            {
                state.pairing = None;
                owner.publish(&state);
            }
        });
        Ok(pairing)
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_remote_unpair(window: WebviewWindow) -> Result<RemoteStatus, String> {
    change(window, |remote| {
        let mut state = remote.state.lock().unwrap();
        let mut settings = state.settings.clone();
        settings.paired_open_id = None;
        settings.paired_name = None;
        remote.persist(&mut state, settings)?;
        state.pairing = None;
        state.approvals.clear();
        state.reset_recipient();
        Ok(remote.publish(&state))
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_remote_set_target_group(
    window: WebviewWindow,
    group_id: Option<String>,
) -> Result<RemoteStatus, String> {
    change(window, move |remote| {
        let group_id = group_id.filter(|id| !id.is_empty());
        if let Some(id) = &group_id {
            if !crate::constella_chat::remote_groups()?
                .iter()
                .any(|group| group.id == *id)
            {
                return Err("没有找到所选的星汇群。".into());
            }
        }
        let mut state = remote.state.lock().unwrap();
        if state.settings.target_group_id == group_id {
            return Ok(state.status());
        }
        let mut settings = state.settings.clone();
        settings.target_group_id = group_id;
        remote.persist(&mut state, settings)?;
        state.reset_recipient();
        Ok(remote.publish(&state))
    })
    .await
}

#[tauri::command]
pub(crate) async fn constella_remote_set_platform(
    window: WebviewWindow,
    platform: String,
) -> Result<RemoteStatus, String> {
    change(window, move |remote| {
        let lark = match platform.as_str() {
            "feishu" => false,
            "lark" => true,
            _ => return Err("请选择飞书或 Lark。".into()),
        };
        {
            let mut state = remote.state.lock().unwrap();
            if state.settings.lark == lark {
                return Ok(state.status());
            }
            // Open IDs belong to one app on one platform, so a pairing does not carry over.
            let mut settings = state.settings.clone();
            settings.lark = lark;
            settings.paired_open_id = None;
            settings.paired_name = None;
            remote.persist(&mut state, settings)?;
            state.pairing = None;
            state.approvals.clear();
            state.reset_recipient();
        }
        Ok(remote.restart(Credentials::load()))
    })
    .await
}
