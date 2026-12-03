use super::*;
use chrono::Duration;

pub(in crate::constella_chat::dispatch) struct Round<'a> {
    config: &'a Config,
    ledger: &'a mut Ledger,
    supervisor: &'a str,
    at: DateTime<Utc>,
    admitted: u32,
}

impl<'a> Round<'a> {
    pub(in crate::constella_chat::dispatch) fn new(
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
        }
    }

    pub(in crate::constella_chat::dispatch) fn evaluate(
        &mut self,
        input: Candidate<'_>,
    ) -> Option<Event> {
        self.evaluate_with_capacity(input, None::<fn(&str) -> bool>)
            .expect("unrestricted capacity")
    }

    pub(in crate::constella_chat::dispatch) fn evaluate_with_capacity(
        &mut self,
        input: Candidate<'_>,
        unavailable: Option<impl FnOnce(&str) -> bool>,
    ) -> Result<Option<Event>, ()> {
        let group = self.ledger.groups.entry(input.group.into()).or_default();
        if group.seen.contains(input.id) {
            return Ok(None);
        }

        let (rule, target) = if input.sender != "xingyan"
            && !input.members.iter().any(|member| member == input.sender)
        {
            (Rule::UnknownSender, None)
        } else {
            route(input.sender, input.recipient, self.supervisor)
        };
        let handoff = group.handoffs.get(input.id);
        let parent = handoff.map(|handoff| &handoff.parent).or_else(|| {
            (input.sender != "xingyan")
                .then(|| group.incoming.get(input.sender))
                .flatten()
        });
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

        let live_target = target.filter(|agent| {
            self.config.can_wake(agent)
                && supports_live(
                    agent,
                    rule,
                    rule == Rule::Direct || handoff.is_some_and(|handoff| handoff.task.is_some()),
                    handoff.is_some(),
                )
        });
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
            // 星衍's own messages are always answered: the counts below only
            // keep agents from waking one another without end (owner,
            // 2026-12-03). They still count toward the agents' tallies.
            let from_owner = input.sender == "xingyan";
            // A member handing its result back to the supervisor is let
            // through too, so a finished task is always summarized; the
            // chain limits still stop a loop.
            let to_supervisor = rule == Rule::Handoff
                && agent == self.supervisor
                && input.sender != self.supervisor;
            let counted = !from_owner && !to_supervisor;
            if handoff.is_some() && !self.config.can_wake(agent) {
                Some(format!("{name} 的真实叫醒已关闭"))
            } else if self.config.paused {
                Some("已全部暂停".into())
            } else if counted && daily >= limits.daily {
                Some(format!("{name} 今日已到 {} 次", limits.daily))
            } else if counted && hourly >= limits.hourly as usize {
                Some(format!("{name} 最近一小时已到 {} 次", limits.hourly))
            } else if counted && self.ledger.hourly.len() >= self.config.global_hourly as usize {
                Some(format!(
                    "全局最近一小时已到 {} 次",
                    self.config.global_hourly
                ))
            } else if (unavailable.is_none() || live_target.is_none())
                && self.admitted >= self.config.concurrent.clamp(1, 4)
            {
                Some(format!(
                    "本轮演练并发已到 {} 个",
                    self.config.concurrent.clamp(1, 4)
                ))
            } else if !from_owner && chain_wakes >= self.config.chain_wakes {
                Some(format!("本任务链已到 {} 次叫醒", self.config.chain_wakes))
            } else if link.depth > self.config.chain_depth {
                Some(format!("超出任务链深度 {} 层", self.config.chain_depth))
            } else {
                None
            }
        });

        if reason.is_none() && unavailable.is_some_and(|check| live_target.is_some_and(check)) {
            return Err(());
        }

        group.seen.insert(input.id.into());
        let handoff = group.handoffs.remove(input.id);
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
        Ok(Some(Event {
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
            trigger_message_id: None,
            trigger_title: None,
            outcome: None,
            tokens: None,
            cost_usd: None,
            reply_id: None,
            parent_id: handoff.as_ref().map(|handoff| handoff.parent_id.clone()),
            task: handoff.and_then(|handoff| handoff.task),
            detail: None,
            command_event_count: None,
            line: None,
            memory_notice: None,
        }))
    }
}
