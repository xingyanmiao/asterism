use super::*;
use std::path::PathBuf;

struct TestDirectory(PathBuf);

impl TestDirectory {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("constella-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TestDirectory {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn missing_corrupt_and_unknown_version_fall_back_without_writing() {
    let dir = TestDirectory::new();
    let path = dir.path().join("agents.json");
    assert!(matches!(read(&path).unwrap().supervisor, Supervisor::Auto));
    assert!(!path.exists());

    for bytes in [b"{".as_slice(), br#"{"version":2,"supervisor":{"mode":"manual","agentId":"codex"},"global":{},"groups":{}}"#] {
        fs::write(&path, bytes).unwrap();
        let settings = read(&path).unwrap();
        assert!(matches!(settings.supervisor, Supervisor::Auto));
        assert!(settings.global.is_empty());
        assert!(settings.groups.is_empty());
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
}

#[cfg(unix)]
#[test]
fn atomic_replacement_keeps_open_readers_on_the_original_document() {
    let dir = TestDirectory::new();
    let path = dir.path().join("agents.json");
    write(&path, &AgentSettings::default()).unwrap();
    let reader = fs::File::open(&path).unwrap();
    let settings = AgentSettings {
        supervisor: Supervisor::Manual {
            agent_id: AgentId::Codex,
        },
        ..AgentSettings::default()
    };
    write(&path, &settings).unwrap();
    let old: AgentSettings = serde_json::from_reader(reader).unwrap();
    assert!(matches!(old.supervisor, Supervisor::Auto));
    assert!(matches!(
        read(&path).unwrap().supervisor,
        Supervisor::Manual {
            agent_id: AgentId::Codex
        }
    ));
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn failed_replacement_cleans_up_the_temporary_file() {
    let dir = TestDirectory::new();
    let path = dir.path().join("agents.json");
    fs::create_dir(&path).unwrap();
    assert!(write(&path, &AgentSettings::default()).is_err());
    assert!(path.is_dir());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn round_trip_preserves_sparse_overrides_and_stable_group_names() {
    let dir = TestDirectory::new();
    let path = dir.path().join("agents.json");
    let expected = serde_json::json!({
        "version": 1,
        "supervisor": {"mode": "manual", "agentId": "claude-code"},
        "global": {"claude-code": {"model": "sonnet", "thinkingEffort": "high"}},
        "groups": {"研发": {"claude-code": {"roleDescription": ""}}}
    });
    let settings: AgentSettings = serde_json::from_value(expected.clone()).unwrap();
    write(&path, &settings).unwrap();
    assert_eq!(
        serde_json::to_value(read(&path).unwrap()).unwrap(),
        expected
    );
}

#[test]
fn codex_effort_is_preserved_and_fast_can_be_overridden_in_either_direction() {
    let settings: AgentSettings = serde_json::from_value(serde_json::json!({
        "version": 1,
        "supervisor": {"mode": "auto"},
        "global": {
            "codex": {"thinkingEffort": "max", "fast": true},
            "claude-code": {"thinkingEffort": "xhigh"}
        },
        "groups": {
            "deep": {"codex": {"thinkingEffort": "ultra"}},
            "standard": {"codex": {"thinkingEffort": "medium", "fast": false}}
        }
    }))
    .unwrap();

    assert_eq!(
        settings.fields("missing", "codex"),
        (None, Some("max"), None, true)
    );
    assert_eq!(
        settings.fields("deep", "codex"),
        (None, Some("ultra"), None, true)
    );
    assert_eq!(
        settings.fields("standard", "codex"),
        (None, Some("medium"), None, false)
    );
    assert_eq!(
        settings.fields("missing", "claude-code"),
        (None, Some("xhigh"), None, false)
    );
    assert!(!AgentSettings::default().fields("missing", "codex").3);
    let saved = serde_json::to_value(settings).unwrap();
    assert_eq!(saved["groups"]["standard"]["codex"]["fast"], false);
    assert!(saved["groups"]["deep"]["codex"].get("fast").is_none());
}
