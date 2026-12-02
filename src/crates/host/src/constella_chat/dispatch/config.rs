use super::{state, ACCESS};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::Path};
use tauri::WebviewWindow;

const VERSION: u32 = 1;
const CORRUPT: &str = "dispatch.json 已损坏或版本不受支持，当前使用默认刹车设置。";

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Limits {
    pub(super) daily: u32,
    pub(super) hourly: u32,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Override {
    daily: Option<u32>,
    hourly: Option<u32>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Config {
    version: u32,
    pub(super) paused: bool,
    pub(super) global_hourly: u32,
    pub(super) concurrent: u32,
    pub(super) chain_wakes: u32,
    pub(super) chain_depth: u32,
    agents: BTreeMap<String, Limits>,
    groups: BTreeMap<String, BTreeMap<String, Override>>,
}

impl Default for Config {
    fn default() -> Self {
        let agents = [
            ("claude-code", 30, 6),
            ("codex", 20, 6),
            ("cursor", 20, 6),
            ("opencode", 20, 6),
            ("antigravity", 8, 3),
        ]
        .into_iter()
        .map(|(id, daily, hourly)| (id.into(), Limits { daily, hourly }))
        .collect();
        Self {
            version: VERSION,
            paused: false,
            global_hourly: 30,
            concurrent: 2,
            chain_wakes: 12,
            chain_depth: 6,
            agents,
            groups: BTreeMap::new(),
        }
    }
}

impl Config {
    fn valid(&self) -> bool {
        let ids = super::mutate::AVAILABLE_AGENTS;
        self.version == VERSION
            && self.agents.len() == ids.len()
            && ids.iter().all(|id| self.agents.contains_key(*id))
            && self.groups.iter().all(|(id, overrides)| {
                state::available_id(id, [])
                    && overrides.keys().all(|agent| ids.contains(&agent.as_str()))
            })
    }

    pub(super) fn limits(&self, group: &str, agent: &str) -> Limits {
        let mut limits = self.agents[agent];
        if let Some(overrides) = self.groups.get(group).and_then(|agents| agents.get(agent)) {
            limits.daily = overrides.daily.unwrap_or(limits.daily);
            limits.hourly = overrides.hourly.unwrap_or(limits.hourly);
        }
        limits
    }
}

#[derive(Serialize)]
pub(crate) struct ConfigView {
    pub(super) settings: Config,
    notice: Option<&'static str>,
}

pub(super) fn read(path: &Path) -> Result<ConfigView, String> {
    match fs::read(path) {
        Ok(bytes) => match serde_json::from_slice::<Config>(&bytes) {
            Ok(settings) if settings.valid() => Ok(ConfigView {
                settings,
                notice: None,
            }),
            _ => Ok(ConfigView {
                settings: Config::default(),
                notice: Some(CORRUPT),
            }),
        },
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            let settings = Config::default();
            state::write(path, &settings)?;
            Ok(ConfigView {
                settings,
                notice: None,
            })
        }
        Err(_) => Err("无法读取星汇刹车设置。".into()),
    }
}

#[tauri::command]
pub(crate) fn constella_dispatch_config(
    window: WebviewWindow,
    settings: Option<Config>,
    paused: Option<bool>,
) -> Result<ConfigView, String> {
    super::check_window(&window)?;
    let path = agent_hud_runtime::local_tools_directory()?.join("dispatch.json");
    let _access = ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
    let mut view = read(&path)?;
    if let Some(mut settings) = settings {
        if !settings.valid() {
            return Err("刹车配置无效。".into());
        }
        // A settings form can have been opened before the header pause changed.
        settings.paused = view.settings.paused;
        view.settings = settings;
    } else if let Some(paused) = paused {
        view.settings.paused = paused;
    } else {
        return Ok(view);
    }
    state::write(&path, &view.settings)?;
    view.notice = None;
    Ok(view)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_atomically_and_recovers_from_corruption() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("dispatch.json");
        let mut view = read(&path).unwrap();
        assert_eq!(view.settings.agents["antigravity"].daily, 8);
        let original = fs::File::open(&path).unwrap();
        view.settings.paused = true;
        state::write(&path, &view.settings).unwrap();
        assert!(read(&path).unwrap().settings.paused);
        assert!(
            !serde_json::from_reader::<_, Config>(original)
                .unwrap()
                .paused
        );
        assert_eq!(fs::read_dir(temp.path()).unwrap().count(), 1);

        for broken in ["{", r#"{"version":2}"#] {
            fs::write(&path, broken).unwrap();
            let fallback = read(&path).unwrap();
            assert!(!fallback.settings.paused);
            assert!(fallback.notice.is_some());
            assert_eq!(fs::read_to_string(&path).unwrap(), broken);
        }
    }
}
