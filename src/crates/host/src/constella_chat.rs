use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    process::{Command, Stdio},
    sync::{Mutex, PoisonError},
};
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::{AppState, appearance, shell};

mod data;
use data::{FlowNode, Member, Message, Seat, Team, parse_jsonl};

pub(crate) const LABEL: &str = "constella-chat";

#[derive(Default)]
pub(crate) struct ChatWindow(Mutex<()>);

#[derive(Deserialize, Serialize)]
struct Geometry {
    x: i32,
    y: i32,
    width: f64,
    height: f64,
}

fn geometry_path() -> Result<PathBuf, String> {
    Ok(agent_hud_runtime::local_tools_directory()?.join("chat-window.json"))
}

pub(crate) fn save_geometry(window: &WebviewWindow) {
    let (Ok(size), Ok(position), Ok(scale), Ok(path)) = (
        window.inner_size(),
        window.outer_position(),
        window.scale_factor(),
        geometry_path(),
    ) else {
        return;
    };
    if window.is_minimized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
        return;
    }
    let logical = size.to_logical::<f64>(scale);
    let geometry = Geometry {
        x: position.x,
        y: position.y,
        width: logical.width,
        height: logical.height,
    };
    if let Ok(bytes) = serde_json::to_vec(&geometry) {
        let temporary = path.with_extension("tmp");
        if std::fs::write(&temporary, bytes).is_ok() {
            let _ = std::fs::rename(temporary, path);
        }
    }
}

pub(crate) fn show(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = open(&app) {
            eprintln!("星汇群聊窗口: {error}");
        }
    });
}

fn open(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<ChatWindow>();
    let _guard = state.0.lock().unwrap_or_else(PoisonError::into_inner);
    let window = match app.get_webview_window(LABEL) {
        Some(window) => window,
        None => {
            let saved: Option<Geometry> = geometry_path()
                .ok()
                .and_then(|path| std::fs::read(path).ok())
                .and_then(|bytes| serde_json::from_slice(&bytes).ok());
            let builder = tauri::WebviewWindowBuilder::new(
                app,
                LABEL,
                tauri::WebviewUrl::App("index.html?surface=chat".into()),
            )
            .title("群聊 · 星汇 Constella")
            .inner_size(1100.0, 740.0)
            .min_inner_size(520.0, 400.0)
            .center();
            let window = appearance::build(app, builder)?;
            if let Some(saved) = saved {
                restore_geometry(&window, saved);
            }
            window
        }
    };
    shell::window_opened(&window);
    window.unminimize().map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

fn restore_geometry(window: &WebviewWindow, saved: Geometry) {
    if let Ok(monitors) = window.available_monitors() {
        for monitor in monitors {
            let area = monitor.work_area();
            let left = f64::from(area.position.x);
            let top = f64::from(area.position.y);
            let x = f64::from(saved.x);
            let y = f64::from(saved.y);
            let right = left + f64::from(area.size.width);
            let bottom = top + f64::from(area.size.height);
            if x >= left && x + 100.0 <= right && y >= top && y + 40.0 <= bottom {
                let scale = monitor.scale_factor();
                let _ = window.set_size(tauri::LogicalSize::new(
                    saved.width.clamp(520.0, ((right - x) / scale).max(520.0)),
                    saved.height.clamp(400.0, ((bottom - y) / scale).max(400.0)),
                ));
                let _ = window.set_position(tauri::PhysicalPosition::new(saved.x, saved.y));
                break;
            }
        }
    }
}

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
    if window.label() != LABEL || !window.state::<AppState>().constella {
        return Err("群聊数据仅在星汇群聊窗口中可读。".into());
    }
    tauri::async_runtime::spawn_blocking(move || snapshot(selected))
        .await
        .map_err(|_| READ_ERROR.to_owned())?
}
