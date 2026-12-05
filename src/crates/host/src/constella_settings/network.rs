use super::{store, ACCESS};
use agent_hud_runtime::net_proxy::{self, Settings, Source};
use serde::Serialize;
use tauri::{Manager, WebviewWindow};

#[derive(Serialize)]
pub(crate) struct NetworkView {
    settings: Settings,
    source: Source,
    addresses: Vec<String>,
}

#[tauri::command]
pub(crate) fn constella_network_settings(
    window: WebviewWindow,
    settings: Option<Settings>,
) -> Result<NetworkView, String> {
    if window.label() != crate::constella_main::LABEL
        || !window.state::<crate::AppState>().constella
    {
        return Err("网络设置仅在星汇主窗口中可用。".into());
    }
    let _guard = ACCESS.lock().map_err(|_| "暂时无法读取网络设置。")?;
    if let Some(settings) = settings {
        if (settings.enabled || !settings.address.is_empty())
            && net_proxy::validate(&settings.address).is_none()
        {
            return Err(
                "请输入有效的 http://、https:// 或 socks5:// 代理地址。地址只需包含主机和端口。"
                    .into(),
            );
        }
        let path = agent_hud_runtime::local_tools_directory()?.join(net_proxy::SETTINGS_FILE);
        store::write(&path, &settings).map_err(|_| "无法保存网络设置。")?;
    }
    let resolved = net_proxy::current();
    let mut settings = net_proxy::settings();
    if net_proxy::validate(&settings.address).is_none() {
        settings = Settings::default();
    }
    Ok(NetworkView {
        settings,
        source: resolved.source(),
        addresses: resolved.addresses(),
    })
}
