use crate::{
    commands,
    ipc_protocol::{
        receive_while, send_line, IpcCommand, IpcRequest, IpcResponse, RuntimeInfo, VERSION,
    },
    persistence::atomic_json,
};
use serde_json::Value;
use std::{
    fs, io,
    net::{Ipv4Addr, Shutdown, SocketAddrV4, TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::Duration,
};
use tauri::AppHandle;
use uuid::Uuid;

pub struct Server {
    info: RuntimeInfo,
    path: PathBuf,
    stopping: Arc<AtomicBool>,
    active_connection: Arc<Mutex<Option<TcpStream>>>,
    worker: Mutex<Option<JoinHandle<()>>>,
}
impl Server {
    pub fn port(&self) -> u16 {
        self.info.port
    }
    pub fn is_active(&self) -> bool {
        !self.stopping.load(Ordering::Acquire)
    }
    pub fn start(app: AppHandle, dir: PathBuf) -> Result<Self, String> {
        Self::listen(dir, move |command, stopping| {
            // Tauri window and tray operations run on the UI thread. Never hold
            // the session mutex while waiting for that thread to dispatch.
            let (tx, rx) = mpsc::channel();
            let handle = app.clone();
            let quit = stopping.clone();
            app.run_on_main_thread(move || {
                if !quit.load(Ordering::Acquire) {
                    let _ = tx.send(commands::execute_ipc(&handle, command));
                }
            })
            .map_err(|e| e.to_string())?;
            while !stopping.load(Ordering::Acquire) {
                match rx.recv_timeout(Duration::from_millis(50)) {
                    Ok(result) => return result,
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                }
            }
            Err("FoldNote is shutting down".into())
        })
    }
    fn listen(
        dir: PathBuf,
        dispatch: impl Fn(IpcCommand, &Arc<AtomicBool>) -> Result<Value, String> + Send + 'static,
    ) -> Result<Self, String> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|e| e.to_string())?;
        let info = RuntimeInfo {
            port: listener.local_addr().map_err(|e| e.to_string())?.port(),
            token: Uuid::new_v4().to_string(),
            pid: std::process::id(),
            version: VERSION.into(),
        };
        let path = dir.join("runtime.json");
        let stopping = Arc::new(AtomicBool::new(false));
        let quit = stopping.clone();
        let active_connection = Arc::new(Mutex::new(None));
        let current = active_connection.clone();
        let token = info.token.clone();
        let worker = thread::Builder::new()
            .name("foldnote-ipc".into())
            .spawn(move || {
                while !quit.load(Ordering::Acquire) {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            {
                                let mut slot = current.lock().unwrap_or_else(|e| e.into_inner());
                                if quit.load(Ordering::Acquire) {
                                    break;
                                }
                                let Ok(socket) = stream.try_clone() else {
                                    continue;
                                };
                                *slot = Some(socket);
                            }
                            let result =
                                handle(&mut stream, &token, &quit, |cmd| dispatch(cmd, &quit));
                            if quit.load(Ordering::Acquire) {
                                break;
                            }
                            let response = match result {
                                Ok(data) => IpcResponse {
                                    ok: true,
                                    data: Some(data),
                                    error: None,
                                },
                                Err(e) => IpcResponse {
                                    ok: false,
                                    data: None,
                                    error: Some(e),
                                },
                            };
                            let _ = send_line(&mut stream, &response);
                            current.lock().unwrap_or_else(|e| e.into_inner()).take();
                        }
                        Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                        Err(e) => {
                            eprintln!("IPC listener: {e}");
                            break;
                        }
                    }
                }
                quit.store(true, Ordering::Release);
            })
            .map_err(|e| e.to_string())?;
        let server = Self {
            info,
            path,
            stopping,
            active_connection,
            worker: Mutex::new(Some(worker)),
        };
        atomic_json(&server.path, &server.info).map_err(|e| e.to_string())?;
        Ok(server)
    }
    pub fn stop(&self) {
        self.stopping.store(true, Ordering::Release);
        if let Some(worker) = self.worker.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let current = self
                .active_connection
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take();
            if let Some(stream) = current {
                let _ = stream.shutdown(Shutdown::Both);
            }
            // Wake a blocking accept without polling when FoldNote is idle.
            let address = SocketAddrV4::new(Ipv4Addr::LOCALHOST, self.port());
            let _ = TcpStream::connect_timeout(&address.into(), Duration::from_millis(100));
            let _ = worker.join();
            let current = fs::File::open(&self.path)
                .ok()
                .and_then(|f| serde_json::from_reader::<_, RuntimeInfo>(f).ok());
            if current.is_some_and(|r| r.token == self.info.token && r.pid == self.info.pid) {
                if let Err(e) = fs::remove_file(&self.path) {
                    eprintln!("Removing runtime.json: {e}");
                }
            }
        }
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

