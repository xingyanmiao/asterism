use super::*;
use chrono::Duration;

const AT: &str = "2026-12-02T23:59:00Z";

fn candidate<'a>(members: &'a [String], id: &'a str, from: &'a str, to: &'a str) -> Candidate<'a> {
    Candidate {
        group: "team",
        members,
        id,
        sender: from,
        recipient: to,
    }
}

fn run(
    config: &Config,
    ledger: &mut Ledger,
    at: DateTime<Utc>,
    day: NaiveDate,
    messages: &[(&str, &str, &str)],
) -> Vec<Event> {
    let members = AVAILABLE_AGENTS
        .iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>();
    let mut round = Round::new(config, ledger, "claude-code", at, day);
    messages
        .iter()
        .filter_map(|(id, from, to)| round.evaluate(candidate(&members, id, from, to)))
        .collect()
}

#[test]
fn routes_broadcast_direct_handoff_and_human_replies() {
    assert_eq!(
        route("xingyan", "all", "codex"),
        (Rule::DefaultSupervisor, Some("codex"))
    );
    assert_eq!(
        route("xingyan", "antigravity", "codex"),
        (Rule::Direct, Some("antigravity"))
    );
    assert_eq!(
        route("claude-code", "cursor", "codex"),
        (Rule::Handoff, Some("cursor"))
    );
    assert_eq!(
        route("claude-code", "xingyan", "codex"),
        (Rule::ToXingyan, None)
    );
    assert_eq!(
        route("xingyan", "xingyan", "codex"),
        (Rule::ToXingyan, None)
    );
    assert_eq!(route("codex", "*", "codex"), (Rule::AgentBroadcast, None));
    assert_eq!(
        route("outsider", "codex", "codex"),
        (Rule::UnknownSender, None)
    );
}

#[test]
fn enforces_pause_concurrency_hourly_daily_and_global_limits() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let messages = [
        ("1", "xingyan", "antigravity"),
        ("2", "claude-code", "antigravity"),
    ];
    for (key, reason) in [
        ("paused", "已全部暂停"),
        ("concurrent", "本轮演练并发已到 1 个"),
        ("globalHourly", "全局最近一小时已到 1 次"),
        ("daily", "Gemini 今日已到 1 次"),
        ("hourly", "Gemini 最近一小时已到 1 次"),
    ] {
        let mut config = serde_json::to_value(Config::default()).unwrap();
        match key {
            "daily" | "hourly" => config["groups"]["team"]["antigravity"][key] = 1.into(),
            "paused" => config[key] = true.into(),
            _ => config[key] = 1.into(),
        }
        let config: Config = serde_json::from_value(config).unwrap();
        let mut ledger = Ledger::default();
        let events = run(&config, &mut ledger, at, at.date_naive(), &messages);
        assert_eq!(events[1].decision, Decision::Blocked);
        assert_eq!(events[1].reason.as_deref(), Some(reason));
        assert_eq!(ledger.hourly.len(), usize::from(key != "paused"));
    }
}

#[test]
fn enforces_chain_depth_and_wake_count_across_rounds() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    for (key, reason) in [
        ("chainWakes", "本任务链已到 2 次叫醒"),
        ("chainDepth", "超出任务链深度 2 层"),
    ] {
        let mut doc = serde_json::to_value(Config::default()).unwrap();
        doc[key] = 2.into();
        let config = serde_json::from_value(doc).unwrap();
        let mut ledger = Ledger::default();
        for (index, message) in [
            ("root", "xingyan", "all"),
            ("handoff", "claude-code", "codex"),
            ("return", "codex", "claude-code"),
        ]
        .into_iter()
        .enumerate()
        {
            let mut events = run(&config, &mut ledger, at, at.date_naive(), &[message]);
            let event = events.pop().unwrap();
            assert_eq!(event.chain_id, "root");
            assert_eq!(event.depth, index as u32 + 1);
            assert_eq!(event.reason.as_deref(), (index == 2).then_some(reason));
        }
    }
}

