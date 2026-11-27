use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub const HISTORY_LIMIT: usize = 20;
pub const ARCHIVE_LIMIT: usize = 500;
const WELCOME: &str = "# FoldNote\n\n> Copy any Markdown text to auto-capture here.\n\n- [x] Minimalist floating card\n- [ ] Double-click to edit inline\n- [ ] Expand for split-view editing";

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WindowMode {
    Collapsed,
    Compact,
    Expanded,
}

impl WindowMode {
    pub fn toggled(self) -> Self {
        match self {
            Self::Collapsed => Self::Compact,
            Self::Compact | Self::Expanded => Self::Collapsed,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HistorySource {
    Auto,
    Manual,
    Edit,
    Cut,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub id: String,
    pub content: String,
    pub preview: String,
    pub created_at: u64,
    pub source: HistorySource,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveItem {
    pub id: String,
    pub content: String,
    pub preview: String,
    pub created_at: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(default, rename_all = "camelCase")]
pub struct AppStateSnapshot {
    pub content: String,
    pub mode: WindowMode,
    pub auto_paste: bool,
    pub always_on_top: bool,
    pub theme: ThemeMode,
    pub history: Vec<HistoryItem>,
    pub archives: Vec<ArchiveItem>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardCapturedEvent {
    pub content: String,
    pub previous_content: String,
    pub history_item: Option<HistoryItem>,
    pub timestamp: u64,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowModeChangedEvent {
    pub mode: WindowMode,
}

impl Default for AppStateSnapshot {
    fn default() -> Self {
        Self {
            content: WELCOME.into(),
            mode: WindowMode::Collapsed,
            auto_paste: true,
            always_on_top: true,
            theme: ThemeMode::Dark,
            history: Vec::new(),
            archives: Vec::new(),
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn preview(content: &str) -> String {
    let mut line = content
        .lines()
        .map(str::trim)
        .find(|s| !s.is_empty())
        .unwrap_or("");
    // Peel nested block markers, e.g. "> 1. - [x] title". Keep ordinary punctuation.
    loop {
        if let Some(rest) = line.strip_prefix('>') {
            line = rest.trim_start();
            continue;
        }
        let end = line.find(char::is_whitespace).unwrap_or(line.len());
        let (token, rest) = line.split_at(end);
        let heading = (1..=6).contains(&token.len()) && token.bytes().all(|b| b == b'#');
        let ordered = token.strip_suffix(['.', ')']).is_some_and(|n| {
            !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit())
        });
        if heading || ordered || matches!(token, "-" | "*" | "+" | "[x]" | "[X]") {
            line = rest.trim_start();
        } else if let Some(rest) = line
            .strip_prefix("[ ]")
            .filter(|s| s.is_empty() || s.starts_with(char::is_whitespace))
        {
            line = rest.trim_start();
        } else {
            break;
        }
    }
    line.chars().take(60).collect()
}

impl AppStateSnapshot {
    fn remember(
        &mut self,
        content: &str,
        source: HistorySource,
        timestamp: u64,
    ) -> Option<HistoryItem> {
        if content.trim().is_empty() || self.history.first().is_some_and(|h| h.content == content) {
            return None;
        }
        let item = HistoryItem {
            id: Uuid::new_v4().to_string(),
            content: content.into(),
            preview: preview(content),
            created_at: timestamp,
            source,
        };
        self.history.insert(0, item.clone());
        self.history.truncate(HISTORY_LIMIT);
        Some(item)
    }

    pub fn replace_from_clipboard(
        &mut self,
        content: String,
        source: HistorySource,
    ) -> Option<ClipboardCapturedEvent> {
        if content.trim().is_empty() || self.content == content {
            return None;
        }
        let timestamp = now_ms();
        let previous_content = std::mem::replace(&mut self.content, content);
        let history_item = self.remember(&previous_content, source, timestamp);
        Some(ClipboardCapturedEvent {
            content: self.content.clone(),
            previous_content,
            history_item,
            timestamp,
        })
    }

    pub fn cut(&mut self, content: &str) {
        self.remember(content, HistorySource::Cut, now_ms());
        self.content.clear();
    }

    pub fn restore(&mut self, id: &str) -> Result<(), String> {
        // Resolve before inserting: the requested item may be evicted by the history cap.
        let content = self
            .history
            .iter()
            .find(|h| h.id == id)
            .ok_or("History item not found")?
            .content
            .clone();
        if self.content != content {
            let previous = std::mem::replace(&mut self.content, content);
            self.remember(&previous, HistorySource::Edit, now_ms());
        }
        Ok(())
    }

    pub fn archive_content(&mut self, content: &str) -> Result<ArchiveItem, String> {
        if content.trim().is_empty() {
            return Err("Cannot archive empty content".into());
        }
        let timestamp = now_ms();
        let id = if let Some(pos) = self.archives.iter().position(|a| a.content == content) {
            self.archives.remove(pos).id
        } else {
            Uuid::new_v4().to_string()
        };
        let item = ArchiveItem {
            id,
            content: content.into(),
            preview: preview(content),
            created_at: timestamp,
        };
        self.archives.insert(0, item.clone());
        self.archives.truncate(ARCHIVE_LIMIT);
        Ok(item)
    }

    pub fn restore_archive(&mut self, id: &str) -> Result<(), String> {
        let content = self
            .archives
            .iter()
            .find(|a| a.id == id)
            .ok_or("Archive item not found")?
            .content
            .clone();
        if self.content != content {
            let previous = std::mem::replace(&mut self.content, content);
            self.remember(&previous, HistorySource::Edit, now_ms());
        }
        Ok(())
    }

    pub fn delete_archive(&mut self, id: &str) -> Result<(), String> {
        let pos = self
            .archives
            .iter()
            .position(|a| a.id == id)
            .ok_or("Archive item not found")?;
        self.archives.remove(pos);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_launch_matches_wire_contract() {
        let value = serde_json::to_value(AppStateSnapshot::default()).unwrap();
        assert_eq!(
            value,
            serde_json::json!({
                "content": WELCOME, "mode": "collapsed", "theme": "dark",
                "autoPaste": true, "alwaysOnTop": true, "history": [], "archives": []
            })
        );
        assert_eq!(WindowMode::Collapsed.toggled(), WindowMode::Compact);
        assert_eq!(WindowMode::Expanded.toggled(), WindowMode::Collapsed);
        assert_eq!(WindowMode::Compact.toggled(), WindowMode::Collapsed);
    }

    #[test]
    fn previews_strip_nested_prefixes_and_count_unicode_characters() {
        assert_eq!(preview(" \r\n > > 12. - [X]   Hello  \r\nother"), "Hello");
        assert_eq!(preview("  ## 日本語"), "日本語");
        assert_eq!(preview("- [ ] TODO"), "TODO");
        assert_eq!(preview("C# - title"), "C# - title");
        assert_eq!(preview(" -42.5"), "-42.5");
        assert_eq!(preview("  \n"), "");
        assert_eq!(preview(&"📝".repeat(70)), "📝".repeat(60));
    }

    #[test]
    fn history_caps_newest_first_and_deduplicates_only_consecutive_items() {
        let mut s = AppStateSnapshot::default();
        for i in 0..25 {
            s.remember(&i.to_string(), HistorySource::Manual, i);
        }
        assert_eq!(s.history.len(), 20);
        assert_eq!(s.history[0].content, "24");
        assert_eq!(s.history[19].content, "5");
        assert!(s.remember("24", HistorySource::Edit, 30).is_none());
        assert!(s.remember("   ", HistorySource::Cut, 31).is_none());
        let id = s.history[1].id.clone();
        assert_ne!(s.remember("23", HistorySource::Auto, 32).unwrap().id, id);
        assert_eq!(s.history.len(), 20);
    }

    #[test]
    fn capture_payload_and_noop_cases() {
        let mut s = AppStateSnapshot::default();
        assert!(s
            .replace_from_clipboard("  ".into(), HistorySource::Auto)
            .is_none());
        assert!(s
            .replace_from_clipboard(WELCOME.into(), HistorySource::Auto)
            .is_none());
        let evt = s
            .replace_from_clipboard(" new\r\n".into(), HistorySource::Auto)
            .unwrap();
        let payload = serde_json::to_value(&evt).unwrap();
        assert_eq!(payload["content"], " new\r\n");
        assert_eq!(payload["previousContent"], WELCOME);
        assert_eq!(payload["historyItem"]["source"], "auto");
        assert_eq!(payload["historyItem"]["createdAt"], evt.timestamp);
        s.content.clear();
        let evt = s
            .replace_from_clipboard("new".into(), HistorySource::Manual)
            .unwrap();
        assert!(evt.history_item.is_none());
        assert_eq!(s.history.len(), 1);
    }

    #[test]
    fn cut_and_restore_use_the_supplied_text_and_preserve_displaced_edit() {
        let mut s = AppStateSnapshot::default();
        s.cut("unsaved edit");
        assert_eq!(s.content, "");
        assert_eq!(s.history[0].source, HistorySource::Cut);
        let id = s.history[0].id.clone();
        s.content = "replacement".into();
        s.restore(&id).unwrap();
        assert_eq!(s.content, "unsaved edit");
        assert_eq!(s.history[0].content, "replacement");
        assert_eq!(s.history[0].source, HistorySource::Edit);
        let before = s.clone();
        s.restore(&id).unwrap();
        assert_eq!(s.restore("missing"), Err("History item not found".into()));
        assert_eq!(s, before);
    }

    #[test]
    fn archive_deduplicates_restores_and_deletes_without_losing_current_note() {
        let mut s = AppStateSnapshot::default();
        assert_eq!(
            s.archive_content("   "),
            Err("Cannot archive empty content".into())
        );

        let first = s.archive_content("# First\nbody").unwrap();
        let second = s.archive_content("# Second").unwrap();
        assert_eq!(s.archives.len(), 2);
        assert_eq!(s.archives[0].id, second.id);
        assert_eq!(s.archives[0].preview, "Second");

        // Archiving duplicate content moves it to top and preserves its id.
        let bumped = s.archive_content("# First\nbody").unwrap();
        assert_eq!(s.archives.len(), 2);
        assert_eq!(bumped.id, first.id);
        assert_eq!(s.archives[0].id, first.id);

        // Restoring an archive preserves displaced current content in history.
        s.content = "working draft".into();
        s.restore_archive(&second.id).unwrap();
        assert_eq!(s.content, "# Second");
        assert_eq!(s.history[0].content, "working draft");
        assert_eq!(s.history[0].source, HistorySource::Edit);
        assert_eq!(s.archives.len(), 2);

        // Deleting removes only the requested archive item.
        s.delete_archive(&first.id).unwrap();
        assert_eq!(s.archives.len(), 1);
        assert_eq!(s.archives[0].id, second.id);
        assert_eq!(
            s.delete_archive("missing"),
            Err("Archive item not found".into())
        );
        assert_eq!(
            s.restore_archive("missing"),
            Err("Archive item not found".into())
        );
    }
}
