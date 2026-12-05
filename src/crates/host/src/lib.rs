use agent_hud_runtime::Runtime;
use std::sync::Arc;
use tauri::Manager;

use agent_hud_hud::{bots, presentation, vendors};

mod activity;
mod appearance;
mod auxiliary;
mod backend;
mod capture;
mod claude_plugin;
mod cli;
mod client_cli;
mod constella_agents;
mod constella_chat;
mod constella_hud;
mod constella_main;
mod constella_profile;
#[cfg(target_os = "macos")]
mod constella_remote;
mod constella_settings;
mod coordinator;
mod deepseek_plugin;
mod demo;
pub mod extension;
mod held;
mod hud;
mod inspect;
mod instance;
mod ipc;
mod mcp_clients;
mod messages;
mod phones;
mod picture;
mod placement;
mod requests;
mod screens;
mod service;
mod shell;
mod system;
mod tools;
mod tray;
mod web_sign_in;
mod window_events;

use service::Service;

const CONSTELLA_ID: &str = "local.constella.desktop";

/// Immutable process-wide startup mode, shared by Settings, Statistics and every HUD.
#[derive(Clone, Copy, serde::Serialize)]
struct AppState {
    demo: bool,
    constella: bool,
}

#[tauri::command]
fn startup_mode(state: tauri::State<'_, AppState>) -> AppState {
    *state.inner()
}

