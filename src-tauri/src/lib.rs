use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .on_window_event(|window, event| {
            // Automatically close all spawned child calculator windows when the main workbench closes
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { .. } = event {
                    let app = window.app_handle();
                    for (label, win) in app.webview_windows() {
                        if label != "main" {
                            let _ = win.close();
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Gearbox Design Studio");
}
