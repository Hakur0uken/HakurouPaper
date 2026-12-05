//! Local, read-only provenance for an explicit Markdown -> DOCX delivery.
//! Never infer a relationship by matching stems and never put one in the manuscripts.
use crate::git;
use quick_xml::{events::Event, Reader};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
};
#[cfg(test)]
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

const TEXT_LIMIT: usize = 16 * 1024 * 1024;
const FILE_LIMIT: usize = 96 * 1024 * 1024;
const PAGE: usize = 15;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Mark {
    id: Uuid,
    at: u64,
    source_hash: String,
    word_hash: String,
    text_hash: String,
    source_revision: Option<String>,
    matches_revision: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Link {
    schema_version: u8,
    id: Uuid,
    document_id: String,
    markdown: String,
    word: String,
    assets: Option<String>,
    exports: Vec<Mark>,
}

#[derive(Serialize, Deserialize)]
struct Baseline {
    markdown: String,
    word: String,
}

fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn normalize(text: &str) -> String {
    text.trim_start_matches('\u{feff}').replace("\r\n", "\n")
}
fn key(path: &str) -> String {
    #[cfg(windows)]
    {
        path.trim_start_matches(r"\\?\")
            .replace('/', "\\")
            .to_lowercase()
    }
    #[cfg(not(windows))]
    {
        path.to_owned()
    }
}
fn word_path(path: &str) -> bool {
    Path::new(path)
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case("docx"))
}
fn read(path: &Path, limit: usize) -> Result<Vec<u8>, String> {
    if path.is_symlink() || !path.is_file() {
        return Err("missing".into());
    }
    let mut data = vec![];
    fs::File::open(path)
        .map_err(|_| "unavailable")?
        .take(limit as u64 + 1)
        .read_to_end(&mut data)
        .map_err(|_| "unavailable")?;
    if data.len() > limit {
        return Err("tooLarge".into());
    }
    Ok(data)
}
fn text(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > TEXT_LIMIT {
        return Err("tooLarge".into());
    }
    Ok(normalize(
        std::str::from_utf8(bytes).map_err(|_| "encoding")?,
    ))
}

// Only visible main-story paragraphs. Do not execute field codes or follow relationships.
pub(crate) fn word_text(bytes: &[u8]) -> Result<String, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "invalidWord")?;
    let mut xml = Vec::new();
    archive
        .by_name("word/document.xml")
        .map_err(|_| "invalidWord")?
        .take((TEXT_LIMIT + 1) as u64)
        .read_to_end(&mut xml)
        .map_err(|_| "invalidWord")?;
    if xml.len() > TEXT_LIMIT {
        return Err("tooLarge".into());
    }
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut output = String::new();
    let mut hidden = 0usize;
    let mut inside = false;
    let mut body = false;
    let mut ended = false;
    loop {
        match reader.read_event().map_err(|_| "invalidWord")? {
            Event::Start(e) => match e.local_name().as_ref() {
                b"body" => body = true,
                b"del" | b"moveFrom" => hidden += 1,
                b"t" if body && hidden == 0 => inside = true,
                _ => {}
            },
            Event::Empty(e) if body && hidden == 0 => match e.local_name().as_ref() {
                b"tab" => output.push('\t'),
                b"br" | b"cr" | b"p" => output.push('\n'),
                _ => {}
            },
            Event::Text(t) if inside => output.push_str(&t.decode().map_err(|_| "invalidWord")?),
            Event::CData(t) if inside => output.push_str(&t.decode().map_err(|_| "invalidWord")?),
            Event::GeneralRef(r) if inside => {
                if let Some(c) = r.resolve_char_ref().map_err(|_| "invalidWord")? {
                    output.push(c)
                } else {
                    output.push(match &r[..] {
                        b"amp" => '&',
                        b"lt" => '<',
                        b"gt" => '>',
                        b"quot" => '"',
                        b"apos" => '\'',
                        _ => return Err("invalidWord".into()),
                    })
                }
            }
            Event::End(e) => match e.local_name().as_ref() {
                b"body" => {
                    ended = body;
                    body = false
                }
                b"del" | b"moveFrom" => hidden = hidden.saturating_sub(1),
                b"t" => inside = false,
                b"p" if body && hidden == 0 => output.push('\n'),
                _ => {}
            },
            Event::DocType(_) => return Err("invalidWord".into()),
            Event::Eof => break,
            _ => {}
        }
    }
    if !ended || body || inside || reader.buffer_position() < xml.len() as u64 {
        return Err("invalidWord".into());
    }
    Ok(output)
}

