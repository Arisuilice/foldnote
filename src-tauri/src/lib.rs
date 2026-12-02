pub mod archive_git;
pub mod autostart;
#[cfg(windows)]
mod clipboard;
#[cfg(windows)]
mod commands;
pub mod ipc_protocol;
#[cfg(windows)]
mod ipc_server;
pub mod notebook;
pub mod persistence;
pub mod plugins;
pub mod skins;
pub mod state;
#[cfg(windows)]
mod tray;
#[cfg(windows)]
mod window;

#[cfg(windows)]
use std::sync::{Arc, Mutex};
#[cfg(windows)]
use tauri::{Manager, RunEvent, WindowEvent};
#[cfg(windows)]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(windows)]
fn install_shortcut(app: &tauri::AppHandle) {
    let register = || -> Result<(), Box<dyn std::error::Error>> {
        app.plugin(tauri_plugin_global_shortcut::Builder::new().build())?;
        let shortcut = Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::Space);
        app.global_shortcut()
            .on_shortcut(shortcut, |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    if let Err(e) = commands::toggle_mode(app, false) {
                        eprintln!("Global shortcut: {e}");
                    }
                }
            })?;
        Ok(())
    };
    if let Err(e) = register() {
        eprintln!("Warning: Alt+Shift+Space is unavailable: {e}");
    }
}

#[cfg(windows)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle();
            let dir = persistence::data_dir()?;
            let started = std::time::Instant::now();
            let mut book = loop {
                if let Some(book) = notebook::Notebook::try_open(&dir)? {
                    break book;
                }
                if started.elapsed() > std::time::Duration::from_secs(5) {
                    return Err("FoldNote data directory is already in use".into());
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            };
            let mut next = book.store.snapshot.clone();
            if let Ok(enabled) = autostart::is_enabled() {
                next.launch_at_startup = enabled;
            }
            match skins::list_all_skins(&dir, &next.enabled_plugins) {
                Ok(skins) => skins::sync_active_skin(&mut next, &skins),
                Err(e) => eprintln!("Loading skins: {e}"),
            }
            book.store.commit(next)?;
            let store = &book.store;
            let mini = store.snapshot.mini_capsule;
            let window = window::main_window(handle)?;
            let mode = store.snapshot.mode;
            let placement = window::place_at_startup(&window, mode, mini)?;
            window.set_always_on_top(store.snapshot.always_on_top)?;
            let auto = store.snapshot.auto_paste;
            app.manage(Arc::new(commands::WindowInteraction::default()));
            app.manage(Mutex::new(commands::Session::new(book, placement)));
            let focus_handle = handle.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::Focused(focused) = event {
                    commands::handle_focus_change(&focus_handle, *focused);
                }
            });
            tray::install(handle, auto, mini)?;
            app.manage(clipboard::Listener::start(window.clone(), auto)?);
            app.manage(ipc_server::Server::start(handle.clone(), dir)?);
            install_shortcut(handle);
            window.show()?;
            if mode != state::WindowMode::Collapsed {
                window.set_focus()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::set_window_mode,
            commands::set_auto_paste,
            commands::set_always_on_top,
            commands::set_theme,
            commands::list_skins,
            commands::set_skin,
            commands::save_custom_skin,
            commands::delete_custom_skin,
            commands::import_skin_json,
            commands::export_skin_json,
            commands::list_installed_plugins,
            commands::list_marketplace_plugins,
            commands::install_marketplace_plugin,
            commands::install_local_plugin,
            commands::uninstall_plugin,
            commands::set_plugin_enabled,
            commands::reload_plugins,
            commands::scaffold_plugin,
            commands::get_plugin_source,
            commands::save_plugin_source,
            commands::get_plugin_storage,
            commands::set_plugin_storage,
            commands::open_data_subdir,
            commands::save_content,
            commands::paste_from_clipboard,
            commands::copy_to_clipboard,
            commands::cut_to_clipboard,
            commands::restore_history_item,
            commands::clear_history,
            commands::archive_note,
            commands::restore_archive_item,
            commands::delete_archive_item,
            commands::copy_archive_item,
            commands::copy_plain_text,
            commands::archive_history_item,
            commands::start_window_drag,
            commands::clear_content,
            commands::update_archive_item,
            commands::detach_active_archive,
            commands::get_archive_history,
            commands::get_archive_revision_content,
            commands::get_archive_diff,
            commands::rollback_archive_item,
            commands::set_launch_at_startup,
            commands::set_mini_capsule,
            commands::get_runtime_info,
        ])
        .build(tauri::generate_context!())
        .expect("Failed to initialize FoldNote");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(server) = handle.try_state::<ipc_server::Server>() {
                server.stop();
            }
            if let Some(listener) = handle.try_state::<clipboard::Listener>() {
                listener.stop();
            }
        }
    });
}

#[cfg(not(windows))]
pub fn run() {
    eprintln!("The FoldNote desktop window requires Windows.");
}
