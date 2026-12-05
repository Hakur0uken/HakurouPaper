//! Windows WPS version service. The installed offline task pane has a distinct,
//! device-local key. No web caller can invoke Paper's general agent protocol here.
#[cfg(feature = "wps-panel")]
use base64::{engine::general_purpose::STANDARD as B64, Engine};
#[cfg(feature = "wps-panel")]
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::{json, Value};
use std::path::Path;
#[cfg(feature = "wps-panel")]
use std::sync::Mutex;
#[cfg(feature = "wps-panel")]
use std::{
    fs,
    io::{self, Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
#[path = "wps_actions.rs"]
mod actions;
#[path = "wps_compare.rs"]
mod compare;

#[cfg(feature = "wps-panel")]
const HOST: &str = "127.0.0.1:49338";
#[cfg(feature = "wps-panel")]
const ROUTE: &str = "/paper/v2/versions";
#[cfg(feature = "wps-panel")]
const AAD: &[u8] = b"hakurou:wps:versions:v2";
#[cfg(feature = "wps-panel")]
type Key = aead::LessSafeKey;

#[cfg(feature = "wps-panel")]
fn key(bytes: &[u8]) -> Result<Key, ()> {
    aead::UnboundKey::new(&aead::AES_256_GCM, bytes)
        .map(Key::new)
        .map_err(|_| ())
}
#[cfg(feature = "wps-panel")]
fn read_key(dir: &Path) -> io::Result<Key> {
    fs::create_dir_all(dir)?;
    let file = dir.join("wps-versions-v2.key");
    if file.is_symlink() {
        return Err(io::Error::other("invalid reader key"));
    }
    if !file.exists() {
        let mut data = [0u8; 32];
        SystemRandom::new()
            .fill(&mut data)
            .map_err(|_| io::Error::other("random"))?;
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&file)?
            .write_all(B64.encode(data).as_bytes())?;
    }
    let raw = B64
        .decode(fs::read(file)?)
        .map_err(|_| io::Error::other("key format"))?;
    key(&raw).map_err(|_| io::Error::other("key length"))
}

#[derive(serde::Deserialize, Default, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
enum Action {
    #[default]
    History,
    Compare,
    SlideImage,
    Inspect,
    Init,
    Commit,
    PanelCommit,
    RestoreCopy,
    FileStamp,
    Push,
    Fetch,
    Apply,
    AddRemote,
}
#[derive(serde::Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Ask {
    document: String,
    #[cfg_attr(not(feature = "wps-panel"), allow(dead_code))]
    at: u64,
    #[serde(default)]
    action: Action,
    #[serde(default)]
    suite: Option<crate::office::Suite>,
    #[serde(default)]
    page: u32,
    #[serde(default, rename = "slideId")]
    slide_id: u32,
    #[serde(default)]
    digest: String,
    #[serde(default)]
    offset: usize,
    #[serde(default)]
    base: String,
    #[serde(default)]
    previous: String,
    #[serde(default)]
    compact: bool,
    #[serde(default, rename = "localOnly")]
    local_only: bool,
    #[serde(default)]
    target: String,
    #[serde(default)]
    nickname: String,
    #[serde(default)]
    message: String,
    #[serde(default)]
    remote: String,
    #[serde(default)]
    state: String,
    #[serde(default)]
    saved: bool,
    #[serde(default)]
    url: String,
}
#[cfg(feature = "wps-panel")]
fn decode(body: &[u8], key: &Key) -> Result<([u8; 12], Ask), ()> {
    let mut bytes = B64.decode(body).map_err(|_| ())?;
    if bytes.len() < 28 {
        return Err(());
    }
    let nonce: [u8; 12] = bytes[..12].try_into().map_err(|_| ())?;
    let clear = key
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(AAD),
            &mut bytes[12..],
        )
        .map_err(|_| ())?;
    let q: Ask = serde_json::from_slice(clear).map_err(|_| ())?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| ())?
        .as_secs();
    if now.abs_diff(q.at) > 60 {
        return Err(());
    }
    Ok((nonce, q))
}
#[cfg(feature = "wps-panel")]
fn answer(key: &Key, request_nonce: &[u8; 12], payload: Value) -> Result<String, ()> {
    let mut nonce = [0u8; 12];
    SystemRandom::new().fill(&mut nonce).map_err(|_| ())?;
    let mut data = serde_json::to_vec(&payload).map_err(|_| ())?;
    key.seal_in_place_append_tag(
        aead::Nonce::assume_unique_for_key(nonce),
        aead::Aad::from(request_nonce),
        &mut data,
    )
    .map_err(|_| ())?;
    Ok(B64.encode([nonce.as_slice(), data.as_slice()].concat()))
}
fn local(path: &str) -> bool {
    let b = path.as_bytes();
    b.len() > 3
        && b[0].is_ascii_alphabetic()
        && b[1] == b':'
        && matches!(b[2], b'/' | b'\\')
        && !path[2..].contains([':', '\0'])
        && !path.split(['\\', '/']).any(|c| c == "..")
        && Path::new(path)
            .extension()
            .and_then(|s| s.to_str())
            .is_some_and(|s| {
                matches!(
                    s.to_ascii_lowercase().as_str(),
                    "docx" | "pptx" | "doc" | "ppt" | "wps" | "dps"
                )
            })
}
fn history(dir: &Path, path: &str, offset: usize) -> Value {
    let file = Path::new(path);
    if !local(path) || file.is_symlink() || !file.is_file() {
        return json!({"error":"local"});
    }
    let log = crate::git::linked_history(path, None, offset.min(1000000), 25);
    let records:Vec<Value>=log.as_ref().map(|items| items.iter().take(24).map(|item|{
        let v=json!(item);
        json!({"id":v["id"],"shortId":v["shortId"],"message":v["message"],"timestamp":v["timestamp"],"authorName":v["authorName"]})
    }).collect()).unwrap_or_default();
    let repo = crate::git::inspect_version_repository(path.into(), None).ok();
    let mut reply = json!({"records":records,"historyAvailable":log.is_ok(),"repo":repo,"compactCompare":true,"localInspect":true,"staticSlides":true,"restoreCopy":true,
        "more":log.as_ref().is_ok_and(|items|items.len()>24)});
    if offset == 0 && path.to_ascii_lowercase().ends_with(".docx") {
        let query = |mode: &str| -> Result<Value, String> {
            let q = serde_json::from_value(json!({"path":path,"mode":mode,"side":"word"}))
                .map_err(|_| "query")?;
            crate::lineage::query(dir, q)
        };
        if let Ok(summary) = query("summary") {
            if let Some(link) = summary.as_array().and_then(|a| a.first()) {
                reply["source"] = json!(link["markdown"]
                    .as_str()
                    .and_then(|s| Path::new(s).file_name())
                    .and_then(|s| s.to_str()));
                reply["wordState"] = link["wordState"].clone();
                reply["markdownState"] = link["markdownState"].clone();
                if let Ok(changes) = query("changes") {
                    reply["changes"] = changes;
                }
            }
        }
    }
    reply
}
#[cfg(feature = "wps-panel")]
fn request(mut stream: &TcpStream) -> Result<Vec<u8>, ()> {
    let mut buf = [0u8; 16384];
    let mut n = 0;
    let (pos, size) = loop {
        if n >= 8192 {
            return Err(());
        }
        let got = stream.read(&mut buf[n..]).map_err(|_| ())?;
        if got == 0 {
            return Err(());
        }
        n += got;
        let mut h = [httparse::EMPTY_HEADER; 48];
        let mut req = httparse::Request::new(&mut h);
        let httparse::Status::Complete(p) = req.parse(&buf[..n]).map_err(|_| ())? else {
            continue;
        };
        if req.method != Some("POST")
            || req.path != Some(ROUTE)
            || req
                .headers
                .iter()
                .any(|x| x.name.eq_ignore_ascii_case("transfer-encoding"))
        {
            return Err(());
        }
        let one = |name: &str| {
            let mut values = req
                .headers
                .iter()
                .filter(|x| x.name.eq_ignore_ascii_case(name));
            let val = values.next()?.value;
            if values.next().is_some() {
                return None;
            }
            std::str::from_utf8(val).ok()
        };
        if one("host") != Some(HOST)
            || one("content-type").and_then(|s| s.split(';').next()) != Some("text/plain")
        {
            return Err(());
        }
        let len = one("content-length")
            .ok_or(())?
            .parse::<usize>()
            .map_err(|_| ())?;
        if len == 0 || len > 8192 || p > 8192 || n > p + len {
            return Err(());
        }
        break (p, len);
    };
    stream.read_exact(&mut buf[n..pos + size]).map_err(|_| ())?;
    Ok(buf[pos..pos + size].to_vec())
}
#[cfg(feature = "wps-panel")]
#[derive(Default)]
struct Seen(Mutex<std::collections::HashMap<[u8; 12], std::time::Instant>>);
#[cfg(feature = "wps-panel")]
impl Seen {
    fn accept(&self, n: [u8; 12]) -> Result<(), ()> {
        let mut cache = self.0.lock().map_err(|_| ())?;
        cache.retain(|_, t| t.elapsed().as_secs() <= 125);
        if cache.len() >= 4096 || cache.contains_key(&n) {
            return Err(());
        }
        cache.insert(n, std::time::Instant::now());
        Ok(())
    }
}
#[cfg(feature = "wps-panel")]
fn serve(
    mut stream: TcpStream,
    key: &Key,
    dir: &Path,
    app: &tauri::AppHandle,
    seen: &Seen,
) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(3)))?;
    stream.set_write_timeout(Some(Duration::from_secs(3)))?;
    let reply = request(&stream)
        .and_then(|body| decode(&body, key))
        .and_then(|(nonce, q)| {
            seen.accept(nonce)?;
            let result =
                actions::dispatch(app, dir, q).unwrap_or_else(|message| json!({"error":message}));
            answer(key, &nonce, result)
        });
    let (code, body) = match reply {
        Ok(s) => ("200 OK", s),
        Err(_) => ("403 Forbidden", String::new()),
    };
    // Only authenticated ciphertext crosses the offline add-in's opaque file origin.
    write!(stream,"HTTP/1.1 {code}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nContent-Type: text/plain\r\nX-Content-Type-Options: nosniff\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body)
}
#[cfg(feature = "wps-panel")]
fn pairing_dir(profile: &Path) -> Option<PathBuf> {
    // Existing offline add-ins and the local AI tool share this device key.
    // Only pairing material is shared. History belongs to the active Paper profile.
    match profile.file_name()?.to_str()? {
        "com.hakurou.paper" | "com.hakurou.paper.wps-versions" =>
            Some(profile.with_file_name("com.hakurou.paper.wps-versions")),
        _ => None,
    }
}
#[cfg(feature = "wps-panel")]
pub(crate) fn start(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let dir = app.path().app_local_data_dir()?;
    let Some(pairing) = pairing_dir(&dir) else { return Ok(()) };
    if pairing.is_symlink() {
        return Err(io::Error::other("invalid pairing directory").into());
    }
    let server = TcpListener::bind(HOST)?;
    let key = Arc::new(read_key(&pairing)?);
    let history: PathBuf = dir.join("lineage-v1");
    let app = app.clone();
    let seen = Arc::new(Seen::default());
    let active = Arc::new(AtomicUsize::new(0));
    std::thread::spawn(move || {
        for socket in server.incoming().flatten() {
            if active.fetch_add(1, Ordering::SeqCst) >= 4 {
                active.fetch_sub(1, Ordering::SeqCst);
                continue;
            }
            let (key, dir, count) = (key.clone(), history.clone(), active.clone());
            let (app, seen) = (app.clone(), seen.clone());
            std::thread::spawn(move || {
                let _ = serve(socket, &key, &dir, &app, &seen);
                count.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(feature = "wps-panel")]
    #[test]
    fn desktop_reuses_the_existing_offline_pairing_only() {
        let base = Path::new(r"C:\local");
        let pilot = base.join("com.hakurou.paper.wps-versions");
        assert_eq!(pairing_dir(&base.join("com.hakurou.paper")), Some(pilot.clone()));
        assert_eq!(pairing_dir(&pilot), Some(pilot.clone()));
        assert_eq!(pairing_dir(&base.join("com.hakurou.paper.automation-qa")), None);
    }
    #[test]
    fn local_files_only() {
        assert!(local(r"C:\论文\计划.pptx"));
        assert!(local("D:/稿件.docx"));
        for s in [
            r"\\server\doc.docx",
            "https://cloud/a.docx",
            "C:/x/../c.docx",
            "D:/f.docx:att.docx",
            "C:/doc.md",
            "paper.docx",
        ] {
            assert!(!local(s))
        }
    }
    #[cfg(feature = "wps-panel")]
    #[test]
    fn signed_queries_only() {
        let replay = Seen::default();
        assert!(replay.accept([1; 12]).is_ok());
        assert!(replay.accept([1; 12]).is_err());
        let k = key(&[6; 32]).unwrap();
        assert!(decode(b"plain", &k).is_err());
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_secs();
        for (i, body) in [
            json!({"at":at,"document":"C:/test.docx"}),
            json!({"at":at,"document":"C:/test.docx","action":"save"}),
            json!({"at":0,"document":"C:/test.docx"}),
        ]
        .iter()
        .enumerate()
        {
            let mut data = serde_json::to_vec(body).unwrap();
            let n = [i as u8; 12];
            k.seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(n),
                aead::Aad::from(AAD),
                &mut data,
            )
            .unwrap();
            let b = B64.encode([n.as_slice(), data.as_slice()].concat());
            assert_eq!(decode(b.as_bytes(), &k).is_ok(), i == 0);
            assert!(decode(b.as_bytes(), &key(&[1; 32]).unwrap()).is_err());
        }
    }
}
