use objc2_foundation::{NSBundle, NSString};
use std::{
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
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

// Only forward a dotted numeric version. The version comes from bundle metadata.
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

    None
}

#[cfg(test)]
mod tests {
    use super::parse_version;

    #[test]
    fn extracts_only_numeric_versions() {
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
