use super::{
    state::{self, State},
    writer::{Agmsg, FAILED, UNCERTAIN},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::PathBuf};
use tauri::{Manager, WebviewWindow};

mod groups;
mod send;
#[cfg(target_os = "macos")]
pub(super) use send::send_agent_message;

pub(crate) const HUMAN: &str = "xingyan";
const GROUP_ERROR: &str = "只能操作星汇创建的群。";
pub(crate) const AVAILABLE_AGENTS: &[&str] =
    &["claude-code", "codex", "cursor", "antigravity", "opencode"];
pub(super) static ACCESS: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Request {
    Create {
        name: String,
        members: Vec<String>,
    },
    Rename {
        id: String,
        name: String,
    },
    Add {
        id: String,
        member: String,
    },
    Remove {
        id: String,
        member: String,
    },
    Archive {
        id: String,
        archived: bool,
    },
    Send {
        id: String,
        batch: uuid::Uuid,
        body: String,
        recipient: Option<String>,
        #[serde(default)]
        recipients: Vec<String>,
        #[serde(default)]
        retry: bool,
    },
}

#[derive(Default, Serialize)]
pub(crate) struct ResultView {
    id: String,
    sent: Vec<String>,
    unsent: BTreeMap<String, String>,
    uncertain: Vec<String>,
}

fn verify_agent(member: &str) -> Result<(), String> {
    if AVAILABLE_AGENTS.contains(&member) {
        Ok(())
    } else {
        Err("请选择成员页已发现的 Agent。".into())
    }
}

pub(super) fn state_path() -> Result<PathBuf, String> {
    Ok(agent_hud_runtime::local_tools_directory()?.join("chat.json"))
}

struct Storage {
    home: PathBuf,
    directory: PathBuf,
    state: State,
    agmsg: Agmsg,
}

#[derive(Deserialize)]
struct Registry {
    #[serde(default)]
    team_id: Option<String>,
    agents: BTreeMap<String, RegistrationList>,
}

#[derive(Deserialize)]
struct RegistrationList {
    #[serde(rename = "type")]
    legacy_type: Option<String>,
    member_id: Option<String>,
    registrations: Vec<Registration>,
}

#[derive(Deserialize)]
struct Registration {
    #[serde(rename = "type")]
    kind: String,
    project: PathBuf,
}

fn mutate(request: Request) -> Result<ResultView, String> {
    if let Request::Send { id, .. } = &request {
        let active = super::ACTIVE_GROUP.lock().map_err(|_| state::STATE_ERROR)?;
        if active.as_ref() != Some(id) {
            return Err("请先打开要发送消息的群。".into());
        }
    }
    apply(request, None)
}

#[cfg(target_os = "macos")]
pub(crate) fn send_from_phone(
    id: String,
    batch: uuid::Uuid,
    body: String,
) -> Result<Option<String>, String> {
    let result = apply(
        Request::Send {
            id,
            batch,
            body,
            recipient: None,
            recipients: Vec::new(),
            retry: false,
        },
        Some(state::Via::Phone),
    )?;
    if result.unsent.is_empty() && result.uncertain.is_empty() {
        return Ok(None);
    }
    let mut lines = Vec::new();
    if !result.sent.is_empty() {
        lines.push(format!("已发送给 {}。", result.sent.join("、")));
    }
    for (agent, reason) in result.unsent {
        lines.push(format!("{agent}：{reason}"));
    }
    if !result.uncertain.is_empty() {
        lines.push(format!(
            "无法确认是否已发送给 {}。",
            result.uncertain.join("、")
        ));
    }
    Ok(Some(lines.join("\n")))
}

fn apply(request: Request, via: Option<state::Via>) -> Result<ResultView, String> {
    let _guard = ACCESS.lock().map_err(|_| state::STATE_ERROR)?;
    let path = state_path()?;
    let home = agent_hud_runtime::home_directory().map_err(|_| FAILED)?;
    let mut store = Storage {
        agmsg: Agmsg::open(&home)?,
        home,
        directory: path.parent().unwrap().into(),
        state: state::read(&path)?,
    };
    let id = match request {
        Request::Create { name, members } => store.create(name, members)?,
        Request::Rename { id, name } => {
            store.rename(&id, name)?;
            id
        }
        Request::Add { id, member } => {
            verify_agent(&member)?;
            let name = store.active_name(&id)?;
            if !crate::constella_agents::installed(&member) {
                return Err("所选 Agent 已无法在本机找到，请刷新成员页。".into());
            }
            store.change_member(&id, &name, &member, true)?;
            id
        }
        Request::Remove { id, member } => {
            verify_agent(&member)?;
            let name = store.active_name(&id)?;
            store.change_member(&id, &name, &member, false)?;
            id
        }
        Request::Archive { id, archived } => {
            store.state.set_archived(&id, archived).ok_or(GROUP_ERROR)?;
            store.save()?;
            id
        }
        Request::Send {
            id,
            batch,
            body,
            recipient,
            recipients,
            retry,
        } => {
            return store.send(
                id,
                batch,
                body,
                recipients.into_iter().chain(recipient).collect(),
                (retry, via),
            )
        }
    };
    Ok(ResultView {
        id,
        ..Default::default()
    })
}

#[tauri::command]
pub(crate) async fn constella_chat_mutate(
    window: WebviewWindow,
    request: Request,
) -> Result<ResultView, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err(GROUP_ERROR.into());
    }
    tauri::async_runtime::spawn_blocking(move || mutate(request))
        .await
        .map_err(|_| UNCERTAIN.to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caller_cannot_supply_sender() {
        let mut request = serde_json::json!({
            "action": "send", "id": "g", "batch": uuid::Uuid::nil().to_string(),
            "body": "test", "recipient": "codex", "sender": "claude-code",
        });
        assert!(serde_json::from_value::<Request>(request.clone()).is_err());
        request.as_object_mut().unwrap().remove("sender");
        assert!(serde_json::from_value::<Request>(request).is_ok());
        assert!(verify_agent(HUMAN).is_err());
    }
}
