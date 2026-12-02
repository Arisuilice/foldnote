use crate::state::{AppStateSnapshot, ARCHIVE_LIMIT, HISTORY_LIMIT};
use std::{
    env, fs, io,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

pub fn data_dir() -> io::Result<PathBuf> {
    if let Some(path) = env::var_os("FOLDNOTE_DATA_DIR").filter(|p| !p.is_empty()) {
        return Ok(PathBuf::from(path));
    }
    let roaming = env::var_os("APPDATA")
        .filter(|p| !p.is_empty())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "APPDATA is unavailable"))?;
    Ok(PathBuf::from(roaming).join("foldnote"))
}

pub fn state_path() -> io::Result<PathBuf> {
    Ok(data_dir()?.join("state.json"))
}
pub fn archive_repo_dir() -> io::Result<PathBuf> {
    Ok(data_dir()?.join("archive-repo"))
}
pub fn runtime_info_path() -> io::Result<PathBuf> {
    Ok(data_dir()?.join("runtime.json"))
}
pub fn skins_dir() -> io::Result<PathBuf> {
    Ok(data_dir()?.join("skins"))
}
pub fn plugins_dir() -> io::Result<PathBuf> {
    Ok(data_dir()?.join("plugins"))
}
pub fn plugin_storage_dir() -> io::Result<PathBuf> {
    Ok(data_dir()?.join("plugin-storage"))
}

pub(crate) fn is_windows_device_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end();
    let stem = stem.to_ascii_lowercase();
    matches!(
        stem.as_str(),
        "con" | "prn" | "aux" | "nul" | "conin$" | "conout$"
    ) || ["com", "lpt"].into_iter().any(|prefix| {
        stem.strip_prefix(prefix).is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    })
}

pub struct Store {
    path: PathBuf,
    pub snapshot: AppStateSnapshot,
}

impl Store {
    pub fn open(path: PathBuf) -> io::Result<Self> {
        let mut snapshot: AppStateSnapshot = match fs::File::open(&path) {
            Ok(file) => serde_json::from_reader(io::BufReader::new(file)).map_err(|e| {
                io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("{}: {e}", path.display()),
                )
            })?,
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let defaults = AppStateSnapshot::default();
                atomic_json(&path, &defaults)?;
                defaults
            }
            Err(e) => return Err(e),
        };
        if snapshot.skin_id.is_empty() {
            snapshot.skin_id = snapshot.theme.builtin_skin_id().into();
        }
        snapshot.history.truncate(HISTORY_LIMIT);
        snapshot.archives.truncate(ARCHIVE_LIMIT);
        Ok(Self { path, snapshot })
    }

    pub fn commit(&mut self, next: AppStateSnapshot) -> Result<(), String> {
        if next != self.snapshot {
            atomic_json(&self.path, &next)
                .map_err(|e| format!("Saving {}: {e}", self.path.display()))?;
            self.snapshot = next;
        }
        Ok(())
    }
}

pub(crate) fn atomic_json(path: &Path, value: &impl serde::Serialize) -> io::Result<()> {
    atomic_write(path, |writer| {
        serde_json::to_writer_pretty(&mut *writer, value)?;
        writer.write_all(b"\n")
    })
}

pub(crate) fn atomic_write(
    path: &Path,
    write: impl FnOnce(&mut dyn Write) -> io::Result<()>,
) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing state directory"))?;
    fs::create_dir_all(dir)?;
    // Same-volume replacement keeps the last complete file available until publication.
    let mut temp = NamedTempFile::new_in(dir)?;
    {
        let mut writer = io::BufWriter::new(&mut temp);
        write(&mut writer)?;
        writer.flush()?;
    }
    temp.as_file().sync_all()?;
    temp.persist(path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{ThemeMode, WindowMode};

    #[test]
    fn first_launch_and_repeated_atomic_replacements_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("foldnote/state.json");
        let mut store = Store::open(path.clone()).unwrap();
        assert_eq!(store.snapshot, AppStateSnapshot::default());
        assert!(path.is_file());
        let mut next = store.snapshot.clone();
        next.cut("> 第一条 📝");
        next.archive_content("# Archived\nkept forever").unwrap();
        next.content = "multiline\r\nmarkdown".into();
        next.mode = WindowMode::Expanded;
        next.theme = ThemeMode::Light;
        next.skin_id = "light".into();
        next.enabled_plugins.push("word-stats".into());
        next.auto_paste = false;
        next.always_on_top = false;
        store.commit(next.clone()).unwrap();
        assert_eq!(Store::open(path.clone()).unwrap().snapshot, next);
        next.history.clear();
        store.commit(next.clone()).unwrap();
        assert_eq!(Store::open(path.clone()).unwrap().snapshot, next);
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    }

    #[test]
    fn malformed_file_is_preserved_and_missing_fields_receive_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("state.json");
        fs::write(&path, "{bad").unwrap();
        assert!(
            matches!(Store::open(path.clone()), Err(e) if e.kind() == io::ErrorKind::InvalidData)
        );
        assert_eq!(fs::read_to_string(&path).unwrap(), "{bad");
        fs::write(&path, r#"{"content":"old note"}"#).unwrap();
        let s = Store::open(path).unwrap().snapshot;
        assert_eq!(
            s,
            AppStateSnapshot {
                content: "old note".into(),
                ..Default::default()
            }
        );
    }

    #[test]
    fn failed_save_keeps_in_memory_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path().join("blocked");
        fs::write(&parent, "file instead of directory").unwrap();
        let mut store = Store {
            path: parent.join("state.json"),
            snapshot: AppStateSnapshot::default(),
        };
        let next = AppStateSnapshot {
            content: "unsaved".into(),
            ..Default::default()
        };
        assert!(store.commit(next).is_err());
        assert_eq!(store.snapshot, AppStateSnapshot::default());
    }
}