fn index_path(dir: &Path, word: &str) -> PathBuf {
    dir.join(format!("{}.json", hash(key(word).as_bytes())))
}
fn load(path: &Path) -> Result<Link, String> {
    let link: Link =
        serde_json::from_slice(&read(path, 4 * 1024 * 1024)?).map_err(|_| "storage")?;
    if link.schema_version != 1
        || link.exports.is_empty()
        || !word_path(&link.word)
        || !crate::is_markdown_path(Path::new(&link.markdown))
        || !Path::new(&link.markdown).is_absolute()
        || !Path::new(&link.word).is_absolute()
        || index_path(path.parent().ok_or("storage")?, &link.word) != path
    {
        return Err("storage".into());
    }
    Ok(link)
}
fn related(dir: &Path, path: &str) -> Result<Vec<Link>, String> {
    if !dir.exists() {
        return Ok(vec![]);
    }
    if word_path(path) {
        let p = index_path(dir, path);
        return if p.exists() {
            Ok(vec![load(&p)?])
        } else {
            Ok(vec![])
        };
    }
    if !crate::is_markdown_path(Path::new(path)) {
        return Ok(vec![]);
    }
    let mut out = vec![];
    let target = key(path);
    for entry in fs::read_dir(dir).map_err(|_| "storage")? {
        let p = entry.map_err(|_| "storage")?.path();
        if p.extension().is_some_and(|e| e == "json") {
            let link = load(&p)?;
            if key(&link.markdown) == target {
                out.push(link)
            }
        }
    }
    out.sort_by_key(|link| std::cmp::Reverse(link.exports[0].at));
    Ok(out)
}

#[cfg(test)]
fn check_target(dir: &Path, src: &str, dst: &str) -> Result<(), String> {
    let Some(link) = related(dir, dst)?.pop() else {
        return Ok(());
    };
    if key(src) != key(&link.markdown) {
        return Err("linkedOther".into());
    }
    let path = Path::new(dst);
    if path.try_exists().map_err(|_| "linkedChanged")?
        && hash(&read(path, FILE_LIMIT).map_err(|_| "linkedChanged")?) != link.exports[0].word_hash
    {
        return Err("linkedChanged".into());
    }
    Ok(())
}


#[cfg(test)]
fn record(
    dir: &Path,
    src: &str,
    dst: &str,
    assets: Option<String>,
    doc_id: String,
    content: &str,
    bytes: &[u8],
) -> Result<(), String> {
    if !Path::new(src).is_absolute()
        || !Path::new(dst).is_absolute()
        || !word_path(dst)
        || doc_id.is_empty()
        || bytes.len() > FILE_LIMIT
        || content.len() > TEXT_LIMIT
    {
        return Err("invalid".into());
    }
    let baseline = Baseline {
        markdown: normalize(content),
        word: word_text(bytes)?,
    };
    let mut link = related(dir, dst)?.pop().unwrap_or_else(|| Link {
        schema_version: 1,
        id: Uuid::new_v4(),
        document_id: doc_id,
        markdown: src.to_owned(),
        word: dst.to_owned(),
        assets: assets.clone(),
        exports: vec![],
    });
    if key(&link.markdown) != key(src) {
        return Err("linkedOther".into());
    }
    link.assets = assets;
    let source_revision = git::linked_history(src, link.assets.as_deref(), 0, 1)
        .ok()
        .and_then(|v| v.first().and_then(|v| serde_json::to_value(v).ok()))
        .and_then(|v| v["id"].as_str().map(String::from));
    let matches_revision = source_revision.as_deref().is_some_and(|id| {
        git::linked_content(src, link.assets.as_deref(), id, false)
            .and_then(|b| text(&b))
            .is_ok_and(|t| t == baseline.markdown)
    });
    let mark = Mark {
        id: Uuid::new_v4(),
        at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64,
        source_hash: hash(baseline.markdown.as_bytes()),
        word_hash: hash(bytes),
        text_hash: hash(baseline.word.as_bytes()),
        source_revision,
        matches_revision,
    };
    fs::create_dir_all(dir).map_err(|_| "storage")?;
    let base = dir.join(format!("{}.base", mark.id));
    crate::atomic_write(
        &base,
        &serde_json::to_vec(&baseline).map_err(|_| "storage")?,
    )
    .map_err(|_| "storage")?;
    link.exports.insert(0, mark);
    let encoded = serde_json::to_vec(&link).map_err(|_| "storage")?;
    if encoded.len() > 4 * 1024 * 1024
        || crate::atomic_write(&index_path(dir, dst), &encoded).is_err()
    {
        let _ = fs::remove_file(base);
        return Err("storage".into());
    }
    Ok(())
}


