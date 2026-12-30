mod assets_fs;
mod credentials;
mod db;
mod lan_sync;
mod oauth;
mod updater_ext;
#[cfg(target_os = "windows")]
mod windows_ext;

use db::DbState;
use lan_sync::SyncHostState;
use oauth::OAuthListenerState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::State;
#[cfg(target_os = "windows")]
use tauri::{Emitter, Manager};

pub struct MinimizeToTrayState(pub AtomicBool);

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn set_minimize_to_tray(state: State<'_, MinimizeToTrayState>, enabled: bool) {
    state.0.store(enabled, Ordering::Relaxed);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(DbState(Mutex::new(None)))
        .manage(SyncHostState(Mutex::new(None)))
        .manage(OAuthListenerState(Mutex::new(None)))
        .manage(MinimizeToTrayState(AtomicBool::new(true)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init());

    #[cfg(target_os = "windows")]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            use tauri::Manager;
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));

    builder
        .setup(|_app| {
            #[cfg(target_os = "windows")]
            {
                if let Some(win) = _app.get_webview_window("main") {
                    windows_ext::win::restore_window_state(&win);
                    let win_clone = win.clone();
                    win.on_window_event(move |event| {
                        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                            windows_ext::win::save_window_state(&win_clone);
                            let keep_in_tray = win_clone
                                .state::<MinimizeToTrayState>()
                                .0
                                .load(Ordering::Relaxed);
                            if keep_in_tray {
                                api.prevent_close();
                                let _ = win_clone.hide();
                                let _ = win_clone.emit("yadnameh://hidden-to-tray", ());
                            }
                        }
                    });
                }
                let _ = windows_ext::win::setup_tray(_app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            set_minimize_to_tray,
            db::db_init,
            db::db_get_meta,
            db::db_set_meta,
            db::db_get_all_items,
            db::db_get_item,
            db::db_upsert_item,
            db::db_delete_item,
            db::db_replace_collection,
            db::db_checkpoint,
            db::db_index_fts,
            db::db_delete_fts,
            db::db_search_fts,
            assets_fs::fs_save_asset,
            assets_fs::fs_read_asset,
            assets_fs::fs_delete_asset,
            assets_fs::fs_read_external_files,
            assets_fs::fs_write_external_file,
            credentials::cred_get_secret,
            credentials::cred_set_secret,
            credentials::cred_delete_secret,
            oauth::oauth_prepare_listener,
            oauth::oauth_wait_callback,
            lan_sync::sync_host_status,
            lan_sync::sync_host_start,
            lan_sync::sync_host_stop,
            lan_sync::sync_ensure_firewall,
            updater_ext::download_and_install_windows_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
