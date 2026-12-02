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

impl ThemeMode {
    pub(crate) fn builtin_skin_id(self) -> &'static str {
        match self {
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HistorySource {
    Auto,
    Manual,
    Edit,
    Cut,
    Clear,
    Cli,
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
    #[serde(default)]
    pub updated_at: u64,
    #[serde(default = "initial_version")]
    pub version_count: u32,
    #[serde(default)]
    pub head_commit: Option<String>,
}

fn initial_version() -> u32 {
    1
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
    #[serde(default, deserialize_with = "deserialize_archives")]
    pub archives: Vec<ArchiveItem>,
    #[serde(default)]
    pub active_archive_id: Option<String>,
    #[serde(default)]
    pub launch_at_startup: bool,
    #[serde(default)]
    pub mini_capsule: bool,
    #[serde(default)]
    pub skin_id: String,
    #[serde(default)]
    pub enabled_plugins: Vec<String>,
}

fn deserialize_archives<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<ArchiveItem>, D::Error> {
    let mut archives = Vec::<ArchiveItem>::deserialize(deserializer)?;
    for item in &mut archives {
        if item.updated_at == 0 {
            item.updated_at = item.created_at;
        }
        item.version_count = item.version_count.max(1);
    }
    Ok(archives)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliContentEvent {
    pub content: String,
    pub previous_content: String,
    pub history_item: Option<HistoryItem>,
    pub title: Option<String>,
    pub archive_id: Option<String>,
    pub timestamp: u64,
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
            active_archive_id: None,
            launch_at_startup: false,
            mini_capsule: false,
            skin_id: "dark".into(),
            enabled_plugins: Vec::new(),
        }
    }
}

pub(crate) fn now_ms() -> u64 {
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
        let empty = match source {
            HistorySource::Clear | HistorySource::Cli => content.is_empty(),
            _ => content.trim().is_empty(),
        };
        if empty || self.history.first().is_some_and(|h| h.content == content) {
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
        self.active_archive_id = None;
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
        self.active_archive_id = None;
        self.remember(content, HistorySource::Cut, now_ms());
        self.content.clear();
    }

    pub fn clear_content(&mut self) -> Option<HistoryItem> {
        self.active_archive_id = None;
        let previous = std::mem::take(&mut self.content);
        self.remember(&previous, HistorySource::Clear, now_ms())
    }

    pub fn replace_from_cli(
        &mut self,
        content: String,
        append: bool,
    ) -> (String, Option<HistoryItem>) {
        self.active_archive_id = None;
        let previous = std::mem::take(&mut self.content);
        self.content = if append && !previous.is_empty() {
            format!("{previous}\n\n{content}")
        } else {
            content
        };
        let item = self.remember(&previous, HistorySource::Cli, now_ms());
        (previous, item)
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
        self.active_archive_id = None;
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
        if let Some(existing) = self.archives.iter().find(|a| a.content == content).cloned() {
            return self.update_archive(
                &existing.id,
                content,
                existing.head_commit,
                existing.version_count,
            );
        }
        self.new_archive(content)
    }

    pub(crate) fn new_archive(&mut self, content: &str) -> Result<ArchiveItem, String> {
        if content.trim().is_empty() {
            return Err("Cannot archive empty content".into());
        }
        let timestamp = now_ms();
        let item = ArchiveItem {
            id: Uuid::new_v4().to_string(),
            updated_at: timestamp,
            version_count: 1,
            head_commit: None,
            content: content.into(),
            preview: preview(content),
            created_at: timestamp,
        };
        self.archives.insert(0, item.clone());
        self.archives.truncate(ARCHIVE_LIMIT);
        Ok(item)
    }

    pub fn update_archive(
        &mut self,
        id: &str,
        content: &str,
        head_commit: Option<String>,
        version_count: u32,
    ) -> Result<ArchiveItem, String> {
        if content.trim().is_empty() {
            return Err("Cannot archive empty content".into());
        }
        let pos = self
            .archives
            .iter()
            .position(|a| a.id == id)
            .ok_or("Archive item not found")?;
        let mut item = self.archives.remove(pos);
        item.content = content.into();
        item.preview = preview(content);
        item.updated_at = now_ms().max(item.created_at);
        item.head_commit = head_commit;
        item.version_count = version_count.max(1);
        self.archives.insert(0, item.clone());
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
        self.active_archive_id = Some(id.into());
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
        if self.active_archive_id.as_deref() == Some(id) {
            self.active_archive_id = None;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_snapshot_migrates_without_discarding_note_or_archive() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");
        std::fs::write(&path, r##"{"content":"draft","mode":"compact","autoPaste":false,"alwaysOnTop":false,"theme":"light","history":[],"archives":[{"id":"old","content":"# 旧","preview":"旧","createdAt":42}]}"##).unwrap();
        let s = crate::persistence::Store::open(path).unwrap().snapshot;
        assert_eq!(s.content, "draft");
        assert_eq!(s.theme, ThemeMode::Light);
        assert_eq!(s.skin_id, "light");
        assert!(s.enabled_plugins.is_empty());
        assert_eq!(s.archives[0].updated_at, 42);
        assert_eq!(s.archives[0].version_count, 1);
        assert!(s.archives[0].head_commit.is_none() && s.active_archive_id.is_none());
        assert!(!s.launch_at_startup && !s.mini_capsule);
    }

    #[test]
    fn clear_and_cli_replacement_remember_and_detach() {
        let mut s = AppStateSnapshot::default();
        let id = s.archive_content("linked").unwrap().id;
        s.restore_archive(&id).unwrap();
        assert_eq!(s.clear_content().unwrap().source, HistorySource::Clear);
        assert!(s.clear_content().is_none() && s.active_archive_id.is_none());
        assert_eq!(s.history[0].content, "linked");
        assert_eq!(
            s.replace_from_cli("第一".into(), true),
            (String::new(), None)
        );
        let (previous, item) = s.replace_from_cli("second".into(), true);
        assert_eq!(previous, "第一");
        assert_eq!(item.unwrap().source, HistorySource::Cli);
        assert_eq!(s.content, "第一\n\nsecond");
        s.restore_archive(&id).unwrap();
        assert_eq!(s.replace_from_cli("replacement".into(), false).0, "linked");
        assert_eq!(s.content, "replacement");
        assert!(s.active_archive_id.is_none());
    }

    #[test]
    fn updating_an_archive_preserves_identity_and_external_edits_detach() {
        let mut s = AppStateSnapshot::default();
        let first = s.archive_content("one").unwrap();
        let second = s.archive_content("two").unwrap();
        let updated = s
            .update_archive(&first.id, "# 编辑", Some("1234567".into()), 2)
            .unwrap();
        assert_eq!(updated.created_at, first.created_at);
        assert_eq!(updated.preview, "编辑");
        assert_eq!(updated.version_count, 2);
        assert_eq!(s.archives[0], updated);
        for source in [HistorySource::Manual, HistorySource::Auto] {
            s.restore_archive(&first.id).unwrap();
            assert_eq!(s.active_archive_id.as_deref(), Some(first.id.as_str()));
            s.replace_from_clipboard("clipboard".into(), source);
            assert!(s.active_archive_id.is_none());
        }
        s.restore_archive(&first.id).unwrap();
        s.cut("cut");
        assert!(s.active_archive_id.is_none());
        s.restore_archive(&first.id).unwrap();
        s.delete_archive(&second.id).unwrap();
        assert_eq!(s.active_archive_id.as_ref(), Some(&first.id));
        s.delete_archive(&first.id).unwrap();
        assert!(s.active_archive_id.is_none());
    }

    #[test]
    fn first_launch_matches_wire_contract() {
        let value = serde_json::to_value(AppStateSnapshot::default()).unwrap();
        assert_eq!(
            value,
            serde_json::json!({
                "content": WELCOME, "mode": "collapsed", "theme": "dark",
                "autoPaste": true, "alwaysOnTop": true, "history": [], "archives": [],
                "activeArchiveId": null, "launchAtStartup": false, "miniCapsule": false,
                "skinId": "dark", "enabledPlugins": []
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
