use serde::Serialize;
use std::process::{Command, Stdio};
use tauri::{Manager, WebviewWindow};

use crate::{AppState, constella_main};

mod data;
use data::{FlowNode, Member, Message, Seat, Team, parse_jsonl};

const READ_ERROR: &str = "暂时无法读取群聊。请确认 agmsg 已安装且本地记录可读取，星汇会自动重试。";

fn get(home: &std::path::Path, args: &[&str]) -> Result<String, String> {
    // The installed API can attempt storage initialization on older stores.
    // The child may read the official API, but it cannot modify the store or
    // connect to a remote service. Fail closed if the profile cannot load.
    // /bin/bash 3.2 writes here-documents under /tmp, so that one folder stays
    // writable; the agmsg store under ~/.agmsg does not.
    let output = Command::new("/usr/bin/sandbox-exec")
        .args([
            "-p",
            "(version 1) (allow default) (deny network*) (deny file-write*) (allow file-write* (literal \"/dev/null\") (subpath \"/private/tmp\"))",
            "/bin/bash",
        ])
        .arg(home.join(".agents/skills/agmsg/scripts/api.sh"))
        .args(["get", "teams"])
        .args(args)
        .env_clear()
        .env("HOME", home)
        .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
        .stdin(Stdio::null())
        .output()
        .map_err(|_| READ_ERROR.to_owned())?;
    if !output.status.success() {
        return Err(READ_ERROR.into());
    }
    String::from_utf8(output.stdout).map_err(|_| READ_ERROR.into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Group {
    id: String,
    name: String,
    members: Vec<Member>,
    unread: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_message_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_preview: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    groups: Vec<Group>,
    active_group_id: Option<String>,
    participants: Vec<Member>,
    messages: Vec<Message>,
    flow_nodes: Vec<FlowNode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notice: Option<String>,
}

fn snapshot(selected: Option<String>) -> Result<Snapshot, String> {
    let home = agent_hud_runtime::home_directory().map_err(|_| READ_ERROR.to_owned())?;
    let mut groups: Vec<Group> = parse_jsonl::<Team>(&get(&home, &[])?)?
        .into_iter()
        .map(|team| Group {
            id: team.name.clone(),
            name: team.name,
            members: Vec::new(),
            unread: 0,
            last_message_at: None,
            last_preview: None,
        })
        .collect();
    let index = selected
        .and_then(|id| groups.iter().position(|g| g.id == id))
        .or_else(|| (!groups.is_empty()).then_some(0));
    let mut result = Snapshot {
        groups: Vec::new(),
        active_group_id: None,
        participants: Vec::new(),
        messages: Vec::new(),
        flow_nodes: Vec::new(),
        notice: None,
    };
    if let Some(index) = index {
        let group = &mut groups[index];
        result.active_group_id = Some(group.id.clone());
        match get(&home, &[&group.id, "members"]).and_then(|output| parse_jsonl::<Seat>(&output)) {
            Ok(seats) => group.members = seats.into_iter().map(Member::from_seat).collect(),
            Err(error) => result.notice = Some(error),
        }
        result.participants.clone_from(&group.members);
        match get(&home, &[&group.id, "messages", "--limit", "200"])
            .and_then(|output| parse_jsonl(&output))
        {
            Ok(rows) => {
                for row in rows {
                    let message = Message::from_row(&group.id, row);
                    message.add_historical_members(&mut result.participants);
                    result.flow_nodes.push(message.flow_node());
                    result.messages.push(message);
                }
                if let Some(message) = result.messages.last() {
                    let (at, preview) = message.preview();
                    group.last_message_at = Some(at.to_owned());
                    group.last_preview = Some(preview);
                }
            }
            Err(error) => result.notice = Some(error),
        }
    }
    result.groups = groups;
    Ok(result)
}

#[tauri::command]
pub(crate) async fn constella_chat_snapshot(
    window: WebviewWindow,
    selected: Option<String>,
) -> Result<Snapshot, String> {
    if window.label() != constella_main::LABEL || !window.state::<AppState>().constella {
        return Err("群聊数据仅在星汇主窗口中可读。".into());
    }
    tauri::async_runtime::spawn_blocking(move || snapshot(selected))
        .await
        .map_err(|_| READ_ERROR.to_owned())?
}
