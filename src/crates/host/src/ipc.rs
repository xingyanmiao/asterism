//! The shared desktop IPC entry point and Constella's command restrictions.
use crate::*;

pub(crate) fn handler(constella: bool) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool {
    let commands: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
        requests::native_request,
        backend::cached_snapshot,
        startup_mode,
        #[cfg(target_os = "macos")]
        constella_trading::trading_status,
        #[cfg(target_os = "macos")]
        constella_trading::trading_save_keys,
        #[cfg(target_os = "macos")]
        constella_trading::trading_clear_keys,
        #[cfg(target_os = "macos")]
        constella_trading::trading_snapshot,
        #[cfg(target_os = "macos")]
        constella_trading::trading_place_order,
        #[cfg(target_os = "macos")]
        constella_trading::trading_limits,
        #[cfg(target_os = "macos")]
        constella_trading::trading_save_limits,
        #[cfg(target_os = "macos")]
        constella_chat::attachments::constella_attachment_copy,
        #[cfg(target_os = "macos")]
        constella_chat::attachments::constella_attachment_upload,
        #[cfg(target_os = "macos")]
        constella_chat::attachments::constella_attachment_preview,
        #[cfg(target_os = "macos")]
        constella_chat::attachments::constella_attachment_inspect,
        #[cfg(target_os = "macos")]
        constella_chat::attachments::constella_attachment_reveal,
        constella_chat::constella_chat_snapshot,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_status,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_set_enabled,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_save_credentials,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_clear_credentials,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_new_pairing_code,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_unpair,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_set_target_group,
        #[cfg(target_os = "macos")]
        constella_remote::commands::constella_remote_set_platform,
        constella_chat::dispatch::config::constella_dispatch_config,
        constella_chat::dispatch::constella_rehearsal,
        constella_chat::mutate::constella_chat_mutate,
        constella_agents::constella_discover_agents,
        constella_agents::constella_agent_models,
        constella_main::constella_page,
        constella_main::constella_open_trading,
        constella_settings::constella_agent_settings,
        constella_settings::account_readers::constella_account_readers,
        constella_hud::constella_hud_data,
        constella_profile::constella_profile_get,
        constella_profile::constella_profile_save,
        constella_profile::constella_profile_set_avatar,
        constella_profile::constella_memory_save_global,
        constella_profile::constella_group_memory_get,
        constella_profile::constella_group_memory_save,
        constella_profile::constella_group_memory_delete_note,
        appearance::window_appearance,
        requests::presentation_request,
        mcp_clients::native_mcp_clients,
        claude_plugin::native_claude_plugin,
        deepseek_plugin::native_deepseek_plugin,
        picture::picture_payload,
        picture::picture_complete,
        picture::picture_resize,
        capture::native_capture_webview,
        system::native_system_status,
        activity::window_activity,
        hud::hud_monitors,
        hud::hud_geometry,
        hud::hud_report_regions,
        hud::hud_set_depth,
        hud::hud_drag_start,
        hud::hud_text_focus,
        inspect::inspect_request,
        held::held_request,
        auxiliary::hud_show_main,
        auxiliary::quit_app,
        auxiliary::open_statistics,
        auxiliary::take_statistics_target,
        auxiliary::take_settings_page,
        coordinator::hud_bot_directions,
        coordinator::hud_bot_looked,
        coordinator::hud_update_notice,
        coordinator::open_update,
        web_sign_in::web_sign_in,
    ];
    // A sign-in window shows another site's page: none of Agent
    // HUD's commands answer it, whatever its capabilities say.
    move |invoke| {
        let trading_window = invoke.message.webview_ref().label() == constella_main::TRADING;
        let trading_command = invoke.message.command().starts_with("trading_");
        if trading_window != trading_command {
            invoke.resolver.reject("此窗口无权调用该命令。");
            return true;
        }
        if invoke.message.webview_ref().label() == constella_main::LABEL
            && !matches!(
                invoke.message.command(),
                "constella_chat_snapshot"
                    | "constella_open_trading"
                    | "constella_attachment_copy"
                    | "constella_attachment_upload"
                    | "constella_attachment_preview"
                    | "constella_attachment_inspect"
                    | "constella_attachment_reveal"
                    | "constella_chat_mutate"
                    | "constella_remote_status"
                    | "constella_remote_set_enabled"
                    | "constella_remote_save_credentials"
                    | "constella_remote_clear_credentials"
                    | "constella_remote_new_pairing_code"
                    | "constella_remote_unpair"
                    | "constella_remote_set_target_group"
                    | "constella_remote_set_platform"
                    | "constella_dispatch_config"
                    | "constella_rehearsal"
                    | "constella_discover_agents"
                    | "constella_agent_models"
                    | "constella_page"
                    | "constella_agent_settings"
                    | "constella_account_readers"
                    | "constella_hud_data"
                    | "constella_profile_get"
                    | "constella_profile_save"
                    | "constella_profile_set_avatar"
                    | "constella_memory_save_global"
                    | "constella_group_memory_get"
                    | "constella_group_memory_save"
                    | "constella_group_memory_delete_note"
                    | "native_request"
                    | "cached_snapshot"
                    | "startup_mode"
                    | "presentation_request"
                    | "hud_monitors"
                    | "window_activity"
                    | "window_appearance"
                    | "take_statistics_target"
                    | "take_settings_page"
                    | "hud_show_main"
                    | "open_statistics"
                    | "quit_app"
            )
        {
            invoke.resolver.reject("此命令在星汇主窗口不可用。");
            return true;
        }
        if constella
            && matches!(
                invoke.message.command(),
                "native_mcp_clients"
                    | "native_claude_plugin"
                    | "native_deepseek_plugin"
                    | "web_sign_in"
                    | "inspect_request"
                    | "held_request"
                    | "open_update"
            )
        {
            invoke
                .resolver
                .reject("This integration is disabled in Constella.");
            return true;
        }
        if web_sign_in::foreign(invoke.message.webview_ref().label()) {
            invoke
                .resolver
                .reject("Agent HUD's commands are not open to this page");
            return true;
        }
        commands(invoke)
    }
}
