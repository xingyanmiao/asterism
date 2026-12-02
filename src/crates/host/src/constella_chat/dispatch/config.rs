use super::{state, ACCESS};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fs, io, path::Path};
use tauri::WebviewWindow;

const VERSION: u32 = 3;
const CORRUPT: &str = "dispatch.json 已损坏或版本不受支持，当前使用默认刹车设置。";

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Limits {
    pub(super) daily: u32,
    pub(super) hourly: u32,
    #[serde(default)]
    pub(super) live: bool,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Override {
    daily: Option<u32>,
    hourly: Option<u32>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub(super) struct Antigravity {
    pub(super) proxy: String,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct OpenCode {
    pub(super) share_group_memory: bool,
}

pub(super) fn valid_proxy(proxy: &str) -> bool {
    if proxy.is_empty() {
        return true;
    }
    proxy
        .strip_prefix("http://127.0.0.1:")
        .or_else(|| proxy.strip_prefix("http://localhost:"))
        .is_some_and(|port| {
            port.bytes().all(|byte| byte.is_ascii_digit())
                && port.parse::<u16>().is_ok_and(|value| value != 0)
        })
}

#[derive(Deserialize)]
pub(crate) struct LiveChange {
    agent: String,
    live: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Config {
    version: u32,
    pub(super) paused: bool,
    #[serde(default, rename = "claude_read_files")]
    pub(super) claude_read_files: bool,
    pub(super) global_hourly: u32,
    pub(super) concurrent: u32,
    pub(super) chain_wakes: u32,
    pub(super) chain_depth: u32,
    #[serde(default)]
    pub(super) antigravity: Antigravity,
    #[serde(default)]
    pub(super) opencode: OpenCode,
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
        .map(|(id, daily, hourly)| {
            (
                id.into(),
                Limits {
                    daily,
                    hourly,
                    live: false,
                },
            )
        })
        .collect();
        Self {
            version: VERSION,
            paused: false,
            claude_read_files: false,
            global_hourly: 30,
            concurrent: 2,
            chain_wakes: 12,
            chain_depth: 6,
            antigravity: Antigravity::default(),
            opencode: OpenCode::default(),
            agents,
            groups: BTreeMap::new(),
        }
    }
}

impl Config {
    pub(super) fn can_wake(&self, agent: &str) -> bool {
        self.agents.get(agent).is_some_and(|limits| limits.live)
    }

    #[cfg(test)]
    pub(super) fn set_claude_live(&mut self, live: bool) {
        self.set_live("claude-code", live);
    }

    fn set_live(&mut self, agent: &str, live: bool) {
        self.agents.get_mut(agent).expect("validated config").live = live;
    }

    fn valid(&self) -> bool {
        let ids = super::mutate::AVAILABLE_AGENTS;
        self.version == VERSION
            && valid_proxy(&self.antigravity.proxy)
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
            Ok(mut settings) if matches!(settings.version, 1 | 2) => {
                for (id, limits) in &mut settings.agents {
                    if settings.version == 1 || !matches!(id.as_str(), "claude-code" | "codex") {
                        limits.live = false;
                    }
                }
                settings.version = VERSION;
                if !settings.valid() {
                    return Ok(ConfigView {
                        settings: Config::default(),
                        notice: Some(CORRUPT),
                    });
                }
                state::write(path, &settings)?;
                Ok(ConfigView {
                    settings,
                    notice: None,
                })
            }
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

#[cfg(target_os = "macos")]
pub(super) fn disable_live(path: &Path, agent: &str) -> Result<(), String> {
    let mut settings = read(path)?.settings;
    settings.set_live(agent, false);
    state::write(path, &settings)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DispatchView {
    #[serde(flatten)]
    config: ConfigView,
    activities: Vec<super::live::Activity>,
    circuit_notice: Option<String>,
}

#[tauri::command]
pub(crate) fn constella_dispatch_config(
    window: WebviewWindow,
    settings: Option<Config>,
    paused: Option<bool>,
    set_live: Option<LiveChange>,
) -> Result<DispatchView, String> {
    super::check_window(&window)?;
    let path = agent_hud_runtime::local_tools_directory()?.join("dispatch.json");
    let _access = ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
    let mut view = read(&path)?;
    let settings_changed = settings.is_some();
    if let Some(mut settings) = settings {
        if !settings.valid() {
            return Err("刹车配置无效。".into());
        }
        // A settings form can have been opened before the header pause changed.
        settings.paused = view.settings.paused;
        for (id, limits) in &mut settings.agents {
            limits.live = view.settings.agents[id].live;
        }
        view.settings = settings;
    } else if let Some(paused) = paused {
        view.settings.paused = paused;
        if paused {
            super::live::cancel();
        }
    } else if let Some(change) = &set_live {
        if !super::mutate::AVAILABLE_AGENTS.contains(&change.agent.as_str()) {
            return Err("未知的派活成员。".into());
        }
        view.settings.set_live(&change.agent, change.live);
    }
    if paused.is_some() || set_live.is_some() || settings_changed {
        state::write(&path, &view.settings)?;
        view.notice = None;
        if let Some(change) = set_live.filter(|change| change.live) {
            super::live::clear_circuit(&change.agent);
        }
    }
    let (activities, circuit_notice) = super::live::view();
    Ok(DispatchView {
        config: view,
        activities,
        circuit_notice,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_read_files_is_opt_in_and_preserves_existing_settings() {
        let mut value = serde_json::to_value(Config::default()).unwrap();
        assert_eq!(
            value.as_object_mut().unwrap().remove("claude_read_files"),
            Some(false.into())
        );
        value["paused"] = true.into();
        let old: Config = serde_json::from_value(value.clone()).unwrap();
        assert!(!old.claude_read_files);
        assert!(old.paused);
        value["claude_read_files"] = true.into();
        let enabled: Config = serde_json::from_value(value).unwrap();
        assert!(enabled.claude_read_files);
        assert!(enabled.paused);
    }

    #[test]
    fn migrates_v1_and_keeps_all_live_switches_off() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("dispatch.json");
        let mut old = serde_json::to_value(Config::default()).unwrap();
        old["version"] = 1.into();
        old["paused"] = true.into();
        old["agents"]["codex"]["daily"] = 9.into();
        old["groups"]["group"]["claude-code"]["hourly"] = 1.into();
        for agent in old["agents"].as_object_mut().unwrap().values_mut() {
            agent.as_object_mut().unwrap().remove("live");
        }
        fs::write(&path, serde_json::to_vec(&old).unwrap()).unwrap();
        let settings = read(&path).unwrap().settings;
        assert_eq!(settings.version, VERSION);
        assert!(settings.paused);
        assert_eq!(settings.limits("group", "claude-code").hourly, 1);
        assert_eq!(settings.agents["codex"].daily, 9);
        assert!(settings.agents.values().all(|limits| !limits.live));
        let saved: serde_json::Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(saved, serde_json::to_value(settings).unwrap());
    }

    #[test]
    fn v2_migration_keeps_existing_live_switches_and_defaults_new_agents_off() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("dispatch.json");
        let mut old = serde_json::to_value(Config::default()).unwrap();
        old["version"] = 2.into();
        old["agents"]["claude-code"]["live"] = true.into();
        old["agents"]["codex"]["live"] = true.into();
        old.as_object_mut().unwrap().remove("antigravity");
        old.as_object_mut().unwrap().remove("opencode");
        for id in ["antigravity", "cursor", "opencode"] {
            assert!(!Config::default().can_wake(id));
            old["agents"][id]["live"] = true.into();
        }
        fs::write(&path, serde_json::to_vec(&old).unwrap()).unwrap();
        let mut settings = read(&path).unwrap().settings;
        assert_eq!(settings.version, VERSION);
        assert!(settings.can_wake("claude-code"));
        assert!(settings.can_wake("codex"));
        assert!(settings.antigravity.proxy.is_empty());
        assert!(!settings.opencode.share_group_memory);
        for id in ["antigravity", "cursor", "opencode"] {
            assert!(!settings.can_wake(id));
            settings.set_live(id, true);
            assert!(settings.can_wake(id));
        }
        assert!(!settings.can_wake("unknown"));
    }

    #[test]
    fn proxy_accepts_only_plain_loopback_http_with_a_valid_port() {
        for valid in ["", "http://127.0.0.1:7897", "http://localhost:65535"] {
            assert!(valid_proxy(valid), "{valid}");
        }
        for invalid in [
            "http://localhost:",
            "http://localhost:0",
            "http://localhost:65536",
            "http://localhost:+80",
            "http://localhost:80/",
            "http://localhost:80@remote",
            "https://localhost:80",
            "http://127.0.0.2:80",
            " http://localhost:80",
            "http://localhost:80?key=value",
        ] {
            assert!(!valid_proxy(invalid), "{invalid}");
        }
    }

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
