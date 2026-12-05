//! Best-effort local packing after a successful Office version. A pack is a
//! different representation of the same Git objects, never a new revision.
use super::{hidden_process_command, is_markdown_path};
use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
    sync::{mpsc, OnceLock},
};

// Serialize work across the desktop, WPS panel and AI. A busy queue must
// never delay the commit result. Each run rechecks the current loose size.
pub(super) fn schedule(root: &Path, document: &Path) {
    if is_markdown_path(document) {
        return;
    }
    static WORKER: OnceLock<Option<mpsc::SyncSender<PathBuf>>> = OnceLock::new();
    let queue = WORKER.get_or_init(|| {
        let (send, recv) = mpsc::sync_channel::<PathBuf>(16);
        std::thread::Builder::new()
            .name("office-pack".into())
            .spawn(move || {
                for root in recv {
                    if compact(&root).is_err() {
                        eprintln!("Paper: Office history packing deferred");
                    }
                }
            })
            .ok()?;
        Some(send)
    });
    if let Some(send) = queue {
        let _ = send.try_send(root.to_owned());
    }
}

fn due(stats: &str) -> bool {
    let value = |key: &str| {
        stats
            .lines()
            .find_map(|line| line.strip_prefix(key)?.trim().parse::<u64>().ok())
    };
    let (Some(count), Some(size), Some(packed)) =
        (value("count: "), value("size: "), value("size-pack: "))
    else {
        return false;
    };
    // count-objects -v reports KiB. Amortize rewriting large packs. Small
    // Word files eventually trigger a pack even if few bytes accumulated.
    let threshold = (packed / 16).clamp(4096, 65536);
    size >= threshold || count >= 24
}

fn compact(root: &Path) -> Result<bool, ()> {
    // Pin the original repository: never fall back to a parent if the
    // document directory has moved while the job was waiting.
    let dir = root.join(".git");
    if !dir.is_dir()
        || dir.is_symlink()
        || dir.join("objects").is_symlink()
        || [
            "gc.pid",
            "index.lock",
            "objects/maintenance.lock",
            "objects/info/alternates",
            "objects/pack/multi-pack-index.lock",
            "shallow",
            "commondir",
        ]
        .iter()
        .any(|p| dir.join(p).exists())
        || [
            "GIT_DIR",
            "GIT_OBJECT_DIRECTORY",
            "GIT_COMMON_DIR",
            "GIT_ALTERNATE_OBJECT_DIRECTORIES",
        ]
        .iter()
        .any(|k| std::env::var_os(k).is_some())
    {
        return Ok(false);
    }
    let git = |args: &[&str]| {
        hidden_process_command(OsStr::new("git"))
            .env("GIT_NO_LAZY_FETCH", "1")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .arg("-C")
            .arg(root)
            // Git for Windows handles verbatim paths through -C, but not
            // as an absolute --git-dir argument. Stay pinned to this root.
            .arg("--git-dir=.git")
            .args(args)
            .output()
            .map_err(|_| ())
    };
    let stats = git(&["count-objects", "-v"])?;
    if !stats.status.success()
        || !stats.stderr.is_empty()
        || !due(&String::from_utf8_lossy(&stats.stdout))
    {
        return Ok(false);
    }
    // Preserve even dangling objects. Git retires only redundant copies
    // after installing the new pack; never expire reflogs or run git prune.
    let result = git(&[
        "repack",
        "-a",
        "-d",
        "-l",
        "-n",
        "-q",
        "--keep-unreachable",
        "--threads=1",
        "--window-memory=96m",
        "--no-write-bitmap-index",
    ])?;
    result.status.success().then_some(true).ok_or(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::git_output_in;
    use std::fs;

    #[test]
    fn packing_threshold_uses_loose_kib_and_object_count() {
        assert!(!due("count: 3\nsize: 4095\nsize-pack: 0\n"));
        assert!(due("count: 3\nsize: 4096\nsize-pack: 0\n"));
        assert!(due("count: 24\nsize: 96\nsize-pack: 0\n"));
        assert!(!due("count: 3\nsize: 4096\nsize-pack: 262144\n"));
        assert!(due("count: 3\nsize: 65536\nsize-pack: 99999999\n"));
        assert!(!due("count: 100\n"));
    }

    #[test]
    fn packing_keeps_history_index_worktree_and_unreachable_data() {
        let root = std::env::temp_dir().join(format!("paper-pack-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let git = |args: &[&str]| {
            let out = git_output_in(&root, args).unwrap();
            assert!(out.status.success(), "git {:?} failed", args);
            out.stdout
        };
        git(&["init", "-q"]);
        let target = root.join("slides.pptx");
        let mut state = 42u32;
        let mut data: Vec<u8> = (0..2_300_000)
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 17;
                state ^= state << 5;
                state as u8
            })
            .collect();
        data[0] = 0;
        for n in 1..=2 {
            data[12] = n;
            fs::write(&target, &data).unwrap();
            git(&["add", "slides.pptx"]);
            git(&[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-qm",
                "move",
            ]);
        }
        let head = git(&["rev-parse", "HEAD"]);
        let other = root.join("other");
        fs::write(&other, b"orphan").unwrap();
        let orphan = git(&["hash-object", "-w", "other"]);
        fs::write(&other, b"staged").unwrap();
        git(&["add", "other"]);
        fs::write(&target, b"working changes").unwrap();
        let lock = root.join(".git/index.lock");
        fs::write(&lock, b"").unwrap();
        assert_eq!(compact(&root), Ok(false));
        fs::remove_file(lock).unwrap();
        assert_eq!(compact(&root), Ok(true));
        assert_eq!(compact(&root), Ok(false));
        assert_eq!(git(&["rev-parse", "HEAD"]), head);
        assert_eq!(git(&["show", ":other"]), b"staged");
        assert_eq!(fs::read(target).unwrap(), b"working changes");
        assert_eq!(
            git(&[
                "cat-file",
                "blob",
                std::str::from_utf8(&orphan).unwrap().trim()
            ]),
            b"orphan"
        );
        assert!(git(&["show", "HEAD:slides.pptx"]) == data);
        data[12] = 1;
        assert!(git(&["show", "HEAD~1:slides.pptx"]) == data);
        git(&["fsck", "--full"]);
        fs::remove_dir_all(&root).unwrap();
    }
}
