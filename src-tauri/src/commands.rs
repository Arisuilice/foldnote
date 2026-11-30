use crate::{
    archive_git::{ArchiveDiff, ArchiveRevision},
    autostart,
    clipboard::{self, Listener, Sample, WriteStamp},
    ipc_protocol::IpcCommand,
    ipc_server::Server,
    notebook::Notebook,
    persistence,
    state::{AppStateSnapshot, HistorySource, ThemeMode, WindowMode, WindowModeChangedEvent},
    tray::{AutoPasteItem, MiniCapsuleItem},
    window::{self, Placement},
};
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

const BLUR_COLLAPSE_DELAY: Duration = Duration::from_millis(120);
const MODE_CHANGE_BLUR_GRACE: Duration = Duration::from_millis(250);
const DRAG_END_BLUR_GRACE: Duration = Duration::from_millis(150);
const DRAG_POLL_INTERVAL: Duration = Duration::from_millis(16);
const DRAG_SETTLE_DELAY: Duration = Duration::from_millis(35);
const MAX_DRAG_WAIT: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct WindowInteraction {
    drag_token: AtomicU64,
    dragging: AtomicBool,
    blur_token: AtomicU64,
    suppress_blur_until: Mutex<Option<Instant>>,
}

impl WindowInteraction {
    fn begin_drag(&self) -> u64 {
        self.blur_token.fetch_add(1, Ordering::AcqRel);
        self.dragging.store(true, Ordering::Release);
        self.drag_token.fetch_add(1, Ordering::AcqRel) + 1
    }

    fn finish_drag(&self, token: u64) -> bool {
        if self.drag_token.load(Ordering::Acquire) != token {
            return false;
        }
        self.dragging.store(false, Ordering::Release);
        self.suppress_blur_for(DRAG_END_BLUR_GRACE);
        true
    }

    fn current_drag_token(&self) -> u64 {
        self.drag_token.load(Ordering::Acquire)
    }

    fn is_dragging(&self) -> bool {
        self.dragging.load(Ordering::Acquire)
    }

    fn next_blur_token(&self) -> u64 {
        self.blur_token.fetch_add(1, Ordering::AcqRel) + 1
    }

    fn current_blur_token(&self) -> u64 {
        self.blur_token.load(Ordering::Acquire)
    }

    fn suppress_blur_for(&self, duration: Duration) {
        self.blur_token.fetch_add(1, Ordering::AcqRel);
        if let Ok(mut guard) = self.suppress_blur_until.lock() {
            let until = Instant::now() + duration;
            *guard = Some(match *guard {
                Some(existing) if existing > until => existing,
                _ => until,
            });
        }
    }

    fn is_blur_suppressed(&self) -> bool {
        self.suppress_blur_until
            .lock()
            .ok()
            .and_then(|guard| *guard)
            .is_some_and(|until| Instant::now() < until)
    }
}

pub struct Session {
    book: Notebook,
    placement: Placement,
    suppression: Option<WriteStamp>,
}

