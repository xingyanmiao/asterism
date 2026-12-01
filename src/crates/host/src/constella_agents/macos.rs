use objc2_foundation::{NSBundle, NSString};
use std::{
    io::Read,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

pub(super) fn locate(name: &str) -> Option<PathBuf> {
    agent_hud_runtime::constella_client_executable(name).or_else(|| {
        if name != "antigravity" {
            return None;
        }
        let home = agent_hud_runtime::home_directory().ok()?;
        [PathBuf::from("/Applications"), home.join("Applications")]
            .into_iter()
            .map(|root| root.join("Antigravity.app"))
            .find_map(|app| {
                let bundle = NSBundle::bundleWithPath(&NSString::from_str(app.to_str()?))?;
                let path = PathBuf::from(bundle.executablePath()?.to_string());
                let metadata = path.metadata().ok()?;
                (metadata.is_file() && metadata.permissions().mode() & 0o111 != 0).then_some(path)
            })
    })
}

fn application_version(path: &Path) -> Option<String> {
    let app = path.parent()?.parent()?.parent()?;
    let bundle = NSBundle::bundleWithPath(&NSString::from_str(app.to_str()?))?;
    bundle
        .objectForInfoDictionaryKey(&NSString::from_str("CFBundleShortVersionString"))
        .and_then(|value| value.downcast::<NSString>().ok())
        .and_then(|value| parse_version(value.to_string().as_bytes()))
}

// Only forward a dotted numeric version. CLI banners and stderr can contain
// incidental output and are never displayed or logged.
fn parse_version(output: &[u8]) -> Option<String> {
    let output = std::str::from_utf8(output).ok()?;
    let line = output.lines().find(|line| !line.trim().is_empty())?;
    line.split_ascii_whitespace().find_map(|word| {
        let word = word.trim_matches(|c| matches!(c, '(' | ')' | ',' | '[' | ']'));
        let version = word.strip_prefix('v').unwrap_or(word);
        let core = version.split(['-', '+']).next()?;
        (core.len() <= 32
            && core.contains('.')
            && core
                .split('.')
                .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit())))
        .then(|| core.to_owned())
    })
}

pub(super) fn version(path: &Path) -> Option<String> {
    if !path.is_absolute() {
        return None;
    }
    // The GUI's bundled executable is only checked on disk. Opening it
    // with CLI flags could launch the app instead of returning a version.
    if path.ancestors().nth(3).and_then(Path::file_name) == Some("Antigravity.app".as_ref())
        && path.parent().and_then(Path::file_name) == Some("MacOS".as_ref())
    {
        return application_version(path);
    }

    let home = agent_hud_runtime::home_directory().ok()?;
    let home = home.to_str()?;
    let protected = [
        ".claude",
        ".claude.json",
        ".codex",
        ".cursor",
        ".gemini",
        ".antigravity",
        ".config",
        ".local/share/opencode",
        ".local/state/opencode",
        "Library/Application Support/Claude",
        "Library/Application Support/Codex",
        "Library/Application Support/Cursor",
        "Library/Application Support/Google",
        "Library/Application Support/Antigravity",
        "Library/Application Support/opencode",
        "Library/Keychains",
    ];
    let mut profile = String::from(
        "(version 1) (allow default) (deny network*) (deny file-write*) \
         (deny mach-lookup (global-name \"com.apple.securityd\") (global-name \"com.apple.SecurityServer\"))",
    );
    for relative in protected {
        let path = serde_json::to_string(&format!("{home}/{relative}")).ok()?;
        profile.push_str(&format!(" (deny file-read-data (subpath {path}))"));
    }

    let cursor_bin = serde_json::to_string(&format!("{home}/.cursor/bin")).ok()?;
    profile.push_str(&format!(" (allow file-read-data (subpath {cursor_bin}))"));

    let executable_path =
        format!("/opt/homebrew/bin:/usr/local/bin:{home}/.local/node/bin:/usr/bin:/bin");
    let mut child = Command::new("/usr/bin/sandbox-exec")
        .args(["-p", &profile])
        .arg(path)
        .arg("--version")
        .env_clear()
        .env("HOME", "/var/empty")
        .env("PATH", executable_path)
        .current_dir("/var/empty")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let stdout = child.stdout.take().expect("version probe has piped stdout");
    let (send, receive) = mpsc::channel();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        if stdout.take(4097).read_to_end(&mut bytes).is_ok() && bytes.len() <= 4096 {
            let _ = send.send(parse_version(&bytes));
        }
    });
    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                return receive
                    .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                    .ok()?;
            }
            Ok(Some(_)) => return None,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::parse_version;

    #[test]
    fn extracts_only_versions_from_cli_banners() {
        assert_eq!(
            parse_version(b"2.1.31 (Claude Code)\n").as_deref(),
            Some("2.1.31")
        );
        assert_eq!(
            parse_version(b"codex-cli v0.32.0-beta.1").as_deref(),
            Some("0.32.0")
        );
        assert_eq!(
            parse_version(b"cursor-agent 2025.08.07-abcdef").as_deref(),
            Some("2025.08.07")
        );
        assert_eq!(parse_version(b"Unexpected output\n1.2.3"), None);
        assert_eq!(parse_version(b"codex-cli 1..3"), None);
    }
}