#[test]
fn dedupes_persisted_messages_and_rolls_daily_at_local_midnight() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let mut settings = serde_json::to_value(Config::default()).unwrap();
    settings["agents"]["antigravity"]["daily"] = 1.into();
    settings["agents"]["antigravity"]["hourly"] = 1.into();
    let config = serde_json::from_value(settings).unwrap();
    let mut ledger = Ledger::default();
    let first = [("1", "xingyan", "antigravity")];
    run(&config, &mut ledger, at, at.date_naive(), &first);
    let mut ledger = serde_json::from_value(serde_json::to_value(ledger).unwrap()).unwrap();
    let next_day = at.date_naive().succ_opt().unwrap();
    assert!(run(&config, &mut ledger, at, next_day, &first).is_empty());
    let blocked = run(
        &config,
        &mut ledger,
        at,
        next_day,
        &[("2", "claude-code", "antigravity")],
    );
    assert_eq!(
        blocked[0].reason.as_deref(),
        Some("Gemini 最近一小时已到 1 次")
    );
    let allowed = run(
        &config,
        &mut ledger,
        at + Duration::hours(1),
        next_day,
        &[("3", "xingyan", "antigravity")],
    );
    assert_eq!(allowed[0].decision, Decision::WouldWake);
}

#[test]
fn wakes_only_live_agents_after_admission() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    for live in [false, true] {
        let mut value = serde_json::to_value(Config::default()).unwrap();
        value["agents"]["claude-code"]["live"] = live.into();
        value["agents"]["codex"]["live"] = live.into();
        for paused in [false, true] {
            value["paused"] = paused.into();
            let config = serde_json::from_value(value.clone()).unwrap();
            let mut events = run(
                &config,
                &mut Ledger::default(),
                at,
                at.date_naive(),
                &[("1", "xingyan", "codex"), ("2", "xingyan", "claude-code")],
            );
            let body = "一二三四五六七八九十一二三四五六七八九十额外";
            events[0].prepare_direct_task(&config, body);
            assert_eq!(events[0].should_wake(&config), live && !paused);
            if live && !paused {
                let task = events[0].task.as_ref().unwrap();
                assert_eq!(task.title, "一二三四五六七八九十一二三四五六七八九十");
                assert_eq!(task.steps, ["读消息", "处理", "回复"]);
            } else {
                assert!(events[0].task.is_none());
            }
            assert_eq!(events[1].should_wake(&config), live && !paused);
        }
    }
}

#[test]
fn reply_to_xingyan_stays_in_the_chain_and_is_deduplicated_without_waking() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let mut config = Config::default();
    config.set_claude_live(true);
    let messages = [
        ("trigger", "xingyan", "claude-code"),
        ("reply", "claude-code", "xingyan"),
        ("reply", "claude-code", "xingyan"),
    ];
    let mut ledger = Ledger::default();
    let events = run(&config, &mut ledger, at, at.date_naive(), &messages);
    assert_eq!(events.len(), 2);
    assert_eq!(events[1].chain_id, "trigger");
    assert_eq!(events[1].decision, Decision::NoWake);
    assert!(!events[1].should_wake(&config));
    assert_eq!(ledger.hourly.len(), 1);
    let mut restored = serde_json::from_value(serde_json::to_value(ledger).unwrap()).unwrap();
    assert!(run(&config, &mut restored, at, at.date_naive(), &messages[1..]).is_empty());
}

