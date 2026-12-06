//! A signed Paper build carries its own component sources. Never run a script
//! from the downloaded ZIP, a WPS directory or a user's AI configuration.
use std::collections::BTreeMap;
use std::sync::Mutex;

static STATUS: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

fn valid_client(id: &str) -> bool {
    matches!(id, "codex" | "claude" | "gemini" | "opencode" | "agents")
        || id.strip_prefix("folder-").is_some_and(|hash| {
            hash.len() == 64
                && hash
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        })
}

#[derive(serde::Deserialize, serde::Serialize)]
pub(crate) struct SkillChange {
    action: String,
    revision: String,
}

#[tauri::command]
pub(crate) async fn manage_skills(
    window: tauri::WebviewWindow,
    changes: BTreeMap<String, SkillChange>,
    pick: Option<bool>,
) -> Result<serde_json::Value, String> {
    if window.label() != "main"
        || (pick == Some(true) && !changes.is_empty())
        || changes.len() > 64
        || changes.iter().any(|(id, change)| {
            !valid_client(id)
                || !matches!(
                    change.action.as_str(),
                    "enable" | "disable" | "update" | "migrate"
                )
                || change.revision.len() != 64
                || !change.revision.bytes().all(|b| b.is_ascii_hexdigit())
        })
    {
        return Err("invalid".into());
    }
    #[cfg(all(windows, feature = "wps-panel"))]
    {
        tauri::async_runtime::spawn_blocking(move || {
            if pick == Some(true) {
                windows::pick_root(&window)?;
            }
            windows::skills(changes)
        })
        .await
        .map_err(|_| "failed".to_string())?
    }
    #[cfg(not(all(windows, feature = "wps-panel")))]
    Err("unsupported".into())
}

#[tauri::command]
pub(crate) fn companion_status() -> BTreeMap<String, String> {
    STATUS.lock().unwrap().clone()
}

#[cfg(all(windows, feature = "wps-panel"))]
mod windows {
    use super::*;
    use std::{
        fs,
        io::{BufRead, BufReader, Write},
        path::{Path, PathBuf},
        process::Stdio,
    };
    use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
    use tauri_plugin_dialog::DialogExt;
    // Only the native chooser can add an arbitrary folder. The webview never
    // supplies a filesystem path. Selection alone is limited to this process.
    static PICKED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
    pub(super) fn pick_root(window: &tauri::WebviewWindow) -> Result<(), String> {
        let picked = window
            .dialog()
            .file()
            .set_parent(window)
            .blocking_pick_folder()
            .ok_or("cancelled")?;
        let dir = picked.into_path().map_err(|_| "folder")?;
        if !dir.is_absolute()
            || !dir
                .file_name()
                .is_some_and(|n| n.eq_ignore_ascii_case("skills"))
            || !dir.is_dir()
            || dir.is_symlink()
        {
            return Err("folder".into());
        }
        let root = dir.parent().ok_or("folder")?.to_path_buf();
        if root.parent().is_none() || root.is_symlink() {
            return Err("folder".into());
        }
        let mut roots = PICKED.lock().unwrap();
        if !roots.contains(&root) {
            if roots.len() >= 32 {
                return Err("folder".into());
            }
            roots.push(root);
        }
        Ok(())
    }
    const SCRIPT: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/companion.cjs"));
    const VERSION: &str = env!("CARGO_PKG_VERSION");

    fn has_components() -> bool {
        // Markdown-only installations do not need Node or the WPS relay.
        let skills = [
            ("CODEX_HOME", "skills"),
            ("CLAUDE_CONFIG_DIR", "skills"),
            ("USERPROFILE", ".codex/skills"),
            ("USERPROFILE", ".claude/skills"),
            ("USERPROFILE", ".agents/skills"),
            ("USERPROFILE", ".gemini/skills"),
            ("USERPROFILE", ".config/opencode/skills"),
        ];
        if skills.iter().any(|(var, sub)| {
            std::env::var_os(var).map(PathBuf::from).is_some_and(|p| {
                p.is_absolute()
                    && ["hakurou-paper", "hakurou-skills"]
                        .iter()
                        .any(|name| p.join(sub).join(name).is_dir())
            })
        }) {
            return true;
        }
        std::env::var_os("APPDATA")
            .and_then(|base| fs::read_dir(PathBuf::from(base).join("kingsoft/wps/jsaddons")).ok())
            .is_some_and(|entries| {
                entries.flatten().any(|entry| {
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    name.starts_with("HakurouPaperWriter_")
                        || name.starts_with("HakurouPaperSlides_")
                })
            })
    }

