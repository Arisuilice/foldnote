use crate::state::WindowMode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs,
    io::{self, Read, Write},
    net::{Ipv4Addr, SocketAddrV4, TcpStream},
    path::Path,
    time::{Duration, Instant},
};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct RuntimeInfo {
    pub port: u16,
    pub token: String,
    pub pid: u32,
    pub version: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum IpcCommand {
    Status,
    Read,
    Write {
        content: String,
        title: Option<String>,
        #[serde(default)]
        append: bool,
        #[serde(default)]
        archive: bool,
        archive_id: Option<String>,
        message: Option<String>,
        open: Option<WindowMode>,
        #[serde(default)]
        focus: bool,
    },
    Clear,
    ArchiveList {
        query: Option<String>,
    },
    ArchiveSave {
        content: String,
        id: Option<String>,
        message: Option<String>,
    },
    ArchiveShow {
        id: String,
        rev: Option<String>,
    },
    ArchiveLog {
        id: String,
    },
    ArchiveDiff {
        id: String,
        rev: String,
        compare_to: Option<String>,
    },
    ArchiveRollback {
        id: String,
        rev: String,
    },
    HistoryList,
    SetMode {
        mode: WindowMode,
        #[serde(default)]
        focus: bool,
    },
    SetAutoPaste {
        enabled: bool,
    },
}

#[derive(Debug, Serialize, Deserialize)]
pub struct IpcRequest {
    pub token: String,
    pub command: IpcCommand,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct IpcResponse {
    pub ok: bool,
    pub data: Option<Value>,
    pub error: Option<String>,
}

pub(crate) fn send_line(writer: &mut TcpStream, value: &impl Serialize) -> Result<(), String> {
    let mut bytes = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    bytes.push(b'\n');
    writer.write_all(&bytes).map_err(|e| e.to_string())
}
pub(crate) fn receive_line<T: serde::de::DeserializeOwned>(
    reader: &TcpStream,
) -> Result<T, String> {
    receive_while(reader, || true)
}

pub(crate) fn receive_while<T: serde::de::DeserializeOwned>(
    mut reader: &TcpStream,
    running: impl Fn() -> bool,
) -> Result<T, String> {
    let mut bytes = Vec::new();
    let mut buffer = [0u8; 8192];
    let mut last_read = Instant::now();
    while running() {
        let size = match reader.read(&mut buffer) {
            Ok(0) => return Err("Incomplete IPC frame".into()),
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                ) && last_read.elapsed() < Duration::from_secs(5) =>
            {
                continue
            }
            Err(e) => return Err(e.to_string()),
        };
        last_read = Instant::now();
        let chunk = &buffer[..size];
        let newline = chunk.iter().position(|&b| b == b'\n');
        let end = newline.unwrap_or(size);
        if bytes.len() + end > 128 * 1024 * 1024 {
            return Err("Oversized IPC frame".into());
        }
        bytes.extend_from_slice(&chunk[..end]);
        if newline.is_some() {
            return serde_json::from_slice(&bytes).map_err(|e| e.to_string());
        }
    }
    Err("FoldNote is shutting down".into())
}
pub(crate) fn timeouts(stream: &TcpStream) -> io::Result<()> {
    let timeout = Some(Duration::from_secs(5));
    stream.set_read_timeout(timeout)?;
    stream.set_write_timeout(timeout)
}

// None means that no connection was made. After sending a request a lost
// response is an error: replaying an append or rollback could apply it twice.
pub fn try_live(dir: &Path, command: &IpcCommand) -> Result<Option<Value>, String> {
    let file = match fs::File::open(dir.join("runtime.json")) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let info: RuntimeInfo = match serde_json::from_reader(file) {
        Ok(info) => info,
        Err(e) if e.is_io() => return Err(format!("Reading runtime.json: {e}")),
        // Stale discovery metadata has no authority over the notebook lock.
        Err(_) => return Ok(None),
    };
    let addr = SocketAddrV4::new(Ipv4Addr::LOCALHOST, info.port);
    let mut stream = match TcpStream::connect_timeout(&addr.into(), Duration::from_millis(500)) {
        Ok(s) => s,
        Err(e)
            if matches!(
                e.kind(),
                io::ErrorKind::ConnectionRefused | io::ErrorKind::TimedOut
            ) =>
        {
            return Ok(None)
        }
        Err(e) => return Err(e.to_string()),
    };
    timeouts(&stream).map_err(|e| e.to_string())?;
    send_line(
        &mut stream,
        &IpcRequest {
            token: info.token,
            command: command.clone(),
        },
    )?;
    let response: IpcResponse = receive_line(&stream)?;
    if response.ok {
        response
            .data
            .ok_or("Missing IPC response data".into())
            .map(Some)
    } else {
        Err(response
            .error
            .unwrap_or_else(|| "IPC request failed".into()))
    }
}
