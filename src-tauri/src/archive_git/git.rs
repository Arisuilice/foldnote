use super::ArchiveRevision;
use std::{
    collections::BTreeMap,
    fs, io,
    path::{Path, PathBuf},
    process::{Command, Output},
};

fn command() -> Command {
    let mut cmd = Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    for key in [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_COMMON_DIR",
    ] {
        cmd.env_remove(key);
    }
    cmd
}

pub(super) fn available() -> Result<bool, String> {
    match command().arg("--version").output() {
        Ok(out) if out.status.success() => Ok(true),
        Ok(out) => Err(String::from_utf8_lossy(&out.stderr).into_owned()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

pub(super) struct Repo(pub PathBuf);

impl Repo {
    pub fn open(path: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
        let repo = Self(path);
        let attrs = repo.0.join(".git/info/attributes");
        if !attrs.exists() {
            repo.run(&["init", "--quiet"])?;
            for (key, value) in [
                ("user.name", "FoldNote"),
                ("user.email", "foldnote@local"),
                ("core.quotepath", "false"),
                ("core.autocrlf", "false"),
            ] {
                repo.run(&["config", "--local", key, value])?;
            }
            // This private repo stores bytes verbatim even with global Git attributes.
            fs::create_dir_all(attrs.parent().unwrap()).map_err(|e| e.to_string())?;
            fs::write(
                attrs,
                b"*.md -text -filter -ident -working-tree-encoding diff\n",
            )
            .map_err(|e| e.to_string())?;
        }
        Ok(repo)
    }

    fn output(&self, args: &[&str]) -> Result<Output, String> {
        command()
            .current_dir(&self.0)
            .args([
                "-c",
                "commit.gpgSign=false",
                "-c",
                "core.hooksPath=.git/foldnote-no-hooks",
                "--literal-pathspecs",
            ])
            .args(args)
            .output()
            .map_err(|e| format!("Running Git: {e}"))
    }

    fn checked(out: Output) -> Result<String, String> {
        if !out.status.success() {
            return Err(format!(
                "Git: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        String::from_utf8(out.stdout).map_err(|e| e.to_string())
    }

    pub fn run(&self, args: &[&str]) -> Result<String, String> {
        Self::checked(self.output(args)?)
    }

    pub fn head(&self) -> Result<Option<String>, String> {
        let out = self.output(&["rev-parse", "--quiet", "--verify", "HEAD"])?;
        if out.status.code() == Some(1) {
            return Ok(None);
        }
        Ok(Some(Self::checked(out)?.trim().into()))
    }

    pub fn logs(&self) -> Result<BTreeMap<String, Vec<ArchiveRevision>>, String> {
        let mut logs = BTreeMap::<String, Vec<ArchiveRevision>>::new();
        if self.head()?.is_none() {
            return Ok(logs);
        }
        // An explicit revert can restore identical bytes. Its empty commit has
        // no numstat row, so associate it with the archive via a commit trailer.
        let output = self.run(&[
            "log",
            "--no-color",
            "--no-renames",
            "--format=%H%x00%ct%x00%s%x00%(trailers:key=FoldNote-Archive,valueonly,separator=%x2C)",
            "--numstat",
        ])?;
        let mut lines = output.lines().filter(|s| !s.is_empty()).peekable();
        while let Some(header) = lines.next() {
            let mut parts = header.splitn(4, '\0');
            let hash = parts.next().unwrap();
            let short_hash = hash.get(..7).ok_or("Invalid Git hash")?;
            let timestamp: u64 = parts
                .next()
                .ok_or("Missing Git timestamp")?
                .parse()
                .map_err(|_| "Invalid Git timestamp")?;
            let message = parts.next().ok_or("Missing Git subject")?;
            let trailer = parts.next().ok_or("Missing Git trailer field")?;
            let row = ArchiveRevision {
                hash: hash.into(),
                short_hash: short_hash.into(),
                timestamp: timestamp * 1000,
                message: message.into(),
                additions: 0,
                deletions: 0,
            };
            if lines.peek().is_none_or(|l| l.contains('\0')) && !trailer.is_empty() {
                logs.entry(trailer.into()).or_default().push(row);
                continue;
            }
            while let Some(line) = lines.next_if(|l| !l.contains('\0')) {
                let mut fields = line.splitn(3, '\t');
                let mut revision = row.clone();
                let added = fields.next();
                let removed = fields.next();
                let file = fields.next().ok_or("Missing Git path")?;
                if !file.ends_with(".md") {
                    continue;
                }
                revision.additions = added
                    .and_then(|v| v.parse().ok())
                    .ok_or("Invalid Git addition count")?;
                revision.deletions = removed
                    .and_then(|v| v.parse().ok())
                    .ok_or("Invalid Git deletion count")?;
                logs.entry(file.into()).or_default().push(revision);
            }
        }
        Ok(logs)
    }

    pub fn content(&self, file: &str, hash: &str) -> Result<Option<String>, String> {
        if self
            .run(&["ls-tree", "--name-only", hash, "--", file])?
            .is_empty()
        {
            return Ok(None);
        }
        self.run(&["show", &format!("{hash}:{file}")]).map(Some)
    }

    pub fn parent(&self, hash: &str) -> Result<Option<String>, String> {
        Ok(self
            .run(&["rev-list", "--parents", "-1", hash])?
            .split_whitespace()
            .nth(1)
            .map(String::from))
    }

    pub fn resolve_commit(&self, hash: &str) -> Result<String, String> {
        super::validate_hash(hash)?;
        Ok(self
            .run(&[
                "rev-parse",
                "--verify",
                &format!("{}^{{commit}}", hash.to_ascii_lowercase()),
            ])?
            .trim()
            .into())
    }

    pub fn publish(
        &self,
        file: &str,
        content: Option<&str>,
        message: &str,
        empty_revert: bool,
    ) -> Result<String, String> {
        if empty_revert {
            self.run(&[
                "commit",
                "--quiet",
                "--allow-empty",
                "--only",
                "-m",
                message,
                "-m",
                &format!("FoldNote-Archive: {file}"),
            ])?;
            return self.head()?.ok_or("Missing revert commit".into());
        }
        if let Some(text) = content {
            crate::persistence::atomic_write(&self.0.join(file), |w| w.write_all(text.as_bytes()))
                .map_err(|e| e.to_string())?;
            self.run(&["add", "--force", "--", file])?;
        } else {
            self.run(&["rm", "--quiet", "--", file])?;
        }
        self.run(&["commit", "--quiet", "--only", "-m", message, "--", file])?;
        self.head()?.ok_or("Missing new Git commit".into())
    }

    // Only the app-owned paths in the interrupted transaction are reset.
    pub fn restore(&self, head: Option<&str>, files: &[String]) -> Result<(), String> {
        if let Some(hash) = head {
            self.run(&["update-ref", "HEAD", hash])?;
        } else if self.head()?.is_some() {
            self.run(&["update-ref", "-d", "HEAD"])?;
        }
        for file in files {
            let path = self.0.join(file);
            if let Some(hash) = head {
                self.run(&["reset", "--quiet", hash, "--", file])?;
                if let Some(text) = self.content(file, hash)? {
                    crate::persistence::atomic_write(&path, |w| w.write_all(text.as_bytes()))
                        .map_err(|e| e.to_string())?;
                    continue;
                }
            } else {
                self.run(&[
                    "rm",
                    "--cached",
                    "--quiet",
                    "--force",
                    "--ignore-unmatch",
                    "--",
                    file,
                ])?;
            }
            remove_if_present(&path)?;
        }
        Ok(())
    }
}

pub(super) fn remove_if_present(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
