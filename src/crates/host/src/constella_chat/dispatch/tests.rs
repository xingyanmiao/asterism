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
    let mut settings = serde_json::to_value(config::Config::default()).unwrap();
    settings["agents"]["codex"]["live"] = true.into();
    let config = serde_json::from_value(settings).unwrap();
    let mut ledger = Ledger::default();
    let mut event = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive())
        .evaluate(Candidate {
            group,
            members: &["codex".into()],
            id: "trigger",
            sender: "xingyan",
            recipient: "codex",
        })
        .unwrap();
    event.prepare_direct_task(&config, "你好");
    assert!(event.should_wake(&config));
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
                members: &["codex".into()],
                id: "reply",
                sender: "codex",
                recipient: "xingyan",
            })
            .is_none()
    );
}

#[test]
fn explicit_multiple_wakes_each_live_recipient_once_under_the_brakes() {
    use state::{Batch, Delivery};

    let at = Utc::now();
    let mut settings = serde_json::to_value(config::Config::default()).unwrap();
    settings["agents"]["claude-code"]["live"] = true.into();
    settings["agents"]["codex"]["live"] = true.into();
    let batch = Batch {
        group: "group".into(),
        body_hash: "test".into(),
        recipient: None,
        explicit_multiple: true,
        recipients: ["claude-code", "codex"]
            .map(|target| {
                (
                    target.to_owned(),
                    Delivery::Sent(Some(format!("row-{target}"))),
                )
            })
            .into(),
    };
    assert!(batch.matches_recipients(&["codex".into(), "claude-code".into()].into()));
    assert!(!batch.matches_recipients(&Default::default()));
    let members: Vec<_> = batch.recipients.keys().cloned().collect();
    for limit in [1, 30] {
        settings["globalHourly"] = limit.into();
        let config = serde_json::from_value(settings.clone()).unwrap();
        let mut ledger = Ledger::default();
        let (claude_id, claude) = batch.dispatch_address("token", "claude-code");
        let (codex_id, codex) = batch.dispatch_address("token", "codex");
        assert_ne!(claude_id, codex_id);
        let candidate = |id, recipient| Candidate {
            group: "group",
            members: &members,
            id,
            sender: "xingyan",
            recipient,
        };

        let mut round = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive());
        let event = round.evaluate(candidate(&claude_id, claude)).unwrap();
        assert!(event.should_wake(&config));
        round.live_busy = true;
        assert!(round.defer_live(&candidate(&codex_id, codex)));
        assert!(!round.defer_live(&candidate(&claude_id, claude)));

        let mut round = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive());
        assert!(!round.defer_live(&candidate(&codex_id, codex)));
        let mut event = round.evaluate(candidate(&codex_id, codex)).unwrap();
        event.prepare_direct_task(&config, "你好");
        assert_eq!(event.rule, rules::Rule::Direct);
        assert_eq!(event.should_wake(&config), limit == 30);
        assert!(round.evaluate(candidate(&codex_id, codex)).is_none());
    }
}

#[test]
fn external_workers_admit_direct_and_registered_tasks_only() {
    for agent in ["antigravity", "cursor", "opencode"] {
        let mut settings = serde_json::to_value(config::Config::default()).unwrap();
        settings["agents"][agent]["live"] = true.into();
        let config = serde_json::from_value(settings).unwrap();
        let mut ledger = Ledger::default();
        let members = ["claude-code".into(), agent.into()];
        let at = Utc::now();
        let candidate = |id, sender, recipient| Candidate {
            group: "group",
            members: &members,
            id,
            sender,
            recipient,
        };
        let mut direct = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive())
            .evaluate(candidate("direct", "xingyan", agent))
            .unwrap();
        direct.prepare_direct_task(&config, "你好");
        assert!(direct.should_wake(&config));

        let task = direct.task.clone().unwrap();
        ledger.register_handoff("group", &direct, "assigned", Some(task));
        let mut round = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive());
        assert!(round
            .evaluate(candidate("assigned", "claude-code", agent))
            .unwrap()
            .should_wake(&config));
        assert!(!round
            .evaluate(candidate("unregistered", "claude-code", agent))
            .unwrap()
            .should_wake(&config));
    }
}