#[derive(Clone, Default)]
pub struct HostOptions {
    pub canonical_executable: Option<std::path::PathBuf>,
}
pub fn run_with_context(
    context: tauri::Context<tauri::Wry>,
    extension: Option<Arc<dyn extension::ProductExtension>>,
) {
    run_with_options(context, extension, HostOptions::default())
}
pub fn run_with_options(
    mut context: tauri::Context<tauri::Wry>,
    extension: Option<Arc<dyn extension::ProductExtension>>,
    options: HostOptions,
) {
    let constella = context.config().identifier == CONSTELLA_ID;
    // The isolated app carries no delivery, sharing or update provider.
    let extension = if constella { None } else { extension };
    let arguments = std::env::args().collect::<Vec<_>>();
    if constella {
        agent_hud_runtime::net_proxy::capture_environment();
        if arguments.len() > 1 {
            eprintln!("Constella uses its macOS application entry point.");
            std::process::exit(2);
        }
    } else {
        if let Some(status) = cli::entry(&arguments) {
            std::process::exit(status);
        }
        if let Some(status) = agent_hud_runtime::hooks::entry(&arguments) {
            std::process::exit(status);
        }
    }
    let demo = !constella && demo::wanted(&arguments);
    let mut demo_script = match demo::script(&arguments) {
        Ok(script) => script,
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    };
    agent_hud_runtime::l10n::set_system_languages(&shell::system_languages());
    // The system's language until the stored settings are read.
    agent_hud_runtime::l10n::follow(&serde_json::Value::Null);
    let instance = if demo {
        None
    } else {
        match instance::claim(!constella && options.canonical_executable.is_some()) {
            instance::Launch::Run(locks) => Some(locks),
            instance::Launch::HandOver(lock) => {
                if !agent_hud_runtime::instance::hand_over(&lock) {
                    instance::refuse(None);
                }
                std::process::exit(0);
            }
            instance::Launch::Refused(holder) => {
                instance::refuse(holder.as_deref());
                std::process::exit(0);
            }
            instance::Launch::Unavailable(error) => {
                instance::unavailable(&error);
                std::process::exit(2);
            }
        }
    };
    let initial_window = appearance::defer_main(&mut context.config_mut().app.windows);
    let mut builder = tauri::Builder::default();
    if constella {
        builder = builder
            .menu(constella_main::menu)
            .on_menu_event(constella_main::menu_event);
    }
    builder
        .manage(appearance::Appearance::load(demo))
        .manage(options.clone())
        .manage(AppState { demo, constella })
        .manage(constella_main::MainWindow::default())
        .invoke_handler(ipc::handler(constella))
        .setup(move |app| {
            if constella {
                constella_chat::migrate_at_startup();
            } else {
                appearance::open_initial(app.handle(), initial_window.as_ref())?;
            }
            // Hear about the system's shutdown before any background reading
            // starts. Without it the app still runs; helpers just are not held
            // back while Windows ends the session.
            if let Err(error) = shell::prepare(app.handle()) {
                eprintln!("Agent HUD session-end monitor: {error}");
            }
            app.manage(system::System::new(app.config().identifier.clone()));
            if !constella {
                app.manage(mcp_clients::Clients::default());
                app.manage(claude_plugin::ClaudePlugin::new(
                    extension
                        .as_ref()
                        .and_then(|product| product.claude_plugin_paths()),
                )?);
                app.manage(deepseek_plugin::DeepSeekPlugin::new()?);
                claude_plugin::repair_on_launch(app.handle());
                deepseek_plugin::repair_on_launch(app.handle());
                mcp_clients::repair_on_launch(app.handle());
            }
            app.manage(picture::Pictures::default());
            let directory = agent_hud_runtime::local_tools_directory()?;
            let demo_data = directory.join("demo-run");
            let legacy = if constella || app.state::<AppState>().demo {
                None
            } else {
                agent_hud_runtime::legacy_preferences()
            };
            let presentation = presentation::Presentation::new(if app.state::<AppState>().demo {
                directory.join("demo")
            } else {
                directory
            })?;
            if let Some(value) = legacy.as_ref().and_then(|v| v.get("presentation")) {
                presentation.seed_if_absent(value)?;
            }
            app.manage(presentation);
            coordinator::prepare(app.handle());
            if let Some(product) = &extension {
                product.setup_native(app.handle())?;
            }
            app.manage(activity::WindowActivity::default());
            activity::notify(app.handle(), "main");
            if app.state::<AppState>().demo {
                // The demo goes through the real Core, in a folder of its own.
                let runtime =
                    agent_hud_runtime::Runtime::demo(demo_data.clone(), demo_script.take())?;
                let service = Service::start(
                    app.handle().clone(),
                    runtime,
                    extension.clone(),
                    demo_data,
                    None,
                )?;
                demo::play(app.handle().clone(), &service);
                app.manage(service);
            } else if constella {
                let data = agent_hud_runtime::local_tools_directory()?;
                let runtime = Runtime::constella(data.clone())?;
                app.manage(Service::start(
                    app.handle().clone(),
                    runtime,
                    None,
                    data,
                    None,
                )?);
            } else {
                let mut runtime = Runtime::new_with_preferences(
                    None,
                    true,
                    legacy.as_ref().and_then(|v| v.get("settings")).cloned(),
                )?;
                // Client hooks add to the app; it starts without them, and Settings says what is missing (Open #16).
                if let Some(path) = &options.canonical_executable {
                    if let Err(error) = runtime.delegate_hook_owner(path.clone()) {
                        eprintln!("Agent HUD client hooks: {error}");
                    }
                }
                let launch_at_login = runtime.launch_at_login_enabled();
                let data = agent_hud_runtime::local_tools_directory()?;
                let service = Service::start(
                    app.handle().clone(),
                    runtime,
                    extension.clone(),
                    data.clone(),
                    Some(data.join("local-network")),
                )?;
                if launch_at_login {
                    app.state::<system::System>().register_if_never_registered();
                }
                app.manage(service);
            }
            if !constella {
                inspect::install(app.handle(), app.state::<AppState>().demo)?;
            }
            app.manage(hud::HudWindows::default());
            app.manage(auxiliary::AuxiliaryWindows::default());
            app.manage(tray::TrayState::default());
            tray::install(app)?;
            screens::install(app)?;
            shell::install(app.handle());
            coordinator::start(app.handle())?;
            // Keep the claimed lock throughout setup, but accept handovers
            // only once Settings and every command owner can answer them.
            if let Some(lock) = instance {
                let handle = app.handle().clone();
                app.manage(lock.listen(Arc::new(move || show_primary(&handle))));
            }
            if constella {
                #[cfg(target_os = "macos")]
                constella_remote::start(app.handle());
                constella_chat::dispatch::start(app.handle().clone());
                show_primary(app.handle());
            }
            Ok(())
        })
        .on_window_event(window_events::handle)
        .build(context)
        .expect("Constella could not start")
        .run(|app, event| {
            // The app lives in the menu bar: closing its last window does not quit it.
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = &event
            {
                api.prevent_exit();
            }
            if matches!(event, tauri::RunEvent::Exit) {
                #[cfg(target_os = "macos")]
                constella_remote::shutdown(app);
                constella_chat::dispatch::shutdown();
                if let Some(window) = app.get_webview_window(constella_main::LABEL) {
                    constella_main::save_geometry(&window);
                }
                coordinator::stop(app);
                screens::shutdown(app);
                inspect::shutdown(app);
                if let Some(service) = app.try_state::<Service>() {
                    service.stop();
                }
                if let Some(windows) = app.try_state::<hud::HudWindows>() {
                    windows.stop();
                }
            }
            if shell::reopened(&event) {
                show_primary(app);
            }
        });
}

fn show_primary(app: &tauri::AppHandle) {
    if app.state::<AppState>().constella {
        constella_main::reopen(app);
    } else {
        auxiliary::show(app);
    }
}
