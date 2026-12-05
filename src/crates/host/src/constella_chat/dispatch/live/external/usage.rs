use super::{disable_agy_update, minimal_environment, official_binary};
use std::{path::Path, process::Command};

/// A home-scoped CLI query with the same binary validation as live dispatch.
pub(crate) fn hud_usage_command(agent: &str, home: &Path) -> Result<Command, String> {
    let mut command = if agent == "opencode" {
        let mut command = Command::new("/usr/bin/sandbox-exec");
        let binary = official_binary(agent, home)
            .ok()
            .or_else(|| agent_hud_runtime::constella_client_executable("opencode"))
            .ok_or("未找到 OpenCode CLI。")?;
        // Standalone starts its own local server.
        command
            .args([
                "-p",
                r#"(version 1)
            (allow default)
            (deny network*)
            (allow network-bind)
            (allow network-inbound (remote ip "localhost:*"))
            (allow network-outbound (remote ip "localhost:*"))"#,
            ])
            .arg(binary);
        command
    } else {
        Command::new(official_binary(agent, home)?)
    };
    minimal_environment(&mut command, home);
    command.current_dir(home);
    match agent {
        "antigravity" => {
            disable_agy_update(&mut command);
            // agy has no `usage` subcommand; print mode runs its `/usage`.
            command.args(["-p", "/usage"]);
        }
        "opencode" => {
            command.args(["stats", "--standalone"]);
        }
        _ => return Err("未知的用量查询。".into()),
    }
    Ok(command)
}
