use serde::Serialize;
use std::process::{Command, Stdio};
use tauri::{Manager, WebviewWindow};

use crate::{constella_main, AppState};

#[cfg(target_os = "macos")]
mod attachment_files;
#[cfg(target_os = "macos")]
mod attachment_thumbnail;
#[cfg(target_os = "macos")]
pub(crate) mod attachments;
pub(crate) mod data;
pub(crate) mod dispatch;
mod gate;
pub(crate) mod projects;
pub(crate) use projects::migrate_at_startup;
pub(crate) mod mutate;
pub(crate) mod state;
mod writer;
use data::{parse_jsonl, FlowNode, Member, Message, Seat, Team};

static ACTIVE_GROUP: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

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
    managed: bool,
    archived: bool,
    attachment_folder: bool,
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
    supervisor_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notice: Option<String>,
}

fn group(id: String, name: String, managed: bool, archived: bool) -> Group {
    Group {
        id,
        name,
        members: Vec::new(),
        unread: 0,
        managed,
        archived,
        attachment_folder: false,
        last_message_at: None,
        last_preview: None,
    }
}

fn list_groups(home: &std::path::Path, state: &state::State) -> Result<Vec<Group>, String> {
    let mut groups: Vec<Group> = parse_jsonl::<Team>(&get(home, &[])?)?
        .into_iter()
        .filter(|team| {
            !state.groups.values().any(|entry| {
                entry.group.name == team.name || entry.pending_rename.as_ref() == Some(&team.name)
            })
        })
        .map(|team| {
            let id = if state.groups.contains_key(&team.name) {
                format!("旧群/{}", team.name)
            } else {
                team.name.clone()
            };
            group(id, team.name, false, false)
        })
        .collect();
    groups.extend(state.groups.values().map(|entry| {
        group(
            entry.group.id.clone(),
            entry.group.name.clone(),
            true,
            entry.archived,
        )
    }));
    groups.sort_by(|left, right| left.name.cmp(&right.name).then(left.id.cmp(&right.id)));
    Ok(groups)
}

#[cfg(target_os = "macos")]
pub(crate) struct RemoteGroup {
    pub id: String,
    pub name: String,
    pub sendable: bool,
    latest: Option<chrono::DateTime<chrono::FixedOffset>>,
    created: Option<chrono::DateTime<chrono::FixedOffset>>,
}

#[cfg(target_os = "macos")]
pub(crate) fn remote_groups() -> Result<Vec<RemoteGroup>, String> {
    let home = agent_hud_runtime::home_directory()?;
    let state: state::State = state::read(&mutate::state_path()?)?;
    Ok(list_groups(&home, &state)?
        .into_iter()
        .map(|group| {
            let entry = state.groups.get(&group.id);
            let sendable = !group.archived
                && entry.is_some_and(|entry| !entry.creating && entry.pending_rename.is_none());
            let latest = if sendable {
                get(&home, &[&group.name, "messages", "--limit", "1"])
                    .ok()
                    .and_then(|output| parse_jsonl::<data::Row>(&output).ok())
                    .and_then(|rows| rows.into_iter().last())
                    .and_then(|row| chrono::DateTime::parse_from_rfc3339(&row.at).ok())
            } else {
                None
            };
            RemoteGroup {
                id: group.id,
                name: group.name,
                sendable,
                latest,
                created: entry.and_then(|entry| {
                    chrono::DateTime::parse_from_rfc3339(&entry.group.created_at).ok()
                }),
            }
        })
        .collect())
}

#[cfg(target_os = "macos")]
pub(crate) fn remote_target<'a>(
    groups: &'a [RemoteGroup],
    target: Option<&str>,
) -> Option<&'a RemoteGroup> {
    if let Some(id) = target {
        groups.iter().find(|group| group.id == id)
    } else {
        groups
            .iter()
            .filter(|group| group.sendable)
            .max_by_key(|group| (group.latest, group.created))
    }
}

