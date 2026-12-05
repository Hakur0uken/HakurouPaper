use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize, Serialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Suite {
    Microsoft,
    Wps,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Word,
    Ppt,
}

#[derive(Deserialize, Serialize)]
#[serde(
    tag = "action",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Request {
    List {},
    #[serde(skip_deserializing)]
    StaticSlide {
        file: String,
        running_path: String,
        page: u32,
        slide_id: u32,
    },
    SlideImage {
        kind: Kind,
        key: String,
        // Only the version renderer supplies a verified fallback path.
        #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
        running_path: Option<String>,
        page: u32,
        slide_id: u32,
    },
}

// Only a rebuilt static page may enter this private worker action.
#[cfg(windows)]
pub(crate) fn static_slide(
    bytes: &[u8],
    running_path: &str,
    page: u32,
    slide_id: u32,
    suite: Suite,
) -> Result<Value, String> {
    use std::io::Write;
    let path = std::env::temp_dir().join(format!(
        "HakurouPreview-{}.pptx",
        uuid::Uuid::new_v4().simple()
    ));
    let mut out = std::fs::File::create_new(&path).map_err(|_| "bridge")?;
    let written = out.write_all(bytes);
    drop(out);
    let result = written.map_err(|_| "bridge".to_string()).and_then(|_| {
        run(
            Request::StaticSlide {
                file: path.to_string_lossy().into_owned(),
                running_path: running_path.to_owned(),
                page,
                slide_id,
            },
            suite,
        )
    });
    let _ = std::fs::remove_file(&path);
    result
}

// Export just the selected slide from one already-open presentation. Never
// use ActivePresentation or open a historical file to obtain a preview.
#[cfg(windows)]
pub(crate) fn saved_slide(
    path: &str,
    suite: Suite,
    page: u32,
    slide_id: u32,
) -> Result<Value, String> {
    let all = run(Request::List {}, suite)?;
    let target = std::path::Path::new(path)
        .canonicalize()
        .map_err(|_| "closed")?;
    let mut matches = all["documents"]
        .as_array()
        .ok_or("closed")?
        .iter()
        .filter(|item| {
            item["kind"] == "ppt"
                && item["location"].as_str().is_some_and(|s| {
                    s.as_bytes().get(1) == Some(&b':')
                        && std::path::Path::new(s)
                            .canonicalize()
                            .is_ok_and(|p| p == target)
                })
        });
    let first = matches.next();
    if matches.next().is_some() || all["incomplete"] == true {
        return Err("stale".into());
    }
    let (key, running_path) = match first {
        Some(item) if all["ppt"] == "ready" => {
            (item["key"].as_str().ok_or("closed")?.to_owned(), None)
        }
        None if matches!(suite, Suite::Wps) => (String::new(), Some(path.to_owned())),
        _ => return Err("closed".into()),
    };
    run(
        Request::SlideImage {
            kind: Kind::Ppt,
            key,
            running_path,
            page,
            slide_id,
        },
        suite,
    )
}

// Use the system .NET Framework COM runtime, independent of PATH and optional PowerShell 7.
// The script is fixed at build time. Only typed JSON travels over stdin.
#[cfg(windows)]
fn run(request: Request, suite: Suite) -> Result<Value, String> {
    use std::sync::Mutex;
    static BRIDGE: Mutex<Option<Worker>> = Mutex::new(None);
    let mut payload = serde_json::to_value(&request).map_err(|_| "invalid")?;
    payload["suite"] = serde_json::json!(suite);
    let mut data = serde_json::to_vec(&payload).map_err(|_| "invalid")?;
    data.push(b'\n');
    let limit = if matches!(
        request,
        Request::SlideImage {
            running_path: Some(_),
            ..
        }
    ) {
        8192
    } else {
        1024
    };
    if data.len() > limit {
        return Err("invalid".into());
    }
    // Keep one short-lived read-only renderer for consecutive slide previews.
    let mut slot = BRIDGE.lock().map_err(|_| "bridge")?;
    if slot.is_none() {
        *slot = Some(Worker::start()?);
        std::thread::spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_secs(5));
            let Ok(mut slot) = BRIDGE.lock() else { break };
            if slot
                .as_ref()
                .is_none_or(|w| w.last.elapsed().as_secs() >= 6)
            {
                slot.take();
                break;
            }
        });
    }
    let response = slot.as_mut().unwrap().ask(&data);
    if response.is_err() {
        slot.take();
    }
    let result = response?;
    if let Some(code) = result.get("error").and_then(Value::as_str) {
        return Err(code.to_owned());
    }
    Ok(result)
}