#[test]
fn registered_handoffs_keep_exact_lineage_and_count_only_agent_wakes() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let members = ["claude-code".into(), "codex".into()];
    for (limit, outcome) in [
        ("chainWakes", "本任务链已到 2 次叫醒"),
        ("chainDepth", "超出任务链深度 2 层"),
        ("none", ""),
    ] {
        let mut settings = serde_json::to_value(Config::default()).unwrap();
        settings["agents"]["claude-code"]["live"] = true.into();
        settings["agents"]["codex"]["live"] = true.into();
        if limit != "none" {
            settings[limit] = 2.into();
        }
        let config: Config = serde_json::from_value(settings).unwrap();
        let mut ledger = Ledger::default();
        let evaluate = |ledger: &mut Ledger, id, from, to| {
            Round::new(&config, ledger, "claude-code", at, at.date_naive())
                .evaluate(candidate(&members, id, from, to))
        };
        let root = evaluate(&mut ledger, "root", "xingyan", "all").unwrap();
        assert!(root.should_wake(&config));
        ledger.register_handoff(
            "team",
            &root,
            "assign",
            Some(Task {
                title: "任务".into(),
                steps: vec!["一步".into(), "二步".into()],
                steps_done: 0,
            }),
        );
        // A newer direct message supersedes the legacy sender-based link.
        evaluate(&mut ledger, "unrelated", "xingyan", "claude-code").unwrap();
        let assignment = evaluate(&mut ledger, "assign", "claude-code", "codex").unwrap();
        assert!(assignment.should_wake(&config));
        assert_eq!((&*assignment.chain_id, assignment.depth), ("root", 2));
        assert_eq!(assignment.parent_id.as_deref(), Some("root"));
        assert!(evaluate(&mut ledger, "assign", "claude-code", "codex").is_none());

        ledger.register_handoff("team", &assignment, "delivery", None);
        let delivery = evaluate(&mut ledger, "delivery", "codex", "claude-code").unwrap();
        assert_eq!((&*delivery.chain_id, delivery.depth), ("root", 3));
        if limit != "none" {
            assert_eq!(delivery.decision, Decision::Blocked);
            assert_eq!(delivery.reason.as_deref(), Some(outcome));
            assert_eq!(ledger.groups["team"].chain_wakes["root"], 2);
            continue;
        }
        assert!(delivery.should_wake(&config));
        ledger.register_handoff("team", &delivery, "summary", None);
        let summary = evaluate(&mut ledger, "summary", "claude-code", "xingyan").unwrap();
        assert_eq!((&*summary.chain_id, summary.depth), ("root", 4));
        assert_eq!(summary.decision, Decision::NoWake);
        assert_eq!(ledger.groups["team"].chain_wakes["root"], 3);
    }
}

#[test]
fn live_capacity_defers_only_occupied_members_or_a_full_round() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let mut settings = serde_json::to_value(Config::default()).unwrap();
    for agent in ["claude-code", "codex", "cursor"] {
        settings["agents"][agent]["live"] = true.into();
    }
    let config = serde_json::from_value(settings).unwrap();
    let members = ["claude-code".into(), "codex".into(), "cursor".into()];
    let mut ledger = Ledger::default();
    let mut round = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive());
    let mut active = BTreeSet::new();

    for (id, to, deferred) in [
        ("broadcast", "all", false),
        ("same-member", "claude-code", true),
        ("distinct-member", "codex", false),
        ("no-slot", "cursor", true),
    ] {
        let result = round.evaluate_with_capacity(
            candidate(&members, id, "xingyan", to),
            Some(|agent: &str| active.contains(agent) || active.len() == 2),
        );
        assert_eq!(result.is_err(), deferred);
        if let Ok(Some(event)) = result {
            assert!(active.insert(event.target.unwrap()));
        }
    }
    assert_eq!(ledger.hourly.len(), 2);

    active.remove("codex");
    let mut round = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive());
    let check = |agent: &str| active.contains(agent) || active.len() == 2;
    assert!(round
        .evaluate_with_capacity(
            candidate(&members, "same-member", "xingyan", "claude-code"),
            Some(check),
        )
        .is_err());
    let queued = || candidate(&members, "no-slot", "xingyan", "cursor");
    assert!(round
        .evaluate_with_capacity(queued(), Some(check))
        .unwrap()
        .is_some());
    assert!(round
        .evaluate_with_capacity(queued(), Some(check))
        .unwrap()
        .is_none());

    active.remove("claude-code");
    assert!(round
        .evaluate_with_capacity(
            candidate(&members, "same-member", "xingyan", "claude-code"),
            Some(|agent: &str| active.contains(agent) || active.len() == 2),
        )
        .unwrap()
        .is_some());
    assert_eq!(ledger.hourly.len(), 4);
}

fn queued_task() -> Task {
    Task {
        title: "检查".into(),
        steps: vec!["读".into(), "验证".into()],
        steps_done: 0,
    }
}

#[test]
fn awaits_only_unread_task_handoffs_in_active_groups() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let config = Config::default();
    let mut ledger = Ledger::default();
    let root = run(
        &config,
        &mut ledger,
        at,
        at.date_naive(),
        &[("root", "xingyan", "all")],
    )
    .pop()
    .unwrap();
    ledger.register_assignment("team", &root, "delivery", None, Some("codex"));
    ledger.register_handoff("team", &root, "legacy", Some(queued_task()));
    assert!(!ledger.awaits("codex", |_| true));

    ledger.register_assignment("team", &root, "assign", Some(queued_task()), Some("codex"));
    assert!(ledger.awaits("codex", |_| true));
    assert!(!ledger.awaits("cursor", |_| true));
    assert!(!ledger.awaits("codex", |_| false));
    assert!(ledger.unread_assignments("team")["assign"] < at);
    run(
        &config,
        &mut ledger,
        at,
        at.date_naive(),
        &[("assign", "claude-code", "codex")],
    );
    assert!(!ledger.awaits("codex", |_| true));

    ledger.register_assignment("team", &root, "assign", Some(queued_task()), Some("codex"));
    assert!(!ledger.awaits("codex", |_| true));
}

