use super::{config::Config, mutate::AVAILABLE_AGENTS};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

pub(crate) fn agent_name(id: &str) -> &str {
    match id {
        "xingyan" => "星衍",
        "claude-code" => "Claude",
        "codex" => "Codex",
        "cursor" => "Cursor",
        "opencode" => "OpenCode",
        "antigravity" => "Gemini",
        other => other,
    }
}

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Rule {
    DefaultSupervisor,
    Direct,
    Handoff,
    ToXingyan,
    AgentBroadcast,
    UnknownSender,
}

pub(super) fn route<'a>(
    sender: &str,
    recipient: &'a str,
    supervisor: &'a str,
) -> (Rule, Option<&'a str>) {
    let broadcast = matches!(recipient, "" | "all" | "*");
    match (sender, recipient) {
        (_, "xingyan") => (Rule::ToXingyan, None),
        ("xingyan", _) if broadcast => (Rule::DefaultSupervisor, Some(supervisor)),
        ("xingyan", _) => (Rule::Direct, Some(recipient)),
        (sender, _) if !AVAILABLE_AGENTS.contains(&sender) => (Rule::UnknownSender, None),
        (_, _) if broadcast => (Rule::AgentBroadcast, None),
        _ => (Rule::Handoff, Some(recipient)),
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Event {
    pub(super) at: DateTime<Utc>,
    pub(super) message_id: String,
    sender: String,
    pub(super) target: Option<String>,
    pub(super) rule: Rule,
    pub(super) decision: Decision,
    reason: Option<String>,
    chain_id: String,
    depth: u32,
    pub(super) summary: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) trigger_message_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) trigger_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) outcome: Option<LiveOutcome>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) cost_usd: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) reply_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) parent_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) task: Option<Task>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) command_event_count: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) line: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) memory_notice: Option<String>,
}

impl Event {
    #[cfg(any(target_os = "macos", test))]
    pub(super) fn should_wake(&self, config: &Config) -> bool {
        self.decision == Decision::WouldWake
            && self.target.as_deref().is_some_and(|agent| {
                config.can_wake(agent)
                    && supports_live(
                        agent,
                        self.rule,
                        self.task.is_some(),
                        self.parent_id.is_some(),
                    )
            })
    }

    pub(super) fn prepare_direct_task(&mut self, config: &Config, body: &str) {
        if self.rule == Rule::Direct
            && self.decision == Decision::WouldWake
            && self
                .target
                .as_deref()
                .is_some_and(|agent| agent != "claude-code" && config.can_wake(agent))
        {
            self.task = Some(Task {
                title: body.trim().chars().take(20).collect(),
                steps: ["读消息", "处理", "回复"].map(str::to_owned).into(),
                steps_done: 0,
            });
        }
    }

    pub(super) fn is_trigger(&self) -> bool {
        self.chain_id == self.message_id
    }
}

fn supports_live(agent: &str, rule: Rule, has_task: bool, registered: bool) -> bool {
    match agent {
        "codex" | "cursor" | "antigravity" | "opencode" => has_task,
        "claude-code" => rule != Rule::Handoff || registered,
        _ => false,
    }
}

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum LiveOutcome {
    Running,
    Done,
    Error,
}

#[derive(Clone, Copy, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Decision {
    WouldWake,
    Woke,
    Blocked,
    NoWake,
}

#[derive(Clone, Serialize, Deserialize)]
struct Link {
    id: String,
    depth: u32,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Task {
    pub(super) title: String,
    pub(super) steps: Vec<String>,
    pub(super) steps_done: u8,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Handoff {
    parent: Link,
    parent_id: String,
    task: Option<Task>,
}

#[derive(Default, Serialize, Deserialize)]
struct GroupState {
    seen: BTreeSet<String>,
    incoming: BTreeMap<String, Link>,
    chain_wakes: BTreeMap<String, u32>,
    #[serde(default)]
    handoffs: BTreeMap<String, Handoff>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Ledger {
    groups: BTreeMap<String, GroupState>,
    day: Option<NaiveDate>,
    daily: BTreeMap<String, u32>,
    hourly: VecDeque<Wake>,
    pub(super) pending: BTreeMap<String, Vec<Event>>,
}

#[cfg(any(target_os = "macos", test))]
impl Ledger {
    #[cfg(target_os = "macos")]
    pub(super) fn record_delivery(&mut self, group: &str, id: &str) {
        self.groups
            .entry(group.into())
            .or_default()
            .seen
            .insert(id.into());
    }

    pub(super) fn register_handoff(
        &mut self,
        group: &str,
        wake: &Event,
        id: &str,
        task: Option<Task>,
    ) {
        self.groups
            .entry(group.into())
            .or_default()
            .handoffs
            .insert(
                id.into(),
                Handoff {
                    parent: Link {
                        id: wake.chain_id.clone(),
                        depth: wake.depth,
                    },
                    parent_id: wake.message_id.clone(),
                    task,
                },
            );
    }
}

#[cfg(target_os = "macos")]
impl Event {
    pub(super) fn blocked_assignment(&self, to: &str, reason: String) -> Self {
        Self {
            at: Utc::now(),
            message_id: format!("blocked-{}", uuid::Uuid::new_v4()),
            sender: "claude-code".into(),
            target: Some(to.into()),
            rule: Rule::Handoff,
            decision: Decision::Blocked,
            reason: Some(reason.clone()),
            chain_id: self.chain_id.clone(),
            depth: self.depth.saturating_add(1),
            summary: format!("派给 {} 的任务被拦下：{reason}", agent_name(to)),
            trigger_message_id: None,
            trigger_title: None,
            outcome: None,
            tokens: None,
            cost_usd: None,
            reply_id: None,
            parent_id: Some(self.message_id.clone()),
            task: None,
            detail: None,
            command_event_count: None,
            line: None,
            memory_notice: None,
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Wake {
    at: DateTime<Utc>,
    agent: String,
}

pub(super) struct Candidate<'a> {
    pub(super) group: &'a str,
    pub(super) members: &'a [String],
    pub(super) id: &'a str,
    pub(super) sender: &'a str,
    pub(super) recipient: &'a str,
}

mod round;
pub(super) use round::Round;

#[cfg(test)]
mod tests;
