use sha2::{Digest, Sha256};
use std::{
    io, ptr, slice,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{GlobalFree, HGLOBAL, HWND},
    System::{
        DataExchange::{
            AddClipboardFormatListener, CloseClipboard, EmptyClipboard, GetClipboardData,
            GetClipboardOwner, GetClipboardSequenceNumber, IsClipboardFormatAvailable,
            OpenClipboard, RemoveClipboardFormatListener, SetClipboardData,
        },
        Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE},
    },
    UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, DispatchMessageW, GetMessageW, GetWindowThreadProcessId,
        PostMessageW, TranslateMessage, HWND_MESSAGE, MSG, WM_APP, WM_CLIPBOARDUPDATE,
    },
};

const CF_UNICODETEXT: u32 = 13;
const QUIET_PERIOD: Duration = Duration::from_millis(1500);
const STOP_LISTENER: u32 = WM_APP + 1;
pub const NO_TEXT: &str = "Clipboard does not contain text";

pub struct WriteStamp {
    hash: [u8; 32],
    before: u32,
    after: Option<u32>,
    deadline: Instant,
}

impl WriteStamp {
    fn begin(content: &str, before: u32, now: Instant) -> Self {
        Self {
            hash: Sha256::digest(content.as_bytes()).into(),
            before,
            after: None,
            deadline: now + QUIET_PERIOD,
        }
    }

    pub fn suppresses(&self, sample: &Sample, now: Instant) -> bool {
        let exact = sample.sequence != 0
            && sample.sequence != self.before
            && self.after == Some(sample.sequence);
        // A clipboard manager can immediately republish the same text with a new
        // owner and sequence. Exact attribution also catches late notifications.
        (now < self.deadline || exact || sample.owner_process == std::process::id())
            && self.hash == <[u8; 32]>::from(Sha256::digest(sample.content.as_bytes()))
    }
}

pub struct Sample {
    pub content: String,
    pub sequence: u32,
    owner_process: u32,
}

impl Sample {
    fn is_editor_selection(&self, browser_process: u32) -> bool {
        browser_process != 0 && self.owner_process == browser_process
    }
}

pub fn sequence() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

fn last_error(operation: &str) -> String {
    format!("{operation}: {}", io::Error::last_os_error())
}

struct Open;

impl Open {
    fn acquire(owner: HWND) -> Result<Self, String> {
        for attempt in 0..=5 {
            if unsafe { OpenClipboard(owner) } != 0 {
                return Ok(Self);
            }
            if attempt == 5 {
                return Err(last_error("Opening clipboard"));
            }
            thread::sleep(Duration::from_millis(20));
        }
        unreachable!()
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        unsafe { CloseClipboard() };
    }
}

pub fn read() -> Result<Option<Sample>, String> {
    let _open = Open::acquire(ptr::null_mut())?;
    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
            return Ok(None);
        }
        let handle = GetClipboardData(CF_UNICODETEXT);
        if handle.is_null() {
            return Err(last_error("Reading Unicode clipboard data"));
        }
        let bytes = GlobalSize(handle);
        if bytes < 2 || bytes > isize::MAX as usize {
            return Ok(None);
        }
        let data = GlobalLock(handle).cast::<u16>();
        if data.is_null() {
            return Err(last_error("Locking Unicode clipboard data"));
        }
        // The clipboard remains open and its HGLOBAL locked throughout this bounded read.
        let units = slice::from_raw_parts(data, bytes / 2);
        let content = units
            .iter()
            .position(|&c| c == 0)
            .and_then(|len| String::from_utf16(&units[..len]).ok());
        GlobalUnlock(handle);
        Ok(content.map(|content| {
            let mut owner_process = 0;
            let owner = GetClipboardOwner();
            if !owner.is_null() {
                GetWindowThreadProcessId(owner, &mut owner_process);
            }
            Sample {
                content,
                sequence: sequence(),
                owner_process,
            }
        }))
    }
}

struct UnicodeBlock(HGLOBAL);

