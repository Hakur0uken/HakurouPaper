//! Extract only local, bounded OOXML parts. Never pass the original historical
//! archive to Office or resolve external relationships.
#[path = "wps_static.rs"]
mod static_slide;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Read},
    path::Path,
};
use zip::ZipArchive;

const MB: usize = 1024 * 1024;
const BAD: &str = "文档格式异常或已加密。请用未加密的 DOCX 或 PPTX 重试。";
const LIMIT: &str = "文档超过本次对比的大小上限。请缩小文档后重试。";
pub(super) fn disk(file: &Path) -> Result<Vec<u8>, String> {
    let mut data = Vec::new();
    fs::File::open(file)
        .map_err(|_| "无法读取当前文件，请在原窗口保存后刷新。")?
        .take((96 * MB + 1) as u64)
        .read_to_end(&mut data)
        .map_err(|_| BAD)?;
    if data.len() > 96 * MB {
        return Err(LIMIT.into());
    }
    Ok(data)
}
fn slide(name: &str) -> bool {
    let Some(n) = name
        .strip_prefix("ppt/slides/slide")
        .and_then(|s| s.strip_suffix(".xml"))
        .or_else(|| {
            name.strip_prefix("ppt/slides/_rels/slide")
                .and_then(|s| s.strip_suffix(".xml.rels"))
        })
    else {
        return false;
    };
    !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())
}
fn presentation(data: &[u8]) -> Result<Value, String> {
    let mut zip = ZipArchive::new(Cursor::new(data)).map_err(|_| BAD)?;
    if zip.len() > 16000 {
        return Err(LIMIT.into());
    }
    let mut parts = serde_json::Map::new();
    let mut media = serde_json::Map::new();
    let mut xml_budget = 16 * MB;
    let mut media_budget = 128 * MB;
    let mut previews = 4 * MB;
    for index in 0..zip.len() {
        let mut item = zip.by_index(index).map_err(|_| BAD)?;
        let name = item.name().to_string();
        if name == "ppt/presentation.xml"
            || name == "ppt/_rels/presentation.xml.rels"
            || slide(&name)
        {
            if item.size() > xml_budget as u64 || parts.len() > 2002 {
                return Err(LIMIT.into());
            }
            let mut xml = String::new();
            item.by_ref()
                .take(xml_budget as u64 + 1)
                .read_to_string(&mut xml)
                .map_err(|_| BAD)?;
            xml_budget = xml_budget.checked_sub(xml.len()).ok_or(LIMIT)?;
            if xml.contains("<!DOCTYPE")
                || xml.contains("<!ENTITY")
                || parts.insert(name, json!(xml)).is_some()
            {
                return Err(BAD.into());
            }
        } else if name.starts_with("ppt/media/") || name.starts_with("ppt/charts/chart") {
            if item.size() > media_budget as u64 {
                return Err(LIMIT.into());
            }
            let mut bytes = Vec::new();
            item.by_ref()
                .take(media_budget as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(|_| BAD)?;
            media_budget = media_budget.checked_sub(bytes.len()).ok_or(LIMIT)?;
            let hash = format!("{:x}", Sha256::digest(&bytes));
            let mut value = json!({"hash":hash});
            let mime = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                Some("png")
            } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
                Some("jpeg")
            } else {
                None
            };
            if let Some(mime) = mime.filter(|_| bytes.len() <= previews && bytes.len() <= 2 * MB) {
                previews -= bytes.len();
                value["src"] = json!(format!("data:image/{mime};base64,{}", B64.encode(bytes)));
            }
            media.insert(name, value);
        }
    }
    if !parts.contains_key("ppt/presentation.xml")
        || !parts.contains_key("ppt/_rels/presentation.xml.rels")
    {
        return Err(BAD.into());
    }
    Ok(json!({"parts":parts,"media":media}))
}

