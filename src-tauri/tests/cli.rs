use foldnote_lib::ipc_protocol::{IpcCommand, IpcRequest};
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    net::{Ipv4Addr, TcpListener},
    path::Path,
    process::{Command, Output, Stdio},
    thread,
};
use tempfile::tempdir;

fn cli(dir: &Path) -> Command {
    let mut cmd = Command::new(env!("CARGO_BIN_EXE_foldnote-cli"));
    cmd.env("FOLDNOTE_DATA_DIR", dir).stdin(Stdio::null());
    cmd
}
fn decoded(out: Output) -> Value {
    assert!(
        out.status.success(),
        "{}\n{}",
        String::from_utf8_lossy(&out.stderr),
        String::from_utf8_lossy(&out.stdout)
    );
    serde_json::from_slice(&out.stdout).unwrap()
}
fn offline(dir: &Path, args: &[&str]) -> Value {
    let value = decoded(cli(dir).args(args).arg("--json").output().unwrap());
    assert_eq!(value["live"], false);
    assert_eq!(value["ok"], true);
    value["data"].clone()
}

#[test]
fn offline_note_archive_and_history_round_trip() {
    let temp = tempdir().unwrap();
    let dir = temp.path();
    let s = offline(
        dir,
        &[
            "write",
            "第一行 📝",
            "--title",
            "标题",
            "--archive",
            "--open",
            "expanded",
        ],
    );
    let id = s["activeArchiveId"].as_str().unwrap();
    let initial = "# 标题\n\n第一行 📝";
    assert_eq!(s["content"], initial);
    assert_eq!(offline(dir, &["read"])["content"], initial);
    assert_eq!(
        cli(dir).arg("read").output().unwrap().stdout,
        initial.as_bytes()
    );
    assert_eq!(
        offline(dir, &["archive", "list", "--query", "标题"])[0]["id"],
        id
    );
    let log = offline(dir, &["archive", "log", id]);
    let first = log[0]["shortHash"].as_str().unwrap();
    let update = offline(
        dir,
        &[
            "archive",
            "save",
            "changed\n第二行",
            "--id",
            id,
            "--message",
            "second",
        ],
    );
    let second = update["headCommit"].as_str().unwrap();
    assert_eq!(update["versionCount"], 2);
    assert_eq!(
        offline(dir, &["archive", "log", id])[0]["message"],
        "second"
    );
    assert_eq!(
        offline(dir, &["archive", "show", id, "--rev", first])["content"],
        initial
    );
    let diff = offline(dir, &["archive", "diff", id, second, "--compare-to", first]);
    assert_eq!(diff["additions"], 2);
    assert_eq!(diff["deletions"], 3);
    let restored = offline(dir, &["archive", "rollback", id, first]);
    assert_eq!(restored["archives"][0]["versionCount"], 3);
    assert_eq!(restored["content"], initial);
    let cleared = offline(dir, &["clear"]);
    assert_eq!(cleared["content"], "");
    assert!(cleared["activeArchiveId"].is_null());
    assert_eq!(offline(dir, &["history", "list"])[0]["source"], "clear");
    let status = offline(dir, &["status"]);
    assert_eq!(status["mode"], "expanded");
    assert_eq!(status["contentLength"], 0);
    assert_eq!(status["archiveCount"], 1);
}

#[test]
fn missing_git_falls_back_and_utf8_stdin_file_and_append_work() {
    let temp = tempdir().unwrap();
    let dir = temp.path();
    let mut child = cli(dir)
        .env("PATH", dir)
        .args(["write", "--archive", "--json"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all("一\n二 📝".as_bytes())
        .unwrap();
    let data = decoded(child.wait_with_output().unwrap());
    assert_eq!(data["data"]["content"], "一\n二 📝");
    assert_eq!(offline(dir, &["status"])["gitBackend"], "fallback");
    let path = dir.join("中文.txt");
    fs::write(&path, "三").unwrap();
    let next = offline(
        dir,
        &["write", "--file", path.to_str().unwrap(), "--append"],
    );
    assert_eq!(next["content"], "一\n二 📝\n\n三");
    assert_eq!(next["history"][0]["source"], "cli");
    assert!(next["activeArchiveId"].is_null());
}

#[test]
fn concurrent_offline_appends_both_survive() {
    let temp = tempdir().unwrap();
    let dir = temp.path();
    offline(dir, &["write", "base"]);
    let spawn = |text: &str| {
        cli(dir)
            .args(["write", text, "--append", "--json"])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap()
    };
    let a = spawn("a");
    let b = spawn("b");
    decoded(a.wait_with_output().unwrap());
    decoded(b.wait_with_output().unwrap());
    let content = offline(dir, &["read"])["content"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(matches!(
        content.as_str(),
        "base\n\na\n\nb" | "base\n\nb\n\na"
    ));
}

#[test]
fn stale_discovery_and_interactive_commands_use_offline_state() {
    let temp = tempdir().unwrap();
    let dir = temp.path();
    fs::write(dir.join("runtime.json"), "{truncated").unwrap();
    let mut ui = cli(dir)
        .arg("ui")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    ui.stdin
        .take()
        .unwrap()
        .write_all(b"write alpha\nappend beta\nauto off\nopen expanded\nhelp\nquit\n")
        .unwrap();
    let output = ui.wait_with_output().unwrap();
    assert!(output.status.success());
    assert!(String::from_utf8(output.stdout)
        .unwrap()
        .contains("auto on/off"));
    assert_eq!(offline(dir, &["read"])["content"], "alpha\n\nbeta");
    let status = offline(dir, &["status"]);
    assert_eq!(status["autoPaste"], false);
    assert_eq!(status["mode"], "expanded");
    for flag in ["--version", "-V", "--help", "-h"] {
        assert!(cli(dir).arg(flag).output().unwrap().status.success());
    }
}

#[test]
fn live_cli_uses_authenticated_tcp_and_never_replays_an_unacknowledged_write() {
    let temp = tempdir().unwrap();
    let dir = temp.path();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    fs::write(dir.join("runtime.json"),json!({"port":listener.local_addr().unwrap().port(),"pid":42,"version":"0.2.0","token":"fixture"}).to_string()).unwrap();
    let worker = thread::spawn(move || {
        for reply in [true, false] {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line).unwrap();
            let request: IpcRequest = serde_json::from_str(&line).unwrap();
            assert_eq!(request.token, "fixture");
            if reply {
                assert_eq!(request.command, IpcCommand::Read);
                writeln!(
                    stream,
                    "{}",
                    json!({"ok":true,"data":{"content":"live note"},"error":null})
                )
                .unwrap();
            } else {
                assert!(matches!(
                    request.command,
                    IpcCommand::Write { append: true, .. }
                ));
            }
        }
    });
    let live = decoded(cli(dir).args(["read", "--json"]).output().unwrap());
    assert_eq!(
        live,
        json!({"ok":true,"live":true,"data":{"content":"live note"}})
    );
    let out = cli(dir)
        .args(["write", "once", "--append", "--json"])
        .output()
        .unwrap();
    assert!(!out.status.success());
    worker.join().unwrap();
    assert!(!dir.join("state.json").exists());
}
