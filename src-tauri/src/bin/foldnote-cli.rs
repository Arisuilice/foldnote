use foldnote_lib::{
    ipc_protocol::{try_live, IpcCommand, VERSION},
    notebook::Notebook,
    persistence::data_dir,
    state::WindowMode,
};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    env, fs,
    io::{self, IsTerminal, Read, Write},
    path::Path,
    process::ExitCode,
    thread,
    time::{Duration, Instant},
};

const HELP: &str = r#"FoldNote CLI — control the running card or edit its local notebook offline

Usage
  foldnote-cli write [TEXT] [--file PATH | --stdin] [--title TITLE] [--append]
                     [--archive] [--archive-id ID] [--message MSG]
                     [--open compact|expanded|collapsed] [--focus] [--launch] [--json]
  foldnote-cli read | clear | status [--json]
  foldnote-cli open [compact|expanded|collapsed] [--focus] [--launch] [--json]
  foldnote-cli archive list [--query TEXT] [--json]
  foldnote-cli archive save [TEXT] [--file PATH | --stdin] [--id ID] [--message MSG] [--json]
  foldnote-cli archive show ID [--rev HASH] [--json]
  foldnote-cli archive log ID [--json]
  foldnote-cli archive diff ID REV [--compare-to REV] [--json]
  foldnote-cli archive rollback ID REV [--json]
  foldnote-cli history list [--json]
  foldnote-cli ui
  foldnote-cli --help | -h | --version | -V

Piped UTF-8 input is read automatically when TEXT and --file are omitted.
Use -- before text beginning with a dash. The default open mode is compact.
JSON success output contains ok, live, and data. Errors exit with code 1.

Examples
  foldnote-cli write "Meeting notes" --title Monday --archive --open compact
  foldnote-cli write --file notes.md --append --json
  foldnote-cli archive list --query Monday
  foldnote-cli archive diff ARCHIVE_ID 1a2b3c4
  foldnote-cli open expanded --launch --focus
"#;

struct Args {
    pos: Vec<String>,
    opts: BTreeMap<String, String>,
}
impl Args {
    fn parse(args: &[String], values: &[&str], flags: &[&str]) -> Result<Self, String> {
        let mut pos = Vec::new();
        let mut opts = BTreeMap::new();
        let mut iter = args.iter();
        while let Some(token) = iter.next() {
            if token == "--" {
                pos.extend(iter.cloned());
                break;
            }
            if !token.starts_with('-') || token == "-" {
                pos.push(token.clone());
                continue;
            }
            let (key, inline) = token
                .split_once('=')
                .map_or((token.as_str(), None), |(k, v)| (k, Some(v)));
            let value = if values.contains(&key) {
                match inline {
                    Some(v) => v.into(),
                    None => iter
                        .next()
                        .filter(|v| !v.starts_with("--"))
                        .ok_or_else(|| format!("{key} requires a value"))?
                        .clone(),
                }
            } else if (flags.contains(&key) || key == "--json") && inline.is_none() {
                String::new()
            } else {
                return Err(format!("Unknown option {token}"));
            };
            if opts.insert(key.into(), value).is_some() {
                return Err(format!("Duplicate option {key}"));
            }
        }
        Ok(Self { pos, opts })
    }
    fn has(&self, key: &str) -> bool {
        self.opts.contains_key(key)
    }
    fn get(&self, key: &str) -> Option<String> {
        self.opts.get(key).cloned()
    }
    fn content(&self) -> Result<String, String> {
        let sources =
            self.pos.len() + usize::from(self.has("--file")) + usize::from(self.has("--stdin"));
        if sources > 1 {
            return Err("Supply one text argument, --file, or --stdin".into());
        }
        if let Some(text) = self.pos.first() {
            return Ok(text.clone());
        }
        let text = if let Some(path) = self.get("--file") {
            fs::read_to_string(path).map_err(|e| e.to_string())?
        } else if self.has("--stdin") || !io::stdin().is_terminal() {
            let mut text = String::new();
            io::stdin()
                .read_to_string(&mut text)
                .map_err(|e| format!("Reading UTF-8 stdin: {e}"))?;
            text
        } else {
            return Err("Supply note text, --file, or --stdin".into());
        };
        Ok(text.strip_prefix('\u{feff}').unwrap_or(&text).into())
    }
}

fn mode(s: &str) -> Result<WindowMode, String> {
    match s {
        "compact" => Ok(WindowMode::Compact),
        "expanded" => Ok(WindowMode::Expanded),
        "collapsed" => Ok(WindowMode::Collapsed),
        _ => Err(format!("Unknown window mode {s}")),
    }
}