#[test]
fn tracks_rolling_hour_daily_limits_and_reserved_wakes() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let mut config = serde_json::to_value(Config::default()).unwrap();
    config["agents"]["codex"]["daily"] = 1.into();
    config["agents"]["cursor"]["hourly"] = 1.into();
    config["globalHourly"] = 3.into();
    let config: Config = serde_json::from_value(config).unwrap();
    let mut ledger = Ledger::default();
    let day = at.date_naive();
    run(
        &config,
        &mut ledger,
        at,
        day,
        &[("1", "xingyan", "codex"), ("2", "xingyan", "cursor")],
    );
    assert_eq!(ledger.recent_wakes("codex", at), 1);
    assert_eq!(ledger.recent_wakes("antigravity", at), 0);
    assert_eq!(ledger.recent_wakes("cursor", at + Duration::hours(1)), 0);
    let next_day = day.succ_opt().unwrap();
    assert!(ledger.at_limit(&config, "team", "codex", at, day, 0));
    assert!(!ledger.at_limit(&config, "team", "codex", at, next_day, 0));
    assert!(ledger.at_limit(&config, "team", "cursor", at, next_day, 0));
    assert!(!ledger.at_limit(
        &config,
        "team",
        "cursor",
        at + Duration::hours(1),
        next_day,
        0
    ));
    assert!(!ledger.at_limit(&config, "team", "antigravity", at, day, 0));
    assert!(ledger.at_limit(&config, "team", "antigravity", at, day, 1));
}

#[test]
fn queue_round_trips_and_defaults_to_empty_for_old_ledgers() {
    let legacy = r#"{"groups":{},"day":null,"daily":{},"hourly":[],"pending":{}}"#;
    let mut ledger: Ledger = serde_json::from_str(legacy).unwrap();
    assert!(ledger.queue.is_empty());
    let at: DateTime<Utc> = AT.parse().unwrap();
    let event = run(
        &Config::default(),
        &mut ledger,
        at,
        at.date_naive(),
        &[("root", "xingyan", "all")],
    )
    .pop()
    .unwrap();
    ledger.queue.insert(
        "team".into(),
        vec![Queued {
            event,
            name: "Team".into(),
            members: vec!["codex".into()],
            task: queued_task(),
            line: Some("检查".into()),
        }],
    );
    let json = serde_json::to_value(ledger).unwrap();
    let restored: Ledger = serde_json::from_value(json.clone()).unwrap();
    assert_eq!(serde_json::to_value(restored).unwrap(), json);
}

#[test]
fn pause_defers_registered_live_work_until_resume() {
    let at: DateTime<Utc> = AT.parse().unwrap();
    let mut config = serde_json::to_value(Config::default()).unwrap();
    config["agents"]["codex"]["live"] = true.into();
    let mut config: Config = serde_json::from_value(config).unwrap();
    let mut ledger = Ledger::default();
    let root = run(
        &config,
        &mut ledger,
        at,
        at.date_naive(),
        &[("root", "xingyan", "all")],
    )
    .pop()
    .unwrap();
    ledger.register_assignment("team", &root, "task", Some(queued_task()), Some("codex"));
    let members = ["claude-code".into(), "codex".into()];
    let input = || candidate(&members, "task", "claude-code", "codex");
    config.paused = true;
    let poll = Some(|_: &str| false);
    assert!(
        Round::new(&config, &mut ledger, "claude-code", at, at.date_naive())
            .evaluate_with_capacity(input(), poll)
            .is_err()
    );
    assert!(ledger.awaits("codex", |_| true));
    config.paused = false;
    let event = Round::new(&config, &mut ledger, "claude-code", at, at.date_naive())
        .evaluate_with_capacity(input(), poll)
        .unwrap()
        .unwrap();
    assert!(event.should_wake(&config));
    assert!(!ledger.awaits("codex", |_| true));
}
