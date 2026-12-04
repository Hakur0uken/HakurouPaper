# HakurouPaper

[中文](README.md)

**Let AI understand and edit documents like code, while people write as naturally as they do in Word.**

HakurouPaper is a local-first academic writing workspace designed for **people and AI to write together**.

Underneath are clear, open Markdown, structured assets, and Git version history. What you work with is a familiar visual document-editing experience.

There is no need to learn Markdown or Git first. Write yourself, ask AI to draft or revise, inspect changes, restore versions, and deliver to Word when you are ready.

[Download for Windows](https://github.com/Hakur0uken/HakurouPaper/releases/latest) · [View all releases](https://github.com/Hakur0uken/HakurouPaper/releases)

---

![HakurouPaper workspace: visual manuscript editing](.github/images/workspace.png)

**Version 0.9.1** Start typing or paste into a new document to dismiss the welcome hint. The full example is available under Help → Open Welcome Example. Right-click a tab to save, show the file in its folder, copy its path, create a share package, open it in a new window, or close it. The original tab stays open. Windows pick up changes when you save. The selected revision stays highlighted in version history while you compare it.

## People and AI, in the same writing space

AI excels at structured plain text, and developers have long used Git to review changes, record versions, and roll back safely.

HakurouPaper brings those capabilities to everyday documents:

* **For people:** edit directly, just as in a familiar document editor;
* **For AI:** work with clear, open Markdown underneath;
* **For collaboration:** review, compare, and restore every change.


## Changes you can always trace

Keep writing after creating a version, and additions, edits, and deletions are shown directly in the document.

When reviewing changes, paragraphs remain paragraphs, equations remain equations, and images remain images. When needed, switch to Advanced mode for an exact Markdown diff.

![HakurouPaper revision markers](.github/images/revision-markers.png)

![HakurouPaper rendered revision preview](.github/images/rendered-revision-preview.png)

![HakurouPaper advanced Markdown diff](.github/images/advanced-diff.png)

> **Give documents the same AI collaboration safety net that code already has.**

## From writing to Word delivery

Markdown is the open foundation for writing, AI collaboration, and version management. When it is time to deliver, your manuscript can continue as an editable Word document.

Word delivery supports:

* Editable Word export in HakurouPaper's current document style
* Word reference templates for fonts, headings, and paragraph styles
* Editable native Word equations / MathType equations
* Tables, local images, and PowerPoint EMF vector assets
* Experimental precise Word-template delivery

![HakurouPaper Word document delivery](.github/images/word-delivery.png)

## Local, open, and lightweight

Built with Tauri, HakurouPaper keeps installation size small and hardware requirements modest.

Text and equations stay in standard Markdown, assets live beside the document, and version history is managed with standard Git.

Even if you later move to another Markdown-capable tool, you can continue opening and editing your work.

**Your documents always belong to you.**

## Remote collaboration (experimental)

Version management combines local history and remote collaboration: connect to GitHub or Gitee, create a version and upload it in one flow, or upload existing versions. Use File → Update working directory to pull fast-forward updates. Create repositories, invite members, and run the initial `git clone` outside the app.

Windows can save HTTPS Git credentials in Windows Credential Manager, with separate accounts for each platform and repository. SSH continues to use your system identity. No OAuth app or authorization server is required. Real Gitee Git transport has been tested; complete native desktop interactions and permission failure scenarios still need acceptance testing. See the [remote collaboration guide (Chinese)](guides/remote-collaboration.md).

## Source editing and live collaboration

Version 0.9.0 adds Document / Source switching (`Ctrl+Shift+M`), including prose between adjacent code blocks, using the same document and undo history. Saving remains explicit. Code-block revision markers stay visible during horizontal scrolling, and browser/WebView default context menus are suppressed while the editor menu remains available.

Edits preserve untouched Markdown blocks. External edits can be merged with unsaved content, and the local CLI can read and edit open documents. See the [collaboration guide](guides/live-collaboration.md) for commands and limitations. Remote collaboration also adds experimental Compare and merge for fetched revisions, text, images and formatting conflicts; uploading remains a separate action.

## Built for future AI / Agent workflows

HakurouPaper is not tied to a particular AI and does not require an embedded Agent. You can keep using the AI or Agent tools you already prefer for writing and collaboration.

Over time, your own Agent will use Hakurou Skills and deterministic document tools for edits, template analysis, export, and validation: the Agent handles understanding and decisions, while Hakurou handles deterministic execution. These interfaces and tools are still being developed and validated.

## Download

Windows builds are currently available:

**[Get HakurouPaper from Releases](https://github.com/Hakur0uken/HakurouPaper/releases/latest)**

## Roadmap

* Hakurou Skills / Agent-facing document tools
* More complete precise Word-template and academic delivery
* Remote Git / GitHub collaboration
* Long-document performance improvements
* Cross-platform support