impl UnicodeBlock {
    fn new(text: &str) -> Result<Self, String> {
        if text.contains('\0') {
            return Err("Windows clipboard text cannot contain a NUL character".into());
        }
        let units: Vec<u16> = text.encode_utf16().chain(Some(0)).collect();
        unsafe {
            let handle = GlobalAlloc(GMEM_MOVEABLE, std::mem::size_of_val(units.as_slice()));
            if handle.is_null() {
                return Err(last_error("Allocating clipboard text"));
            }
            let block = Self(handle);
            let data = GlobalLock(handle).cast::<u16>();
            if data.is_null() {
                return Err(last_error("Locking clipboard allocation"));
            }
            ptr::copy_nonoverlapping(units.as_ptr(), data, units.len());
            GlobalUnlock(handle);
            Ok(block)
        }
    }
}

impl Drop for UnicodeBlock {
    fn drop(&mut self) {
        unsafe { GlobalFree(self.0) };
    }
}

pub fn write(owner: usize, text: &str, suppression: &mut Option<WriteStamp>) -> Result<(), String> {
    let block = UnicodeBlock::new(text)?;
    let open = Open::acquire(owner as HWND)?;
    let previous = suppression.replace(WriteStamp::begin(text, sequence(), Instant::now()));
    unsafe {
        if EmptyClipboard() == 0 || SetClipboardData(CF_UNICODETEXT, block.0).is_null() {
            let err = last_error("Writing Unicode clipboard data");
            *suppression = previous;
            return Err(err);
        }
        // SetClipboardData transferred the allocation to Windows.
        std::mem::forget(block);
        let while_locked = sequence();
        drop(open);
        let after_close = sequence();
        if let Some(stamp) = suppression.as_mut() {
            stamp.after = Some(if GetClipboardOwner() as usize == owner {
                after_close
            } else {
                while_locked
            });
        }
    }
    Ok(())
}

pub struct Listener {
    // Opaque HWND value. Its creating thread alone destroys it. Other threads use it
    // as the clipboard owner or post a shutdown message, both supported by Win32.
    pub hwnd: usize,
    enabled: Arc<AtomicBool>,
    worker: Mutex<Option<JoinHandle<()>>>,
}

impl Listener {
    pub fn start(window: WebviewWindow, auto_paste: bool) -> Result<Self, String> {
        let (ready, started) = mpsc::sync_channel(1);
        let enabled = Arc::new(AtomicBool::new(auto_paste));
        let watching = enabled.clone();
        let worker = thread::Builder::new()
            .name("foldnote-clipboard".into())
            .spawn(move || {
                // STATIC is a predefined system window class. Clipboard notifications are posted
                // messages, so the owning thread can consume them directly in its message pump.
                let hwnd = unsafe {
                    CreateWindowExW(
                        0,
                        windows_sys::w!("STATIC"),
                        ptr::null(),
                        0,
                        0,
                        0,
                        0,
                        0,
                        HWND_MESSAGE,
                        ptr::null_mut(),
                        ptr::null_mut(),
                        ptr::null(),
                    )
                };
                if hwnd.is_null() {
                    let _ = ready.send(Err(last_error("Creating clipboard listener window")));
                    return;
                }
                if unsafe { AddClipboardFormatListener(hwnd) } == 0 {
                    let _ = ready.send(Err(last_error("Registering clipboard listener")));
                } else {
                    if ready.send(Ok(hwnd as usize)).is_ok() {
                        pump(hwnd, &window, &watching);
                    }
                    unsafe { RemoveClipboardFormatListener(hwnd) };
                }
                unsafe { DestroyWindow(hwnd) };
            })
            .map_err(|e| e.to_string())?;
        match started.recv().map_err(|e| e.to_string()).and_then(|v| v) {
            Ok(hwnd) => Ok(Self {
                hwnd,
                enabled,
                worker: Mutex::new(Some(worker)),
            }),
            Err(e) => {
                let _ = worker.join();
                Err(e)
            }
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Release);
    }