#[cfg(windows)]
struct Worker {
    child: std::process::Child,
    replies: std::sync::mpsc::Receiver<Vec<u8>>,
    last: std::time::Instant,
}

#[cfg(windows)]
impl Drop for Worker {
    fn drop(&mut self) {
        self.child.stdin.take();
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(windows)]
impl Worker {
    fn start() -> Result<Self, String> {
        use std::io::{BufRead, BufReader, Read};
        use std::process::Stdio;
        let exe = std::path::PathBuf::from(std::env::var_os("SystemRoot").ok_or("bridge")?)
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
        let mut child = crate::hidden_process_command(exe.as_os_str())
            .args([
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-STA",
                "-Command",
                include_str!("office.ps1"),
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "bridge")?;
        let mut reader = BufReader::new(child.stdout.take().ok_or("bridge")?);
        let (tx, replies) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || loop {
            let mut line = Vec::new();
            if reader
                .by_ref()
                .take(32 * 1024 * 1024)
                .read_until(b'\n', &mut line)
                .is_err()
                || !line.ends_with(b"\n")
                || tx.send(line).is_err()
            {
                break;
            }
        });
        Ok(Self {
            child,
            replies,
            last: std::time::Instant::now(),
        })
    }
    fn ask(&mut self, data: &[u8]) -> Result<Value, String> {
        use std::io::Write;
        self.child
            .stdin
            .as_mut()
            .ok_or("bridge")?
            .write_all(data)
            .map_err(|_| "bridge")?;
        let bytes = self
            .replies
            .recv_timeout(std::time::Duration::from_secs(25))
            .map_err(|err| {
                if err == std::sync::mpsc::RecvTimeoutError::Timeout {
                    "timeout"
                } else {
                    "bridge"
                }
            })?;
        self.last = std::time::Instant::now();
        serde_json::from_slice(&bytes).map_err(|_| "bridge".into())
    }
}

#[cfg(all(windows, test))]
mod tests {
    use super::*;

    #[test]
    fn office_request_wire_format() {
        assert!(serde_json::from_str::<Request>(r#"{"action":"save"}"#).is_err());
        assert!(serde_json::from_str::<Request>(
            r#"{"action":"share","kind":"ppt","key":"k","saveFirst":false}"#
        )
        .is_err());
        assert!(serde_json::from_str::<Request>(r#"{"action":"move","kind":"ppt","key":"abc","slideId":256,"id":3,"token":"v","x":24.5,"y":10.0}"#).is_err());
        assert!(serde_json::from_str::<Request>(
            r#"{"action":"share","kind":"ppt","key":"k","path":"x","saveFirst":true}"#
        )
        .is_err());
        assert!(serde_json::from_str::<Request>(r#"{"action":"unlink","path":"x"}"#).is_err());
        assert!(serde_json::from_str::<Request>(r#"{"action":"list","path":"x"}"#).is_err());
    }

    #[test]
    #[ignore = "inspects locally installed Office apps"]
    fn office_local_list() {
        let response = run(Request::List {}, Suite::Microsoft).unwrap();
        assert!(response["documents"].is_array());
        assert!(response["word"].is_string() && response["ppt"].is_string());
        assert!(run(Request::List {}, Suite::Wps).unwrap()["documents"].is_array());
        assert!(run(Request::List {}, Suite::Microsoft).unwrap()["documents"].is_array());
    }
}
