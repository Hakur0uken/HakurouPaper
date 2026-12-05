# HakurouPaper

[中文](README.md) · [Windows stable release](https://github.com/Hakur0uken/HakurouPaper/releases/latest) · [Try the WPS add-ins](tests/wps-panel/INSTALL.md) · [Report an issue](https://github.com/Hakur0uken/HakurouPaper/issues/new)

**Write Markdown in Paper. Edit Word documents and slides in WPS. Review what you, a coauthor, or an AI changed before you send the next draft.**

HakurouPaper is a local-first writing and version history tool. Start with a Markdown manuscript or open an existing DOCX or PPTX in WPS. Your files stay on your computer. Git keeps the history, and local use requires no hosting account.

| File | Where to work | What you can review |
| --- | --- | --- |
| Markdown | Paper desktop editor | Compare the current draft with a saved version, with equations and images in context or as a line-by-line source diff. |
| Word document (DOCX) | WPS Writer → Hakurou | Find added or deleted paragraphs and see exactly which words or numbers changed. |
| Presentation (PPTX) | WPS Presentation → Hakurou | Review added, removed or reordered slides and compare text, object positions and sizes on the same slide. |

> **Windows beta 0.10.0-beta.1** pairs with the **0.2.9** WPS add-ins. The **0.9.1** stable installer supports Markdown and Word export but lacks the WPS service. To try the add-ins, use the matching beta executable or build from this repository. The add-ins target WPS desktop for Windows.

## Review edits in WPS

A coauthor changed the sample size from 12 to 18, added a paragraph about treatment groups and removed an old note. **Changes only** shows those edits together. **Full comparison** puts the surrounding paragraphs back.

![WPS Writer highlights the changed sample size, a new paragraph and a deleted note](.github/images/wps-writer-changes.png)

For presentations, choose a changed slide to see before-and-after markers. If Paper cannot render a historical slide, it shows the content it can identify and lists object changes.

<details>
<summary>See a presentation comparison with the content fallback</summary>

![The slide list shows edits, additions and deletions. The selected slide shows changes to text and an image.](.github/images/wps-slides-changes.png)

</details>

### Try it on a local copy

Follow the [installation guide in Chinese](tests/wps-panel/INSTALL.md), or give the following request to an AI that can run commands on your computer.

> Follow https://github.com/Hakur0uken/HakurouPaper/blob/main/tests/wps-panel/INSTALL.md to install the Hakurou add-ins for WPS Writer and Presentation. Use my matching beta executable if available. Tell me if build tools are missing and let me review security prompts. Verify version creation, comparison and restoring a copy with temporary DOCX and PPTX files. Leave my documents untouched and keep all tests local.

1. Save a sample file in a fresh folder. Open **Hakurou → 版本历史** in WPS. Enable local Git history and choose a nickname if prompted.
2. Click **＋ 创建版本** and call it “First draft”. Change a number or duplicate a slide, then press `Ctrl+S`.
3. Select the first draft under **历史** to compare it with the saved file. Switch between **只看修改** and **完整对比**. Use **恢复为副本** to write the old version to a separate file.

After pairing, a version command in WPS can start Paper in the Windows system tray. Closing the main window keeps the service running. Quit from the tray or File menu to stop it. Save drafts before shutting down. If WPS blocks startup, launch Paper manually and refresh the panel.

DOCX comparison covers body paragraphs. It can miss images, comments and changes to formatting alone. Complex groups, rotations and embedded objects can affect PPTX markers. Check the final layout in WPS. [Test coverage and limitations](tests/wps-panel/README.md)

## Write Markdown in Paper

Type or paste into the visual editor. Press `Ctrl+Shift+M` to switch between the document and its source with a shared undo history. A resource folder beside the manuscript holds images and display settings. The Markdown remains usable in other editors. See **Help → Open Welcome Example** for a sample manuscript.

![The visual Markdown editor in Paper](.github/images/workspace.png)

- **Review as you write.** Show changes against a recorded version, including unsaved edits in the current draft.
- **Share a manuscript.** Export editable Word documents with reference styles, native equations, tables and PowerPoint EMF graphics. Source builds and the lightweight beta package require a separate Pandoc installation for export. You can also share Markdown with its assets.
- **Continue in Word.** Open the exported DOCX in WPS and track its versions separately. Editing the DOCX does not update the Markdown automatically.

<details>
<summary>See revision markers, rendered comparisons, source diffs and Word export</summary>

![Revision markers beside the manuscript](.github/images/revision-markers.png)
![Comparison with equations and images](.github/images/rendered-revision-preview.png)
![Line-by-line Markdown diff](.github/images/advanced-diff.png)
![Word export](.github/images/word-delivery.png)

</details>

## Saving, creating versions and syncing

Paper and both add-ins share two views, **History** and **Sync**. Saving a file, creating a local version and uploading history are separate actions.

| Action | Scope |
| --- | --- |
| Save | Write the current document. WPS comparisons read saved files. WPS manages its own cloud saving. |
| Create version | Record the Markdown manuscript and associated assets, or one saved Office file, in local Git. Unchanged files do not create duplicate versions. |
| Sync → Upload | After confirmation, send the committed history of the current branch, which may include other documents. |
| Sync → Check for updates | Fetch remote history for review before deciding whether to update local files. |

Local Git history is independent of WPS cloud history. After recording an Office version, Paper can compress Git objects in the background while keeping the history. It does not add a separate preview image or change overlay to each version. New or re-encoded images can still increase repository size.

Remote collaboration is experimental. Markdown supports reviewing fetched changes and resolving some conflicts. Applying an update in WPS requires a clean working tree, a fast-forward affecting only the target file, and a saved, closed document. [GitHub and Gitee setup](guides/remote-collaboration.md)

## Work with a local AI

The editor and version tools work independently of an AI. For assisted workflows, pick the tool that fits the task.

| Task | Tool |
| --- | --- |
| Shorten a paragraph in an unsaved Markdown draft | [Local CLI](guides/live-collaboration.md) for live, undoable edits |
| Check the history of a presentation or create a local version | [Hakurou Paper Skill](skills/hakurou-paper/SKILL.md) for native document access and history by file path. Creating a version through AI requires local confirmation. See [setup](tests/wps-panel/INSTALL.md#可选的-ai-协同和移除). |
| Populate a university Word template | [Word template export Skill](skills/hakurou-word-template-export/SKILL.md) for mapping and validation. MathType conversion requires Word and the corresponding local components. |

## Testing and development

[Beta checklist and feedback](guides/beta-testing.md) · [All releases](https://github.com/Hakur0uken/HakurouPaper/releases) · [Software updates](guides/software-updates.md)

The desktop app uses Tauri, React and Rust. Install Node.js, npm and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), then run these commands from the repository root.

```sh
npm ci
npm run tauri dev
```

Build a Windows test executable with `npm run tauri build -- --no-bundle`. Pair the add-ins separately on each PC. Keep device keys, pairing files and generated offline add-in packages private.