fn parse(args: &[String]) -> Result<(IpcCommand, bool, bool), String> {
    let (verb, args) = args.split_first().ok_or("Missing command")?;
    let (sub, args) = if verb == "archive" || verb == "history" {
        let (s, rest) = args.split_first().ok_or("Missing subcommand")?;
        (s.as_str(), rest)
    } else {
        ("", args)
    };
    let key = (verb.as_str(), sub);
    let (values, flags): (&[&str], &[&str]) = match key {
        ("write", "") => (
            &["--file", "--title", "--archive-id", "--message", "--open"],
            &["--stdin", "--append", "--archive", "--focus", "--launch"],
        ),
        ("open", "") => (&[], &["--focus", "--launch"]),
        ("archive", "save") => (&["--file", "--id", "--message"], &["--stdin"]),
        ("archive", "list") => (&["--query"], &[]),
        ("archive", "show") => (&["--rev"], &[]),
        ("archive", "diff") => (&["--compare-to"], &[]),
        ("archive", "log" | "rollback")
        | ("history", "list")
        | ("status" | "read" | "clear", "") => (&[], &[]),
        _ => return Err(format!("Unknown command {verb} {sub}. See --help.")),
    };
    let a = Args::parse(args, values, flags)?;
    use IpcCommand::*;
    let command = match (key, a.pos.as_slice()) {
        (("write", ""), _) => Write {
            content: a.content()?,
            title: a.get("--title"),
            append: a.has("--append"),
            archive: a.has("--archive"),
            archive_id: a.get("--archive-id"),
            message: a.get("--message"),
            open: a.get("--open").as_deref().map(mode).transpose()?,
            focus: a.has("--focus"),
        },
        (("archive", "save"), _) => ArchiveSave {
            content: a.content()?,
            id: a.get("--id"),
            message: a.get("--message"),
        },
        (("read", ""), []) => Read,
        (("status", ""), []) => Status,
        (("clear", ""), []) => Clear,
        (("open", ""), [] | [_]) => SetMode {
            mode: mode(a.pos.first().map_or("compact", String::as_str))?,
            focus: a.has("--focus"),
        },
        (("archive", "list"), []) => ArchiveList {
            query: a.get("--query"),
        },
        (("archive", "show"), [id]) => ArchiveShow {
            id: id.clone(),
            rev: a.get("--rev"),
        },
        (("archive", "log"), [id]) => ArchiveLog { id: id.clone() },
        (("archive", "diff"), [id, rev]) => ArchiveDiff {
            id: id.clone(),
            rev: rev.clone(),
            compare_to: a.get("--compare-to"),
        },
        (("archive", "rollback"), [id, rev]) => ArchiveRollback {
            id: id.clone(),
            rev: rev.clone(),
        },
        (("history", "list"), []) => HistoryList,
        _ => return Err(format!("Incorrect arguments for {verb} {sub}. See --help.")),
    };
    Ok((command, a.has("--launch"), a.has("--json")))
}

fn launch() -> Result<(), String> {
    let path = env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(if cfg!(windows) {
            "foldnote.exe"
        } else {
            "foldnote"
        });
    spawn_detached(&path).map_err(|e| format!("Launching {}: {e}", path.display()))
}

#[cfg(windows)]
fn spawn_detached(path: &Path) -> io::Result<()> {
    use std::{os::windows::ffi::OsStrExt, ptr};
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            CreateProcessW, CREATE_NEW_PROCESS_GROUP, DETACHED_PROCESS, PROCESS_INFORMATION,
            STARTUPINFOW,
        },
    };
    let exe: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let startup = STARTUPINFOW {
        cb: std::mem::size_of::<STARTUPINFOW>() as u32,
        ..Default::default()
    };
    let mut child = PROCESS_INFORMATION::default();
    // Inheriting even an unused PowerShell pipe handle prevents the caller
    // from seeing EOF until the GUI exits. The desktop needs no caller handles.
    unsafe {
        if CreateProcessW(
            exe.as_ptr(),
            ptr::null_mut(),
            ptr::null(),
            ptr::null(),
            0,
            DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP,
            ptr::null(),
            ptr::null(),
            &startup,
            &mut child,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        CloseHandle(child.hThread);
        CloseHandle(child.hProcess);
    }
    Ok(())
}

