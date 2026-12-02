use std::sync::Mutex;
use tauri::{Manager, WebviewWindow};

mod store;
use store::{read, write, AgentSettings, VERSION};

static ACCESS: Mutex<()> = Mutex::new(());

#[tauri::command]
pub(crate) fn constella_agent_settings(
    window: WebviewWindow,
    settings: Option<AgentSettings>,
) -> Result<AgentSettings, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("Agent 设置仅在星汇主窗口中可用。".into());
    }
    let path = agent_hud_runtime::local_tools_directory()?.join("agents.json");
    let _guard = ACCESS.lock().map_err(|error| error.to_string())?;
    if let Some(settings) = settings {
        if settings.version != VERSION {
            return Err("不支持此 Agent 设置版本。".into());
        }
        write(&path, &settings).map_err(|error| format!("无法保存 Agent 设置：{error}"))?;
        Ok(settings)
    } else {
        read(&path).map_err(|error| format!("无法读取 Agent 设置：{error}"))
    }
}

pub(crate) fn migrate_group(old: &str, new: &str, id: &str) -> Result<(), String> {
    let path = agent_hud_runtime::local_tools_directory()?.join("agents.json");
    let _guard = ACCESS.lock().map_err(|_| "暂时无法迁移群设置。")?;
    store::migrate_group(&path, old, new, id).map_err(|_| "暂时无法迁移群设置。".into())
}

pub(crate) fn supervisor_id(directory: &std::path::Path) -> Result<&'static str, String> {
    let settings = read(&directory.join("agents.json")).map_err(|_| "无法读取默认主管设置。")?;
    let auto = if crate::constella_agents::installed("claude-code") {
        "claude-code"
    } else {
        "codex"
    };
    Ok(settings.supervisor_id(auto))
}

#[cfg(target_os = "macos")]
pub(crate) fn claude_options(
    directory: &std::path::Path,
    group: &str,
) -> Result<(Option<String>, Option<&'static str>), String> {
    let settings =
        read(&directory.join("agents.json")).map_err(|_| "无法读取 Claude 模型设置。")?;
    Ok(settings.claude_options(group))
}
