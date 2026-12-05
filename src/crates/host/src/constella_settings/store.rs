use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, Write},
    path::Path,
};

pub(super) const VERSION: u32 = 1;

#[derive(Default, Deserialize, Serialize)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
enum Supervisor {
    #[default]
    Auto,
    Manual {
        #[serde(rename = "agentId")]
        agent_id: AgentId,
    },
}

#[derive(Deserialize, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "kebab-case")]
enum AgentId {
    ClaudeCode,
    Codex,
    Cursor,
    Antigravity,
    Opencode,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum ThinkingEffort {
    Low,
    Medium,
    High,
    Xhigh,
    Max,
    Ultra,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Fields {
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    role_description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thinking_effort: Option<ThinkingEffort>,
    #[serde(skip_serializing_if = "Option::is_none")]
    fast: Option<bool>,
}

type Defaults = BTreeMap<AgentId, Fields>;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AgentSettings {
    pub(super) version: u32,
    supervisor: Supervisor,
    global: Defaults,
    groups: BTreeMap<String, Defaults>,
}

impl Default for AgentSettings {
    fn default() -> Self {
        Self {
            version: VERSION,
            supervisor: Supervisor::Auto,
            global: BTreeMap::new(),
            groups: BTreeMap::new(),
        }
    }
}

impl AgentSettings {
    #[cfg(any(target_os = "macos", test))]
    pub(crate) fn fields(
        &self,
        group: &str,
        agent: &str,
    ) -> (Option<String>, Option<&'static str>, Option<String>, bool) {
        let id = match agent {
            "claude-code" => AgentId::ClaudeCode,
            "codex" => AgentId::Codex,
            "cursor" => AgentId::Cursor,
            "opencode" => AgentId::Opencode,
            "antigravity" => AgentId::Antigravity,
            _ => return (None, None, None, false),
        };
        let local = self.groups.get(group).and_then(|agents| agents.get(&id));
        let global = self.global.get(&id);
        let model = local
            .and_then(|fields| fields.model.as_ref())
            .or_else(|| global.and_then(|fields| fields.model.as_ref()))
            .cloned();
        let effort = local
            .and_then(|fields| fields.thinking_effort.as_ref())
            .or_else(|| global.and_then(|fields| fields.thinking_effort.as_ref()))
            .map(|effort| match effort {
                ThinkingEffort::Low => "low",
                ThinkingEffort::Medium => "medium",
                ThinkingEffort::High => "high",
                ThinkingEffort::Xhigh => "xhigh",
                ThinkingEffort::Max => "max",
                ThinkingEffort::Ultra => "ultra",
            });
        let role = local
            .and_then(|fields| fields.role_description.as_ref())
            .or_else(|| global.and_then(|fields| fields.role_description.as_ref()))
            .cloned();
        let fast = id == AgentId::Codex
            && local
                .and_then(|fields| fields.fast)
                .or_else(|| global.and_then(|fields| fields.fast))
                .unwrap_or(false);
        (model, effort, role, fast)
    }

    pub(super) fn supervisor_id(&self, auto: &'static str) -> &'static str {
        match &self.supervisor {
            Supervisor::Auto => auto,
            Supervisor::Manual { agent_id } => match agent_id {
                AgentId::ClaudeCode => "claude-code",
                AgentId::Codex => "codex",
                AgentId::Cursor => "cursor",
                AgentId::Antigravity => "antigravity",
                AgentId::Opencode => "opencode",
            },
        }
    }
}

pub(super) fn read(path: &Path) -> io::Result<AgentSettings> {
    match fs::read(path) {
        Ok(bytes) => Ok(serde_json::from_slice::<AgentSettings>(&bytes)
            .ok()
            .filter(|settings| settings.version == VERSION)
            .unwrap_or_default()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(AgentSettings::default()),
        Err(error) => Err(error),
    }
}

pub(super) fn write(path: &Path, settings: &impl Serialize) -> io::Result<()> {
    let bytes = serde_json::to_vec_pretty(settings)?;
    let parent = path.parent().expect("settings file has a data directory");
    fs::create_dir_all(parent)?;
    let temporary = parent.join(format!(".agents-{}.tmp", uuid::Uuid::new_v4()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&temporary)?;
    let result = (|| {
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

pub(super) fn migrate_group(path: &Path, old: &str, new: &str, id: &str) -> io::Result<()> {
    let mut settings = read(path)?;
    let mut changed = false;
    for name in [old, new] {
        if name == id {
            continue;
        }
        if let Some(overrides) = settings.groups.remove(name) {
            let stable = settings.groups.entry(id.to_owned()).or_default();
            for (agent, fields) in overrides {
                stable.entry(agent).or_insert(fields);
            }
            changed = true;
        }
    }
    if changed {
        write(path, &settings)?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
