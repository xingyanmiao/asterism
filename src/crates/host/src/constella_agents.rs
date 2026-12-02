use tauri::{Manager, WebviewWindow};

mod discovery;
pub(crate) mod models;
use discovery::{discover, Discovery};

#[cfg(target_os = "macos")]
#[path = "constella_agents/macos.rs"]
mod platform;
#[cfg(not(target_os = "macos"))]
#[path = "constella_agents/other.rs"]
mod platform;
use platform::{locate, version};

pub(crate) fn installed(id: &str) -> bool {
    discovery::installed(id, locate)
}

#[cfg(target_os = "macos")]
pub(crate) fn claude_path() -> Option<std::path::PathBuf> {
    locate("claude")
}

#[cfg(target_os = "macos")]
pub(crate) fn codex_path() -> Option<std::path::PathBuf> {
    locate("codex")
}

#[tauri::command]
pub(crate) async fn constella_discover_agents(window: WebviewWindow) -> Result<Discovery, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("Agent 检测仅在星汇主窗口中可用。".into());
    }
    tauri::async_runtime::spawn_blocking(|| discover(locate, version))
        .await
        .map_err(|_| "暂时无法检测本机 Agent。".into())
}

#[tauri::command]
pub(crate) async fn constella_agent_models(
    window: WebviewWindow,
    agent: String,
    refresh: Option<bool>,
) -> Result<Vec<models::Model>, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("Agent 模型查询仅在星汇主窗口中可用。".into());
    }
    tauri::async_runtime::spawn_blocking(move || models::list(&agent, refresh.unwrap_or(false)))
        .await
        .map_err(|_| "暂时无法读取可用模型。".to_owned())?
}
