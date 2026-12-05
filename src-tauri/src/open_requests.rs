use std::{ffi::OsString, path::Path, sync::Mutex};
use tauri::{Emitter, Manager, State};

const NEW_WINDOW: &str = "--new-window";

// Match only the isolated WPS launch. A shell document open must always
// surface the editor, even when a launch happens concurrently.
#[cfg(any(windows, test))]
pub(crate) fn wps_background(args: impl IntoIterator<Item = impl AsRef<std::ffi::OsStr>>) -> bool {
    let mut args = args.into_iter().skip(1);
    args.next().is_some_and(|v| v.as_ref() == "--wps-background") && args.next().is_none()
}

pub(crate) fn independent_window() -> bool {
    std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new(NEW_WINDOW))
}

fn validate_window_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute() || !crate::is_markdown_path(path) || !path.is_file() {
        return Err("无法在独立窗口中打开文稿，请检查文件是否存在。".into());
    }
    Ok(())
}

// Each workspace owns its pending opens, file watchers and close confirmation.
// Only the primary instance accepts shell launches and local agent requests.
#[tauri::command]
pub(crate) fn open_document_window(path: String) -> Result<(), String> {
    validate_window_path(Path::new(&path))?;
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;
    crate::hidden_process_command(exe.as_os_str())
        .arg(NEW_WINDOW)
        .arg(path)
        .spawn()
        .map_err(|error| format!("无法启动独立窗口：{error}"))?;
    Ok(())
}

// Keep paths until the renderer subscribes: a startup event alone can be lost
// while the WebView and editor are still loading.
#[derive(Default)]
pub(crate) struct OpenRequests(Mutex<Vec<String>>);

impl OpenRequests {
    pub(crate) fn from_process() -> Self {
        let cwd = std::env::current_dir().unwrap_or_default();
        Self(Mutex::new(markdown_paths(
            std::env::args_os().skip(1),
            &cwd,
        )))
    }
}

fn markdown_paths(args: impl IntoIterator<Item = impl Into<OsString>>, cwd: &Path) -> Vec<String> {
    let mut paths = Vec::new();
    for arg in args {
        let arg = arg.into();
        let path = Path::new(&arg);
        if !crate::is_markdown_path(path) {
            continue;
        }
        let path = if path.is_absolute() {
            path.to_path_buf()
        } else {
            cwd.join(path)
        };
        // Do not require existence here: the normal open flow reports unreadable
        // or missing documents to the user instead of silently dropping them.
        let path = path.to_string_lossy().into_owned();
        if !paths.contains(&path) {
            paths.push(path);
        }
    }
    paths
}

pub(crate) fn enqueue(app: &tauri::AppHandle, args: impl IntoIterator<Item = String>, cwd: &Path) {
    let state = app.state::<OpenRequests>();
    let mut pending = state.0.lock().unwrap_or_else(|error| error.into_inner());
    pending.extend(markdown_paths(args, cwd));
    drop(pending);
    let _ = app.emit("open-markdown-requested", ());
}

#[tauri::command]
pub(crate) fn take_open_markdown_requests(state: State<'_, OpenRequests>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap_or_else(|error| error.into_inner()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_standalone_plugin_switch_is_silent() {
        assert!(wps_background(["Paper.exe", "--wps-background"]));
        assert!(!wps_background(["Paper.exe"]));
        assert!(!wps_background(["Paper.exe", "paper.md"]));
        assert!(!wps_background(["Paper.exe", "--wps-background", "paper.md"]));
        assert!(!wps_background(["Paper.exe", NEW_WINDOW, "paper.md"]));
    }

    #[test]
    fn independent_window_requires_an_existing_absolute_document() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&root).unwrap();
        let file = root.join("论文 draft.MD");
        assert!(validate_window_path(&file).is_err());
        assert!(validate_window_path(Path::new("relative.md")).is_err());
        std::fs::write(&file, "draft").unwrap();
        assert!(validate_window_path(&file).is_ok());
        assert_eq!(markdown_paths([NEW_WINDOW, file.to_str().unwrap()], &root), vec![file.to_str().unwrap()]);
        let other = root.join("draft.txt");
        std::fs::rename(file, &other).unwrap();
        assert!(validate_window_path(&other).is_err());
        std::fs::remove_file(other).unwrap();
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn shell_paths_preserve_spaces_unicode_and_resolve_against_sender_directory() {
        let cwd = std::env::temp_dir().join("启动目录");
        let absolute = cwd.join("英文 paper.MD").to_string_lossy().into_owned();
        let paths = markdown_paths(
            [
                absolute.clone(),
                "子目录/论文.markdown".into(),
                "notes.mdx".into(),
            ],
            &cwd,
        );
        assert_eq!(
            paths,
            vec![
                absolute,
                cwd.join("子目录/论文.markdown")
                    .to_string_lossy()
                    .into_owned(),
                cwd.join("notes.mdx").to_string_lossy().into_owned()
            ]
        );
    }

    #[test]
    fn ignores_unrelated_arguments_and_deduplicates_without_requiring_existing_files() {
        let cwd = std::env::temp_dir();
        let paths = markdown_paths(
            [
                "--flag",
                "image.png",
                "missing.md",
                "missing.md",
                "UPPER.MARKDOWN",
            ],
            &cwd,
        );
        assert_eq!(paths.len(), 2);
        assert_eq!(paths[0], cwd.join("missing.md").to_string_lossy());
        assert_eq!(paths[1], cwd.join("UPPER.MARKDOWN").to_string_lossy());
    }
}
