mod outgoing;
pub(super) use outgoing::Outgoing;
pub(crate) use outgoing::{observe_approvals, observe_replies};

use super::{Pairing, Remote, Settings};
use crate::constella_chat::{dispatch, mutate, remote_groups, remote_target};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashSet, VecDeque},
    sync::{mpsc::Receiver, Arc},
};

#[derive(Deserialize)]
struct Envelope {
    header: Header,
    event: Event,
}

#[derive(Deserialize)]
struct Header {
    event_type: String,
}

#[derive(Deserialize)]
struct Event {
    sender: Sender,
    message: Message,
}

#[derive(Deserialize)]
struct Sender {
    sender_id: SenderId,
    sender_type: String,
    name: Option<String>,
}

#[derive(Deserialize)]
struct SenderId {
    open_id: Option<String>,
}

#[derive(Deserialize)]
struct Message {
    message_id: String,
    chat_type: String,
    message_type: String,
    content: String,
}

#[derive(Deserialize)]
struct Text {
    text: String,
}

pub(super) struct Incoming {
    message_id: String,
    sender: String,
    name: Option<String>,
    text: Option<String>,
}

impl Incoming {
    pub fn parse(payload: &[u8]) -> Option<Self> {
        let envelope: Envelope = serde_json::from_slice(payload).ok()?;
        let Event { sender, message } = envelope.event;
        if envelope.header.event_type != "im.message.receive_v1"
            || message.chat_type != "p2p"
            || sender.sender_type != "user"
            || message.message_id.is_empty()
        {
            return None;
        }
        let open_id = sender.sender_id.open_id.filter(|id| !id.is_empty())?;
        let text = if message.message_type == "text" {
            Some(serde_json::from_str::<Text>(&message.content).ok()?.text)
        } else {
            None
        };
        Some(Self {
            message_id: message.message_id,
            sender: open_id,
            name: sender.name,
            text,
        })
    }

    fn access(&self, settings: &Settings, pairing: Option<&Pairing>) -> Access {
        match settings.paired_open_id.as_deref() {
            Some(id) if id == self.sender => Access::Paired,
            None if pairing.is_some_and(|pairing| {
                pairing.valid() && self.text.as_deref() == Some(pairing.code.as_str())
            }) =>
            {
                Access::Pair
            }
            _ => Access::Ignore,
        }
    }

    fn batch(&self, app_id: &str) -> uuid::Uuid {
        let mut hash = Sha256::new();
        hash.update(b"constella-feishu-message\0");
        hash.update(app_id.as_bytes());
        hash.update([0]);
        hash.update(self.message_id.as_bytes());
        let hash = hash.finalize();
        uuid::Uuid::from_bytes(hash[..16].try_into().unwrap())
    }
}

#[derive(Debug, PartialEq)]
enum Access {
    Ignore,
    Pair,
    Paired,
}

#[derive(Debug, PartialEq)]
enum Command<'a> {
    Groups,
    Switch(&'a str),
    Status,
    Send,
}

fn command(text: &str) -> Command<'_> {
    let trimmed = text.trim();
    if trimmed == "/状态" {
        return Command::Status;
    }
    if let Some(suffix) = trimmed.strip_prefix("/群") {
        if suffix.is_empty() {
            return Command::Groups;
        }
        if suffix.starts_with(char::is_whitespace) {
            return Command::Switch(suffix.trim());
        }
    }
    Command::Send
}

pub(super) fn receive(remote: Arc<Remote>, generation: u64, events: Receiver<Incoming>) {
    let mut seen = HashSet::new();
    let mut recent = VecDeque::new();
    for event in events {
        if !remote.current(generation) {
            break;
        }
        if !seen.insert(event.message_id.clone()) {
            continue;
        }
        recent.push_back(event.message_id.clone());
        if recent.len() > 2048 {
            seen.remove(&recent.pop_front().unwrap());
        }
        handle(&remote, generation, event);
    }
}