pub(super) fn extract(path: &str, data: &[u8]) -> Result<Value, String> {
    if data.is_empty() {
        return Err("此版本没有可读取的文档，可能已删除。".into());
    }
    let ext = Path::new(path)
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    let mut view = match ext.as_str() {
        "docx" => {
            json!({"text":crate::lineage::word_text(data).map_err(|e|if e=="tooLarge"{LIMIT}else{BAD})?})
        }
        "pptx" => presentation(data)?,
        _ => return Err("内容对比支持 DOCX 和 PPTX。旧格式仍可创建、查看和上传版本。".into()),
    };
    view["digest"] = json!(format!("{:x}", Sha256::digest(data)));
    Ok(view)
}

pub(super) fn slide_image(q: &super::Ask) -> Result<Value, String> {
    let path = Path::new(&q.document);
    if !q.document.to_ascii_lowercase().ends_with(".pptx")
        || q.page == 0
        || q.page > 2000
        || q.slide_id == 0
        || q.digest.len() != 64
        || !q.digest.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err("invalid".into());
    }
    if !q.base.is_empty() {
        let data = crate::git::linked_content(&q.document, None, &q.base, false)?;
        if format!("{:x}", Sha256::digest(&data)) != q.digest {
            return Err("stale".into());
        }
        let safe = static_slide::build(&data, q.page, q.slide_id)?;
        return crate::office::static_slide(
            &safe,
            &q.document,
            q.page,
            q.slide_id,
            q.suite.unwrap_or(crate::office::Suite::Wps),
        );
    }
    // The saved file can change between the diff request and the slide export.
    // Never attach a new picture to a different historical revision.
    let fingerprint = || -> Result<_, String> {
        let m = fs::metadata(path).map_err(|_| "stale")?;
        Ok((m.len(), m.modified().map_err(|_| "stale")?))
    };
    let stamp = fingerprint()?;
    if format!("{:x}", Sha256::digest(disk(path)?)) != q.digest {
        return Err("stale".into());
    }
    let result = crate::office::saved_slide(
        &q.document,
        q.suite.unwrap_or(crate::office::Suite::Wps),
        q.page,
        q.slide_id,
    )?;
    if stamp != fingerprint()?
        || result["page"] != q.page
        || result["slideId"] != q.slide_id
        || !result["image"]
            .as_str()
            .is_some_and(|s| s.starts_with("iVBORw0KGgo") && s.len() <= 16 * MB)
    {
        return Err("stale".into());
    }
    Ok(result)
}

// A null entry is an explicit back-reference to the same key in the right
// snapshot. Missing keys remain missing (deleted media and slides).
fn compact_before(before: &mut Value, after: &Value) {
    for field in ["parts", "media"] {
        if let Some(parts) = before.get_mut(field).and_then(Value::as_object_mut) {
            for (name, value) in parts {
                if after[field].get(name) == Some(value) {
                    *value = Value::Null;
                }
            }
        }
    }
}

