mod clipboard;
mod commands;
mod persistence;
mod state;
mod tray;
mod window;

use std::sync::{Arc, Mutex};
use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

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

pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle();
            let store = persistence::Store::open(persistence::state_path()?)?;
            let window = window::main_window(handle)?;
            let mut placement = window::Placement::default();
            window.set_always_on_top(store.snapshot.always_on_top)?;
            window::apply_mode(
                &window,
                &mut placement,
                state::WindowMode::Collapsed,
                store.snapshot.mode,
                false,
            )?;
            let auto = store.snapshot.auto_paste;
            app.manage(Arc::new(commands::WindowInteraction::default()));
            app.manage(Mutex::new(commands::Session::new(store, placement)));
            let focus_handle = handle.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::Focused(focused) = event {
                    commands::handle_focus_change(&focus_handle, *focused);
                }
            });
            tray::install(handle, auto)?;
            app.manage(clipboard::Listener::start(window, auto)?);
            install_shortcut(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::set_window_mode,
            commands::set_auto_paste,
            commands::set_always_on_top,
            commands::set_theme,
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
            commands::start_window_drag,
        ])
        .build(tauri::generate_context!())
        .expect("Failed to initialize FoldNote");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(listener) = handle.try_state::<clipboard::Listener>() {
                listener.stop();
            }
        }
    });
}