fn handle(remote: &Remote, generation: u64, event: Incoming) {
    let state = remote.state.lock().unwrap();
    if state.generation != generation || !state.settings.enabled {
        return;
    }
    match event.access(&state.settings, state.pairing.as_ref()) {
        Access::Ignore => return,
        Access::Pair => {
            drop(state);
            pair(remote, generation, event);
            return;
        }
        Access::Paired => {}
    }

    let revision = state.recipient_revision;
    let target = state.settings.target_group_id.clone();
    let batch = event.batch(state.app_id.as_deref().unwrap_or(""));
    drop(state);
    let result = match &event.text {
        Some(text) => process(
            remote,
            (generation, revision),
            target.as_deref(),
            batch,
            text,
        ),
        None => Ok(Some("暂时只支持文字".into())),
    };
    if let Some(text) = result.unwrap_or_else(Some) {
        let state = remote.state.lock().unwrap();
        if state.generation == generation
            && state.settings.paired_open_id.as_deref() == Some(event.sender.as_str())
        {
            state.enqueue(text, false);
        }
    }
}

fn pair(remote: &Remote, generation: u64, event: Incoming) {
    let _changes = remote.changes.lock().unwrap();
    let mut state = remote.state.lock().unwrap();
    if state.generation != generation
        || !state.settings.enabled
        || event.access(&state.settings, state.pairing.as_ref()) != Access::Pair
    {
        return;
    }
    let mut settings = state.settings.clone();
    settings.paired_open_id = Some(event.sender);
    settings.paired_name = event.name.filter(|name| !name.trim().is_empty());
    if remote.persist(&mut state, settings).is_ok() {
        state.pairing = None;
        if state.error == Some(super::STORAGE_ERROR) {
            state.error = None;
        }
        state.reset_recipient();
        state.enqueue("已配对，之后只接收你的消息".into(), false);
    } else {
        state.error = Some(super::STORAGE_ERROR);
    }
    remote.publish(&state);
}

fn process(
    remote: &Remote,
    (generation, revision): (u64, u64),
    target: Option<&str>,
    batch: uuid::Uuid,
    text: &str,
) -> Result<Option<String>, String> {
    let groups = remote_groups()?;
    let command = command(text);
    if command == Command::Groups {
        let names = groups
            .iter()
            .map(|group| group.name.as_str())
            .collect::<Vec<_>>();
        return Ok(Some(if names.is_empty() {
            "暂无星汇群聊。".into()
        } else {
            names.join("\n")
        }));
    }
    if let Command::Switch(name) = command {
        let mut matching = groups.iter().filter(|group| group.name == name);
        let group = matching.next().ok_or("没有找到这个星汇群。")?;
        if matching.next().is_some() {
            return Err("有多个同名群，请在电脑上选择。".into());
        }
        let mut state = remote.state.lock().unwrap();
        if state.generation != generation || state.recipient_revision != revision {
            return Ok(None);
        }
        if state.settings.target_group_id.as_ref() != Some(&group.id) {
            let mut settings = state.settings.clone();
            settings.target_group_id = Some(group.id.clone());
            remote.persist(&mut state, settings)?;
            state.reset_recipient();
            remote.publish(&state);
        }
        return Ok(Some(format!("已切换到「{}」。", group.name)));
    }
    let group =
        remote_target(&groups, target).ok_or("当前没有可发送的目标群，请用 /群 查看群聊。")?;
    if command == Command::Status {
        let working = dispatch::working(&group.id);
        let status = if working.is_empty() {
            "当前没有 Agent 在干活。".into()
        } else {
            format!("{} 正在干活。", working.join("、"))
        };
        return Ok(Some(format!("当前目标群「{}」。{status}", group.name)));
    }
    let _changes = remote.changes.lock().unwrap();
    {
        let state = remote.state.lock().unwrap();
        if state.generation != generation || state.recipient_revision != revision {
            return Ok(None);
        }
    }
    mutate::send_from_phone(group.id.clone(), batch, text.to_owned())
}

#[cfg(test)]
mod tests;