fn snapshot(selected: Option<String>) -> Result<Snapshot, String> {
    let home = agent_hud_runtime::home_directory().map_err(|_| READ_ERROR.to_owned())?;
    let path = mutate::state_path()?;
    let state: state::State = state::read(&path)?;
    let mut groups = list_groups(&home, &state)?;
    let index = selected
        .and_then(|id| groups.iter().position(|g| g.id == id))
        .or_else(|| groups.iter().position(|g| !g.archived));
    let mut result = Snapshot {
        groups: Vec::new(),
        active_group_id: None,
        participants: Vec::new(),
        messages: Vec::new(),
        flow_nodes: Vec::new(),
        supervisor_id: crate::constella_settings::supervisor_id(path.parent().unwrap())
            .map(str::to_owned)
            .ok(),
        notice: None,
    };
    if let Some(index) = index {
        let group = &mut groups[index];
        result.active_group_id = Some(group.id.clone());
        group.attachment_folder = cfg!(target_os = "macos")
            && group.managed
            && projects::Projects::for_group(&home, &group.id)
                .is_ok_and(|paths| paths.root().is_ok_and(std::path::Path::is_dir));
        match get(&home, &[&group.name, "members"]).and_then(|output| parse_jsonl::<Seat>(&output))
        {
            Ok(seats) => {
                group.members = seats
                    .into_iter()
                    .map(|seat| Member::from_seat(seat, group.managed))
                    .collect()
            }
            Err(error) => result.notice = Some(error),
        }
        result.participants.clone_from(&group.members);
        match get(&home, &[&group.name, "messages", "--limit", "200"])
            .and_then(|output| parse_jsonl::<data::Row>(&output))
        {
            Ok(rows) => {
                let mut batch_rows = std::collections::HashMap::new();
                for (token, batch) in &state.batches {
                    if batch.group != group.id || !group.managed {
                        continue;
                    }
                    for delivery in batch.recipients.values() {
                        if let state::Delivery::Sent(Some(row)) = delivery {
                            batch_rows.insert(row.as_str(), token.as_str());
                        }
                    }
                }
                let mut merged = std::collections::HashMap::new();
                for row in rows {
                    let batch = batch_rows.get(row.id.as_str()).copied();
                    let mut message = Message::from_row(&group.id, row);
                    message.add_historical_members(&mut result.participants, group.managed);
                    if let Some(token) = batch {
                        if let Some(&index) = merged.get(token) {
                            let previous: &mut Message = &mut result.messages[index];
                            previous.merge_recipients(message);
                            continue;
                        }
                        message.set_batch_id(token);
                        message.set_via(state.batches[token].via);
                        merged.insert(token, result.messages.len());
                    }
                    result.messages.push(message);
                }
                result.flow_nodes = result.messages.iter().map(Message::flow_node).collect();
                if let Some(message) = result.messages.last() {
                    let (at, preview) = message.preview();
                    group.last_message_at = Some(at.to_owned());
                    group.last_preview = Some(preview);
                }
            }
            Err(error) => result.notice = Some(error),
        }
    }
    // The other groups in the list still need a member count and their last
    // message, or the list falls back to "0 位成员" for every group that is not
    // open. Read failures here only leave that group's line as it was.
    for (other, group) in groups.iter_mut().enumerate() {
        if Some(other) == index || group.archived {
            continue;
        }
        if let Ok(seats) =
            get(&home, &[&group.name, "members"]).and_then(|output| parse_jsonl::<Seat>(&output))
        {
            group.members = seats
                .into_iter()
                .map(|seat| Member::from_seat(seat, group.managed))
                .collect();
        }
        if let Ok(rows) = get(&home, &[&group.name, "messages", "--limit", "1"])
            .and_then(|output| parse_jsonl::<data::Row>(&output))
        {
            if let Some(row) = rows.into_iter().last() {
                let message = Message::from_row(&group.id, row);
                let (at, preview) = message.preview();
                group.last_message_at = Some(at.to_owned());
                group.last_preview = Some(preview);
            }
        }
    }
    if let Some(migration) = projects::notice() {
        result.notice = Some(match result.notice {
            Some(read) => format!("{read} {migration}"),
            None => migration,
        });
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
    let result = tauri::async_runtime::spawn_blocking(move || snapshot(selected))
        .await
        .map_err(|_| READ_ERROR.to_owned())?;
    let mut active = ACTIVE_GROUP.lock().map_err(|_| READ_ERROR)?;
    *active = result
        .as_ref()
        .ok()
        .and_then(|data| data.active_group_id.clone());
    result
}