pub(super) fn pair(q: &super::Ask) -> Result<Value, String> {
    if q.base.is_empty() || q.base == q.target {
        return Err("请选择两个不同的版本。".into());
    }
    let read = |id: &str| -> Result<Vec<u8>, String> {
        match id {
            "saved" => disk(Path::new(&q.document)),
            "remote" => crate::remote_git::wps::remote_bytes(&q.document, &q.remote, &q.state),
            _ => crate::git::linked_content(&q.document, None, id, false).map_err(|e| {
                if e == "tooLarge" {
                    LIMIT
                } else {
                    "无法读取所选版本，请刷新当前文档的历史。"
                }
                .to_owned()
            }),
        }
    };
    let mut left = read(&q.base)?;
    let right = read(&q.target)?;
    let previous = q.compact
        && q.target == "saved"
        && !left.is_empty()
        && left == right
        && !q.previous.is_empty()
        && q.previous != q.base
        && !matches!(q.previous.as_str(), "remote" | "saved");
    if previous {
        drop(left);
        left = read(&q.previous)?;
    }
    let mut before = extract(&q.document, &left)?;
    let after = if left == right {
        before.clone()
    } else {
        extract(&q.document, &right)?
    };
    if q.compact {
        compact_before(&mut before, &after);
    }
    let mut result = json!({"previous":previous});
    result["before"] = before;
    result["after"] = after;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    fn pack(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            zip.start_file(*name, zip::write::FileOptions::default())
                .unwrap();
            zip.write_all(data).unwrap()
        }
        zip.finish().unwrap().into_inner()
    }
    #[test]
    fn bounded_parts_only() {
        let deck = pack(&[
            ("ppt/presentation.xml", b"<p/>"),
            ("ppt/_rels/presentation.xml.rels", b"<r/>"),
            ("ppt/slides/slide20.xml", b"<slide/>"),
            ("ppt/slides/_rels/slide20.xml.rels", b"<r/>"),
            ("ppt/notesSlides/notesSlide1.xml", b"private"),
            ("ppt/media/test.png", b"\x89PNG\r\n\x1a\nPNG"),
        ]);
        let v = extract("x.PPTX", &deck).unwrap();
        assert_eq!(v["parts"].as_object().unwrap().len(), 4);
        assert!(v["media"]["ppt/media/test.png"]["src"]
            .as_str()
            .unwrap()
            .starts_with("data:image/png"));
        assert!(!v.to_string().contains("private"));
        assert!(extract("x.ppt", &deck).is_err());
        assert!(presentation(&pack(&[
            ("ppt/presentation.xml", b"<!DOCTYPE root>"),
            ("ppt/_rels/presentation.xml.rels", b"<r/>")
        ]))
        .is_err())
    }
    #[test]
    fn compact_comparison_preserves_changes_and_shares_only_equal_parts() {
        let mut before =
            json!({"parts":{"shared":"s","changed":"old"},"media":{"a":{"hash":"x","src":"png"}}});
        let after =
            json!({"parts":{"shared":"s","changed":"new"},"media":{"a":{"hash":"x","src":"png"}}});
        compact_before(&mut before, &after);
        assert!(before["parts"]["shared"].is_null());
        assert_eq!(before["parts"]["changed"], "old");
        assert!(before["media"]["a"].is_null());
        assert_eq!(after["media"]["a"]["src"], "png");
    }
    #[test]
    #[ignore = "requires a running WPS instance and a local Git fixture"]
    fn native_history_page() {
        let path = std::env::var("PAPER_VERIFY_OPEN").unwrap();
        let id = std::env::var("PAPER_VERIFY_COMMIT").unwrap();
        let page = std::env::var("PAPER_VERIFY_PAGE").unwrap().parse().unwrap();
        let slide_id = std::env::var("PAPER_VERIFY_ID").unwrap().parse().unwrap();
        let data = crate::git::linked_content(&path, None, &id, false).unwrap();
        let safe = static_slide::build(&data, page, slide_id).unwrap();
        let zip = ZipArchive::new(Cursor::new(&safe)).unwrap();
        assert_eq!(
            zip.file_names()
                .filter(|name| name.starts_with("ppt/slides/slide"))
                .count(),
            1
        );
        assert!(!zip
            .file_names()
            .any(|n| n.ends_with(".bin") || n.contains("embedding") || n.contains("notes")));
        assert!(static_slide::build(&data, page, slide_id + 1).is_err());
        let result =
            crate::office::static_slide(&safe, &path, page, slide_id, crate::office::Suite::Wps)
                .unwrap();
        assert!(result["image"].as_str().unwrap().starts_with("iVBORw0KGgo"));
        assert_eq!(result["slideId"], slide_id);
    }
    #[test]
    fn visible_paragraphs() {
        let word = pack(&[(
            "word/document.xml",
            b"<document><body><p><r><t>One</t></r></p><p><t>Two</t></p></body></document>",
        )]);
        assert_eq!(
            extract("x.docx", &word).unwrap()["text"]
                .as_str()
                .unwrap()
                .trim(),
            "One\nTwo"
        );
        assert!(extract("x.docx", b"PKbad").is_err());
    }
}
