use super::{config::Config, mutate::AVAILABLE_AGENTS};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

pub(super) fn agent_name(id: &str) -> &str {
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
    rule: Rule,
    pub(super) decision: Decision,
    reason: Option<String>,
    chain_id: String,
    depth: u32,
    pub(super) summary: String,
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
}

impl Event {
    #[cfg(any(target_os = "macos", test))]
    pub(super) fn should_wake(&self, config: &Config) -> bool {
        self.decision == Decision::WouldWake
            && self
                .target
                .as_deref()
                .is_some_and(|agent| config.can_wake(agent))
    }

    pub(super) fn is_trigger(&self) -> bool {
        self.chain_id == self.message_id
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

#[derive(Default, Serialize, Deserialize)]
struct GroupState {
    seen: BTreeSet<String>,
    incoming: BTreeMap<String, Link>,
    chain_wakes: BTreeMap<String, u32>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Ledger {
    groups: BTreeMap<String, GroupState>,
    day: Option<NaiveDate>,
    daily: BTreeMap<String, u32>,
    hourly: VecDeque<Wake>,
    pub(super) pending: BTreeMap<String, Vec<Event>>,
}

#[cfg(target_os = "macos")]
impl Ledger {
    pub(super) fn record_claude_reply(&mut self, group: &str, wake: &Event, id: &str) {
        let seen = &mut self.groups.entry(group.into()).or_default().seen;
        if !seen.insert(id.into()) {
            return;
        }
        self.pending.entry(group.into()).or_default().push(Event {
            at: Utc::now(),
            message_id: id.into(),
            sender: "claude-code".into(),
            target: None,
            rule: Rule::ToXingyan,
            decision: Decision::NoWake,
            reason: None,
            chain_id: wake.chain_id.clone(),
            depth: wake.depth.saturating_add(1),
            summary: "Claude 发给星衍 → 无需叫醒成员".into(),
            trigger_title: None,
            outcome: None,
            tokens: None,
            cost_usd: None,
            reply_id: None,
        });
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

pub(super) struct Round<'a> {
    config: &'a Config,
    ledger: &'a mut Ledger,
    supervisor: &'a str,
    at: DateTime<Utc>,
    admitted: u32,
    pub(super) claude_busy: bool,
}

impl<'a> Round<'a> {
    pub(super) fn new(
        config: &'a Config,
        ledger: &'a mut Ledger,
        supervisor: &'a str,
        at: DateTime<Utc>,
        local_date: NaiveDate,
    ) -> Self {
        if ledger.day != Some(local_date) {
            ledger.day = Some(local_date);
            ledger.daily.clear();
        }
        ledger
            .hourly
            .retain(|entry| entry.at > at - Duration::hours(1));
        Self {
            config,
            ledger,
            supervisor,
            at,
            admitted: 0,
            claude_busy: false,
        }
    }

    pub(super) fn evaluate(&mut self, input: Candidate<'_>) -> Option<Event> {
        let group = self.ledger.groups.entry(input.group.into()).or_default();
        if !group.seen.insert(input.id.into()) {
            return None;
        }

        let (rule, target) = if input.sender != "xingyan"
            && !input.members.iter().any(|member| member == input.sender)
        {
            (Rule::UnknownSender, None)
        } else {
            route(input.sender, input.recipient, self.supervisor)
        };
        let parent = (input.sender != "xingyan")
            .then(|| group.incoming.get(input.sender))
            .flatten();
        let link = match parent {
            Some(link) => Link {
                id: link.id.clone(),
                depth: link.depth.saturating_add(1),
            },
            None => Link {
                id: input.id.into(),
                depth: 1,
            },
        };

        let reason = target.and_then(|agent| {
            let name = agent_name(agent);
            if !AVAILABLE_AGENTS.contains(&agent)
                || !input.members.iter().any(|member| member == agent)
            {
                return Some(format!("{name} 不在本群的可派活成员中"));
            }
            let limits = self.config.limits(input.group, agent);
            let daily = self.ledger.daily.get(agent).copied().unwrap_or_default();
            let hourly = self
                .ledger
                .hourly
                .iter()
                .filter(|wake| wake.agent == agent)
                .count();
            let chain_wakes = group.chain_wakes.get(&link.id).copied().unwrap_or_default();
            if self.config.paused {
                Some("已全部暂停".into())
            } else if daily >= limits.daily {
                Some(format!("{name} 今日已到 {} 次", limits.daily))
            } else if hourly >= limits.hourly as usize {
                Some(format!("{name} 最近一小时已到 {} 次", limits.hourly))
            } else if self.ledger.hourly.len() >= self.config.global_hourly as usize {
                Some(format!(
                    "全局最近一小时已到 {} 次",
                    self.config.global_hourly
                ))
            } else if self.admitted >= self.config.concurrent {
                Some(format!("本轮演练并发已到 {} 个", self.config.concurrent))
            } else if self.config.can_wake(agent) && self.claude_busy {
                Some("Claude 正在回复另一条消息".into())
            } else if chain_wakes >= self.config.chain_wakes {
                Some(format!("本任务链已到 {} 次叫醒", self.config.chain_wakes))
            } else if link.depth > self.config.chain_depth {
                Some(format!("超出任务链深度 {} 层", self.config.chain_depth))
            } else {
                None
            }
        });

        let (decision, summary) = match (target, &reason) {
            (_, Some(reason)) => (Decision::Blocked, format!("被拦下：{reason}")),
            (Some(agent), None) => {
                self.admitted += 1;
                *self.ledger.daily.entry(agent.into()).or_default() += 1;
                self.ledger.hourly.push_back(Wake {
                    at: self.at,
                    agent: agent.into(),
                });
                *group.chain_wakes.entry(link.id.clone()).or_default() += 1;
                group.incoming.insert(agent.into(), link.clone());
                let address = if rule == Rule::DefaultSupervisor {
                    "全体"
                } else {
                    agent_name(agent)
                };
                let note = if rule == Rule::DefaultSupervisor {
                    "（默认主管）"
                } else {
                    ""
                };
                (
                    Decision::WouldWake,
                    format!(
                        "{} @{address} → 本来会叫醒 {}{note}",
                        agent_name(input.sender),
                        agent_name(agent)
                    ),
                )
            }
            (None, None) => (
                Decision::NoWake,
                match rule {
                    Rule::ToXingyan => {
                        format!("{} 发给星衍 → 无需叫醒成员", agent_name(input.sender))
                    }
                    Rule::AgentBroadcast => {
                        format!("{} 发给全体 → 无需叫醒成员", agent_name(input.sender))
                    }
                    _ => format!(
                        "{} 不是本群派活成员 → 无需叫醒成员",
                        agent_name(input.sender)
                    ),
                },
            ),
        };
        Some(Event {
            at: self.at,
            message_id: input.id.into(),
            sender: input.sender.into(),
            target: target.map(str::to_owned),
            rule,
            decision,
            reason,
            chain_id: link.id,
            depth: link.depth,
            summary,
            trigger_title: None,
            outcome: None,
            tokens: None,
            cost_usd: None,
            reply_id: None,
        })
    }
}

#[cfg(test)]
mod tests;