// Bounded line alignment. Keep memory proportional to the input and cap each response.
// A large unmatched range is returned as removals/additions, never silently omitted.
fn changes(before: &str, after: &str, skip: usize) -> Value {
    let a: Vec<_> = before.split_terminator('\n').collect();
    let b: Vec<_> = after.split_terminator('\n').collect();
    let (mut i, mut j, mut plus, mut minus, mut chunks) = (0usize, 0usize, 0usize, 0usize, 0usize);
    let mut rows = vec![];
    let mut push = |kind: &str, n: usize, value: &str| {
        let mut rest = value;
        loop {
            let end = rest
                .char_indices()
                .nth(600)
                .map_or(rest.len(), |(offset, _)| offset);
            if chunks >= skip && rows.len() < 40 {
                rows.push(
                    json!({"kind":kind,"line":n+1,"text":&rest[..end],"continued":end<rest.len()}),
                )
            }
            chunks += 1;
            if end == rest.len() {
                break;
            }
            rest = &rest[end..];
        }
    };
    while i < a.len() || j < b.len() {
        if i < a.len() && j < b.len() && a[i] == b[j] {
            i += 1;
            j += 1;
            continue;
        }
        let (mut u, mut v) = ((i + 64).min(a.len()), (j + 64).min(b.len()));
        if i == a.len() {
            v = b.len()
        } else if j == b.len() {
            u = a.len()
        } else {
            let mut offsets = std::collections::HashMap::new();
            for (k, s) in b[j..v].iter().enumerate() {
                offsets.entry(*s).or_insert(k);
            }
            let mut distance = usize::MAX;
            for (k, s) in a[i..u].iter().enumerate() {
                if let Some(&l) = offsets.get(s) {
                    if k + l < distance {
                        distance = k + l;
                        u = i + k;
                        v = j + l
                    }
                }
            }
        }
        while i < u {
            push("remove", i, a[i]);
            minus += 1;
            i += 1
        }
        while j < v {
            push("add", j, b[j]);
            plus += 1;
            j += 1
        }
    }
    json!({"rows":rows,"added":plus,"removed":minus,"next":(skip.saturating_add(rows.len())<chunks).then(||skip+rows.len()),"textChanged":before!=after})
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Query {
    path: String,
    mode: String,
    link_id: Option<Uuid>,
    markdown: Option<String>,
    draft_path: Option<String>,
    side: Option<String>,
    version: Option<String>,
    export_id: Option<Uuid>,
    #[serde(default)]
    offset: usize,
}

fn state(link: &Link, draft: Option<&str>, word: bool) -> &'static str {
    let mark = &link.exports[0];
    if word {
        match read(Path::new(&link.word), FILE_LIMIT) {
            Ok(bytes) if hash(&bytes) == mark.word_hash => "same",
            Ok(bytes) => match word_text(&bytes) {
                Ok(t) if hash(t.as_bytes()) == mark.text_hash => "package",
                Ok(_) => "changed",
                Err(_) => "unreadable",
            },
            Err(e) if e == "missing" => "missing",
            Err(_) => "unreadable",
        }
    } else {
        let current = match draft {
            Some(s) => Ok(normalize(s)),
            None => read(Path::new(&link.markdown), TEXT_LIMIT).and_then(|b| text(&b)),
        };
        match current {
            Ok(t) if hash(t.as_bytes()) == mark.source_hash => "same",
            Ok(_) => "changed",
            Err(e) if e == "missing" => "missing",
            Err(_) => "unreadable",
        }
    }
}

