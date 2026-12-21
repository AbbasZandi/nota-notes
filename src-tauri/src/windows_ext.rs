#[cfg(target_os = "windows")]
pub mod win {
    use serde::{Deserialize, Serialize};
    use std::path::PathBuf;
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

    #[derive(Debug, Serialize, Deserialize)]
    struct WindowState {
        x: i32,
        y: i32,
        width: u32,
        height: u32,
        maximized: bool,
    }

    fn state_path(app: &AppHandle) -> Option<PathBuf> {
        app.path().app_data_dir().ok().map(|d| d.join("window_state.json"))
    }

    pub fn restore_window_state(win: &WebviewWindow) {
        let Some(path) = state_path(win.app_handle()) else {
            return;
        };
        let Ok(raw) = std::fs::read_to_string(path) else {
            return;
        };
        let Ok(st) = serde_json::from_str::<WindowState>(&raw) else {
            return;
        };
        if st.width >= 360 && st.height >= 480 {
            let _ = win.set_size(PhysicalSize::new(st.width, st.height));
            let _ = win.set_position(PhysicalPosition::new(st.x, st.y));
        }
        if st.maximized {
            let _ = win.maximize();
        }
    }

    pub fn save_window_state(win: &WebviewWindow) {
        let Some(path) = state_path(win.app_handle()) else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let maximized = win.is_maximized().unwrap_or(false);
        let pos = win.outer_position().unwrap_or(PhysicalPosition::new(100, 100));
        let size = win.inner_size().unwrap_or(PhysicalSize::new(1280, 820));
        let st = WindowState {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
            maximized,
        };
        if let Ok(json) = serde_json::to_string(&st) {
            let _ = std::fs::write(path, json);
        }
    }

    pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
        let open_item = MenuItem::with_id(app, "open", "باز کردن نوتا", true, None::<&str>)?;
        let quick_item = MenuItem::with_id(app, "quick_note", "یادداشت سریع", true, None::<&str>)?;
        let quit_item = MenuItem::with_id(app, "quit", "خروج کامل", true, None::<&str>)?;
        let menu = Menu::with_items(app, &[&open_item, &quick_item, &quit_item])?;

        let mut builder = TrayIconBuilder::new()
            .menu(&menu)
            .tooltip("نوتا — Nota")
            .on_menu_event(|app, event| match event.id.as_ref() {
                "open" => {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.unminimize();
                        let _ = win.set_focus();
                    }
                }
                "quick_note" => {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.unminimize();
                        let _ = win.set_focus();
                        let _ = win.emit("yadnameh://quick-note", ());
                    }
                }
                "quit" => {
                    if let Some(win) = app.get_webview_window("main") {
                        save_window_state(&win);
                    }
                    app.exit(0);
                }
                _ => {}
            })
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    if let Some(win) = tray.app_handle().get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.unminimize();
                        let _ = win.set_focus();
                    }
                }
            });

        if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        builder.build(app)?;
        Ok(())
    }
}