impl Session {
    pub fn new(book: Notebook, placement: Placement) -> Self {
        Self {
            book,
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
    session.book.recover()?;
    f(&mut session)
}

fn edit(
    app: &AppHandle,
    f: impl FnOnce(&mut AppStateSnapshot) -> Result<(), String>,
) -> Result<AppStateSnapshot, String> {
    with_session(app, |session| {
        let mut next = session.book.store.snapshot.clone();
        f(&mut next)?;
        session.book.store.commit(next)?;
        Ok(session.book.store.snapshot.clone())
    })
}

fn emit_state(app: &AppHandle, snapshot: &AppStateSnapshot) -> Result<(), String> {
    app.emit("state-updated", snapshot)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_app_state(app: AppHandle) -> Result<AppStateSnapshot, String> {
    with_session(&app, |s| Ok(s.book.store.snapshot.clone()))
}

fn change_mode(
    app: &AppHandle,
    requested: Option<WindowMode>,
    focus: bool,
) -> Result<WindowMode, String> {
    let window = window::main_window(app)?;
    if let Some(interaction) = app.try_state::<Arc<WindowInteraction>>() {
        interaction.suppress_blur_for(MODE_CHANGE_BLUR_GRACE);
    }
    let snapshot = with_session(app, |session| {
        let previous = session.book.store.snapshot.mode;
        let mode = requested.unwrap_or_else(|| previous.toggled());
        let mut placement = session.placement;
        let original = window::apply_mode(
            &window,
            &mut placement,
            previous,
            mode,
            session.book.store.snapshot.mini_capsule,
            focus || mode != WindowMode::Collapsed,
        )?;
        let mut next = session.book.store.snapshot.clone();
        next.mode = mode;
        if let Err(e) = session.book.store.commit(next) {
            window::apply_rect(&window, original)
                .map_err(|rollback| format!("{e}; restoring window: {rollback}"))?;
            return Err(e);
        }
        session.placement = placement;
        Ok(session.book.store.snapshot.clone())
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
        let old = session.book.store.snapshot.auto_paste;
        let mut next = session.book.store.snapshot.clone();
        next.auto_paste = requested.unwrap_or(!old);
        checkbox
            .0
            .set_checked(next.auto_paste)
            .map_err(|e| e.to_string())?;
        if let Err(e) = session.book.store.commit(next) {
            checkbox
                .0
                .set_checked(old)
                .map_err(|rollback| format!("{e}; restoring tray checkbox: {rollback}"))?;
            return Err(e);
        }
        app.state::<Listener>()
            .set_enabled(session.book.store.snapshot.auto_paste);
        Ok(session.book.store.snapshot.clone())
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
        let old = session.book.store.snapshot.always_on_top;
        window
            .set_always_on_top(enabled)
            .map_err(|e| e.to_string())?;
        let mut next = session.book.store.snapshot.clone();
        next.always_on_top = enabled;
        if let Err(e) = session.book.store.commit(next) {
            window
                .set_always_on_top(old)
                .map_err(|rollback| format!("{e}; restoring pin setting: {rollback}"))?;
            return Err(e);
        }
        Ok(session.book.store.snapshot.clone())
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
        let mut next = session.book.store.snapshot.clone();
        if cut {
            next.cut(&content);
        } else {
            next.content = content;
        }
        session.book.store.commit(next)?;
        Ok(session.book.store.snapshot.clone())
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
pub fn archive_note(
    app: AppHandle,
    content: String,
    message: Option<String>,
    create_new: Option<bool>,
) -> Result<AppStateSnapshot, String> {
    change_archive(&app, |book| {
        book.archive_note(&content, message.as_deref(), create_new == Some(true))
    })
}

fn change_archive(
    app: &AppHandle,
    f: impl FnOnce(&mut Notebook) -> Result<(), String>,
) -> Result<AppStateSnapshot, String> {
    let snapshot = with_session(app, |s| {
        f(&mut s.book)?;
        Ok(s.book.store.snapshot.clone())
    })?;
    emit_state(app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
pub fn clear_content(app: AppHandle) -> Result<AppStateSnapshot, String> {
    change_archive(&app, |b| b.execute(IpcCommand::Clear).map(|_| ()))
}

#[tauri::command]
pub fn update_archive_item(
    app: AppHandle,
    id: String,
    content: String,
    message: Option<String>,
) -> Result<AppStateSnapshot, String> {
    change_archive(&app, |b| {
        b.execute(IpcCommand::ArchiveSave {
            id: Some(id),
            content,
            message,
        })
        .map(|_| ())
    })
}
#[tauri::command]
pub fn detach_active_archive(app: AppHandle) -> Result<AppStateSnapshot, String> {
    let snapshot = edit(&app, |s| {
        s.active_archive_id = None;
        Ok(())
    })?;
    emit_state(&app, &snapshot)?;
    Ok(snapshot)
}
#[tauri::command]
pub fn get_archive_history(app: AppHandle, id: String) -> Result<Vec<ArchiveRevision>, String> {
    with_session(&app, |s| s.book.archives.list_revisions(&id))
}
#[tauri::command]
pub fn get_archive_revision_content(
    app: AppHandle,
    id: String,
    hash: String,
) -> Result<String, String> {
    with_session(&app, |s| s.book.archives.read_revision(&id, &hash))
}
#[tauri::command]
pub fn get_archive_diff(
    app: AppHandle,
    id: String,
    hash: String,
    compare_to: Option<String>,
) -> Result<ArchiveDiff, String> {
    with_session(&app, |s| {
        s.book
            .archives
            .diff_revision(&id, &hash, compare_to.as_deref())
    })
}
#[tauri::command]
pub fn rollback_archive_item(
    app: AppHandle,
    id: String,
    hash: String,
) -> Result<AppStateSnapshot, String> {
    change_archive(&app, |b| {
        b.execute(IpcCommand::ArchiveRollback { id, rev: hash })
            .map(|_| ())
    })
}

#[tauri::command]
pub fn set_launch_at_startup(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let snapshot = with_session(&app, |s| {
        let old = autostart::is_enabled()?;
        autostart::set_enabled(enabled)?;
        let mut next = s.book.store.snapshot.clone();
        next.launch_at_startup = enabled;
        if let Err(e) = s.book.store.commit(next) {
            autostart::set_enabled(old)
                .map_err(|rollback| format!("{e}; restoring startup setting: {rollback}"))?;
            return Err(e);
        }
        Ok(s.book.store.snapshot.clone())
    })?;
    emit_state(&app, &snapshot)?;
    Ok(enabled)
}

pub fn change_mini_capsule(app: &AppHandle, requested: Option<bool>) -> Result<bool, String> {
    let window = window::main_window(app)?;
    let checkbox = app.state::<MiniCapsuleItem>();
    let snapshot = with_session(app, |s| {
        let mut next = s.book.store.snapshot.clone();
        let old = next.mini_capsule;
        next.mini_capsule = requested.unwrap_or(!old);
        let mut placement = s.placement;
        checkbox
            .0
            .set_checked(next.mini_capsule)
            .map_err(|e| e.to_string())?;
        let mut original = None;
        let result = (|| {
            if next.mode == WindowMode::Collapsed {
                original = Some(window::apply_collapsed_size(
                    &window,
                    &mut placement,
                    next.mini_capsule,
                )?);
            }
            s.book.store.commit(next)
        })();
        if let Err(e) = result {
            let check = checkbox.0.set_checked(old);
            if let Some(rect) = original {
                window::apply_rect(&window, rect)
                    .map_err(|r| format!("{e}; restoring geometry: {r}"))?;
            }
            check.map_err(|r| format!("{e}; restoring checkbox: {r}"))?;
            return Err(e);
        }
        s.placement = placement;
        Ok(s.book.store.snapshot.clone())
    })?;
    emit_state(app, &snapshot)?;
    Ok(snapshot.mini_capsule)
}
#[tauri::command]
pub fn set_mini_capsule(app: AppHandle, enabled: bool) -> Result<bool, String> {
    change_mini_capsule(&app, Some(enabled))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfoSummary {
    ipc_port: Option<u16>,
    ipc_active: bool,
    data_dir: std::path::PathBuf,
    archive_repo_dir: std::path::PathBuf,
    git_backend: &'static str,
}
#[tauri::command]
pub fn get_runtime_info(app: AppHandle) -> Result<RuntimeInfoSummary, String> {
    let ipc_port = app
        .try_state::<Server>()
        .filter(|s| s.is_active())
        .map(|s| s.port());
    Ok(RuntimeInfoSummary {
        ipc_port,
        ipc_active: ipc_port.is_some(),
        data_dir: persistence::data_dir().map_err(|e| e.to_string())?,
        archive_repo_dir: persistence::archive_repo_dir().map_err(|e| e.to_string())?,
        git_backend: with_session(&app, |s| Ok(s.book.archives.backend_kind()))?,
    })
}

pub(crate) fn execute_ipc(
    app: &AppHandle,
    command: IpcCommand,
) -> Result<serde_json::Value, String> {
    if let IpcCommand::SetAutoPaste { enabled } = command {
        return Ok(serde_json::json!({"enabled":change_auto_paste(app,Some(enabled))?}));
    }
    let requested = match &command {
        IpcCommand::SetMode { mode, focus } => Some((Some(*mode), *focus)),
        IpcCommand::Write { open, focus, .. } if open.is_some() || *focus => Some((*open, *focus)),
        _ => None,
    };
    let (outcome, snapshot) = with_session(app, |session| {
        let mut placement = session.placement;
        let geometry = if let Some((target, focus)) = requested {
            app.state::<Arc<WindowInteraction>>()
                .suppress_blur_for(MODE_CHANGE_BLUR_GRACE);
            let window = window::main_window(app)?;
            if let Some(mode) = target {
                let old = &session.book.store.snapshot;
                let rect = window::apply_mode(
                    &window,
                    &mut placement,
                    old.mode,
                    mode,
                    old.mini_capsule,
                    focus,
                )?;
                Some((window, rect))
            } else {
                window
                    .show()
                    .and_then(|_| window.set_focus())
                    .map_err(|e| e.to_string())?;
                None
            }
        } else {
            None
        };
        match session.book.execute(command) {
            Ok(result) => {
                session.placement = placement;
                let snapshot = result.changed.then(|| session.book.store.snapshot.clone());
                Ok((result, snapshot))
            }
            Err(e) => {
                if let Some((window, rect)) = geometry {
                    window::apply_rect(&window, rect)
                        .map_err(|r| format!("{e}; restoring window: {r}"))?;
                }
                Err(e)
            }
        }
    })?;
    if let Some(s) = snapshot {
        if requested.is_some_and(|(mode, _)| mode.is_some()) {
            app.emit(
                "window-mode-changed",
                WindowModeChangedEvent { mode: s.mode },
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(event) = outcome.event {
            app.emit("cli-content-received", event)
                .map_err(|e| e.to_string())?;
        }
        emit_state(app, &s)?;
    }
    Ok(outcome.data)
}

#[tauri::command]
pub fn restore_archive_item(app: AppHandle, id: String) -> Result<AppStateSnapshot, String> {
    edit(&app, |s| s.restore_archive(&id))
}

#[tauri::command]
pub fn delete_archive_item(app: AppHandle, id: String) -> Result<AppStateSnapshot, String> {
    change_archive(&app, |b| b.delete(&id))
}

// Auxiliary clipboard writes must use the listener's suppression stamp too.
#[tauri::command]
pub fn copy_plain_text(app: AppHandle, content: String) -> Result<(), String> {
    let owner = app.state::<Listener>().hwnd;
    with_session(&app, |s| {
        clipboard::write(owner, &content, &mut s.suppression)
    })
}

#[tauri::command]
pub fn archive_history_item(app: AppHandle, id: String) -> Result<AppStateSnapshot, String> {
    change_archive(&app, |book| {
        let snapshot = &book.store.snapshot;
        let content = &snapshot
            .history
            .iter()
            .find(|item| item.id == id)
            .ok_or("History item not found")?
            .content;
        if snapshot
            .archives
            .iter()
            .any(|item| item.content == *content)
        {
            return Ok(());
        }
        book.execute(IpcCommand::ArchiveSave {
            content: content.clone(),
            id: None,
            message: None,
        })
        .map(|_| ())
    })
}

#[tauri::command]
pub fn copy_archive_item(app: AppHandle, id: String) -> Result<(), String> {
    let owner = app.state::<Listener>().hwnd;
    with_session(&app, |session| {
        let content = session
            .book
            .store
            .snapshot
            .archives
            .iter()
            .find(|a| a.id == id)
            .ok_or("Archive item not found")?
            .content
            .clone();
        clipboard::write(owner, &content, &mut session.suppression)
    })
}

fn snap_after_drag(app: &AppHandle) -> Result<(), String> {
    let window = window::main_window(app)?;
    with_session(app, |session| {
        let mode = session.book.store.snapshot.mode;
        let _ = window::snap_to_sides(&window, &mut session.placement, mode)?;
        Ok(())
    })
}

#[tauri::command]
pub fn start_window_drag(app: AppHandle) -> Result<(), String> {
    let interaction = app.state::<Arc<WindowInteraction>>().inner().clone();
    let token = interaction.begin_drag();
    if let Err(e) = window::main_window(&app)?.start_dragging() {
        interaction.finish_drag(token);
        return Err(e.to_string());
    }
    let app_handle = app.clone();
    let _ = thread::Builder::new()
        .name("foldnote-snap".into())
        .spawn(move || {
            let started = Instant::now();
            while window::is_mouse_button_down() && started.elapsed() < MAX_DRAG_WAIT {
                if interaction.current_drag_token() != token {
                    return;
                }
                thread::sleep(DRAG_POLL_INTERVAL);
            }
            thread::sleep(DRAG_SETTLE_DELAY);
            if !interaction.finish_drag(token) {
                return;
            }
            if let Err(e) = snap_after_drag(&app_handle) {
                eprintln!("Edge snap: {e}");
            }
        });
    Ok(())
}

pub fn handle_focus_change(app: &AppHandle, focused: bool) {
    let Some(interaction) = app.try_state::<Arc<WindowInteraction>>() else {
        return;
    };
    let interaction = interaction.inner().clone();
    let token = interaction.next_blur_token();
    if focused || interaction.is_dragging() || interaction.is_blur_suppressed() {
        return;
    }
    let app_handle = app.clone();
    let _ = thread::Builder::new()
        .name("foldnote-blur-collapse".into())
        .spawn(move || {
            thread::sleep(BLUR_COLLAPSE_DELAY);
            if interaction.current_blur_token() != token
                || interaction.is_dragging()
                || interaction.is_blur_suppressed()
            {
                return;
            }
            let Ok(window) = window::main_window(&app_handle) else {
                return;
            };
            if window.is_focused().unwrap_or(false) {
                return;
            }
            let should_collapse = with_session(&app_handle, |session| {
                Ok(session.book.store.snapshot.mode != WindowMode::Collapsed)
            })
            .unwrap_or(false);
            if should_collapse {
                if let Err(e) = change_mode(&app_handle, Some(WindowMode::Collapsed), false) {
                    eprintln!("Auto-collapse on blur: {e}");
                }
            }
        });
}

pub fn capture(app: &AppHandle, sample: Sample) -> Result<(), String> {
    let update = with_session(app, |session| {
        if !session.book.store.snapshot.auto_paste
            || (sample.sequence != 0 && sample.sequence != clipboard::sequence())
            || session
                .suppression
                .as_ref()
                .is_some_and(|s| s.suppresses(&sample, Instant::now()))
        {
            return Ok(None);
        }
        let mut next = session.book.store.snapshot.clone();
        let event = next.replace_from_clipboard(sample.content, HistorySource::Auto);
        if event.is_none() && next == session.book.store.snapshot {
            return Ok(None);
        };
        session.book.store.commit(next)?;
        Ok(Some((event, session.book.store.snapshot.clone())))
    })?;
    if let Some((event, snapshot)) = update {
        let captured = event
            .map(|event| app.emit("clipboard-captured", &event))
            .transpose();
        emit_state(app, &snapshot)?;
        captured.map_err(|e| e.to_string())?;
    }
    Ok(())
}
