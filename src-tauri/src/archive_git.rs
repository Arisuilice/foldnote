mod diff;
mod git;

use crate::{
    persistence::atomic_json,
    state::{now_ms, ArchiveItem},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, fs, io, path::PathBuf};
use uuid::Uuid;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveRevision {
    pub hash: String,
    pub short_hash: String,
    pub message: String,
    pub timestamp: u64,
    pub additions: u32,
    pub deletions: u32,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DiffLineKind {
    Context,
    Added,
    Removed,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub text: String,
    pub old_line: Option<u32>,
    pub new_line: Option<u32>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveDiff {
    pub from_hash: Option<String>,
    pub to_hash: String,
    pub additions: u32,
    pub deletions: u32,
    pub lines: Vec<DiffLine>,
}

#[derive(Serialize, Deserialize)]
struct Entry {
    revision: ArchiveRevision,
    content: Option<String>,
}
type History = BTreeMap<String, Vec<Entry>>;

enum Backend {
    Git(git::Repo),
    Fallback(PathBuf),
}
pub struct ArchiveGitStore {
    backend: Backend,
}

fn filename(id: &str) -> Result<String, String> {
    let upper = id.to_ascii_uppercase();
    let reserved = matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || upper
            .strip_prefix("COM")
            .or_else(|| upper.strip_prefix("LPT"))
            .is_some_and(|s| s.len() == 1 && s.as_bytes()[0].is_ascii_digit());
    if reserved
        || id.len() > 128
        || !id.starts_with(|c: char| c.is_ascii_alphanumeric())
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid archive id".into());
    }
    Ok(format!("{id}.md"))
}

fn history(path: &PathBuf) -> Result<History, String> {
    match fs::File::open(path) {
        Ok(file) => serde_json::from_reader(io::BufReader::new(file))
            .map_err(|e| format!("Reading revision store: {e}")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(History::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn validate_hash(hash: &str) -> Result<(), String> {
    if !(7..=64).contains(&hash.len()) || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid revision hash".into());
    }
    Ok(())
}

fn resolve<'a>(log: &'a [ArchiveRevision], hash: &str) -> Result<&'a ArchiveRevision, String> {
    validate_hash(hash)?;
    let hash = hash.to_ascii_lowercase();
    let mut found = log.iter().filter(|r| r.hash.starts_with(&hash));
    let row = found.next().ok_or("Archive revision not found")?;
    if found.next().is_some() {
        return Err("Ambiguous revision hash".into());
    }
    Ok(row)
}

#[derive(Serialize, Deserialize)]
pub(crate) enum Checkpoint {
    Git {
        head: Option<String>,
        ids: Vec<String>,
    },
    Fallback(BTreeMap<String, usize>),
}

impl ArchiveGitStore {
    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        let path = data_dir.join("archive-revisions.json");
        // Stay with an established JSON store when Git is subsequently installed.
        let backend = if !path.exists() && git::available()? {
            Backend::Git(git::Repo::open(data_dir.join("archive-repo"))?)
        } else {
            Backend::Fallback(path)
        };
        Ok(Self { backend })
    }
    pub fn backend_kind(&self) -> &'static str {
        match self.backend {
            Backend::Git(_) => "git",
            Backend::Fallback(_) => "fallback",
        }
    }
    pub fn sync_legacy_archives(&self, archives: &mut [ArchiveItem]) -> Result<(), String> {
        if archives.is_empty() {
            return Ok(());
        }
        let logs: BTreeMap<String, Vec<ArchiveRevision>> = match &self.backend {
            Backend::Git(repo) => repo.logs()?,
            Backend::Fallback(path) => history(path)?
                .into_iter()
                .map(|(id, entries)| {
                    (
                        format!("{id}.md"),
                        entries.into_iter().rev().map(|e| e.revision).collect(),
                    )
                })
                .collect(),
        };
        for item in archives {
            let file = filename(&item.id)?;
            let log = logs.get(&file).map(Vec::as_slice).unwrap_or_default();
            if let Some(head) = log.first() {
                item.head_commit = Some(head.short_hash.clone());
                item.version_count = log.len() as u32;
            } else {
                (item.head_commit, item.version_count) =
                    self.commit_archive(&item.id, &item.content, None)?;
            }
            if item.updated_at == 0 {
                item.updated_at = item.created_at;
            }
        }
        Ok(())
    }

    pub fn list_revisions(&self, id: &str) -> Result<Vec<ArchiveRevision>, String> {
        let file = filename(id)?;
        match &self.backend {
            Backend::Git(repo) => Ok(repo.logs()?.remove(&file).unwrap_or_default()),
            Backend::Fallback(path) => Ok(history(path)?
                .remove(id)
                .unwrap_or_default()
                .into_iter()
                .rev()
                .map(|e| e.revision)
                .collect()),
        }
    }

    fn content_at(&self, id: &str, hash: &str) -> Result<Option<String>, String> {
        let file = filename(id)?;
        match &self.backend {
            Backend::Git(repo) => repo.content(&file, hash),
            Backend::Fallback(path) => history(path)?
                .remove(id)
                .unwrap_or_default()
                .into_iter()
                .find(|e| e.revision.hash == hash)
                .map(|e| e.content)
                .ok_or("Archive revision not found".into()),
        }
    }

    pub fn read_revision(&self, id: &str, hash: &str) -> Result<String, String> {
        let hash = match &self.backend {
            Backend::Git(repo) => repo.resolve_commit(hash)?,
            Backend::Fallback(_) => resolve(&self.list_revisions(id)?, hash)?.hash.clone(),
        };
        self.content_at(id, &hash)?
            .ok_or("Archive does not exist at this revision".into())
    }

    fn publish(
        &self,
        id: &str,
        content: Option<&str>,
        message: Option<&str>,
        force: bool,
    ) -> Result<(Option<String>, u32), String> {
        let file = filename(id)?;
        let log = self.list_revisions(id)?;
        let previous = match log.first() {
            Some(head) => self.content_at(id, &head.hash)?,
            None => None,
        };
        let unchanged = previous.as_deref() == content;
        if unchanged && !force {
            return Ok((log.first().map(|r| r.short_hash.clone()), log.len() as u32));
        }
        let message = message.map(str::trim).filter(|s| !s.is_empty());
        let (additions, deletions) = if matches!(self.backend, Backend::Fallback(_))
            || (message.is_none() && !log.is_empty())
        {
            diff::counts(previous.as_deref().unwrap_or(""), content.unwrap_or(""))
        } else {
            (0, 0)
        };
        let message = message.map(String::from).unwrap_or_else(|| {
            if log.is_empty() {
                "Initial archive".into()
            } else {
                format!("Update (+{additions} -{deletions} lines)")
            }
        });
        let hash = match &self.backend {
            Backend::Git(repo) => repo.publish(&file, content, &message, unchanged && force)?,
            Backend::Fallback(path) => {
                let mut db = history(path)?;
                let timestamp = now_ms();
                let bytes = serde_json::to_vec(&(
                    id,
                    content,
                    &message,
                    timestamp,
                    Uuid::new_v4().to_string(),
                ))
                .map_err(|e| e.to_string())?;
                let hash = format!("{:x}", Sha256::digest(bytes));
                let revision = ArchiveRevision {
                    hash: hash.clone(),
                    short_hash: hash[..7].into(),
                    message,
                    timestamp,
                    additions,
                    deletions,
                };
                db.entry(id.into()).or_default().push(Entry {
                    revision,
                    content: content.map(String::from),
                });
                atomic_json(path, &db).map_err(|e| e.to_string())?;
                hash
            }
        };
        Ok((Some(hash[..7].into()), log.len() as u32 + 1))
    }

    pub fn commit_archive(
        &self,
        id: &str,
        content: &str,
        message: Option<&str>,
    ) -> Result<(Option<String>, u32), String> {
        self.publish(id, Some(content), message, false)
    }
    pub fn remove_archive(&self, id: &str) -> Result<(), String> {
        self.publish(id, None, Some(&format!("Delete archive {id}")), false)
            .map(|_| ())
    }
    pub fn diff_revision(
        &self,
        id: &str,
        hash: &str,
        compare_to: Option<&str>,
    ) -> Result<ArchiveDiff, String> {
        let log = self.list_revisions(id)?;
        let target = resolve(&log, hash)?;
        let from = match (compare_to, &self.backend) {
            (Some(h), Backend::Git(repo)) => Some(repo.resolve_commit(h)?),
            (Some(h), Backend::Fallback(_)) => Some(resolve(&log, h)?.hash.clone()),
            (None, _) if log.last() == Some(target) => None,
            (None, Backend::Git(repo)) => repo.parent(&target.hash)?,
            (None, Backend::Fallback(_)) => log
                .iter()
                .skip_while(|r| r.hash != target.hash)
                .nth(1)
                .map(|r| r.hash.clone()),
        };
        let old = from
            .as_deref()
            .map(|h| self.content_at(id, h))
            .transpose()?
            .flatten()
            .unwrap_or_default();
        let new = self.content_at(id, &target.hash)?.unwrap_or_default();
        Ok(diff::between(&old, &new, from, target.hash.clone()))
    }
    pub fn rollback_archive(
        &self,
        id: &str,
        target_hash: &str,
    ) -> Result<(String, Option<String>, u32), String> {
        let content = self.read_revision(id, target_hash)?;
        let (head, count) = self.publish(
            id,
            Some(&content),
            Some(&format!(
                "Revert to {}",
                &target_hash[..7].to_ascii_lowercase()
            )),
            true,
        )?;
        Ok((content, head, count))
    }

    pub(crate) fn checkpoint(&self, ids: &[String]) -> Result<Checkpoint, String> {
        for id in ids {
            filename(id)?;
        }
        match &self.backend {
            Backend::Git(repo) => Ok(Checkpoint::Git {
                head: repo.head()?,
                ids: ids.into(),
            }),
            Backend::Fallback(path) => {
                let db = history(path)?;
                Ok(Checkpoint::Fallback(
                    ids.iter()
                        .map(|id| (id.clone(), db.get(id).map_or(0, Vec::len)))
                        .collect(),
                ))
            }
        }
    }
    pub(crate) fn restore(&self, checkpoint: &Checkpoint) -> Result<(), String> {
        match (&self.backend, checkpoint) {
            (Backend::Git(repo), Checkpoint::Git { head, ids }) => {
                let files = ids
                    .iter()
                    .map(|id| filename(id))
                    .collect::<Result<Vec<_>, _>>()?;
                repo.restore(head.as_deref(), &files)
            }
            (Backend::Fallback(path), Checkpoint::Fallback(lengths)) => {
                let mut db = history(path)?;
                for (id, &len) in lengths {
                    if len == 0 {
                        db.remove(id);
                    } else if let Some(v) = db.get_mut(id) {
                        v.truncate(len);
                    }
                }
                atomic_json(path, &db).map_err(|e| e.to_string())
            }
            _ => Err("The archive backend changed during an unfinished transaction".into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::AppStateSnapshot;

    fn exercise(store: &ArchiveGitStore) {
        let id = "legacy-1";
        let original = "# 归档 📝\r\nkeep\nend";
        let revised = "# 归档 📝\r\nchanged\nend\n";
        let mut state = AppStateSnapshot::default();
        let mut legacy = state.archive_content(original).unwrap();
        legacy.id = id.into();
        legacy.created_at = 42;
        legacy.updated_at = 0;
        let slice = std::slice::from_mut(&mut legacy);
        store.sync_legacy_archives(slice).unwrap();
        store.sync_legacy_archives(slice).unwrap();
        assert_eq!(legacy.updated_at, 42);
        assert_eq!(legacy.version_count, 1);
        let initial = legacy.head_commit.unwrap();
        assert_eq!(initial.len(), 7);
        assert_eq!(
            store
                .commit_archive(id, original, Some("unchanged"))
                .unwrap(),
            (Some(initial.clone()), 1)
        );
        let (head, n) = store.commit_archive(id, revised, Some("  ")).unwrap();
        let head = head.unwrap();
        assert_eq!(n, 2);
        assert_eq!(store.read_revision(id, &initial).unwrap(), original);
        let log = store.list_revisions(id).unwrap();
        assert_eq!(log[0].short_hash, head);
        assert_eq!(log[0].message, "Update (+2 -2 lines)");
        assert_eq!((log[0].additions, log[0].deletions), (2, 2));
        assert_eq!(log[1].message, "Initial archive");
        assert_eq!(log[1].additions, 3);
        let delta = store.diff_revision(id, &head, None).unwrap();
        assert_eq!((delta.additions, delta.deletions), (2, 2));
        assert_eq!(
            delta.lines[0],
            DiffLine {
                kind: DiffLineKind::Context,
                text: "# 归档 📝".into(),
                old_line: Some(1),
                new_line: Some(1)
            }
        );
        assert_eq!(delta.lines[1].old_line, Some(2));
        assert_eq!(delta.lines[1].new_line, None);
        let first = store.diff_revision(id, &initial, None).unwrap();
        assert!(first.from_hash.is_none());
        assert_eq!(first.lines[0].kind, DiffLineKind::Added);
        assert_eq!(
            store
                .diff_revision(id, &initial, Some(&head))
                .unwrap()
                .from_hash,
            Some(log[0].hash.clone())
        );
        let (text, restored, n) = store.rollback_archive(id, &initial).unwrap();
        assert_eq!((text.as_str(), n), (original, 3));
        assert_ne!(restored.as_ref(), Some(&initial));
        assert_eq!(
            store.list_revisions(id).unwrap()[0].message,
            format!("Revert to {initial}")
        );
        assert_eq!(store.rollback_archive(id, &initial).unwrap().2, 4);
        store.remove_archive(id).unwrap();
        let log = store.list_revisions(id).unwrap();
        assert_eq!(log.len(), 5);
        assert_eq!(log[0].message, format!("Delete archive {id}"));
        assert_eq!(log[0].deletions, 3);
        assert!(store.read_revision(id, &log[0].hash).is_err());
        assert_eq!(store.read_revision(id, &initial).unwrap(), original);
        assert!(store.read_revision(id, "HEAD:../../file").is_err());
        for bad in [
            "",
            "../escape",
            "x/y",
            "C:drive",
            "-option",
            "NUL",
            "con",
            "COM1",
            "foo\\bar",
        ] {
            assert!(store.commit_archive(bad, "content", None).is_err());
        }
    }
    #[test]
    fn real_git_migrates_versions_diffs_reverts_and_keeps_deleted_history() {
        if !git::available().unwrap() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let store = ArchiveGitStore::open(dir.path().into()).unwrap();
        assert_eq!(store.backend_kind(), "git");
        exercise(&store);
        let Backend::Git(repo) = store.backend else {
            unreachable!()
        };
        for (key, expected) in [
            ("user.name", "FoldNote"),
            ("user.email", "foldnote@local"),
            ("core.quotepath", "false"),
        ] {
            assert_eq!(
                repo.run(&["config", "--local", key]).unwrap().trim(),
                expected
            );
        }
        assert!(!repo.0.join("legacy-1.md").exists());
        assert!(repo.run(&["status", "--porcelain"]).unwrap().is_empty());
    }
    #[test]
    fn json_backend_matches_git_semantics_and_reopens() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("archive-revisions.json");
        atomic_json(&path, &History::new()).unwrap();
        let store = ArchiveGitStore::open(dir.path().into()).unwrap();
        assert_eq!(store.backend_kind(), "fallback");
        exercise(&store);
        let reopened = ArchiveGitStore::open(dir.path().into()).unwrap();
        let rows = reopened.list_revisions("legacy-1").unwrap();
        assert_eq!(rows.len(), 5);
        assert_eq!(rows[0].hash.len(), 64);
    }

    #[test]
    fn git_diff_parent_can_be_a_commit_to_a_different_archive() {
        if !git::available().unwrap() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let store = ArchiveGitStore::open(dir.path().into()).unwrap();
        store.commit_archive("a", "one", None).unwrap();
        let other = store.commit_archive("b", "two", None).unwrap().0.unwrap();
        let last = store.commit_archive("a", "three", None).unwrap().0.unwrap();
        let delta = store.diff_revision("a", &last, None).unwrap();
        assert!(delta.from_hash.as_ref().unwrap().starts_with(&other));
        assert_eq!(
            delta,
            store.diff_revision("a", &last, Some(&other)).unwrap()
        );
        assert_eq!(store.read_revision("a", &other).unwrap(), "one");
        assert!(store
            .diff_revision("b", &other, None)
            .unwrap()
            .from_hash
            .is_none());
    }
}