fn handle(
    stream: &mut TcpStream,
    token: &str,
    stopping: &AtomicBool,
    dispatch: impl FnOnce(IpcCommand) -> Result<Value, String>,
) -> Result<Value, String> {
    // Winsock can leave a synchronous read pending after another thread
    // shuts down a duplicate socket. Check cancellation between short reads.
    stream
        .set_read_timeout(Some(Duration::from_millis(100)))
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .map_err(|e| e.to_string())?;
    let request: IpcRequest = receive_while(stream, || !stopping.load(Ordering::Acquire))?;
    if request.token != token {
        return Err("Invalid IPC token".into());
    }
    dispatch(request.command)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ipc_protocol::{receive_line, try_live};
    use serde_json::json;
    #[test]
    fn loopback_rejects_bad_tokens_and_round_trips_the_wire_command() {
        let dir = tempfile::tempdir().unwrap();
        let server = Server::listen(dir.path().into(), |cmd, _| Ok(json!(cmd))).unwrap();
        let cmd = IpcCommand::ArchiveDiff {
            id: "abc".into(),
            rev: "1234567".into(),
            compare_to: Some("7654321".into()),
        };
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, server.port())).unwrap();
        send_line(
            &mut stream,
            &IpcRequest {
                token: "wrong".into(),
                command: cmd.clone(),
            },
        )
        .unwrap();
        let response: IpcResponse = receive_line(&stream).unwrap();
        assert!(!response.ok && response.data.is_none());
        assert_eq!(
            try_live(dir.path(), &cmd).unwrap(),
            Some(json!({"type":"archiveDiff","id":"abc","rev":"1234567","compareTo":"7654321"}))
        );
        server.stop();
        assert!(!dir.path().join("runtime.json").exists());
    }
    #[test]
    fn shutdown_preserves_a_replacement_runtime_file() {
        let dir = tempfile::tempdir().unwrap();
        let server = Server::listen(dir.path().into(), |_, _| Ok(Value::Null)).unwrap();
        let mut other = server.info.clone();
        other.token = "new owner".into();
        atomic_json(&server.path, &other).unwrap();
        server.stop();
        assert!(server.path.is_file());
    }

    #[test]
    fn shutdown_releases_a_client_that_has_not_finished_its_request() {
        let dir = tempfile::tempdir().unwrap();
        let server = Server::listen(dir.path().into(), |_, _| {
            panic!("incomplete request dispatched")
        })
        .unwrap();
        let _client = TcpStream::connect((Ipv4Addr::LOCALHOST, server.port())).unwrap();
        let start = std::time::Instant::now();
        while server.active_connection.lock().unwrap().is_none() {
            assert!(start.elapsed() < Duration::from_secs(3));
            thread::yield_now();
        }
        server.stop();
        assert!(start.elapsed() < Duration::from_secs(3));
        assert!(!server.is_active() && !server.path.exists());
    }

    #[test]
    fn a_fragmented_frame_survives_the_shutdown_poll_interval() {
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let server = Server::listen(dir.path().into(), |cmd, _| Ok(json!(cmd))).unwrap();
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, server.port())).unwrap();
        let request = IpcRequest {
            token: server.info.token.clone(),
            command: IpcCommand::Read,
        };
        let bytes = serde_json::to_vec(&request).unwrap();
        stream.write_all(&bytes[..8]).unwrap();
        thread::sleep(Duration::from_millis(250));
        stream.write_all(&bytes[8..]).unwrap();
        stream.write_all(b"\n").unwrap();
        let reply: IpcResponse = receive_line(&stream).unwrap();
        assert_eq!(reply.data, Some(json!({"type":"read"})));
    }
}
