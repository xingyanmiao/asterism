use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{Mutex, PoisonError},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

use crate::{appearance, shell};

pub(crate) const LABEL: &str = "constella-main";
/// The paper-trading dashboard: its own window and its own black/white look,
/// served from the bundled `trading/` folder (owner, 2026-12-04).
pub(crate) const TRADING: &str = "constella-trading";

#[derive(Default)]
pub(crate) struct MainWindow {
    open: Mutex<()>,
    page: Mutex<Page>,
}

#[derive(Clone, Copy, Default, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Page {
    Hud,
    #[serde(rename = "hud-settings")]
    HudSettings,
    #[default]
    Chat,
    Extensions,
}

#[tauri::command]
pub(crate) fn constella_page(
    window: WebviewWindow,
    state: tauri::State<'_, MainWindow>,
) -> Result<Page, String> {
    if window.label() != LABEL || !window.state::<crate::AppState>().constella {
        return Err("此命令仅在星汇主窗口中可用。".into());
    }
    Ok(*state.page.lock().unwrap_or_else(PoisonError::into_inner))
}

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

pub(crate) fn show(app: &AppHandle, page: Page) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Err(error) = open(&app, page) {
            eprintln!("星汇主窗口: {error}");
        }
    });
}

/// Bring the window back as it was left: closing only hides it, so the page
/// the person was on stays until the app quits. A first open shows the chat.
pub(crate) fn reopen(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = match app.get_webview_window(LABEL) {
            Some(window) => (|| {
                shell::window_opened(&window);
                window.unminimize().map_err(|e| e.to_string())?;
                window.show().map_err(|e| e.to_string())?;
                crate::activity::notify(&app, LABEL);
                window.set_focus().map_err(|e| e.to_string())
            })(),
            None => open(&app, Page::Chat),
        };
        if let Err(error) = result {
            eprintln!("星汇主窗口: {error}");
        }
    });
}

pub(crate) fn open(app: &AppHandle, page: Page) -> Result<(), String> {
    let state = app.state::<MainWindow>();
    let _guard = state.open.lock().unwrap_or_else(PoisonError::into_inner);
    *state.page.lock().unwrap_or_else(PoisonError::into_inner) = page;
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
                tauri::WebviewUrl::App("index.html?window=constella".into()),
            )
            .title("星汇 Constella")
            .inner_size(1160.0, 740.0)
            .min_inner_size(520.0, 400.0)
            .center();
            #[cfg(not(target_os = "macos"))]
            let builder = builder.disable_drag_drop_handler();
            let window = appearance::build(app, builder)?;
            #[cfg(target_os = "macos")]
            window.on_window_event(|event| {
                if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) =
                    event
                {
                    crate::constella_chat::attachments::allow_drop(paths);
                }
            });
            if let Some(saved) = saved {
                restore_geometry(&window, saved);
            }
            window
        }
    };
    let _ = window.emit_to(
        tauri::EventTarget::webview_window(LABEL),
        "constella:page",
        page,
    );
    shell::window_opened(&window);
    window.unminimize().map_err(|e| e.to_string())?;
    window.show().map_err(|e| e.to_string())?;
    crate::activity::notify(app, LABEL);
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

pub(crate) fn menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, WINDOW_SUBMENU_ID};
    let menu = Menu::default(app)?;
    if let Some(window) = menu
        .get(WINDOW_SUBMENU_ID)
        .and_then(|item| item.as_submenu().cloned())
    {
        window.append(&PredefinedMenuItem::separator(app)?)?;
        for (id, title) in [
            ("constella-window-chat", "群聊…"),
            ("constella-window-extensions", "成员…"),
            ("constella-window-hud", "用量…"),
            ("constella-window-trading", "模拟盘…"),
        ] {
            window.append(&MenuItem::with_id(app, id, title, true, None::<&str>)?)?;
        }
    }
    Ok(menu)
}

pub(crate) fn menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let page = match event.id.as_ref() {
        "constella-window-hud" => Page::Hud,
        "constella-window-chat" => Page::Chat,
        "constella-window-extensions" => Page::Extensions,
        "constella-window-trading" => return open_trading(app),
        _ => return,
    };
    show(app, page);
}

/// The 模拟盘 icon in the main window's rail.
#[tauri::command]
pub(crate) fn constella_open_trading(window: WebviewWindow) -> Result<(), String> {
    if window.label() != LABEL || !window.state::<crate::AppState>().constella {
        return Err("此命令仅在星汇主窗口中可用。".into());
    }
    open_trading(window.app_handle());
    Ok(())
}

pub(crate) fn open_trading(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| -> Result<(), String> {
            let window = match app.get_webview_window(TRADING) {
                Some(window) => window,
                None => tauri::WebviewWindowBuilder::new(
                    &app,
                    TRADING,
                    tauri::WebviewUrl::App("trading/index.html".into()),
                )
                .title("模拟盘 · 星汇")
                .inner_size(1280.0, 860.0)
                .min_inner_size(380.0, 480.0)
                .center()
                .build()
                .map_err(|e| e.to_string())?,
            };
            shell::window_opened(&window);
            window.unminimize().map_err(|e| e.to_string())?;
            window.show().map_err(|e| e.to_string())?;
            window.set_focus().map_err(|e| e.to_string())
        })();
        if let Err(error) = result {
            eprintln!("模拟盘窗口: {error}");
        }
    });
}
