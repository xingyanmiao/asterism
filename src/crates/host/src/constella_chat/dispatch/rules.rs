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
    /// Who the task went to: while it is unread, that member is not idle.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    posted_after: Option<DateTime<Utc>>,
}

/// A task the supervisor left to whoever is free first (`"to": "any"`).
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Queued {
    /// The supervisor's wake that assigned it, for the chain it joins.
    pub(super) event: Event,
    pub(super) name: String,
    pub(super) members: Vec<String>,
    pub(super) task: Task,
    pub(super) line: Option<String>,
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
    /// Per group, tasks waiting for a free member, oldest first.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(super) queue: BTreeMap<String, Vec<Queued>>,
}

impl Ledger {
    #[cfg(target_os = "macos")]
    pub(super) fn record_delivery(&mut self, group: &str, id: &str) {
        self.groups
            .entry(group.into())
            .or_default()
            .seen
            .insert(id.into());
    }

    #[cfg(any(target_os = "macos", test))]
    pub(super) fn register_handoff(
        &mut self,
        group: &str,
        wake: &Event,
        id: &str,
        task: Option<Task>,
    ) {
        self.register_assignment(group, wake, id, task, None);
    }

    #[cfg(any(target_os = "macos", test))]
    pub(super) fn register_assignment(
        &mut self,
        group: &str,
        wake: &Event,
        id: &str,
        task: Option<Task>,
        target: Option<&str>,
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
                    target: target.map(str::to_owned),
                    posted_after: target.map(|_| wake.at),
                },
            );
    }

    /// Outstanding handoff rows may predate the poll cursor after a restart or sleep.
    pub(super) fn unread_assignments(&self, group: &str) -> BTreeMap<String, DateTime<Utc>> {
        self.groups
            .get(group)
            .into_iter()
            .flat_map(|group| {
                group
                    .handoffs
                    .iter()
                    .filter(|(id, handoff)| handoff.target.is_some() && !group.seen.contains(*id))
            })
            .map(|(id, handoff)| {
                let since = handoff
                    .posted_after
                    .map_or(DateTime::<Utc>::MIN_UTC, |sent| {
                        sent - chrono::Duration::seconds(2)
                    });
                (id.clone(), since)
            })
            .collect()
    }

    pub(super) fn forget_assignment(&mut self, group: &str, id: &str) {
        if let Some(group) = self.groups.get_mut(group) {
            group.handoffs.remove(id);
        }
    }

    /// Tasks sent to members but not yet picked up by the poller.
    #[cfg(any(target_os = "macos", test))]
    pub(super) fn awaits(&self, agent: &str, active: impl Fn(&str) -> bool) -> bool {
        self.unread_tasks(active)
            .any(|(_, handoff)| handoff.target.as_deref() == Some(agent))
    }

    #[cfg(any(target_os = "macos", test))]
    pub(super) fn unread_tasks<'a>(
        &'a self,
        active: impl Fn(&str) -> bool + 'a,
    ) -> impl Iterator<Item = (&'a str, &'a Handoff)> + 'a {
        self.groups
            .iter()
            .filter(move |(group, _)| active(group))
            .flat_map(|(group, state)| {
                state
                    .handoffs
                    .iter()
                    .filter(|(id, handoff)| {
                        handoff.task.is_some()
                            && handoff.target.is_some()
                            && !state.seen.contains(*id)
                    })
                    .map(move |(_, handoff)| (group.as_str(), handoff))
            })
    }

    #[cfg(target_os = "macos")]
    pub(super) fn chain_limit(
        &self,
        config: &Config,
        group: &str,
        parent: &Event,
    ) -> Option<String> {
        chain_limit(
            config,
            Some(self.chain_wakes(group, parent)),
            parent.depth.saturating_add(1),
        )
    }

    #[cfg(target_os = "macos")]
    fn chain_wakes(&self, group: &str, parent: &Event) -> u32 {
        self.groups
            .get(group)
            .and_then(|group| group.chain_wakes.get(&parent.chain_id))
            .copied()
            .unwrap_or_default()
    }

    #[cfg(target_os = "macos")]
    pub(super) fn chain_reserved(&self, config: &Config, group: &str, parent: &Event) -> bool {
        let reserved = self
            .unread_tasks(|id| id == group)
            .filter(|(_, handoff)| handoff.parent.id == parent.chain_id)
            .count();
        self.chain_wakes(group, parent) as usize + reserved >= config.chain_wakes as usize
    }

    /// Wakes of `agent` in the last hour (only pruned when a poll round starts).
    #[cfg(any(target_os = "macos", test))]
    pub(super) fn recent_wakes(&self, agent: &str, now: DateTime<Utc>) -> usize {
        self.hourly
            .iter()
            .filter(|wake| wake.agent == agent && wake.at > now - chrono::Duration::hours(1))
            .count()
    }

    /// Waking `agent` now would be refused by a daily or hourly limit.
    #[cfg(any(target_os = "macos", test))]
    pub(super) fn at_limit(
        &self,
        config: &Config,
        group: &str,
        agent: &str,
        now: DateTime<Utc>,
        local_date: NaiveDate,
        reserved: usize,
    ) -> bool {
        let limits = config.limits(group, agent);
        let total = self
            .hourly
            .iter()
            .filter(|wake| wake.at > now - chrono::Duration::hours(1))
            .count();
        let daily = if self.day == Some(local_date) {
            self.daily.get(agent).copied().unwrap_or_default()
        } else {
            0
        };
        daily >= limits.daily
            || self.recent_wakes(agent, now) >= limits.hourly as usize
            || total + reserved >= config.global_hourly as usize
    }
}

fn chain_limit(config: &Config, wakes: Option<u32>, depth: u32) -> Option<String> {
    if wakes.is_some_and(|count| count >= config.chain_wakes) {
        Some(format!("本任务链已到 {} 次叫醒", config.chain_wakes))
    } else if depth > config.chain_depth {
        Some(format!("超出任务链深度 {} 层", config.chain_depth))
    } else {
        None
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

/// What was handed off since `since` and then stopped by a limit, and not
/// woken again since: one line each, for the supervisor, who otherwise waits
/// for work nobody is doing.
pub(super) fn stalled(events: &[Event], since: DateTime<Utc>) -> Vec<String> {
    let mut lines = Vec::new();
    for (at, event) in events.iter().enumerate() {
        if event.at < since || event.decision != Decision::Blocked || event.rule != Rule::Handoff {
            continue;
        }
        let target = event.target.as_deref().unwrap_or_default();
        let reason = event.reason.as_deref().unwrap_or("被拦下");
        let later = &events[at + 1..];
        let woke = |same: &dyn Fn(&Event) -> bool| {
            later.iter().any(|next| {
                matches!(next.decision, Decision::Woke | Decision::WouldWake)
                    && next.target.as_deref() == Some(target)
                    && same(next)
            })
        };
        if let Some(task) = &event.task {
            if !woke(&|next| next.task.as_ref().is_some_and(|t| t.title == task.title)) {
                lines.push(format!(
                    "- 派给 {} 的任务没有执行（{reason}）：{}",
                    agent_name(target),
                    task.title
                ));
            }
        } else if let Some(detail) = &event.detail {
            if !woke(&|next| next.sender == event.sender) {
                let detail: String = detail.chars().take(200).collect();
                lines.push(format!(
                    "- {} 交回的结果没送到你（{reason}）：{detail}",
                    agent_name(&event.sender)
                ));
            }
        }
    }
    lines
}

mod round;
pub(super) use round::Round;

#[cfg(test)]
mod tests;