pub(crate) fn query(dir: &Path, q: Query) -> Result<Value, String> {
    if q.offset > 100_000_000 {
        return Err("invalid".into());
    }
    let mut links = related(dir, &q.path)?;
    if let Some(id) = q.link_id {
        links.retain(|l| l.id == id)
    }
    if q.mode == "summary" {
        let mut results = vec![];
        for link in links {
            let draft = q
                .markdown
                .as_deref()
                .filter(|_| key(q.draft_path.as_deref().unwrap_or(&q.path)) == key(&link.markdown));
            results.push(json!({"id":link.id,"documentId":link.document_id,"markdown":link.markdown,"word":link.word,
                "latest":link.exports[0],"count":link.exports.len(),"markdownState":state(&link,draft,false),
                "wordState":state(&link,None,true),"markdownLive":draft.is_some()}));
        }
        return Ok(json!(results));
    }
    if links.len() != 1 {
        return Err("chooseLink".into());
    }
    let link = links.remove(0);
    if q.mode == "history" {
        let log = |p: &str, assets: Option<&str>| {
            let mut records = git::linked_history(p, assets, q.offset, PAGE + 1).ok()?;
            let more = records.len() > PAGE;
            records.truncate(PAGE);
            Some(json!({"records":records,"more":more}))
        };
        return Ok(
            json!({"markdown":log(&link.markdown,link.assets.as_deref()),"word":log(&link.word,None),
            "exports":link.exports.iter().skip(q.offset).take(PAGE).collect::<Vec<_>>(),
            "moreExports":link.exports.len()>q.offset+PAGE,"pageSize":PAGE}),
        );
    }
    if q.mode != "changes" {
        return Err("invalid".into());
    }
    let (path, assets, word) = match q.side.as_deref() {
        Some("word") => (&link.word, None, true),
        Some("markdown") => (&link.markdown, link.assets.as_deref(), false),
        _ => return Err("invalid".into()),
    };
    if let Some(id) = q.version {
        let fetch = |parent: bool| -> Result<(String, String), String> {
            let b = git::linked_content(path, assets, &id, parent)?;
            let t = if word && !b.is_empty() {
                word_text(&b)?
            } else {
                text(&b)?
            };
            Ok((t, hash(&b)))
        };
        let (old, old_hash) = fetch(true)?;
        let (new, new_hash) = fetch(false)?;
        let mut result = changes(&old, &new, q.offset);
        result["fileChanged"] = json!(old_hash != new_hash);
        return Ok(result);
    }
    let mark = match q.export_id {
        Some(id) => link.exports.iter().find(|e| e.id == id).ok_or("invalid")?,
        None => &link.exports[0],
    };
    let base: Baseline = serde_json::from_slice(&read(
        &dir.join(format!("{}.base", mark.id)),
        200 * 1024 * 1024,
    )?)
    .map_err(|_| "storage")?;
    if hash(base.word.as_bytes()) != mark.text_hash
        || hash(base.markdown.as_bytes()) != mark.source_hash
    {
        return Err("storage".into());
    }
    let (from, to, file_changed) = if word {
        let b = read(Path::new(path), FILE_LIMIT)?;
        (base.word, word_text(&b)?, hash(&b) != mark.word_hash)
    } else {
        let t = match q
            .markdown
            .filter(|_| key(q.draft_path.as_deref().unwrap_or(&q.path)) == key(path))
        {
            Some(m) => normalize(&m),
            None => text(&read(Path::new(path), TEXT_LIMIT)?)?,
        };
        let different = t != base.markdown;
        (base.markdown, t, different)
    };
    let mut result = changes(&from, &to, q.offset);
    result["fileChanged"] = json!(file_changed);
    result["exportId"] = json!(mark.id);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    fn doc(value: &str) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        zip.start_file("word/document.xml", zip::write::FileOptions::default())
            .unwrap();
        write!(zip,"<w:document xmlns:w=\"urn:word\"><w:body><w:p><w:r><w:t>{value}</w:t></w:r></w:p></w:body></w:document>").unwrap();
        zip.finish().unwrap().into_inner()
    }
    struct Temp(PathBuf);
    impl Temp {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("paper-lineage-{}", Uuid::new_v4()));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn ask(dir: &Path, q: Value) -> Value {
        query(dir, serde_json::from_value(q).unwrap()).unwrap()
    }
    #[test]
    fn body_xml_and_bounded_differences() {
        assert_eq!(
            word_text(&doc("A &amp; 中&#x6587;</w:t><w:t>B")).unwrap(),
            "A & 中文B\n"
        );
        assert!(word_text(b"invalid").is_err());
        let d = changes("a\nb\nc\n", "a\nz\nc\n", 0);
        assert_eq!(d["removed"], 1);
        assert_eq!(d["added"], 1);
        assert_eq!(d["rows"][1]["text"], "z");
        assert_eq!(changes("", &"文".repeat(26000), 0)["next"], 40);
        assert_eq!(
            changes("", &"文".repeat(26000), 40)["rows"]
                .as_array()
                .unwrap()
                .len(),
            4
        );
    }
    #[test]
    fn drafts_both_directions_reexports_and_overwrite_guard() {
        let tmp = Temp::new();
        let dir = tmp.0.join("index");
        let m = tmp.0.join("论文.md");
        let w = tmp.0.join("交付.docx");
        let md = m.to_str().unwrap();
        let word = w.to_str().unwrap();
        fs::write(&m, "saved").unwrap();
        fs::write(&w, doc("draft")).unwrap();
        let save = || {
            record(
                &dir,
                md,
                word,
                None,
                "identity".into(),
                "draft",
                &doc("draft"),
            )
            .unwrap()
        };
        save();
        save();
        let sel = |p: &str| ask(&dir, json!({"path":p,"mode":"summary"}));
        let s = sel(md);
        assert_eq!(s[0]["count"], 2);
        assert_eq!(s[0]["markdownState"], "changed");
        assert_eq!(s[0]["id"], sel(word)[0]["id"]);
        assert!(sel(tmp.0.join("论文.docx").to_str().unwrap())
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(
            ask(&dir, json!({"path":md,"mode":"summary","markdown":"draft"}))[0]["markdownState"],
            "same"
        );
        fs::write(&w, doc("review")).unwrap();
        assert_eq!(sel(md)[0]["wordState"], "changed");
        assert_eq!(check_target(&dir, md, word).unwrap_err(), "linkedChanged");
        let diff = ask(&dir, json!({"path":md,"mode":"changes","side":"word"}));
        assert_eq!(diff["rows"][1]["text"], "review");
        assert_eq!(fs::read(&w).unwrap(), doc("review"));
        fs::remove_file(&w).unwrap();
        assert_eq!(sel(md)[0]["wordState"], "missing");
        assert_eq!(fs::read_to_string(&m).unwrap(), "saved");
    }
    #[test]
    fn old_git_history_and_word_revisions_are_read_only() {
        let tmp = Temp::new();
        let dir = tmp.0.join("index");
        let m = tmp.0.join("source.md");
        let w = tmp.0.join("draft [1].docx");
        let md = m.to_str().unwrap();
        let word = w.to_str().unwrap();
        let git = |args: &[&str]| {
            let out = std::process::Command::new("git")
                .current_dir(&tmp.0)
                .args([
                    "-c",
                    "user.email=test@localhost",
                    "-c",
                    "user.name=Test",
                    "-c",
                    "commit.gpgsign=false",
                ])
                .args(args)
                .output()
                .unwrap();
            assert!(out.status.success(), "{:?}", out.stderr);
            out.stdout
        };
        git(&["init"]);
        fs::write(&m, "# First\n").unwrap();
        git(&["add", "source.md"]);
        git(&["commit", "-m", "before"]);
        let make = |title: &str| {
            let Some(exe) = std::env::var_os("PAPER_TEST_PANDOC") else {
                return doc(title);
            };
            let input = tmp.0.join("input.md");
            fs::write(&input, title).unwrap();
            assert!(std::process::Command::new(exe)
                .arg(&input)
                .arg("-o")
                .arg(&w)
                .status()
                .unwrap()
                .success());
            fs::read(&w).unwrap()
        };
        let bytes = make("First");
        fs::write(&w, &bytes).unwrap();
        record(&dir, md, word, None, "stable".into(), "# First\n", &bytes).unwrap();
        git(&["add", "draft [1].docx"]);
        git(&["commit", "-m", "export"]);
        fs::write(&w, make("Second")).unwrap();
        git(&["commit", "-am", "review"]);
        let start = git(&["status", "--porcelain"]);
        let h = ask(&dir, json!({"path":word,"mode":"history"}));
        assert_eq!(h["markdown"]["records"][0]["message"], "before");
        assert_eq!(h["exports"][0]["matchesRevision"], true);
        let id = &h["word"]["records"][0]["id"];
        let d = ask(
            &dir,
            json!({"path":md,"mode":"changes","side":"word","version":id}),
        );
        assert_eq!(d["rows"][0]["text"], "First");
        assert_eq!(d["rows"][1]["text"], "Second");
        assert!(git::linked_content(md, None, id.as_str().unwrap(), false).is_err());
        assert_eq!(git(&["status", "--porcelain"]), start);
    }
}

// Explicitly register external AI output once. Never re-baseline a reviewed document.
