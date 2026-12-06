use super::{compare, history, local, Action, Ask};
use crate::{git, remote_git as remote};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{path::Path, sync::Mutex};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

static PROMPT: Mutex<()> = Mutex::new(());
fn check(q: &Ask) -> Result<(), String> {
    let file = Path::new(&q.document);
    if !local(&q.document)
        || !file.is_file()
        || file.is_symlink()
        || file
            .file_name()
            .is_none_or(|s| s.to_string_lossy().starts_with("~$"))
        || q.document.chars().any(char::is_control)
    {
        return Err("仅支持本机已保存的 Word 和演示文稿。".into());
    }
    if matches!(
        q.action,
        Action::Init | Action::Commit | Action::PanelCommit | Action::Apply
    ) && !q.saved
    {
        return Err("请在原窗口保存当前文档后再继续。".into());
    }
    Ok(())
}
fn file_stamp(path: &str) -> Result<String, String> {
    let meta = std::fs::metadata(path).map_err(|_| "文件已移动。")?;
    Ok(format!(
        "{}:{:?}",
        meta.len(),
        meta.modified().map_err(|_| "无法读取保存时间。")?
    ))
}
fn local_snapshot(app: &AppHandle, path: &str) -> Result<Value, String> {
    let observed = file_stamp(path)?;
    let mut s = git::office_local_state(app, path)?;
    // Init keeps the original confirmation and full state validation.
    if s["repo"]["isRepository"] != true {
        return snapshot(app, path);
    }
    let stamp = std::fs::metadata(path).map_err(|_| "文件已移动。")?;
    let signature = format!("{path}\0{}\0{:?}\0{s}", stamp.len(), stamp.modified());
    s.as_object_mut().unwrap().remove("status");
    // Issue a watch token only while waiting for the first edit. Once a
    // version description can be typed, never silently rebase its state.
    if s["documentChanged"] == false {
        s["fileStamp"] = json!(observed);
    }
    s["state"] = json!(format!("local:{:x}", Sha256::digest(signature.as_bytes())));
    Ok(s)
}
fn snapshot(app: &AppHandle, path: &str) -> Result<Value, String> {
    let repo = json!(git::inspect_version_repository(path.into(), None)?);
    let stamp = std::fs::metadata(path).map_err(|_| "文件已移动。")?;
    let mut state = json!({"repo":repo,"canPanelCommit":true});
    let mut signature = format!("{path}\0{}\0{:?}\0{}", stamp.len(), stamp.modified(), repo);
    if repo["isRepository"] == true {
        let (root, relative) = git::office_scope(path)?;
        let spec = format!(":(literal){relative}");
        let change = remote::text(
            &root,
            &[
                "status",
                "--porcelain",
                "--untracked-files=all",
                "--",
                &spec,
            ],
        )?;
        state["documentChanged"] = json!(!change.is_empty());
        signature.push_str(&change);
        let head = remote::text(&root, &["rev-parse", "--verify", "HEAD"]).unwrap_or_default();
        state["head"] = json!(head);
        state["nickname"] = json!(git::inspect_version_identity(
            app.clone(),
            path.into(),
            None
        )?)["nickname"]
            .clone();
        match remote::wps::details(app, &root) {
            Ok(info) => {
                signature.push_str(&info["stateToken"].to_string());
                for target in info["remotes"].as_array().into_iter().flatten() {
                    signature.push_str(&target["tip"].to_string());
                }
                state["sync"] = info
            }
            Err(e) => state["remoteError"] = json!(e),
        }
        signature.push_str(&head);
        signature.push_str(&state["nickname"].to_string());
    }
    state["state"] = json!(format!("{:x}", Sha256::digest(signature.as_bytes())));
    Ok(state)
}
fn value(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
fn confirm(app: &AppHandle, description: String) -> bool {
    app.dialog()
        .message(description)
        .title("Hakurou Paper · 确认操作")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "确认".into(),
            "取消".into(),
        ))
        .blocking_show()
}
fn describe(q: &Ask, s: &Value) -> Result<String, String> {
    let path = &q.document;
    if q.action == Action::Init {
        if s["repo"]["isRepository"] != false {
            return Err("已启用版本管理，请刷新。".into());
        }
        return Ok(format!(
            "在以下文件夹新建本地 Git 仓库？\n{}\n\n不会自动提交或上传文件。",
            Path::new(path).parent().ok_or("路径无效")?.display()
        ));
    }
    if matches!(q.action, Action::Commit | Action::PanelCommit) {
        if q.message.trim().is_empty()
            || q.message.chars().count() > 160
            || q.message.chars().any(char::is_control)
        {
            return Err("请填写 1–160 字的单行说明。".into());
        }
        let author = s["nickname"].as_str().unwrap_or(q.nickname.trim());
        if author.is_empty() || author.chars().any(char::is_control) || author.chars().count() > 80
        {
            return Err("请填写有效的提交昵称。".into());
        }
        return Ok(format!(
            "只为以下文件已保存的内容创建本地版本？\n{path}\n\n{author} · {}\n不会上传。",
            q.message
        ));
    }
    let (root, _) = git::office_scope(path)?;
    if q.action == Action::AddRemote {
        let url = remote::wps::validate_remote(&root, &q.remote, &q.url)?;
        return Ok(format!(
            "为仓库 {} 添加远程 {}？\n{url}\n不会上传或替换已有地址。",
            root.display(),
            q.remote
        ));
    }
    let info = &s["sync"];
    let r = info["remotes"]
        .as_array()
        .and_then(|a| a.iter().find(|v| v["name"] == q.remote))
        .ok_or("请选择已配置的远程仓库。")?;
    let dest = format!(
        "{}\n{} → {} / {}",
        value(&r["pushUrl"]),
        value(&info["branch"]),
        q.remote,
        value(&r["targetBranch"])
    );
    if value(&s["head"]).is_empty() {
        return Err("请先创建本地版本。".into());
    }
    match q.action{
        Action::Push=>Ok(format!("将当前分支的已提交历史上传到下方仓库？\n{dest}\n\n本地仓库 {}\n可能包含其他文件和历史版本。未提交改动不会上传。不会强制推送。",root.display())),
        Action::Fetch=>Ok(format!("下载远程分支的提交记录？\n{dest}\n不会改写正在编辑的文件。")),
        Action::Apply=>{
            if q.target.is_empty()||q.target!=value(&r["tip"]){return Err("请先下载并核对更新。".into())}
            Ok(format!("请先在原窗口保存并关闭这份文档，再点确认。\n{path}\n\n{dest}\n目标版本 {}\n仅当分支可以快进、目录干净且只改动此文件时更新。",q.target))
        }
        _=>Err("请求无效。".into())
    }
}
// PanelCommit is the shared single-document action for WPS and the live Office
// helper. Legacy Commit and all remote operations retain native confirmation.
fn authorize(
    action: Action,
    prompt: String,
    ask: impl FnOnce(String) -> bool,
) -> Result<(), String> {
    if action == Action::PanelCommit || ask(prompt) {
        Ok(())
    } else {
        Err("已取消，未执行操作。".into())
    }
}
// Restore bytes to a new file only. No checkout, index changes, overwrites or
// writes to a caller-supplied path. The user picks a directory on the host.
fn copy_revision(
    folder: &Path,
    source: &Path,
    id: &str,
    data: &[u8],
) -> Result<std::path::PathBuf, String> {
    use std::io::Write;
    if data.is_empty() || !matches!(id.len(), 40 | 64) || !id.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err("所选版本没有可恢复的文件。".into());
    }
    let stem = source.file_stem().ok_or("文件名无效")?.to_string_lossy();
    let ext = source.extension().ok_or("文件类型无效")?.to_string_lossy();
    for i in 0..100 {
        let suffix = if i == 0 {
            String::new()
        } else {
            format!(" ({i})")
        };
        let dest = folder.join(format!("{stem} - 恢复 {}{suffix}.{ext}", &id[..8]));
        let mut out = match std::fs::File::create_new(&dest) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("无法创建副本，请选择可写的本地文件夹。".into()),
        };
        let written = out.write_all(data).and_then(|_| out.sync_all());
        drop(out);
        if written.is_err() {
            let _ = std::fs::remove_file(&dest);
            return Err("恢复副本失败，请检查剩余空间。".into());
        }
        return Ok(dest);
    }
    Err("同名文件过多，请换一个文件夹。".into())
}
fn restore_copy(app: &AppHandle, q: &Ask) -> Result<Value, String> {
    let _prompt = PROMPT.try_lock().map_err(|_| "请先处理另一个版本操作。")?;
    let source = Path::new(&q.document);
    let data = git::linked_content(&q.document, None, &q.base, false)
        .map_err(|_| "无法读取此历史版本，或文件超过 96 MB。")?;
    let name = source.file_name().ok_or("文件名无效")?.to_string_lossy();
    let folder = app
        .dialog()
        .file()
        .set_title(format!(
            "恢复 {name} 的版本 {} 为副本 · 选择保存文件夹",
            q.base.chars().take(8).collect::<String>()
        ))
        .blocking_pick_folder()
        .ok_or("已取消，未创建副本。")?
        .into_path()
        .map_err(|_| "请选择本机文件夹。")?;
    if !folder.is_absolute() || folder.to_string_lossy().as_bytes().get(1) != Some(&b':') {
        return Err("请选择本地磁盘文件夹。".into());
    }
    let dest = copy_revision(&folder, source, &q.base, &data)?;
    Ok(json!({"message":format!("已恢复为副本，原稿未改动。{}",dest.display())}))
}
pub(super) fn dispatch(app: &AppHandle, dir: &Path, q: Ask) -> Result<Value, String> {
    check(&q)?;
    match q.action {
        Action::History => {
            let mut h = history(dir, &q.document, q.offset);
            if q.offset == 0
                && h["source"].is_null()
                && q.document.to_ascii_lowercase().ends_with(".docx")
            {
                if let Some(parent) = dir.parent().and_then(Path::parent) {
                    for profile in ["com.hakurou.paper.wps-versions", "com.hakurou.paper.wps-panel", "com.hakurou.paper.office-preview"] {
                        let old = parent.join(profile).join("lineage-v1");
                        if old.is_dir() && old != dir {
                            let previous = history(&old, &q.document, 0);
                            if !previous["source"].is_null() {
                                h = previous;
                                break;
                            }
                        }
                    }
                }
            }
            return Ok(h);
        }
        Action::RestoreCopy => return restore_copy(app, &q),
        Action::FileStamp => return Ok(json!({"fileStamp":file_stamp(&q.document)?})),
        Action::Compare => return compare::pair(&q),
        Action::SlideImage => return compare::slide_image(&q),
        Action::Inspect if q.local_only => return local_snapshot(app, &q.document),
        Action::Inspect => return snapshot(app, &q.document),
        _ => {}
    }
    let _prompt = PROMPT.try_lock().map_err(|_| "请先处理另一个版本操作。")?;
    let validate = || {
        check(&q)?;
        let s = if q.action == Action::PanelCommit && q.state.starts_with("local:") {
            local_snapshot(app, &q.document)?
        } else {
            snapshot(app, &q.document)?
        };
        if q.state.is_empty() || s["state"] != q.state {
            return Err("文件、分支或远程状态已改变，请刷新后重试。".to_string());
        }
        Ok(s)
    };
    // The direct action has no confirmation gap. Validate once under the
    // operation lock. Other actions must still recheck after the prompt.
    if q.action != Action::PanelCommit {
        let before = validate()?;
        let prompt = describe(&q, &before)?;
        authorize(q.action, prompt, |message| confirm(app, message))?;
    }
    let result = execute(app, &q, validate);
    if q.action == Action::Apply {
        // Closing the target also closes its panel. Report failures on the host.
        let status = match &result {
            Ok(reply) => value(&reply["message"]).to_owned(),
            Err(error) => format!("未能应用更新。{error}"),
        };
        app.dialog()
            .message(status)
            .title("Hakurou Paper")
            .show(|_| {});
    }
    result
}
fn execute(
    app: &AppHandle,
    q: &Ask,
    validate: impl FnOnce() -> Result<Value, String>,
) -> Result<Value, String> {
    let _git = remote::REMOTE_OPERATION
        .try_lock()
        .map_err(|_| "另一个同步操作正在执行，请稍后重试。")?;
    let now = validate()?;
    if q.action == Action::PanelCommit {
        describe(q, &now)?;
    }
    let path = &q.document;
    let message = match q.action {
        Action::Init => {
            git::init_version_repository(path.into(), None)?;
            "已启用本地版本管理。填写说明后即可创建第一个版本。".to_string()
        }
        Action::Commit | Action::PanelCommit => {
            let r = json!(git::office_commit(app, path, &q.message, &q.nickname)?);
            return Ok(
                json!({"message":format!("已创建版本 {}", value(&r["shortId"])), "commitId":r["id"]}),
            );
        }
        action => {
            let (root, file) = git::office_scope(path)?;
            let name = match action {
                Action::Push => "push",
                Action::Fetch => "fetch",
                Action::Apply => "apply",
                Action::AddRemote => "addRemote",
                _ => return Err("不支持的请求".into()),
            };
            remote::wps::execute_action(
                app,
                &root,
                &file,
                name,
                &q.remote,
                &q.url,
                value(&now["head"]),
                &q.target,
            )?
        }
    };
    Ok(json!({"message":message}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_direct_local_versions_skip_the_native_prompt() {
        let q: Ask =
            serde_json::from_value(json!({"action":"panelCommit","at":0,"document":"test.pptx"}))
                .unwrap();
        assert!(authorize(q.action, String::new(), |_| panic!("unexpected prompt")).is_ok());
        for action in [
            Action::Commit,
            Action::Init,
            Action::AddRemote,
            Action::Fetch,
            Action::Push,
            Action::Apply,
        ] {
            let mut prompts = 0;
            let declined = authorize(action, "review".into(), |s| {
                assert_eq!(s, "review");
                prompts += 1;
                false
            });
            assert!(declined.is_err());
            assert_eq!(prompts, 1);
            assert!(authorize(action, String::new(), |_| true).is_ok());
        }
    }
    #[test]
    fn restored_copies_never_overwrite() {
        let folder = std::env::temp_dir().join(format!("HakurouRestore-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&folder).unwrap();
        for name in ["报告.docx", "演示.pptx"] {
            let file = folder.join(name);
            let id = "a".repeat(40);
            std::fs::write(&file, b"working").unwrap();
            let a = copy_revision(&folder, &file, &id, b"old").unwrap();
            let b = copy_revision(&folder, &file, &id, b"another").unwrap();
            assert_ne!(a, b);
            assert_eq!(std::fs::read(a).unwrap(), b"old");
            assert_eq!(std::fs::read(b).unwrap(), b"another");
            assert_eq!(std::fs::read(&file).unwrap(), b"working");
            assert!(copy_revision(&folder, &file, &id, b"").is_err());
        }
        std::fs::remove_dir_all(folder).unwrap();
    }
    #[test]
    fn dirty_files_blocked() {
        let path = std::env::temp_dir().join(format!("{}.docx", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"draft").unwrap();
        let mut q = Ask {
            document: path.to_str().unwrap().into(),
            ..Default::default()
        };
        for a in [
            Action::Commit,
            Action::PanelCommit,
            Action::Apply,
            Action::Init,
        ] {
            q.action = a;
            assert!(check(&q).is_err())
        }
        q.saved = true;
        assert!(check(&q).is_ok());
        std::fs::remove_file(&path).unwrap();
    }
}
