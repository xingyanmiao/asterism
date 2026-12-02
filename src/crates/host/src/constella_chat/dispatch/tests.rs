use super::*;
use std::fs;

#[test]
fn sleep_rebaseline_discards_messages_from_before_wake() {
    let sent: DateTime<Utc> = "2026-12-02T11:30:00Z".parse().unwrap();
    let before = sent - Duration::minutes(5);
    let wake = sent + Duration::minutes(20);
    let mut clock = PollClock::new(before, 0);
    clock.cursors.insert("group".into(), before);
    assert!(!clock.resumed(before, 1_000_000));
    assert!(clock.resumed(wake, 60_000_000_000));
    assert!(clock.since("group") >= sent);
    assert!(wake + Duration::seconds(1) > clock.since("group"));
}

#[test]
fn writes_one_json_line_per_event_and_recovers_pending_without_duplicates() {
    let temp = tempfile::tempdir().unwrap();
    let ledger_path = temp.path().join("dispatch-state.json");
    let path = log_path(temp.path(), "group").unwrap();
    let at: DateTime<Utc> = "2026-12-02T11:30:00Z".parse().unwrap();
    let mut ledger = Ledger::default();
    let config = config::Config::default();
    let mut round = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive());
    let event = round
        .evaluate(Candidate {
            group: "group",
            members: &["claude-code".into()],
            id: "opaque-id",
            sender: "xingyan",
            recipient: "all",
        })
        .unwrap();
    ledger.pending.insert("group".into(), vec![event.clone()]);
    flush(temp.path(), &ledger_path, &mut ledger).unwrap();
    ledger.pending.insert("group".into(), vec![event]);
    flush(temp.path(), &ledger_path, &mut ledger).unwrap();
    assert_eq!(read_log(&path).unwrap().len(), 1);
    let content = fs::read_to_string(&path).unwrap();
    assert!(content.ends_with('\n'));
    assert_eq!(content.lines().count(), 1);
    let doc: serde_json::Value = serde_json::from_str(&content).unwrap();
    assert_eq!(
        doc,
        serde_json::json!({
            "at": "2026-12-02T11:30:00Z", "messageId": "opaque-id", "sender": "xingyan",
            "target": "claude-code", "rule": "defaultSupervisor", "decision": "wouldWake",
            "reason": null, "chainId": "opaque-id", "depth": 1,
            "summary": "星衍 @全体 → 本来会叫醒 Claude（默认主管）"
        })
    );
}

#[cfg(target_os = "macos")]
#[test]
fn writeback_registers_reply_in_the_original_chain_and_dedup_ledger() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let group = "group";
    let path = home.join("dispatch-state.json");
    let at = Utc::now();
    let config = config::Config::default();
    let mut ledger = Ledger::default();
    let event = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive())
        .evaluate(Candidate {
            group,
            members: &["claude-code".into()],
            id: "trigger",
            sender: "xingyan",
            recipient: "claude-code",
        })
        .unwrap();
    ledger.pending.insert(group.into(), vec![event.clone()]);
    flush(home, &path, &mut ledger).unwrap();
    for _ in 0..2 {
        log::record_reply(home, home, group, &event, "reply").unwrap();
    }
    let records = read_log(&log_path(home, group).unwrap()).unwrap();
    assert_eq!(records.len(), 2);
    assert_eq!(records[1].decision, rules::Decision::NoWake);
    assert_eq!(
        serde_json::to_value(&records[1]).unwrap()["chainId"],
        "trigger"
    );
    let mut restored = state::read(&path).unwrap();
    assert!(
        Round::new(&config, &mut restored, "claude-code", at, at.date_naive())
            .evaluate(Candidate {
                group,
                members: &["claude-code".into()],
                id: "reply",
                sender: "claude-code",
                recipient: "xingyan",
            })
            .is_none()
    );
}