    fn node() -> Option<PathBuf> {
        // Avoid resolving an executable relative to a document or the working directory.
        let mut dirs = Vec::new();
        if let Some(p) = std::env::var_os("ProgramFiles") {
            dirs.push(PathBuf::from(p).join("nodejs"));
        }
        if let Some(p) = std::env::var_os("NVM_SYMLINK") {
            dirs.push(PathBuf::from(p));
        }
        dirs.extend(std::env::split_paths(
            &std::env::var_os("PATH").unwrap_or_default(),
        ));
        dirs.into_iter()
            .filter(|d| d.is_absolute() && d.to_string_lossy().as_bytes().get(1) == Some(&b':'))
            .map(|d| d.join("node.exe"))
            .find(|p| p.is_file())
    }
    fn page_url(path: &str) -> Option<tauri::Url> {
        let token = path.strip_prefix('/')?.strip_suffix("/publish.html")?;
        if token.len() != 48 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        format!("http://127.0.0.1:60158{path}").parse().ok()
    }
    fn save(cache: &Path) {
        let now = super::companion_status();
        let retry = now
            .values()
            .any(|s| matches!(s.as_str(), "failed" | "pending" | "deferred" | "checking"));
        let temp = cache.with_file_name(format!("companions-{}.tmp", uuid::Uuid::new_v4()));
        let Ok(mut file) = fs::File::create_new(&temp) else {
            return;
        };
        let ok = serde_json::to_writer(&mut file, &(VERSION, !retry, now)).is_ok();
        drop(file);
        if !ok || fs::rename(&temp, cache).is_err() {
            let _ = fs::remove_file(temp);
        }
    }
    fn set(component: &str, status: &str) {
        STATUS
            .lock()
            .unwrap()
            .insert(component.into(), status.into());
    }
    fn worker(exe: &Path, request: Option<&str>) -> Result<std::process::Child, String> {
        let node = node().ok_or("node")?;
        let mut command = crate::hidden_process_command(node.as_os_str());
        command
            .args(["--input-type=commonjs", "-"])
            .current_dir(exe.parent().ok_or("application directory")?)
            .env_remove("NODE_OPTIONS")
            .env_remove("NODE_PATH")
            .env_remove("NODE_COMPILE_CACHE")
            .env_remove("PAPER_SKILLS_REQUEST")
            .env_remove("PAPER_PICKED_ROOTS")
            .env("PAPER_UPDATE_EXE", exe)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        if let Some(value) = request {
            command.env("PAPER_SKILLS_REQUEST", value);
            command.env(
                "PAPER_PICKED_ROOTS",
                serde_json::to_string(&*PICKED.lock().unwrap()).map_err(|_| "folder")?,
            );
        }
        let mut child = command.spawn().map_err(|_| "node")?;
        child
            .stdin
            .take()
            .ok_or("stdin")?
            .write_all(SCRIPT)
            .map_err(|_| "failed")?;
        Ok(child)
    }
    pub(super) fn skills(
        changes: BTreeMap<String, SkillChange>,
    ) -> Result<serde_json::Value, String> {
        let request = serde_json::to_string(&changes).map_err(|_| "invalid")?;
        let exe = std::env::current_exe().map_err(|_| "failed")?;
        let out = worker(&exe, Some(&request))?
            .wait_with_output()
            .map_err(|_| "failed")?;
        let rows: Vec<serde_json::Value> =
            serde_json::from_slice(&out.stdout).map_err(|_| "node")?;
        if !out.status.success() {
            return Err("failed".into());
        }
        if !changes.is_empty() {
            let mut status = STATUS.lock().unwrap();
            for row in &rows {
                if let Some(id) = row["id"].as_str() {
                    if changes.contains_key(id) && row["status"] != "blocked" {
                        status.remove(id);
                    }
                }
            }
        }
        Ok(serde_json::Value::Array(rows))
    }
    fn run(app: &AppHandle, exe: &Path, cache: &Path) -> Result<(), Box<dyn std::error::Error>> {
        let mut child = worker(exe, None)?;
        let mut window: Option<tauri::WebviewWindow> = None;
        for line in BufReader::new(child.stdout.take().ok_or("stdout")?)
            .lines()
            .map_while(Result::ok)
        {
            let Ok(msg) = serde_json::from_str::<serde_json::Value>(&line) else {
                continue;
            };
            let (Some(key), Some(status)) = (msg["component"].as_str(), msg["status"].as_str())
            else {
                continue;
            };
            match key {
                "relay" if status == "wake" => {
                    let _ = tauri_plugin_opener::open_url(
                        "ksoWPSCloudSvr://start=RelayHttpServer",
                        None::<&str>,
                    );
                }
                "page" => {
                    let Some(url) = page_url(status) else {
                        continue;
                    };
                    if let Some(old) = window.take() {
                        let _ = old.destroy();
                    }
                    let allowed = url.clone();
                    // An external, unprivileged localhost page. No Tauri capabilities.
                    window = WebviewWindowBuilder::new(
                        app,
                        format!("companion-{}", uuid::Uuid::new_v4()),
                        WebviewUrl::External(url),
                    )
                    .visible(false)
                    .focused(false)
                    .skip_taskbar(true)
                    .on_navigation(move |next| next == &allowed)
                    .build()
                    .ok();
                }
                "codex" | "agents" | "claude" | "gemini" | "opencode" | "wps" | "wpp"
                | "wpsAddons" | "components" => {
                    if key == "wps" || key == "wpp" {
                        if let Some(old) = window.take() {
                            let _ = old.destroy();
                        }
                    }
                    set(key, status);
                    save(cache);
                }
                _ => {}
            }
        }
        if let Some(old) = window {
            let _ = old.destroy();
        }
        if !child.wait()?.success() {
            return Err("Companion update failed".into());
        }
        Ok(())
    }

