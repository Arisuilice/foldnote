use crate::{
    clipboard::{self, Listener, Sample, WriteStamp},
    persistence::Store,
    state::{AppStateSnapshot, HistorySource, ThemeMode, WindowMode, WindowModeChangedEvent},
    tray::AutoPasteItem,
    window::{self, Placement},
};
use std::{sync::Mutex, time::Instant};
use tauri::{AppHandle, Emitter, Manager};

pub struct Session {
    store: Store,
    placement: Placement,
    suppression: Option<WriteStamp>,
}

impl Session {
    pub fn new(store: Store, placement: Placement) -> Self {
        Self {
            store,
            placement,
            suppression: None,
        }
    }
}

fn with_session<T>(
    app: &AppHandle,
    f: impl FnOnce(&mut Session) -> Result<T, String>,
) -> Result<T, String> {
    let state = app.state::<Mutex<Session>>();
    let mut session = state.lock().map_err(|_| "FoldNote state lock poisoned")?;
    f(&mut session)
}

fn edit(
    app: &AppHandle,
    f: impl FnOnce(&mut AppStateSnapshot) -> Result<(), String>,
) -> Result<AppStateSnapshot, String> {
    with_session(app, |session| {
        let mut next = session.store.snapshot.clone();
        f(&mut next)?;
        session.store.commit(next)?;
        Ok(session.store.snapshot.clone())
    })
}

