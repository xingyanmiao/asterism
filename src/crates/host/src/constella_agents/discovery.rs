use serde::Serialize;
use std::path::PathBuf;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Discovery {
    agents: Vec<Agent>,
    default_supervisor: &'static str,
}

#[derive(Serialize)]
struct Agent {
    id: &'static str,
    name: &'static str,
    path: Option<PathBuf>,
    version: Option<String>,
}

const AGENTS: [(&str, &str, &[&str]); 5] = [
    ("claude-code", "Claude Code", &["claude"]),
    ("codex", "Codex", &["codex"]),
    ("cursor", "Cursor", &["cursor-agent"]),
    ("antigravity", "Antigravity", &["agy", "antigravity"]),
    ("opencode", "OpenCode", &["opencode"]),
];

pub(super) fn installed(id: &str, locate: impl Fn(&str) -> Option<PathBuf>) -> bool {
    AGENTS.iter().any(|(agent, _, commands)| {
        *agent == id && commands.iter().any(|command| locate(command).is_some())
    })
}

pub(super) fn discover(
    locate: impl Fn(&str) -> Option<PathBuf>,
    version: impl Fn(&std::path::Path) -> Option<String>,
) -> Discovery {
    let agents: Vec<_> = AGENTS
        .into_iter()
        .map(|(id, name, commands)| {
            let path = commands.iter().find_map(|command| locate(command));
            let version = path.as_deref().and_then(&version);
            Agent {
                id,
                name,
                path,
                version,
            }
        })
        .collect();
    let default_supervisor = if agents[0].path.is_some() {
        "Claude"
    } else {
        "Codex"
    };
    Discovery {
        agents,
        default_supervisor,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_is_default_even_when_its_version_is_unavailable() {
        let result = discover(
            |command| (command == "claude").then(|| "/bin/claude".into()),
            |_| None,
        );
        assert_eq!(result.default_supervisor, "Claude");
        assert_eq!(result.agents[0].path, Some("/bin/claude".into()));
        assert!(result.agents[0].version.is_none());
    }

    #[test]
    fn codex_is_default_without_claude_and_antigravity_tries_the_alternate_name() {
        let result = discover(
            |command| (command == "antigravity").then(|| "/bin/antigravity".into()),
            |_| Some("1.2.3".into()),
        );
        assert_eq!(result.default_supervisor, "Codex");
        assert_eq!(result.agents.len(), 5);
        assert!(result.agents[1].path.is_none());
        assert_eq!(result.agents[3].version.as_deref(), Some("1.2.3"));
    }
}
