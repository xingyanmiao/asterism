use super::{Registry, ResultView, Storage, AVAILABLE_AGENTS, FAILED, HUMAN};
use crate::constella_chat::{
    data::Row,
    gate, get,
    state::{self, Batch, Delivery},
    writer::{Outcome, SANDBOX_ERROR},
};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

#[derive(serde::Deserialize)]
struct StoreInfo {
    driver: String,
    partition: String,
}

fn valid_seat(
    member: &str,
    kind: &str,
    registry: &Registry,
    projects: &crate::constella_chat::projects::Projects,
    project: &std::path::Path,
    id: &str,
) -> bool {
    registry.agents.get(member).is_some_and(|entry| {
        entry
            .legacy_type
            .as_deref()
            .is_none_or(|legacy| legacy == kind)
            && matches!(entry.registrations.as_slice(), [seat]
                if seat.kind == kind && projects.registration_matches(&seat.project, project, id))
    })
}

impl Storage {
    fn check_store(&self, name: &str) -> Result<(), String> {
        self.agmsg.check_local_store(name)?;
        let store = get(&self.home, &[name, "store"])?;
        let store: StoreInfo = serde_json::from_str(&store).map_err(|_| FAILED)?;
        if store.driver != "sqlite" || !matches!(store.partition.as_str(), "shared" | "per-team") {
            return Err("当前 agmsg 存储方式不支持星汇发送。".into());
        }
        Ok(())
    }

    fn check_recipient(
        &self,
        name: &str,
        id: &str,
        sender: &str,
        sender_kind: &str,
        target: &str,
        target_kind: &str,
    ) -> Result<(), &'static str> {
        let projects = self.projects(id).map_err(|_| gate::UNKNOWN)?;
        let project = self.managed_project(id).map_err(|_| gate::UNKNOWN)?;
        let current = self.registry(name).map_err(|_| gate::UNKNOWN)?;
        if !valid_seat(sender, sender_kind, &current, &projects, &project, id)
            || !valid_seat(target, target_kind, &current, &projects, &project, id)
        {
            return Err(gate::UNKNOWN);
        }
        let key = match current.team_id.as_deref() {
            Some(team_id) => {
                let member_id = current.agents[target]
                    .member_id
                    .as_deref()
                    .ok_or(gate::UNKNOWN)?;
                if uuid::Uuid::parse_str(team_id).is_err()
                    || uuid::Uuid::parse_str(member_id).is_err()
                {
                    return Err(gate::UNKNOWN);
                }
                Some((team_id, member_id))
            }
            None => None,
        };
        gate::check(
            &self.agmsg.run,
            name,
            target,
            key,
            &projects.gate_paths().map_err(|_| gate::UNKNOWN)?,
            gate::process_cwds,
        )
    }

    pub(super) fn send(
        &mut self,
        id: String,
        token: uuid::Uuid,
        body: String,
        recipient: Option<String>,
        retry: bool,
    ) -> Result<ResultView, String> {
        let name = self.active_name(&id)?;
        if body.trim().is_empty() || body.len() > 64 * 1024 || body.contains('\0') {
            return Err("请输入非空消息，正文最多 64 KB。".into());
        }
        if self
            .directory
            .join("disable-chat-send")
            .try_exists()
            .map_err(|_| state::STATE_ERROR)?
        {
            return Err("星汇发送已停用。".into());
        }
        self.check_store(&name)?;
        let token = token.to_string();
        let body_hash = format!("{:x}", Sha256::digest(body.as_bytes()));
        let registry = self.registry(&name)?;
        let project = self.managed_project(&id)?;
        let projects = self.projects(&id)?;
        if !valid_seat(HUMAN, "agmsg-app", &registry, &projects, &project, &id) {
            return Err("无法确认本群的星衍身份。".into());
        }
        let available = self.state.groups[&id]
            .group
            .members
            .iter()
            .filter(|member| {
                AVAILABLE_AGENTS.contains(&member.as_str()) && registry.agents.contains_key(*member)
            })
            .cloned()
            .collect::<BTreeSet<_>>();
        if let Some(existing) = self.state.batches.get(&token) {
            if existing.group != id
                || existing.body_hash != body_hash
                || existing.recipient != recipient
            {
                return Err("这批消息与原草稿不一致。".into());
            }
            if existing.targets(retry).is_empty() {
                return Ok(view(id, existing));
            }
        } else {
            let targets = if let Some(recipient) = &recipient {
                if !available.contains(recipient) {
                    return Err("所选收件人已不在本群。".into());
                }
                BTreeSet::from([recipient.clone()])
            } else {
                available.clone()
            };
            if targets.is_empty() {
                return Err("本群没有可收件的 Agent。".into());
            }
            self.state.batches.insert(
                token.clone(),
                Batch {
                    group: id.clone(),
                    body_hash,
                    recipient,
                    recipients: targets
                        .into_iter()
                        .map(|target| (target, Delivery::Pending("尚未发送。".into())))
                        .collect(),
                },
            );
            self.save()?;
        }
        let now = chrono::Utc::now().timestamp_millis();
        if now.saturating_sub(self.state.last_send) < 1000 {
            return Err("发送过快，请稍后点重试。".into());
        }
        self.state.last_send = now;
        self.save()?;
        for target in self.state.batches[&token].targets(true) {
            let before = self.rows(&name, &target);
            self.record(&token, &target, Delivery::Uncertain)?;
            let failure = if !available.contains(&target) {
                Some("该成员已不在本群。")
            } else {
                let check = (|| {
                    self.agmsg
                        .check_local_store(&name)
                        .map_err(|_| gate::UNKNOWN)?;
                    self.agmsg
                        .check_builtin_hook(&target, "_message.sh")
                        .map_err(|_| gate::UNKNOWN)?;
                    self.check_recipient(&name, &id, HUMAN, "agmsg-app", &target, &target)
                })();
                check.err()
            };
            let delivery = if let Some(reason) = failure {
                Delivery::Pending(reason.into())
            } else {
                match self.agmsg.run(
                    "send.sh",
                    &[&name, HUMAN, &target, "--body", "-"],
                    Some(&body),
                ) {
                    Outcome::Success => {
                        Delivery::Sent(self.new_row(&name, HUMAN, &target, &body, before))
                    }
                    Outcome::Failed => Delivery::Pending(FAILED.into()),
                    Outcome::SandboxUnavailable => Delivery::Pending(SANDBOX_ERROR.into()),
                    Outcome::Uncertain => {
                        match self.new_row(&name, HUMAN, &target, &body, before) {
                            Some(row) => Delivery::Sent(Some(row)),
                            None => Delivery::Uncertain,
                        }
                    }
                }
            };
            self.record(&token, &target, delivery)?;
        }
        Ok(view(id, &self.state.batches[&token]))
    }

    fn record(&mut self, token: &str, target: &str, delivery: Delivery) -> Result<(), String> {
        self.state
            .batches
            .get_mut(token)
            .unwrap()
            .recipients
            .insert(target.into(), delivery);
        self.save()
    }

    fn rows(&self, team: &str, target: &str) -> Option<Vec<Row>> {
        let output = get(
            &self.home,
            &[team, "messages", "--agent", target, "--limit", "200"],
        )
        .ok()?;
        output
            .lines()
            .map(serde_json::from_str)
            .collect::<Result<_, _>>()
            .ok()
    }

    fn new_row(
        &self,
        team: &str,
        sender: &str,
        target: &str,
        body: &str,
        before: Option<Vec<Row>>,
    ) -> Option<String> {
        let before: BTreeSet<_> = before?.into_iter().map(|row| row.id).collect();
        let mut found = self.rows(team, target)?.into_iter().filter(|row| {
            row.from == sender
                && row.to == target
                && row.body == body.trim_end_matches('\n')
                && !before.contains(&row.id)
        });
        let first = found.next()?;
        found.next().is_none().then_some(first.id)
    }
}

