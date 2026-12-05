//! Rebuild one static slide. Never hand a Git blob, its links, embedded
//! packages, macros or arbitrary archive paths to an Office application.
use quick_xml::{
    events::{BytesStart, Event},
    Reader, Writer,
};
use std::{
    collections::{HashMap, HashSet},
    io::{Cursor, Read, Write},
};
use zip::{write::FileOptions, ZipArchive, ZipWriter};
type Source<'a> = ZipArchive<Cursor<&'a [u8]>>;
type Result<T> = std::result::Result<T, &'static str>;
const BAD: &str = "unsupportedSlide";
const NS: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const MB: usize = 1024 * 1024;

fn attr(e: &BytesStart<'_>, name: &[u8]) -> Option<String> {
    let a = e.attributes().flatten().find(|a| a.key.as_ref() == name)?;
    String::from_utf8(a.value.into_owned()).ok()
}
fn read(z: &mut Source, name: &str, budget: &mut usize) -> Result<Vec<u8>> {
    let f = z.by_name(name).map_err(|_| BAD)?;
    if f.size() > (*budget).min(16 * MB) as u64 {
        return Err(BAD);
    }
    let mut bytes = vec![];
    f.take((*budget + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| BAD)?;
    *budget = budget.checked_sub(bytes.len()).ok_or(BAD)?;
    Ok(bytes)
}
fn xml(z: &mut Source, name: &str, budget: &mut usize) -> Result<String> {
    let s = String::from_utf8(read(z, name, budget)?).map_err(|_| BAD)?;
    if s.contains("<!DOCTYPE") || s.contains("<!ENTITY") || s.contains('\0') {
        return Err(BAD);
    }
    Ok(s)
}
fn elements(s: &str, mut visit: impl FnMut(&BytesStart<'_>) -> Result<()>) -> Result<()> {
    let mut reader = Reader::from_str(s);
    loop {
        match reader.read_event().map_err(|_| BAD)? {
            Event::Start(e) | Event::Empty(e) => visit(&e)?,
            Event::Eof => return Ok(()),
            _ => {}
        }
    }
}
fn clean(s: &str, layout_id: Option<&str>) -> Result<Vec<u8>> {
    let mut reader = Reader::from_str(s);
    let mut out = Writer::new(Vec::new());
    loop {
        let ev = reader.read_event().map_err(|_| BAD)?;
        match &ev {
            Event::Start(e) | Event::Empty(e)
                if matches!(
                    e.local_name().as_ref(),
                    b"oleObj"
                        | b"control"
                        | b"controls"
                        | b"externalData"
                        | b"hlinkClick"
                        | b"hlinkHover"
                        | b"hlinkMouseOver"
                        | b"custDataLst"
                        | b"timing"
                        | b"transition"
                        | b"audioFile"
                        | b"videoFile"
                        | b"extLst"
                        | b"audioCd"
                ) =>
            {
                if matches!(ev, Event::Start(_)) {
                    reader.read_to_end(e.name()).map_err(|_| BAD)?;
                }
            }
            Event::Empty(e) | Event::Start(e)
                if e.local_name().as_ref() == b"sldLayoutId"
                    && attr(e, b"r:id").as_deref() != layout_id =>
            {
                if matches!(ev, Event::Start(_)) {
                    reader.read_to_end(e.name()).map_err(|_| BAD)?;
                }
            }
            Event::PI(_) | Event::Decl(_) | Event::Comment(_) => {}
            Event::Eof => break,
            _ => out.write_event(ev).map_err(|_| BAD)?,
        }
    }
    Ok(out.into_inner())
}
fn rels() -> String {
    r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#.into()
}
fn link(id: &str, kind: &str, target: &str) -> String {
    format!(r#"<Relationship Id="{id}" Type="{NS}/{kind}" Target="{target}"/>"#)
}
fn relationships(
    z: &mut Source,
    name: &str,
    budget: &mut usize,
) -> Result<Vec<(String, String, String)>> {
    let (dir, file) = name.rsplit_once('/').ok_or(BAD)?;
    let key = format!("{dir}/_rels/{file}.rels");
    if z.by_name(&key).is_err() {
        return Ok(Vec::new());
    }
    let src = xml(z, &key, budget)?;
    let mut results = Vec::new();
    elements(&src, |e| {
        if e.local_name().as_ref() != b"Relationship"
            || attr(e, b"TargetMode").is_some_and(|m| m != "Internal")
        {
            return Ok(());
        }
        let id = attr(e, b"Id").ok_or(BAD)?;
        let kind = attr(e, b"Type").ok_or(BAD)?;
        let target = attr(e, b"Target").ok_or(BAD)?;
        if id.len() > 128
            || !id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
        {
            return Err(BAD);
        }
        let Some(kind) = kind.strip_prefix(&format!("{NS}/")) else {
            return Ok(());
        };
        if !matches!(
            kind,
            "slide" | "slideMaster" | "slideLayout" | "theme" | "image"
        ) {
            return Ok(());
        }
        if target.len() > 256
            || !target
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/_.-".contains(&b))
        {
            return Ok(());
        }
        let mut path: Vec<_> = if target.starts_with('/') {
            vec![]
        } else {
            dir.split('/').collect()
        };
        for part in target.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    path.pop().ok_or(BAD)?;
                }
                s => path.push(s),
            }
        }
        if results.len() >= 4096 {
            return Err(BAD);
        }
        results.push((id, kind.to_string(), path.join("/")));
        Ok(())
    })?;
    Ok(results)
}
fn part_path(path: &str, kind: &str) -> bool {
    let prefix = match kind {
        "slide" => "ppt/slides/slide",
        "slideLayout" => "ppt/slideLayouts/slideLayout",
        "slideMaster" => "ppt/slideMasters/slideMaster",
        "theme" => "ppt/theme/theme",
        _ => return false,
    };
    path.strip_prefix(prefix)
        .and_then(|s| s.strip_suffix(".xml"))
        .is_some_and(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit()))
}
pub(super) fn build(bytes: &[u8], page: u32, id: u32) -> Result<Vec<u8>> {
    let mut z = ZipArchive::new(Cursor::new(bytes)).map_err(|_| BAD)?;
    if z.len() > 16000 || page == 0 || id == 0 {
        return Err(BAD);
    }
    let mut budget = 16 * MB;
    let p = "ppt/presentation.xml";
    let main = xml(&mut z, p, &mut budget)?;
    let mut order = Vec::new();
    let mut size = None;
    elements(&main, |e| {
        if e.name().as_ref() == b"p:sldId" {
            order.push((attr(e, b"id").ok_or(BAD)?, attr(e, b"r:id").ok_or(BAD)?));
        } else if e.name().as_ref() == b"p:sldSz" {
            let dim = |k| {
                attr(e, k)
                    .and_then(|s| s.parse::<u32>().ok())
                    .filter(|n| (1..=100_000_000).contains(n))
                    .ok_or(BAD)
            };
            size = Some((dim(b"cx")?, dim(b"cy")?));
        }
        Ok(())
    })?;
    let (w, h) = size.ok_or(BAD)?;
    let (found, rid) = order.get(page as usize - 1).ok_or(BAD)?;
    if found != &id.to_string() {
        return Err("stale");
    }
    let slide = relationships(&mut z, p, &mut budget)?
        .into_iter()
        .find(|(r, k, _)| k == "slide" && r == rid)
        .ok_or(BAD)?
        .2;
    let mut parts: HashMap<String, Vec<u8>> = HashMap::new();
    let mut images = HashSet::new();
    let mut types = String::from(
        r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>"#,
    );
    let mut source = slide;
    let mut layout = String::new();
    for (kind, dest, next, next_dest) in [
        (
            "slide",
            "slides/slide1.xml",
            "slideLayout",
            "slideLayouts/slideLayout1.xml",
        ),
        (
            "slideLayout",
            "slideLayouts/slideLayout1.xml",
            "slideMaster",
            "slideMasters/slideMaster1.xml",
        ),
        (
            "slideMaster",
            "slideMasters/slideMaster1.xml",
            "theme",
            "theme/theme1.xml",
        ),
        ("theme", "theme/theme1.xml", "", ""),
    ] {
        if !part_path(&source, kind) {
            return Err(BAD);
        }
        let mime = if kind == "theme" {
            "theme".into()
        } else {
            format!("presentationml.{kind}")
        };
        types.push_str(&format!(r#"<Override PartName="/ppt/{dest}" ContentType="application/vnd.openxmlformats-officedocument.{mime}+xml"/>"#));
        let mut rel = rels();
        let mut next_source = None;
        let mut layout_id = None;
        for (key, role, path) in relationships(&mut z, &source, &mut budget)? {
            if role == next {
                rel.push_str(&link(&key, next, &format!("../{next_dest}")));
                next_source = Some(path);
            } else if role == "image" && path.starts_with("ppt/media/") && !path[10..].contains('/')
            {
                let Some((_, ext)) = path.rsplit_once('.') else {
                    continue;
                };
                if !matches!(
                    ext.to_lowercase().as_str(),
                    "png" | "jpeg" | "jpg" | "gif" | "bmp" | "wmf" | "emf"
                ) {
                    continue;
                }
                rel.push_str(&link(&key, "image", &format!("../{}", &path[4..])));
                images.insert(path);
            } else if kind == "slideMaster" && role == "slideLayout" && path == layout {
                layout_id = Some(key.clone());
                rel.push_str(&link(
                    &key,
                    "slideLayout",
                    "../slideLayouts/slideLayout1.xml",
                ));
            }
        }
        let (dir, file) = dest.rsplit_once('/').ok_or(BAD)?;
        parts.insert(
            format!("ppt/{dir}/_rels/{file}.rels"),
            (rel + "</Relationships>").into_bytes(),
        );
        parts.insert(
            format!("ppt/{dest}"),
            clean(&xml(&mut z, &source, &mut budget)?, layout_id.as_deref())?,
        );
        if kind == "slideLayout" {
            layout = source.clone();
        }
        if !next.is_empty() {
            source = next_source.ok_or(BAD)?;
        }
    }
    let mut media = 64 * MB;
    for path in images {
        let ext = path.rsplit_once('.').ok_or(BAD)?.1.to_lowercase();
        let mime = match ext.as_str() {
            "jpg" => "jpeg",
            "wmf" => "x-wmf",
            "emf" => "x-emf",
            s => s,
        };
        types.push_str(&format!(
            r#"<Override PartName="/{path}" ContentType="image/{mime}"/>"#
        ));
        parts.insert(path.clone(), read(&mut z, &path, &mut media)?);
    }
    parts.insert(
        "[Content_Types].xml".into(),
        (types + "</Types>").into_bytes(),
    );
    parts.insert(
        "_rels/.rels".into(),
        (rels() + &link("rId1", "officeDocument", p) + "</Relationships>").into_bytes(),
    );
    parts.insert(
        "ppt/_rels/presentation.xml.rels".into(),
        (rels()
            + &link("rId1", "slideMaster", "slideMasters/slideMaster1.xml")
            + &link("rId2", "slide", "slides/slide1.xml")
            + "</Relationships>")
            .into_bytes(),
    );
    parts.insert(p.into(),format!(r#"<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="{NS}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="{id}" r:id="rId2"/></p:sldIdLst><p:sldSz cx="{w}" cy="{h}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>"#).into_bytes());
    let mut zip = ZipWriter::new(Cursor::new(vec![]));
    for (name, data) in parts {
        zip.start_file(
            name,
            FileOptions::default().compression_method(zip::CompressionMethod::Stored),
        )
        .map_err(|_| BAD)?;
        zip.write_all(&data).map_err(|_| BAD)?;
    }
    Ok(zip.finish().map_err(|_| BAD)?.into_inner())
}