#[cfg(not(windows))]
fn spawn_detached(path: &Path) -> io::Result<()> {
    use std::process::{Command, Stdio};
    Command::new(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
}

fn dispatch(dir: &Path, command: &IpcCommand, mut start: bool) -> Result<(bool, Value), String> {
    let started = Instant::now();
    let mut launched = None;
    loop {
        if let Some(data) = try_live(dir, command)? {
            return Ok((true, data));
        }
        if launched.is_none_or(|t: Instant| t.elapsed() >= Duration::from_secs(5)) {
            if let Some(mut book) = Notebook::try_open(dir)? {
                if start {
                    start = false;
                    match launch() {
                        Ok(()) => {
                            launched = Some(Instant::now());
                            continue;
                        }
                        Err(e) => eprintln!("{e}"),
                    }
                }
                return book.offline(command.clone()).map(|data| (false, data));
            }
        }
        if started.elapsed() > Duration::from_secs(12) {
            return Err("The notebook is busy and live IPC is unavailable".into());
        }
        thread::sleep(Duration::from_millis(50));
    }
}

fn human(cmd: &IpcCommand, data: &Value) {
    use IpcCommand::*;
    match cmd {
        Read | ArchiveShow { .. } => print!("{}", data["content"].as_str().unwrap_or("")),
        ArchiveLog { .. } | ArchiveList { .. } | HistoryList => {
            for row in data.as_array().into_iter().flatten() {
                println!(
                    "{}  {}",
                    row["shortHash"]
                        .as_str()
                        .or(row["id"].as_str())
                        .unwrap_or(""),
                    row["message"]
                        .as_str()
                        .or(row["preview"].as_str())
                        .unwrap_or("")
                );
            }
        }
        ArchiveDiff { .. } => {
            println!("+{} -{}", data["additions"], data["deletions"]);
            for line in data["lines"].as_array().into_iter().flatten() {
                let prefix = match line["kind"].as_str() {
                    Some("added") => "+",
                    Some("removed") => "-",
                    _ => " ",
                };
                println!("{prefix}{}", line["text"].as_str().unwrap_or(""));
            }
        }
        Clear => println!("Cleared."),
        Write { .. } | ArchiveRollback { .. } => println!(
            "Saved.{}",
            data["activeArchiveId"]
                .as_str()
                .map(|id| format!(" Archive {id}"))
                .unwrap_or_default()
        ),
        ArchiveSave { .. } => println!(
            "{}  {}",
            data["id"].as_str().unwrap_or(""),
            data["headCommit"].as_str().unwrap_or("")
        ),
        _ => println!("{}", serde_json::to_string_pretty(data).unwrap()),
    }
}

fn dashboard(dir: &Path) -> Result<(), String> {
    let (live, status) = dispatch(dir, &IpcCommand::Status, false)?;
    let (_, note) = dispatch(dir, &IpcCommand::Read, false)?;
    println!(
        "FoldNote {} · {} · {} · {} archives",
        VERSION,
        if live { "live" } else { "offline" },
        status["mode"],
        status["archiveCount"]
    );
    println!(
        "{}",
        note["content"]
            .as_str()
            .unwrap_or("")
            .chars()
            .take(240)
            .collect::<String>()
    );
    let help="read | write TEXT | append TEXT | clear | archives | log ID | diff ID REV | rollback ID REV | open [MODE] | auto on/off | help | quit";
    println!("{help}");
    loop {
        print!("foldnote> ");
        io::stdout().flush().map_err(|e| e.to_string())?;
        let mut line = String::new();
        if io::stdin()
            .read_line(&mut line)
            .map_err(|e| e.to_string())?
            == 0
        {
            break;
        }
        let (verb, rest) = line
            .trim()
            .split_once(char::is_whitespace)
            .map_or((line.trim(), ""), |(v, r)| (v, r.trim_start()));
        let args: Vec<String> = match verb {
            "quit" | "exit" => break,
            "" => continue,
            "help" => {
                println!("{help}");
                continue;
            }
            "auto" => {
                let enabled = match rest {
                    "on" => true,
                    "off" => false,
                    _ => {
                        eprintln!("Use auto on or auto off");
                        continue;
                    }
                };
                match dispatch(dir, &IpcCommand::SetAutoPaste { enabled }, false) {
                    Ok(_) => println!("Auto-paste {rest}"),
                    Err(e) => eprintln!("{e}"),
                };
                continue;
            }
            "write" | "append" => {
                let mut args = vec!["write".into()];
                if verb == "append" {
                    args.push("--append".into());
                }
                args.extend(["--".into(), rest.into()]);
                args
            }
            "archives" => vec!["archive".into(), "list".into()],
            "log" | "diff" | "rollback" => ["archive", verb]
                .into_iter()
                .chain(rest.split_whitespace())
                .map(String::from)
                .collect(),
            _ => line.split_whitespace().map(String::from).collect(),
        };
        match parse(&args)
            .and_then(|(cmd, start, _)| dispatch(dir, &cmd, start).map(|(_, data)| (cmd, data)))
        {
            Ok((cmd, data)) => {
                human(&cmd, &data);
                println!();
            }
            Err(e) => eprintln!("{e}"),
        }
    }
    Ok(())
}

fn run(args: &[String]) -> Result<(), String> {
    match args {
        [v] if v == "--help" || v == "-h" => {
            print!("{HELP}");
            return Ok(());
        }
        [v] if v == "--version" || v == "-V" => {
            println!("foldnote-cli {VERSION}");
            return Ok(());
        }
        [] if !io::stdin().is_terminal() => {
            print!("{HELP}");
            return Ok(());
        }
        _ => {}
    }
    let dir = data_dir().map_err(|e| e.to_string())?;
    if args.is_empty() || args == ["ui"] {
        return dashboard(&dir);
    }
    let (cmd, start, as_json) = parse(args)?;
    let (live, data) = dispatch(&dir, &cmd, start)?;
    if as_json {
        println!("{}", json!({"ok":true,"live":live,"data":data}));
    } else {
        human(&cmd, &data);
    }
    Ok(())
}
fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            if args
                .iter()
                .take_while(|a| a.as_str() != "--")
                .any(|a| a == "--json")
            {
                println!("{}", json!({"ok":false,"error":e}));
            } else {
                eprintln!("foldnote-cli: {e}");
            }
            ExitCode::FAILURE
        }
    }
}
