use crate::constella_chat::{
    data::{split_summary, Row},
    dispatch,
    mutate::{AVAILABLE_AGENTS, HUMAN},
    remote_groups, remote_target,
};
use chrono::{DateTime, Utc};
use serde_json::Value;
use std::{collections::BTreeSet, sync::Arc};
use tauri::{AppHandle, Manager};

use super::super::{Remote, State};

pub(in crate::constella_remote) struct Outgoing {
    pub recipient: String,
    pub text: String,
    revision: Option<u64>,
}

impl Outgoing {
    pub fn permitted(&self, remote: &Remote, generation: u64) -> bool {
        let state = remote.state.lock().unwrap();
        state.generation == generation
            && state.settings.enabled
            && state.settings.paired_open_id.as_deref() == Some(self.recipient.as_str())
            && self
                .revision
                .is_none_or(|revision| state.recipient_revision == revision)
    }
}

impl State {
    pub(in crate::constella_remote) fn enqueue(&self, text: String, group_message: bool) -> bool {
        if !self.settings.enabled {
            return false;
        }
        let (Some(outbox), Some(recipient)) = (&self.outbox, &self.settings.paired_open_id) else {
            return false;
        };
        outbox
            .try_send(Outgoing {
                recipient: recipient.clone(),
                text: limit(&text),
                revision: group_message.then_some(self.recipient_revision),
            })
            .is_ok()
    }
}

fn limit(text: &str) -> String {
    const TAIL: &str = "\n……完整内容在电脑上看";
    if let Some((offset, _)) = text.char_indices().nth(4000) {
        let tail_start = text[..offset]
            .char_indices()
            .rev()
            .nth(TAIL.chars().count() - 1)
            .unwrap()
            .0;
        format!("{}{TAIL}", &text[..tail_start])
    } else {
        text.to_owned()
    }
}

fn reply_text(row: &Row, is_member: bool) -> Option<String> {
    let body = split_summary(&row.body).0.trim();
    (is_member
        && AVAILABLE_AGENTS.contains(&row.from.as_str())
        && matches!(row.to.as_str(), HUMAN | "all" | "*" | "")
        && !body.is_empty())
    .then(|| format!("{}：{body}", dispatch::agent_name(&row.from)))
}

pub(crate) fn observe_replies(
    app: &AppHandle,
    rows: &[(DateTime<Utc>, &String, Row)],
    is_member: impl Fn(&str, &str) -> bool,
) {
    let Some(remote) = app.try_state::<Arc<Remote>>() else {
        return;
    };
    let (revision, since, target) = {
        let state = remote.state.lock().unwrap();
        if !state.settings.enabled
            || state.settings.paired_open_id.is_none()
            || state.outbox.is_none()
        {
            return;
        }
        (
            state.recipient_revision,
            state.subscribed_at,
            state.settings.target_group_id.clone(),
        )
    };
    let pending = rows
        .iter()
        .filter_map(|(at, group, row)| {
            if *at < since || target.as_ref().is_some_and(|target| target != *group) {
                return None;
            }
            reply_text(row, is_member(group, &row.from)).map(|text| (*at, *group, &row.id, text))
        })
        .collect::<Vec<_>>();
    if pending.is_empty() {
        return;
    }
    let target = match target {
        Some(id) => id,
        None => {
            let Ok(groups) = remote_groups() else { return };
            let Some(group) = remote_target(&groups, None) else {
                return;
            };
            group.id.clone()
        }
    };
    let mut state = remote.state.lock().unwrap();
    if state.recipient_revision != revision {
        return;
    }
    // The dispatch reader deliberately overlaps polls for stores with whole-second timestamps.
    let cutoff = Utc::now() - chrono::Duration::minutes(5);
    state.replies.retain(|_, at| *at >= cutoff);
    for (at, group, id, text) in pending {
        let key = (group.clone(), id.clone());
        if at >= cutoff
            && *group == target
            && !state.replies.contains_key(&key)
            && state.enqueue(text, true)
        {
            state.replies.insert(key, at);
        }
    }
}

pub(crate) fn observe_approvals(app: &AppHandle, approvals: &Value) {
    let Some(remote) = app.try_state::<Arc<Remote>>() else {
        return;
    };
    let Some(approvals) = approvals.as_array() else {
        return;
    };
    let mut state = remote.state.lock().unwrap();
    let current: BTreeSet<_> = approvals
        .iter()
        .filter(|approval| matches!(approval["kind"].as_str(), Some("permission" | "plan")))
        .filter_map(|approval| approval["id"].as_str().map(str::to_owned))
        .collect();
    state.approvals.retain(|id| current.contains(id));
    if current.iter().any(|id| !state.approvals.contains(id))
        && state.enqueue("有操作等你在电脑上批准".into(), false)
    {
        state.approvals = current;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_formal_messages_for_human_or_group_are_forwarded() {
        let row = |from: &str, to: &str| {
            serde_json::from_value::<Row>(serde_json::json!({
                "id": "1", "from": from, "to": to, "body": "完成\n⟦摘要：完成⟧", "at": "now",
            }))
            .unwrap()
        };
        assert_eq!(
            reply_text(&row("codex", "xingyan"), true).as_deref(),
            Some("Codex：完成")
        );
        for target in ["all", "*", ""] {
            assert!(reply_text(&row("claude-code", target), true).is_some());
        }
        assert!(reply_text(&row("codex", "claude-code"), true).is_none());
        assert!(reply_text(&row("xingyan", "all"), true).is_none());
        assert!(reply_text(&row("system", "all"), true).is_none());
        assert!(reply_text(&row("codex", "all"), false).is_none());
        let long = limit(&"界".repeat(4001));
        assert_eq!(long.chars().count(), 4000);
        assert!(long.ends_with("完整内容在电脑上看"));
    }
}
