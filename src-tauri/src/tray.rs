use crate::commands;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

pub struct AutoPasteItem(pub CheckMenuItem<Wry>);

pub struct MiniCapsuleItem(pub CheckMenuItem<Wry>);

pub fn install(
    app: &AppHandle,
    auto_paste: bool,
    mini_capsule: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let toggle = MenuItem::with_id(
        app,
        "toggle",
        "Toggle Expand / Collapse",
        true,
        None::<&str>,
    )?;
    let auto = CheckMenuItem::with_id(
        app,
        "auto",
        "Toggle Auto-Paste",
        true,
        auto_paste,
        None::<&str>,
    )?;
    let mini = CheckMenuItem::with_id(
        app,
        "mini",
        "Mini Capsule Mode",
        true,
        mini_capsule,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit FoldNote", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle, &auto, &mini, &quit])?;
    let icon = app
        .default_window_icon()
        .ok_or("FoldNote app icon missing")?;
    TrayIconBuilder::with_id("foldnote")
        .icon(icon.clone())
        .tooltip("FoldNote")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let action = match event.id.as_ref() {
                "toggle" => commands::toggle_mode(app, true),
                "auto" => commands::change_auto_paste(app, None).map(|_| ()),
                "mini" => commands::change_mini_capsule(app, None).map(|_| ()),
                "quit" => {
                    app.exit(0);
                    Ok(())
                }
                _ => return,
            };
            if let Err(e) = action {
                eprintln!("Tray action: {e}");
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Err(e) = commands::toggle_mode(tray.app_handle(), true) {
                    eprintln!("Tray click: {e}");
                }
            }
        })
        .build(app)?;
    app.manage(AutoPasteItem(auto));
    app.manage(MiniCapsuleItem(mini));
    Ok(())
}