    pub(crate) fn start(app: &AppHandle) {
        if cfg!(debug_assertions) || app.config().identifier != "com.hakurou.paper" {
            return;
        }
        let (Ok(exe), Ok(dir)) = (std::env::current_exe(), app.path().app_local_data_dir()) else {
            return;
        };
        // Development and portable builds must not take over an installed copy.
        if !exe.with_file_name("uninstall.exe").is_file() || dir.is_symlink() {
            return;
        }
        let cache = dir.join("companion-status-v1.json");
        let app = app.clone();
        std::thread::spawn(move || {
            if fs::create_dir_all(&dir).is_err() {
                return;
            }
            if let Ok(bytes) = fs::read(&cache) {
                if let Ok((version, true, info)) =
                    serde_json::from_slice::<(String, bool, BTreeMap<String, String>)>(&bytes)
                {
                    if version == VERSION {
                        *STATUS.lock().unwrap() = info;
                        return;
                    }
                }
            }
            let has_extra = fs::read_dir(dir.join("skill-folders-v1")).is_ok_and(|entries| {
                entries.flatten().any(|e| {
                    e.file_name()
                        .to_str()
                        .and_then(|s| s.strip_suffix(".json"))
                        .is_some_and(|id| id.starts_with("folder-") && valid_client(id))
                })
            });
            if !has_extra && !has_components() {
                return;
            }
            set("components", "checking");
            if run(&app, &exe, &cache).is_err() {
                set("components", "failed");
            }
            STATUS.lock().unwrap().retain(|_, v| v != "checking");
            save(&cache);
        });
    }
    #[test]
    fn confined_deployment_page() {
        let path = format!("/{}/publish.html", "a".repeat(48));
        assert!(page_url(&path).is_some());
        for bad in [
            "//host/publish.html",
            "/arbitrary",
            "https://example.com",
            &format!("{path}?x"),
        ] {
            assert!(page_url(bad).is_none());
        }
    }
}
#[cfg(all(windows, feature = "wps-panel"))]
pub(crate) use windows::start;

#[test]
fn skill_ids_never_accept_paths() {
    assert!(valid_client("codex"));
    assert!(valid_client(&format!("folder-{}", "a".repeat(64))));
    for bad in [
        "folder-../../skills",
        "folder-",
        "C:/skills",
        ".dsh",
        "folder-00",
    ] {
        assert!(!valid_client(bad));
    }
}
