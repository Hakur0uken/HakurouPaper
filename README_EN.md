# HakurouPaper

[中文](README.md) · [Latest release](https://github.com/Hakur0uken/HakurouPaper/releases/latest) · [WPS add-in setup](tests/wps-panel/INSTALL.md) · [Report an issue](https://github.com/Hakur0uken/HakurouPaper/issues/new)

HakurouPaper is a local-first document editor and version manager. Write Markdown in Paper or keep editing Word documents and presentations in WPS. Compare versions to see what changed.

Your files keep their original format. Local Git history lets you record a version before a change, review the result and recover an earlier copy. No account is required for local use.

## Download and install

[0.10.1-beta.7](https://github.com/Hakur0uken/HakurouPaper/releases/tag/v0.10.1-beta.7) is available through the regular update channel. It fixes false external-change conflicts when saving Markdown documents that contain images inserted externally without entries in `hakurou.json`, while preserving existing asset IDs, EMF/PNG links, and genuine conflict protection.

- **Updating Paper** — Choose **Help → Check for updates**, download the update, then install and restart.
- **First installation** — [Download the Windows x64 installer](https://github.com/Hakur0uken/HakurouPaper/releases/download/v0.10.1-beta.7/HakurouPaper_0.10.1-beta.7_x64-setup.exe). The Markdown editor works independently of WPS.
- **Existing add-ins and Skills** — The installed Windows app updates recognized, unmodified components on restart and preserves local customizations. Review any WPS prompts. Save your work and reopen WPS to check for `v0.2.15` at the top of the history panel.
- **AI setup** — Choose your tools under **Help → AI Collaboration**. Paper now detects DeepSeek Harness and other tools. If a tool is missing, choose its skills folder manually. Requires Node.js 18 or later.
- **First-time WPS setup** — [Download the Windows x64 ZIP](https://github.com/Hakur0uken/HakurouPaper/releases/download/v0.10.1-beta.7/HakurouPaper-0.10.1-beta.7-Windows-x64.zip) and follow the [pairing guide in Chinese](tests/wps-panel/INSTALL.md).
- **Editing with AI** — In WPS add-in 0.2.15, click **Hakurou → 复制给 AI**, paste the line into your AI chat and describe the edit. The updated Skill checks for a matching local version and records changes after editing.

If you use an AI that can run commands on your computer, you can give it this request.

> Follow the installation guide linked from https://github.com/Hakur0uken/HakurouPaper to install or update Paper and both WPS add-ins. If supported, also install or update the hakurou-skills Skill, preserving local customizations. Reuse the installed version of Paper when available. Let me review security prompts. Test version creation, comparison and recovery on temporary documents in Writer and Presentation. Keep all files local.

## Compare versions by file type

| File | Where to work | What you can review |
| --- | --- | --- |
| Markdown | Paper desktop editor | Compare the current draft with a saved version, with equations and images in context or as a line-by-line source diff. |
| Word document (DOCX) | WPS Writer → Hakurou | Find added or deleted paragraphs and see exactly which words or numbers changed. |
| Presentation (PPTX) | WPS Presentation → Hakurou | Review added, removed or reordered slides and compare text, object positions and sizes on the same slide. |

## Review edits in WPS

In this example, 12 changed to 18, one paragraph was added and another was removed. **Changes only** shows those edits together. **Full comparison** puts the surrounding paragraphs back.

![WPS Writer highlights the changed sample size, a new paragraph and a deleted note](.github/images/wps-writer-changes.png)

For presentations, choose a changed slide to see before-and-after markers. If Paper cannot render a historical slide, it shows the content it can identify and lists object changes.

<details>
<summary>See a presentation comparison with the content fallback</summary>

![The slide list shows edits, additions and deletions. The selected slide shows changes to text and an image.](.github/images/wps-slides-changes.png)

</details>

### Create and recover a version

1. Save a sample file in a fresh folder. Open **Hakurou → 版本历史** in WPS. Enable local Git history and choose a nickname if prompted.
2. Click **＋ 创建版本** and call it “First draft”. Change a number or duplicate a slide, then press `Ctrl+S`.
3. Select the first draft under **历史** to compare it with the saved file. Switch between **只看修改** and **完整对比**. Use **恢复为副本** to write the old version to a separate file.

After pairing, a version command in WPS can start Paper in the Windows system tray. Closing the main window keeps the service running. Quit from the tray or File menu to stop it. Save drafts before shutting down. If WPS blocks startup, launch Paper manually and refresh the panel.

DOCX comparison covers body paragraphs. It can miss images, comments and changes to formatting alone. Complex groups, rotations and embedded objects can affect PPTX markers. Check the final layout in WPS. [Test coverage and limitations](tests/wps-panel/README.md)

## Write Markdown in Paper

Type or paste into the visual editor. Press `Ctrl+Shift+M` to switch between the document and its source with a shared undo history. A resource folder beside the document holds images and display settings. The Markdown remains usable in other editors. See **Help → Open Welcome Example** for a sample document.

![The visual Markdown editor in Paper](.github/images/workspace.png)

- **Review as you write.** Show changes against a recorded version, including unsaved edits in the current draft.
- **Share a document.** Export editable Word documents with reference styles, native equations, tables and PowerPoint EMF graphics. Source builds and the lightweight beta package require a separate Pandoc installation for export. You can also share Markdown with its assets.
- **Continue in Word.** Open the exported DOCX in WPS and track its versions separately. Editing the DOCX does not update the Markdown automatically.

<details>
<summary>See revision markers, rendered comparisons, source diffs and Word export</summary>

![Revision markers beside the document](.github/images/revision-markers.png)
![Comparison with equations and images](.github/images/rendered-revision-preview.png)
![Line-by-line Markdown diff](.github/images/advanced-diff.png)
![Word export](.github/images/word-delivery.png)

</details>

## Saving, creating versions and syncing

Paper and both add-ins share two views, **History** and **Sync**. Saving a file, creating a local version and uploading history are separate actions.

| Action | Scope |
| --- | --- |
| Save | Write the current document. WPS comparisons read saved files. WPS manages its own cloud saving. |
| Create version | Record the Markdown document and associated assets, or one saved Office file, in local Git. Unchanged files do not create duplicate versions. |
| Sync → Upload | After confirmation, send the committed history of the current branch, which may include other documents. |
| Sync → Check for updates | Fetch remote history for review before deciding whether to update local files. |

Local Git history is independent of WPS cloud history. After recording an Office version, Paper can compress Git objects in the background while keeping the history. It does not add a separate preview image or change overlay to each version. New or re-encoded images can still increase repository size.

Remote collaboration is experimental. Markdown supports reviewing fetched changes and resolving some conflicts. Applying an update in WPS requires a clean working tree, a fast-forward affecting only the target file, and a saved, closed document. [GitHub and Gitee setup](guides/remote-collaboration.md)

## Work with a local AI

The editor and version tools work independently of AI. Windows builds bundle [Hakurou Skills](skills/hakurou-skills/SKILL.md). Paper offers setup once per version. You can always return to **Help → AI Collaboration** to change your selection or back up and migrate custom copies.

| Task | Tool |
| --- | --- |
| Shorten a paragraph in an unsaved Markdown draft | [Local CLI](guides/live-collaboration.md) for live, undoable edits |
| Edit a presentation or check its history | [Native Office collaboration](skills/hakurou-skills/references/office.md) connects to the open document, asks before saving existing edits and records local versions. |
| Export a document using a custom Word template | [Word template export](skills/hakurou-skills/references/word-template.md) uses .NET 8 SDK and Pandoc. [MathType conversion](skills/hakurou-skills/references/mathtype.md) requires Word, MathType and Python. |

## Testing and development

[Beta checklist and feedback](guides/beta-testing.md) · [All releases](https://github.com/Hakur0uken/HakurouPaper/releases) · [Software updates](guides/software-updates.md)

The desktop app uses Tauri, React and Rust. Install Node.js, npm and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), then run these commands from the repository root.

```sh
npm ci
npm run tauri dev
```

Build a Windows test executable with `npm run tauri build -- --no-bundle`. Pair the add-ins separately on each PC. Keep device keys, pairing files and generated offline add-in packages private.