fn emit_state(app: &AppHandle, snapshot: &AppStateSnapshot) -> Result<(), String> {
    app.emit("state-updated", snapshot)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_app_state(app: AppHandle) -> Result<AppStateSnapshot, String> {
    with_session(&app, |s| Ok(s.store.snapshot.clone()))
}

fn change_mode(
    app: &AppHandle,
    requested: Option<WindowMode>,
    focus: bool,
) -> Result<WindowMode, String> {
    let window = window::main_window(app)?;
    let snapshot = with_session(app, |session| {
        let previous = session.store.snapshot.mode;
        let mode = requested.unwrap_or_else(|| previous.toggled());
        let mut placement = session.placement;
        let original = window::apply_mode(&window, &mut placement, previous, mode, focus)?;
        let mut next = session.store.snapshot.clone();
        next.mode = mode;
        if let Err(e) = session.store.commit(next) {
            window::apply_rect(&window, original)
                .map_err(|rollback| format!("{e}; restoring window: {rollback}"))?;
            return Err(e);
        }
        session.placement = placement;
        Ok(session.store.snapshot.clone())
    })?;
    let mode = snapshot.mode;
    let mode_event = app.emit("window-mode-changed", WindowModeChangedEvent { mode });
    if requested.is_none() {
        emit_state(app, &snapshot)?;
    }
    mode_event.map_err(|e| e.to_string())?;
    Ok(mode)
}

pub fn toggle_mode(app: &AppHandle, focus: bool) -> Result<(), String> {
    change_mode(app, None, focus).map(|_| ())
}

#[tauri::command]
pub fn set_window_mode(app: AppHandle, mode: WindowMode) -> Result<WindowMode, String> {
    change_mode(&app, Some(mode), false)
}

pub fn change_auto_paste(app: &AppHandle, requested: Option<bool>) -> Result<bool, String> {
    let checkbox = app.state::<AutoPasteItem>();
    let snapshot = with_session(app, |session| {
        let old = session.store.snapshot.auto_paste;
        let mut next = session.store.snapshot.clone();
        next.auto_paste = requested.unwrap_or(!old);
        checkbox
            .0
            .set_checked(next.auto_paste)
            .map_err(|e| e.to_string())?;
        if let Err(e) = session.store.commit(next) {
            checkbox
                .0
                .set_checked(old)
                .map_err(|rollback| format!("{e}; restoring tray checkbox: {rollback}"))?;
            return Err(e);
        }
        app.state::<Listener>()
            .set_enabled(session.store.snapshot.auto_paste);
        Ok(session.store.snapshot.clone())
    })?;
    emit_state(app, &snapshot)?;
    Ok(snapshot.auto_paste)
}

#[tauri::command]
pub fn set_auto_paste(app: AppHandle, enabled: bool) -> Result<bool, String> {
    change_auto_paste(&app, Some(enabled))
}

#[tauri::command]
pub fn set_always_on_top(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let window = window::main_window(&app)?;
    let snapshot = with_session(&app, |session| {
        let old = session.store.snapshot.always_on_top;
        window
            .set_always_on_top(enabled)
            .map_err(|e| e.to_string())?;
        let mut next = session.store.snapshot.clone();
        next.always_on_top = enabled;
        if let Err(e) = session.store.commit(next) {
            window
                .set_always_on_top(old)
                .map_err(|rollback| format!("{e}; restoring pin setting: {rollback}"))?;
            return Err(e);
        }
        Ok(session.store.snapshot.clone())
    })?;
    emit_state(&app, &snapshot)?;
    Ok(enabled)
}

#[tauri::command]
pub fn set_theme(app: AppHandle, theme: ThemeMode) -> Result<ThemeMode, String> {
    let snapshot = edit(&app, |s| {
        s.theme = theme;
        Ok(())
    })?;
    emit_state(&app, &snapshot)?;
    Ok(theme)
}

#[tauri::command]
pub fn save_content(app: AppHandle, content: String) -> Result<AppStateSnapshot, String> {
    edit(&app, |s| {
        s.content = content;
        Ok(())
    })
}

#[tauri::command]
pub fn paste_from_clipboard(app: AppHandle) -> Result<AppStateSnapshot, String> {
    let sample = clipboard::read()?
        .filter(|s| !s.content.trim().is_empty())
        .ok_or(clipboard::NO_TEXT)?;
    edit(&app, |s| {
        s.replace_from_clipboard(sample.content, HistorySource::Manual);
        Ok(())
    })
}

fn write_clipboard(
    app: &AppHandle,
    content: String,
    cut: bool,
) -> Result<AppStateSnapshot, String> {
    let owner = app.state::<Listener>().hwnd;
    with_session(app, |session| {
        clipboard::write(owner, &content, &mut session.suppression)?;
        let mut next = session.store.snapshot.clone();
        if cut {
            next.cut(&content);
        } else {
            next.content = content;
        }
        session.store.commit(next)?;
        Ok(session.store.snapshot.clone())
    })
}

#[tauri::command]
pub fn copy_to_clipboard(app: AppHandle, content: String) -> Result<AppStateSnapshot, String> {
    write_clipboard(&app, content, false)
}

#[tauri::command]
pub fn cut_to_clipboard(app: AppHandle, content: String) -> Result<AppStateSnapshot, String> {
    write_clipboard(&app, content, true)
}

#[tauri::command]
pub fn restore_history_item(app: AppHandle, id: String) -> Result<AppStateSnapshot, String> {
    edit(&app, |s| s.restore(&id))
}

#[tauri::command]
pub fn clear_history(app: AppHandle) -> Result<AppStateSnapshot, String> {
    edit(&app, |s| {
        s.history.clear();
        Ok(())
    })
}

#[tauri::command]
pub fn start_window_drag(app: AppHandle) -> Result<(), String> {
    window::main_window(&app)?
        .start_dragging()
        .map_err(|e| e.to_string())
}

pub fn capture(app: &AppHandle, sample: Sample) -> Result<(), String> {
    let update = with_session(app, |session| {
        if !session.store.snapshot.auto_paste
            || (sample.sequence != 0 && sample.sequence != clipboard::sequence())
            || session
                .suppression
                .as_ref()
                .is_some_and(|s| s.suppresses(&sample, Instant::now()))
        {
            return Ok(None);
        }
        let mut next = session.store.snapshot.clone();
        let Some(event) = next.replace_from_clipboard(sample.content, HistorySource::Auto) else {
            return Ok(None);
        };
        session.store.commit(next)?;
        Ok(Some((event, session.store.snapshot.clone())))
    })?;
    if let Some((event, snapshot)) = update {
        let captured = app.emit("clipboard-captured", &event);
        emit_state(app, &snapshot)?;
        captured.map_err(|e| e.to_string())?;
    }
    Ok(())
}
