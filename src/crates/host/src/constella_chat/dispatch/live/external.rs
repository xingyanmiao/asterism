use super::{codex, minimal_environment, Job};
use crate::constella_chat::dispatch::{config::Config, rules::agent_name};
use serde_json::Value;
use std::{
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
};

const AGY: &str = "/Applications/Gemini.app/Contents/Helpers/agy";
const CURSOR_VERSIONS: &str = ".local/share/cursor-agent/versions";
const OPENCODE: &str = ".opencode/bin/opencode";

const AGY_WRITES: &[&str] = &[
    ".gemini/antigravity-cli",
    ".gemini/sandbox",
    ".gemini/config",
];
const CURSOR_WRITES: &[&str] = &[".cursor"];
const OPENCODE_WRITES: &[&str] = &[
    ".config/opencode",
    ".local/share/opencode",
    ".local/state/opencode",
    ".cache/opencode",
];

const SANDBOX: &str = r#"
(version 1)
(allow default)
(allow network*)
(deny file-write*)
(allow file-write*
  (literal "/dev/null")
  (subpath (param "FILES"))
  (subpath "/private/tmp")
  (subpath "/private/var/folders"))
(deny file-read-data (regex #"/总记忆[.]md$"))
"#;

// Reads under HOME are limited to this group, the CLI's own install and state
// folders, and the keychain (login). Measured on a real Mac, 2026-12-02.
const RESTRICT_READ: &str = r#"
(deny file-read* (subpath (param "HOME")))
(allow file-read-metadata)
(allow file-read*
  (subpath (param "GROUP"))
  (subpath (string-append (param "HOME") "/Library/Keychains")))
"#;

const AGY_READS: &[&str] = &[];
const CURSOR_READS: &[&str] = &[".local/share/cursor-agent"];
const OPENCODE_READS: &[&str] = &[".opencode"];

const PROTECT_GROUP: &str = r#"
(deny file-write*
  (literal (string-append (param "GROUP") "/group.json"))
  (literal (string-append (param "GROUP") "/群规则.md"))
  (literal (string-append (param "GROUP") "/群记忆.md"))
  (subpath (string-append (param "GROUP") "/log")))
"#;

const OPENCODE_RULES: &str = r#"
(deny file-read-data
  (regex #"/(AGENTS|CLAUDE)[.]md$")
  (literal (string-append (param "GROUP") "/群规则.md")))
"#;

const OPENCODE_CONFIG: &str = r#"{"permission":{"*":"deny","bash":"deny","webfetch":"deny","edit":"allow"},"instructions":[]}"#;

fn executable(agent: &str, home: &Path, discovered: &Path) -> Option<PathBuf> {
    let path = discovered.canonicalize().ok()?;
    let official = match agent {
        "antigravity" => path == Path::new(AGY),
        "cursor" => {
            let versions = home.canonicalize().ok()?.join(CURSOR_VERSIONS);
            path.starts_with(versions) && path.file_name()? == "cursor-agent"
        }
        "opencode" => path == home.canonicalize().ok()?.join(OPENCODE),
        _ => false,
    };
    let metadata = path.metadata().ok()?;
    (official && metadata.is_file() && metadata.permissions().mode() & 0o111 != 0).then_some(path)
}

fn official_binary(agent: &str, home: &Path) -> Result<PathBuf, String> {
    match agent {
        "antigravity" => executable(agent, home, Path::new(AGY)),
        "cursor" => [
            home.join(".local/bin/cursor-agent"),
            home.join(".cursor/bin/cursor-agent"),
        ]
        .into_iter()
        .find_map(|path| executable(agent, home, &path))
        .or_else(|| {
            let path = agent_hud_runtime::constella_client_executable("cursor-agent")?;
            executable(agent, home, &path)
        }),
        "opencode" => executable(agent, home, &home.join(OPENCODE)),
        _ => None,
    }
    .ok_or_else(|| format!("未找到位于官方安装目录的 {} CLI。", agent_name(agent)))
}

pub(super) fn command(
    home: &Path,
    job: &Job,
    model: Option<&str>,
    settings: &Config,
    prompt: &str,
) -> Result<Command, String> {
    let agent = job.agent();
    let home = home.canonicalize().map_err(|_| "无法读取用户目录。")?;
    let binary = official_binary(agent, &home)?;
    let files = codex::workspace(&home, job)?;
    cli(agent, &binary, &home, &files, model, settings, prompt)
}

fn cli(
    agent: &str,
    binary: &Path,
    home: &Path,
    files: &Path,
    model: Option<&str>,
    settings: &Config,
    prompt: &str,
) -> Result<Command, String> {
    let writes = match agent {
        "antigravity" => AGY_WRITES,
        "cursor" => CURSOR_WRITES,
        "opencode" => OPENCODE_WRITES,
        _ => return Err("未知的派活成员。".into()),
    };
    let mut profile = SANDBOX.to_owned();
    let mut command = Command::new("/usr/bin/sandbox-exec");
    minimal_environment(&mut command, home);
    command.current_dir(files);
    let group = files.parent().ok_or("无法读取本群目录。")?;
    let mut parameter = |name: &str, path: &Path| {
        let mut value = std::ffi::OsString::from(format!("{name}="));
        value.push(path);
        command.arg("-D").arg(value);
    };
    parameter("FILES", files);
    parameter("GROUP", group);
    for (index, dir) in writes.iter().enumerate() {
        let path = home.join(dir);
        if path.canonicalize().is_ok_and(|resolved| resolved != path) {
            return Err("Agent 状态目录不能是指向其他位置的符号链接。".into());
        }
        parameter(&format!("STATE{index}"), &path);
        profile.push_str(&format!(
            "\n(allow file-write* (subpath (param \"STATE{index}\")))\n"
        ));
    }
    profile.push_str(RESTRICT_READ);
    parameter("HOME", home);
    let reads = match agent {
        "antigravity" => AGY_READS,
        "cursor" => CURSOR_READS,
        _ => OPENCODE_READS,
    };
    for (index, dir) in writes.iter().chain(reads).enumerate() {
        parameter(&format!("READ{index}"), &home.join(dir));
        profile.push_str(&format!(
            "(allow file-read* (subpath (param \"READ{index}\")))\n"
        ));
    }
    profile.push_str(PROTECT_GROUP);
    if agent == "opencode" {
        profile.push_str(OPENCODE_RULES);
        if !settings.opencode.share_group_memory {
            profile.push_str(
                r#"
(deny file-read-data
  (literal (string-append (param "GROUP") "/群记忆.md"))
  (literal (string-append (param "GROUP") "/log/memory.jsonl")))
"#,
            );
        }
    }
    command.arg("-p").arg(profile).arg(binary);
    match agent {
        "antigravity" => {
            configure_proxy(&mut command, &settings.antigravity.proxy)?;
            command.args([
                "--model",
                model.unwrap_or("gemini-4-neon-high"),
                "--print-timeout",
                "900s",
                "--output-format",
                "json",
                "--disable-slash-commands",
                "--sandbox",
                "--mode",
                "accept-edits",
                "--settings",
            ]);
            // Headless agy denies any tool it would have to ask about; allow
            // reading only this group's files. Writes come from accept-edits.
            let rule = format!("read_file({}/**)", files.display());
            command.arg(serde_json::json!({"permissions": {"allow": [rule]}}).to_string());
            // agy's -p takes the next argument as the prompt; keep it last.
            command.arg("-p").arg(prompt);
        }
        "cursor" => {
            command
                .args(["-p", "--trust", "--workspace"])
                .arg(files)
                .args(["--sandbox", "enabled", "--output-format", "json"]);
            if let Some(model) = model {
                command.args(["--model", model]);
            }
        }
        "opencode" => {
            command
                .env("OPENCODE_CONFIG_CONTENT", OPENCODE_CONFIG)
                .env("OPENCODE_DISABLE_PROJECT_CONFIG", "1")
                .env("OPENCODE_DISABLE_CLAUDE_CODE", "1")
                .args(["run", "--standalone", "--archived", "--format", "json"]);
            if let Some(model) = model {
                command.args(["-m", model]);
            }
        }
        _ => unreachable!("validated CLI"),
    }
    Ok(command)
}

pub(super) fn parse(agent: &str, stdout: &[u8], success: bool) -> Result<String, &'static str> {
    const FAILED: &str = "Agent 未返回可用的交付。";
    if !success || stdout.len() as u64 > super::OUTPUT_LIMIT {
        return Err(FAILED);
    }
    let mut body = String::new();
    for event in serde_json::Deserializer::from_slice(stdout).into_iter::<Value>() {
        let event = event.map_err(|_| FAILED)?;
        let kind = event["type"].as_str();
        if kind == Some("error") || event["is_error"].as_bool() == Some(true) {
            return Err(FAILED);
        }
        match agent {
            "opencode" if kind == Some("text") => {
                if let Some(text) = event["part"]["text"]
                    .as_str()
                    .filter(|text| !text.trim().is_empty())
                {
                    body = text.to_owned();
                }
            }
            "antigravity" | "cursor" => {
                let text = if kind.is_none() || kind == Some("result") {
                    event["result"].as_str().or_else(|| {
                        (agent == "antigravity")
                            .then(|| {
                                event["response"]
                                    .as_str()
                                    .or_else(|| event["text"].as_str())
                            })
                            .flatten()
                    })
                } else {
                    None
                };
                if let Some(text) = text {
                    body = text.to_owned();
                }
            }
            _ => {}
        }
    }
    if body.trim().is_empty() {
        return Err(FAILED);
    }
    Ok(body)
}

pub(crate) fn model_command(agent: &str, home: &Path) -> Result<Command, String> {
    let home = home.canonicalize().map_err(|_| "无法读取用户目录。")?;
    let binary = official_binary(agent, &home)?;
    // OpenCode reaches its models through a local server; --standalone runs a
    // private one for this call instead of the user's background service.
    let mut command = Command::new(binary);
    minimal_environment(&mut command, &home);
    command.current_dir(std::env::temp_dir());
    command.arg(if agent == "cursor" {
        "--list-models"
    } else {
        "models"
    });
    if agent == "opencode" {
        command.arg("--standalone");
    }
    if agent == "antigravity" {
        let proxy = {
            let path = agent_hud_runtime::local_tools_directory()?.join("dispatch.json");
            let _access = super::super::ACCESS
                .lock()
                .map_err(|_| "无法读取星汇刹车设置。")?;
            super::super::config::read(&path)?
                .settings
                .antigravity
                .proxy
        };
        configure_proxy(&mut command, &proxy)?;
    }
    Ok(command)
}

fn configure_proxy(command: &mut Command, manual: &str) -> Result<(), String> {
    // agy is the Gemini app's own helper. Left to itself it updates in place,
    // which replaced the app's copy with one the app could not start and
    // broke the app's signature (2026-12-04). 星汇 must never change it.
    command.env("AGY_CLI_DISABLE_AUTO_UPDATE", "1");
    if !super::super::config::valid_proxy(manual) {
        return Err("Gemini 代理须为 http://127.0.0.1:端口 或 http://localhost:端口。".into());
    }
    let proxy = if manual.is_empty() {
        system_proxy().unwrap_or_default()
    } else {
        manual.to_owned()
    };
    if !proxy.is_empty() {
        for name in ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"] {
            command.env(name, &proxy);
        }
    }
    Ok(())
}

/// The HTTPS (else HTTP) proxy from the macOS network settings, if enabled.
pub(super) fn system_proxy() -> Option<String> {
    let output = std::process::Command::new("/usr/sbin/scutil")
        .arg("--proxy")
        .env_clear()
        .output()
        .ok()?;
    parse_system_proxy(&String::from_utf8_lossy(&output.stdout))
}

fn parse_system_proxy(text: &str) -> Option<String> {
    let field = |key: &str| {
        text.lines().find_map(|line| {
            let (name, value) = line.split_once(" : ")?;
            (name.trim() == key).then(|| value.trim().to_owned())
        })
    };
    ["HTTPS", "HTTP"].iter().find_map(|kind| {
        if field(&format!("{kind}Enable")).as_deref() != Some("1") {
            return None;
        }
        let host = field(&format!("{kind}Proxy"))?;
        let port: u16 = field(&format!("{kind}Port"))?.parse().ok()?;
        let host_ok = !host.is_empty()
            && host.len() <= 253
            && host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
        (host_ok && port > 0).then(|| format!("http://{host}:{port}"))
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn follows_the_system_https_proxy_then_http() {
        let both = "<dictionary> {\n  HTTPEnable : 1\n  HTTPPort : 8080\n  HTTPProxy : 10.0.0.2\n  HTTPSEnable : 1\n  HTTPSPort : 7897\n  HTTPSProxy : 127.0.0.1\n}";
        assert_eq!(
            super::parse_system_proxy(both).as_deref(),
            Some("http://127.0.0.1:7897")
        );
        let http =
            "  HTTPEnable : 1\n  HTTPPort : 8080\n  HTTPProxy : proxy.lan\n  HTTPSEnable : 0";
        assert_eq!(
            super::parse_system_proxy(http).as_deref(),
            Some("http://proxy.lan:8080")
        );
        assert_eq!(super::parse_system_proxy("  HTTPSEnable : 0\n"), None);
        assert_eq!(
            super::parse_system_proxy("  HTTPSEnable : 1\n  HTTPSPort : 1\n  HTTPSProxy : a;rm\n"),
            None
        );
    }

    use super::*;
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn executable_paths_are_checked_after_resolving_symlinks() {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path().canonicalize().unwrap();
        let executable_file = |relative: &str| {
            let path = home.join(relative);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, "").unwrap();
            fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
            path
        };
        let cursor = executable_file(".local/share/cursor-agent/versions/v1/cursor-agent");
        let opencode = executable_file(OPENCODE);
        let impostor = executable_file(".local/share/cursor-agent/versions-other/v1/cursor-agent");
        let agy = executable_file("Applications/Gemini.app/Contents/Helpers/agy");
        let cursor_link = home.join("cursor-link");
        symlink(&cursor, &cursor_link).unwrap();
        assert_eq!(executable("cursor", &home, &cursor_link), Some(cursor));
        assert_eq!(
            executable("opencode", &home, &opencode),
            Some(opencode.clone())
        );
        assert!(executable("cursor", &home, &impostor).is_none());
        assert!(executable("opencode", &home, &impostor).is_none());
        assert!(executable("antigravity", &home, &agy).is_none());
        fs::set_permissions(&opencode, fs::Permissions::from_mode(0o600)).unwrap();
        assert!(executable("opencode", &home, &opencode).is_none());
    }

    #[test]
    fn commands_set_workspace_and_use_only_expected_cli_flags() {
        let mut settings = Config::default();
        settings.antigravity.proxy = "http://127.0.0.1:7897".into();
        let home = Path::new("/test-home");
        let files = Path::new("/test-group/files");
        let binary = Path::new("/fake-agent");
        for (agent, expected) in [
            (
                "antigravity",
                vec![
                    "--model",
                    "gemini-4-neon-high",
                    "--print-timeout",
                    "900s",
                    "--output-format",
                    "json",
                    "--disable-slash-commands",
                    "--sandbox",
                    "--mode",
                    "accept-edits",
                    "--settings",
                    r#"{"permissions":{"allow":["read_file(/test-group/files/**)"]}}"#,
                    "-p",
                    "PROMPT",
                ],
            ),
            (
                "cursor",
                vec![
                    "-p",
                    "--trust",
                    "--workspace",
                    "/test-group/files",
                    "--sandbox",
                    "enabled",
                    "--output-format",
                    "json",
                ],
            ),
            (
                "opencode",
                vec!["run", "--standalone", "--archived", "--format", "json"],
            ),
        ] {
            let command = cli(agent, binary, home, files, None, &settings, "PROMPT").unwrap();
            assert_eq!(command.get_program(), "/usr/bin/sandbox-exec");
            assert_eq!(command.get_current_dir(), Some(files));
            let args = command
                .get_args()
                .skip_while(|arg| *arg != binary.as_os_str())
                .skip(1);
            assert_eq!(args.collect::<Vec<_>>(), expected);
            for key in ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"] {
                let value = command.get_envs().find(|(name, _)| *name == key);
                assert_eq!(value.is_some(), agent == "antigravity");
            }
        }
    }

    #[test]
    fn extracts_final_text_and_parses_delivery_protocol() {
        let task = super::super::Task {
            title: "sample".into(),
            steps: vec!["step".into()],
            steps_done: 0,
        };
        let agy = br#"{"response":"{\"done\":[1],\"result\":\"finished\"}"}"#;
        let cursor = br#"{"type":"result","subtype":"success","is_error":false,"result":"{\"reply\":\"hello\",\"done\":[1]}"}"#;
        let opencode = br#"{"type":"step_start"}
{"type":"text","part":{"type":"text","text":"working"}}
{"type":"text","part":{"type":"text","text":"{\"done\":[1],\"result\":\"finished\"}"}}
{"type":"step_finish"}
"#;
        for (agent, sample) in [
            ("antigravity", agy.as_slice()),
            ("opencode", opencode.as_slice()),
        ] {
            let body = parse(agent, sample, true).unwrap();
            let delivery = codex::Delivery::parse(&body, &task).unwrap();
            assert_eq!(delivery.result, "finished");
            assert_eq!(delivery.done, [1]);
        }
        let reply = parse("cursor", cursor, true).unwrap();
        assert_eq!(
            codex::Delivery::parse_reply(&reply, &task).unwrap().result,
            "hello"
        );
        assert!(parse("cursor", cursor, false).is_err());
        assert!(parse("opencode", br#"{"type":"error"}"#, true).is_err());
        assert!(parse("antigravity", b"{bad json}", true).is_err());
    }
}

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
            configure_proxy(&mut command, "")?;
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
