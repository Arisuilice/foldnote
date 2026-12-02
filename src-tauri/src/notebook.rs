use crate::{
    archive_git::{ArchiveGitStore, Checkpoint},
    ipc_protocol::IpcCommand,
    persistence::{atomic_json, Store},
    state::{
        now_ms, AppStateSnapshot, ArchiveItem, CliContentEvent, HistoryItem, ThemeMode, WindowMode,
        ARCHIVE_LIMIT,
    },
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

#[derive(Serialize, Deserialize)]
struct Journal {
    before: String,
    checkpoint: Checkpoint,
}

// Preserve the archive journal fingerprint format across the 0.3 state migration.
#[derive(Serialize)]
#[serde(remote = "AppStateSnapshot", rename_all = "camelCase")]
struct JournalSnapshot {
    content: String,
    mode: WindowMode,
    auto_paste: bool,
    always_on_top: bool,
    theme: ThemeMode,
    history: Vec<HistoryItem>,
    archives: Vec<ArchiveItem>,
    active_archive_id: Option<String>,
    launch_at_startup: bool,
    mini_capsule: bool,
}

fn fingerprint(snapshot: &AppStateSnapshot) -> Result<String, String> {
    let mut bytes = Vec::new();
    JournalSnapshot::serialize(snapshot, &mut serde_json::Serializer::new(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

pub struct Notebook {
    pub(crate) store: Store,
    pub(crate) archives: ArchiveGitStore,
    dir: PathBuf,
    _lease: fs::File,
}
pub(crate) struct Outcome {
    pub data: Value,
    pub event: Option<CliContentEvent>,
    pub changed: bool,
}

impl Notebook {
    pub fn try_open(dir: &Path) -> Result<Option<Self>, String> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let lease = fs::File::options()
            .write(true)
            .read(true)
            .create(true)
            .truncate(false)
            .open(dir.join("session.lock"))
            .map_err(|e| e.to_string())?;
        match lease.try_lock() {
            Ok(()) => {}
            Err(fs::TryLockError::WouldBlock) => return Ok(None),
            Err(fs::TryLockError::Error(e)) => return Err(e.to_string()),
        }
        let store = Store::open(dir.join("state.json")).map_err(|e| e.to_string())?;
        let archives = ArchiveGitStore::open(dir.into())?;
        let mut book = Self {
            store,
            archives,
            dir: dir.into(),
            _lease: lease,
        };
        book.recover()?;
        let mut next = book.store.snapshot.clone();
        book.archives.sync_legacy_archives(&mut next.archives)?;
        book.store.commit(next)?;
        Ok(Some(book))
    }

    pub(crate) fn recover(&self) -> Result<(), String> {
        let path = self.dir.join("archive-transaction.json");
        let file = match fs::File::open(&path) {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e.to_string()),
        };
        let journal: Journal = serde_json::from_reader(file).map_err(|e| e.to_string())?;
        if fingerprint(&self.store.snapshot)? == journal.before {
            self.archives.restore(&journal.checkpoint)?;
        }
        fs::remove_file(path).map_err(|e| e.to_string())
    }

    // state.json is the publication point. A crash before it is replaced rolls
    // the revision store back on next open. A crash after it only leaves cleanup.
    fn transact<T>(
        &mut self,
        ids: &[String],
        mut next: AppStateSnapshot,
        apply: impl FnOnce(&ArchiveGitStore, &mut AppStateSnapshot) -> Result<T, String>,
    ) -> Result<T, String> {
        self.recover()?;
        let journal = Journal {
            before: fingerprint(&self.store.snapshot)?,
            checkpoint: self.archives.checkpoint(ids)?,
        };
        let path = self.dir.join("archive-transaction.json");
        atomic_json(&path, &journal).map_err(|e| e.to_string())?;
        let result = apply(&self.archives, &mut next)
            .and_then(|value| self.store.commit(next).map(|_| value));
        match result {
            Ok(value) => {
                if let Err(e) = fs::remove_file(path) {
                    // Publication succeeded. Recovery can finish housekeeping.
                    eprintln!("Removing completed archive transaction: {e}");
                }
                Ok(value)
            }
            Err(e) => {
                self.recover()
                    .map_err(|rollback| format!("{e}; restoring archive: {rollback}"))?;
                Err(e)
            }
        }
    }

    fn save(
        &mut self,
        mut next: AppStateSnapshot,
        content: &str,
        id: Option<&str>,
        message: Option<&str>,
        force_new: bool,
        link: bool,
    ) -> Result<ArchiveItem, String> {
        if content.trim().is_empty() {
            return Err("Cannot archive empty content".into());
        }
        let archive_id = match id {
            Some(id) => {
                if !next.archives.iter().any(|a| a.id == id) {
                    return Err("Archive item not found".into());
                }
                id.to_string()
            }
            None if force_new => next.new_archive(content)?.id,
            None => next.archive_content(content)?.id,
        };
        let mut ids = vec![archive_id.clone()];
        if self.store.snapshot.archives.len() == ARCHIVE_LIMIT {
            if let Some(last) = self
                .store
                .snapshot
                .archives
                .last()
                .filter(|a| !next.archives.iter().any(|n| n.id == a.id))
            {
                ids.push(last.id.clone());
            }
        }
        self.transact(&ids, next, |store, next| {
            if let Some(evicted) = ids.get(1) {
                store.remove_archive(evicted)?;
                if next.active_archive_id.as_ref() == Some(evicted) {
                    next.active_archive_id = None;
                }
            }
            let (head, count) = store.commit_archive(&archive_id, content, message)?;
            let item = next.update_archive(&archive_id, content, head, count)?;
            if link {
                next.active_archive_id = Some(archive_id);
            }
            if next.active_archive_id.as_deref() == Some(&item.id) {
                next.content = content.into();
            }
            Ok(item)
        })
    }

    pub(crate) fn archive_note(
        &mut self,
        content: &str,
        message: Option<&str>,
        create_new: bool,
    ) -> Result<(), String> {
        let next = self.store.snapshot.clone();
        let id = next
            .active_archive_id
            .clone()
            .filter(|id| !create_new && next.archives.iter().any(|a| a.id == *id));
        self.save(next, content, id.as_deref(), message, create_new, true)
            .map(|_| ())
    }
    pub(crate) fn delete(&mut self, id: &str) -> Result<(), String> {
        let mut next = self.store.snapshot.clone();
        next.delete_archive(id)?;
        self.transact(&[id.into()], next, |store, _| store.remove_archive(id))
    }
    pub fn offline(&mut self, command: IpcCommand) -> Result<Value, String> {
        self.execute(command).map(|r| r.data)
    }

    pub(crate) fn execute(&mut self, command: IpcCommand) -> Result<Outcome, String> {
        use IpcCommand::*;
        let s = &self.store.snapshot;
        let mut event = None;
        let changed = matches!(
            command,
            Write { .. }
                | Clear
                | ArchiveSave { .. }
                | ArchiveRollback { .. }
                | SetMode { .. }
                | SetAutoPaste { .. }
        );
        let data = match command {
            Status => {
                json!({
                    "mode": s.mode,
                    "autoPaste": s.auto_paste,
                    "alwaysOnTop": s.always_on_top,
                    "miniCapsule": s.mini_capsule,
                    "launchAtStartup": s.launch_at_startup,
                    "activeArchiveId": s.active_archive_id,
                    "archiveCount": s.archives.len(),
                    "historyCount": s.history.len(),
                    "contentLength": s.content.chars().count(),
                    "gitBackend": self.archives.backend_kind(),
                })
            }
            Read => json!({"content":s.content}),
            HistoryList => json!(s.history),
            ArchiveList { query } => {
                let q = query.unwrap_or_default().to_lowercase();
                json!(s
                    .archives
                    .iter()
                    .filter(|a| q.is_empty()
                        || a.content.to_lowercase().contains(&q)
                        || a.id.contains(&q))
                    .collect::<Vec<_>>())
            }
            ArchiveLog { id } => json!(self.archives.list_revisions(&id)?),
            ArchiveDiff {
                id,
                rev,
                compare_to,
            } => json!(self
                .archives
                .diff_revision(&id, &rev, compare_to.as_deref())?),
            ArchiveShow { id, rev } => {
                let content = match &rev {
                    Some(h) => self.archives.read_revision(&id, h)?,
                    None => s
                        .archives
                        .iter()
                        .find(|a| a.id == id)
                        .ok_or("Archive item not found")?
                        .content
                        .clone(),
                };
                json!({"id":id,"rev":rev,"content":content})
            }
            ArchiveSave {
                content,
                id,
                message,
            } => json!(self.save(
                s.clone(),
                &content,
                id.as_deref(),
                message.as_deref(),
                false,
                false
            )?),
            ArchiveRollback { id, rev } => {
                let next = s.clone();
                self.transact(std::slice::from_ref(&id), next, |store, next| {
                    if !next.archives.iter().any(|a| a.id == id) {
                        return Err("Archive item not found".into());
                    }
                    let (content, head, count) = store.rollback_archive(&id, &rev)?;
                    next.update_archive(&id, &content, head, count)?;
                    if next.active_archive_id.as_ref() == Some(&id) {
                        next.content = content;
                    }
                    Ok(())
                })?;
                json!(self.store.snapshot)
            }
            Clear => {
                let mut next = s.clone();
                next.clear_content();
                self.store.commit(next)?;
                json!(self.store.snapshot)
            }
            SetMode { mode, .. } => {
                let mut next = s.clone();
                next.mode = mode;
                self.store.commit(next)?;
                json!({"mode":mode})
            }
            SetAutoPaste { enabled } => {
                let mut next = s.clone();
                next.auto_paste = enabled;
                self.store.commit(next)?;
                json!({"enabled":enabled})
            }
            Write {
                content,
                title,
                append,
                archive,
                archive_id,
                message,
                open,
                ..
            } => {
                let mut next = s.clone();
                let content = match &title {
                    Some(t) if !content.starts_with("# ") => format!("# {t}\n\n{content}"),
                    _ => content,
                };
                let (previous_content, history_item) = next.replace_from_cli(content, append);
                if let Some(mode) = open {
                    next.mode = mode;
                }
                let content = next.content.clone();
                let id = if archive || archive_id.is_some() {
                    Some(
                        self.save(
                            next,
                            &content,
                            archive_id.as_deref(),
                            message.as_deref(),
                            false,
                            true,
                        )?
                        .id,
                    )
                } else {
                    self.store.commit(next)?;
                    None
                };
                let timestamp = history_item.as_ref().map_or_else(now_ms, |h| h.created_at);
                event = Some(CliContentEvent {
                    content,
                    previous_content,
                    history_item,
                    title,
                    archive_id: id,
                    timestamp,
                });
                json!(self.store.snapshot)
            }
        };
        Ok(Outcome {
            data,
            event,
            changed,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn linked_saves_update_until_explicit_new_or_detach() {
        let dir = tempfile::tempdir().unwrap();
        let mut book = Notebook::try_open(dir.path()).unwrap().unwrap();
        book.archive_note("first", None, false).unwrap();
        let id = book.store.snapshot.active_archive_id.clone().unwrap();
        book.archive_note("edited", Some("edit"), false).unwrap();
        assert_eq!(book.store.snapshot.archives[0].id, id);
        assert_eq!(book.store.snapshot.archives[0].version_count, 2);
        book.archive_note("edited", None, true).unwrap();
        assert_eq!(book.store.snapshot.archives.len(), 2);
        assert_ne!(book.store.snapshot.archives[0].id, id);
        book.delete(&id).unwrap();
        assert_eq!(
            book.archives.list_revisions(&id).unwrap()[0].message,
            format!("Delete archive {id}")
        );
    }

    #[test]
    fn archive_journal_recognizes_a_snapshot_from_before_skins() {
        let legacy = concat!(
            r#"{"content":"draft","mode":"compact","autoPaste":false,"alwaysOnTop":false,"theme":"light","#,
            r#""history":[],"archives":[],"activeArchiveId":null,"launchAtStartup":false,"miniCapsule":false}"#,
        );
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");
        fs::write(&path, legacy).unwrap();
        let snapshot = Store::open(path).unwrap().snapshot;
        assert_eq!(snapshot.skin_id, "light");
        assert_eq!(
            fingerprint(&snapshot).unwrap(),
            format!("{:x}", Sha256::digest(legacy))
        );
    }

    #[test]
    fn failed_or_interrupted_archive_transaction_restores_published_revision() {
        for fallback in [true, false] {
            let dir = tempfile::tempdir().unwrap();
            if fallback {
                atomic_json(&dir.path().join("archive-revisions.json"), &json!({})).unwrap();
            }
            let mut book = Notebook::try_open(dir.path()).unwrap().unwrap();
            book.archive_note("original", None, false).unwrap();
            let before = book.store.snapshot.clone();
            let id = before.active_archive_id.as_ref().unwrap();
            let ids = std::slice::from_ref(id);
            let result: Result<(), _> = book.transact(ids, before.clone(), |store, _| {
                store.commit_archive(id, "unpublished", None)?;
                Err("simulated failure".into())
            });
            assert!(result.is_err());
            assert_eq!(book.archives.list_revisions(id).unwrap().len(), 1);
            let journal = Journal {
                before: fingerprint(&before).unwrap(),
                checkpoint: book.archives.checkpoint(ids).unwrap(),
            };
            atomic_json(&dir.path().join("archive-transaction.json"), &journal).unwrap();
            book.archives
                .commit_archive(id, "interrupted", None)
                .unwrap();
            drop(book);
            let book = Notebook::try_open(dir.path()).unwrap().unwrap();
            assert_eq!(book.store.snapshot, before);
            assert_eq!(book.archives.list_revisions(id).unwrap().len(), 1);
            assert!(!dir.path().join("archive-transaction.json").exists());
        }
    }
}