    pub fn stop(&self) {
        if let Some(worker) = self.worker.lock().unwrap_or_else(|e| e.into_inner()).take() {
            unsafe { PostMessageW(self.hwnd as HWND, STOP_LISTENER, 0, 0) };
            let _ = worker.join();
        }
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.stop();
    }
}

fn pump(hwnd: HWND, window: &WebviewWindow, enabled: &AtomicBool) {
    let mut msg = MSG::default();
    loop {
        let status = unsafe { GetMessageW(&mut msg, ptr::null_mut(), 0, 0) };
        if status <= 0 {
            if status == -1 {
                eprintln!("{}", last_error("Clipboard message pump"));
            }
            break;
        }
        if msg.hwnd == hwnd && msg.message == STOP_LISTENER {
            break;
        }
        if msg.hwnd == hwnd && msg.message == WM_CLIPBOARDUPDATE {
            if !enabled.load(Ordering::Acquire) {
                continue;
            }
            match read() {
                Ok(Some(sample)) => {
                    let handle = window.app_handle().clone();
                    if window
                        .with_webview(move |webview| {
                            // Ctrl+C/X and the editor context menu are written by WebView2's
                            // browser process and bypass the two explicit clipboard commands.
                            let mut browser = 0;
                            let identified = unsafe {
                                webview
                                    .controller()
                                    .CoreWebView2()
                                    .and_then(|core| core.BrowserProcessId(&mut browser))
                            };
                            if identified.is_ok() && sample.is_editor_selection(browser) {
                                return;
                            }
                            if let Err(e) = crate::commands::capture(&handle, sample) {
                                eprintln!("Clipboard capture: {e}");
                            }
                        })
                        .is_err()
                    {
                        break;
                    }
                }
                Ok(None) => {}
                Err(e) => eprintln!("{e}"),
            }
        } else {
            unsafe {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(content: &str, sequence: u32, ours: bool) -> Sample {
        Sample {
            content: content.into(),
            sequence,
            owner_process: if ours { std::process::id() } else { 0 },
        }
    }

    #[test]
    fn native_selection_writes_match_only_the_cards_browser_process() {
        let mut selection = sample("selected part of the note", 501, false);
        assert!(!selection.is_editor_selection(0));
        selection.owner_process = 81;
        assert!(selection.is_editor_selection(81));
        assert!(!selection.is_editor_selection(82));
    }

    #[test]
    fn prewrite_guard_has_a_bounded_hash_fallback() {
        let now = Instant::now();
        let stamp = WriteStamp::begin("cut", 71, now);
        assert!(stamp.suppresses(&sample("cut", 72, false), now));
        assert!(!stamp.suppresses(&sample("other", 72, false), now));
        assert!(!stamp.suppresses(&sample("cut", 72, false), now + QUIET_PERIOD));
    }

    #[test]
    fn delayed_or_duplicate_self_notifications_never_refill_a_cut() {
        let now = Instant::now();
        let mut stamp = WriteStamp::begin("📝", u32::MAX, now);
        stamp.after = Some(1);
        for delay in [Duration::ZERO, QUIET_PERIOD * 4] {
            assert!(stamp.suppresses(&sample("📝", 1, false), now + delay));
            assert!(stamp.suppresses(&sample("📝", 2, true), now + delay));
        }
        assert!(!stamp.suppresses(&sample("external", 1, false), now));
        assert!(stamp.suppresses(&sample("📝", 2, false), now));
        assert!(!stamp.suppresses(&sample("📝", 2, false), now + QUIET_PERIOD));
    }

    #[test]
    fn unavailable_sequence_or_deferred_increment_uses_deadline() {
        let now = Instant::now();
        for after in [0, 8] {
            let mut stamp = WriteStamp::begin("note", 8, now);
            stamp.after = Some(after);
            assert!(stamp.suppresses(&sample("note", 9, false), now + Duration::from_millis(1499)));
            assert!(!stamp.suppresses(&sample("note", 9, false), now + QUIET_PERIOD));
            assert!(!stamp.suppresses(&sample("new", 0, false), now));
        }
    }
}