#[cfg(target_os = "macos")]
pub(in crate::constella_chat) fn send_claude_reply(
    home: &std::path::Path,
    directory: &std::path::Path,
    id: &str,
    expected_name: &str,
    body: &str,
    allowed: impl FnOnce() -> bool,
) -> Result<Option<String>, String> {
    const CLAUDE: &str = "claude-code";
    let _access = super::ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
    let store = Storage {
        home: home.into(),
        directory: directory.into(),
        agmsg: super::Agmsg::open(home)?,
        state: state::read(&directory.join("chat.json"))?,
    };
    let name = store.active_name(id)?;
    if name != expected_name
        || !store.state.groups[id]
            .group
            .members
            .iter()
            .any(|member| member == CLAUDE)
    {
        return Err("群名称或成员已变更，请重新发送消息。".into());
    }
    if directory
        .join("disable-chat-send")
        .try_exists()
        .map_err(|_| state::STATE_ERROR)?
    {
        return Err("星汇发送已停用。".into());
    }
    store.check_store(&name)?;
    let before = store.rows(&name, HUMAN);
    store.agmsg.check_builtin_hook("agmsg-app", "_message.sh")?;
    store.check_recipient(&name, id, CLAUDE, CLAUDE, HUMAN, "agmsg-app")?;
    if !allowed() {
        return Err("已全部暂停，Claude 的本次回复已取消。".into());
    }
    let receipt = store.agmsg.run(
        "send.sh",
        &[&name, CLAUDE, HUMAN, "--body", "-"],
        Some(body),
    );
    let row = || store.new_row(&name, CLAUDE, HUMAN, body, before);
    match receipt {
        Outcome::Success => Ok(row()),
        Outcome::Failed => Err(FAILED.into()),
        Outcome::SandboxUnavailable => Err(SANDBOX_ERROR.into()),
        Outcome::Uncertain => row().map(Some).ok_or_else(|| super::UNCERTAIN.into()),
    }
}

fn view(id: String, batch: &Batch) -> ResultView {
    let mut result = ResultView {
        id,
        ..Default::default()
    };
    for (target, delivery) in &batch.recipients {
        match delivery {
            Delivery::Sent(_) => result.sent.push(target.clone()),
            Delivery::Pending(reason) => {
                result.unsent.insert(target.clone(), reason.clone());
            }
            Delivery::Uncertain => {
                result.uncertain.push(target.clone());
            }
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn retry_targets_pending_only() {
        let mut batch = Batch {
            group: "g".into(),
            body_hash: "hash".into(),
            recipient: None,
            recipients: BTreeMap::from([
                ("codex".into(), Delivery::Pending("blocked".into())),
                ("claude-code".into(), Delivery::Sent(Some("1".into()))),
                ("cursor".into(), Delivery::Uncertain),
            ]),
        };
        assert!(
            batch.targets(false).is_empty(),
            "a duplicate click never retries"
        );
        assert_eq!(batch.targets(true), ["codex"]);
        batch
            .recipients
            .insert("codex".into(), Delivery::Sent(Some("2".into())));
        assert!(batch.targets(true).is_empty());
    }
}
