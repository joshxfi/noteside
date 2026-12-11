// Noteside desktop backend.
//
// Files-as-truth: notes are plain Markdown files in a user-chosen notebook folder.
// A rebuildable in-memory index (see `state`/`notebook`) powers listing + search —
// no database, kept fully in memory and fast at any realistic notebook size.
//
// The window is decorationless; the React titlebar drives close/minimize/maximize
// through the core window APIs authorized in `capabilities/default.json`.

mod commands;
mod error;
pub mod frecency;
pub mod models;
pub mod notebook;
mod removal;
pub mod search;
mod state;
mod watcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    // Single-instance must be registered first: focus the existing window if a
    // second launch is attempted (also avoids two instances racing on the notebook).
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            use tauri::Manager;
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_focus();
            }
        }));
        // In-app updates: the updater downloads and installs a signed bundle
        // (see plugins.updater in tauri.conf.json), the process plugin relaunches.
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .manage(state::AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::open_notebook,
            commands::create_notebook,
            commands::current_notebook,
            commands::list_notes,
            commands::read_note,
            commands::preview_note,
            commands::save_note,
            commands::create_note,
            commands::rename_note,
            commands::retitle_note,
            commands::duplicate_note,
            commands::reveal_note,
            commands::set_note_pinned,
            commands::delete_note,
            commands::list_folders,
            commands::move_note,
            commands::create_folder,
            commands::rename_folder,
            commands::delete_folder,
            commands::folder_contents_of,
            commands::record_open,
            commands::search_files,
            commands::search_content,
            commands::can_self_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
