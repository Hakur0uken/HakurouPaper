//! Branch transfers for WPS. Reuse the desktop transport, URL checks, account
//! binding and timeout. Applying a fetched tip has a narrower scope than pull.
use super::*;
use serde_json::{json, Value};

fn tracking(root: &Path, remote: &str) -> Result<(String, String), String> {
    check_name(root, remote)?;
    let target = target_branch(root, remote, &branch(root)?)?;
    Ok((format!("refs/remotes/{remote}/{target}"), target))
}
fn tip(root: &Path, reference: &str) -> Option<String> {
    optional(
        root,
        &["rev-parse", "--verify", &format!("{reference}^{{commit}}")],
    )
}
pub(crate) fn details(app: &AppHandle, root: &Path) -> Result<Value, String> {
    let repo = inspect(app, root)?;
    let mut data = json!(&repo);
    for (i, r) in repo.remotes.iter().enumerate() {
        if let Ok((reference, _)) = tracking(root, &r.name) {
            data["remotes"][i]["tip"] = json!(tip(root, &reference));
        }
    }
    Ok(data)
}
fn blob(root: &Path, relative: &str, id: &str) -> Result<Vec<u8>, String> {
    let target = format!("{id}:{relative}");
    if text(root, &["cat-file", "-t", &target]).as_deref() != Ok("blob") {
        return Err("远程版本中没有这个文件。".into());
    }
    let size = text(root, &["cat-file", "-s", &target])?
        .parse::<usize>()
        .unwrap_or(usize::MAX);
    if size > 96 * 1024 * 1024 {
        return Err("文件超过 96 MB 对比上限。".into());
    }
    let data = run(root, &["cat-file", "blob", &target])?;
    if !data.status.success() || data.stdout.len() != size {
        return Err("无法完整读取远程文件。".into());
    }
    Ok(data.stdout)
}
pub(crate) fn remote_bytes(doc: &str, remote: &str, expected: &str) -> Result<Vec<u8>, String> {
    let (root, relative) = crate::git::office_scope(doc)?;
    let (reference, _) = tracking(&root, remote)?;
    let id = tip(&root, &reference).ok_or("请先下载远程记录。")?;
    if id != expected {
        return Err("远程版本已变化，请重新选择。".into());
    }
    blob(&root, &relative, &id)
}
fn only_document(root: &Path, relative: &str, id: &str) -> Result<(), String> {
    if !run(root, &["merge-base", "--is-ancestor", "HEAD", id])?
        .status
        .success()
    {
        return Err("分支已分叉或本地版本较新。请在 Git 中检查，不会覆盖本地历史。".into());
    }
    let diff = run(
        root,
        &[
            "diff",
            "--no-ext-diff",
            "--no-renames",
            "--name-only",
            "-z",
            "HEAD",
            id,
            "--",
        ],
    )?;
    let names: Vec<_> = diff
        .stdout
        .split(|b| *b == 0)
        .filter(|n| !n.is_empty())
        .collect();
    if !diff.status.success() || names.as_slice() != [relative.as_bytes()] {
        return Err("更新还涉及其他文件，或该文档没有新内容。请在仓库中统一处理。".into());
    }
    let spec = format!(":(literal){relative}");
    for revision in ["HEAD", id] {
        let entry = run(root, &["ls-tree", "-z", revision, "--", &spec])?;
        if !entry.status.success() || !entry.stdout.starts_with(b"100644 blob ") {
            return Err("不自动应用删除、链接或特殊文件。".into());
        }
    }
    Ok(())
}
fn apply(root: &Path, relative: &str, id: &str) -> Result<(), String> {
    use std::os::windows::fs::OpenOptionsExt;
    ensure_clean(root)?;
    only_document(root, relative, id)?;
    let path = root.join(relative);
    if path.is_symlink() || !path.is_file() {
        return Err("原文件已移动。".into());
    }
    let name = path.file_name().unwrap().to_string_lossy();
    if path.with_file_name(format!("~${name}")).exists()
        || std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&path)
            .is_err()
    {
        return Err("文档仍被占用，请保存并关闭后再试。".into());
    }
    let current = blob(root, relative, "HEAD")?;
    if std::fs::read(&path).map_err(|_| "无法核对本地版本。")? != current {
        return Err("当前文档有本地修改，已取消更新。".into());
    }
    // Pin the reviewed object. Never merge a tracking ref that could move.
    fast_forward(root, id)
}
pub(crate) fn execute_action(
    app: &AppHandle,
    root: &Path,
    relative: &str,
    action: &str,
    remote: &str,
    url: &str,
    expected_head: &str,
    expected_tip: &str,
) -> Result<String, String> {
    if action == "addRemote" {
        check_name(root, remote)?;
        let endpoint = parse_endpoint(url.trim())?;
        if !run(root, &["remote", "add", remote, &endpoint.url])?
            .status
            .success()
        {
            return Err("无法新增远程，请检查名称是否已存在。".into());
        }
        return Ok("已添加远程仓库，未传输任何文件。".into());
    }
    let head = tip(root, "HEAD").ok_or("请先创建本地版本。")?;
    if head != expected_head {
        return Err("本地分支已变化，请刷新。".into());
    }
    let (reference, target) = tracking(root, remote)?;
    let (fetch, push) = endpoints(root, remote)?;
    match action {
        "push" => {
            let (cmd, url) = transport(app, root, remote, &push)?;
            push_branch(cmd, &url, &head, &target)?;
            let _ = run(root, &["update-ref", &reference, &head]);
            Ok("已上传当前分支的提交。".into())
        }
        "fetch" => {
            let (cmd, url) = transport(app, root, remote, &fetch)?;
            fetch_branch(cmd, &url, &target, &reference)?;
            Ok("已下载远程记录，打开的文件保持不变。".into())
        }
        "apply" => {
            let id = tip(root, &reference).ok_or("请先下载远程记录。")?;
            if id != expected_tip {
                return Err("远程版本已变化，请重新核对。".into());
            }
            apply(root, relative, &id)?;
            Ok("已安全更新本地分支，请重新打开文档。".into())
        }
        _ => Err("不支持的操作。".into()),
    }
}
pub(crate) fn validate_remote(root: &Path, name: &str, url: &str) -> Result<String, String> {
    check_name(root, name)?;
    Ok(parse_endpoint(url.trim())?.url)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn push_fetch_and_apply_only_reviewed_file() {
        let tmp = std::env::temp_dir().join(format!("hakurou-wps-{}", uuid::Uuid::new_v4()));
        let a = tmp.join("a");
        let b = tmp.join("b");
        let remote = tmp.join("origin.git");
        for folder in [&a, &b, &remote] {
            std::fs::create_dir_all(folder).unwrap()
        }
        let git = |dir: &Path, args: &[&str]| {
            let out = run(dir, args).unwrap();
            assert!(
                out.status.success(),
                "{args:?} {}",
                String::from_utf8_lossy(&out.stderr)
            )
        };
        git(&remote, &["init", "--bare", "-b", "main"]);
        let url = remote.to_str().unwrap();
        let file = "实验 [1].docx";
        for dir in [&a, &b] {
            git(dir, &["init", "-b", "main"]);
            git(dir, &["config", "user.name", "Test"]);
            git(dir, &["config", "user.email", "test@example.invalid"])
        }
        let save = |name: &str, body: &str| {
            std::fs::write(a.join(name), body).unwrap();
            git(&a, &["add", "--all"]);
            git(&a, &["commit", "-m", body]);
        };
        let send = || {
            let id = tip(&a, "HEAD").unwrap();
            push_branch(command(&a), url, &id, "main").unwrap();
            fetch_branch(command(&b), url, "main", "refs/remotes/origin/main").unwrap();
            id
        };
        save(file, "base");
        let first = send();
        git(&b, &["checkout", "-B", "main", &first]);
        save(file, "next");
        let second = send();
        assert_eq!(blob(&b, file, &second).unwrap(), b"next");
        assert_eq!(std::fs::read(b.join(file)).unwrap(), b"base");
        std::fs::write(b.join(file), "draft").unwrap();
        assert!(apply(&b, file, &second).is_err());
        std::fs::write(b.join(file), "base").unwrap();
        let hold = std::fs::File::open(b.join(file)).unwrap();
        assert!(apply(&b, file, &second).is_err());
        drop(hold);
        apply(&b, file, &second).unwrap();
        assert_eq!(std::fs::read(b.join(file)).unwrap(), b"next");
        save("other.md", "other");
        let third = send();
        assert!(apply(&b, file, &third).is_err());
        assert!(!b.join("other.md").exists());
        assert_eq!(tip(&b, "HEAD").unwrap(), second);
        assert!(only_document(&b, file, &first).is_err());
        std::fs::remove_dir_all(tmp).unwrap();
    }
}
