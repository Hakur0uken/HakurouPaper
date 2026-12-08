import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function loadTsModules(entries) {
  const modules = {};
  for (const [id, relativePath] of entries) {
    const context = { exports: {}, require: (name) => modules[name], crypto };
    modules[id] = context.exports;
    context.__sourcePath = relativePath;
  }
  return Promise.all(entries.map(async ([id, relativePath]) => {
    const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
    return [id, source];
  })).then((loaded) => {
    for (const [id, source] of loaded) {
      const context = { exports: modules[id], require: (name) => modules[name], crypto };
      vm.runInNewContext(
        ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
        context,
      );
    }
    return modules;
  });
}

const modules = await loadTsModules([
  ["./sequenceChanges", "../src/collaboration/sequenceChanges.ts"],
  ["./merge", "../src/collaboration/merge.ts"],
  ["./schema", "../src/core/schema.ts"],
]);

const {
  HAKUROU_SCHEMA_VERSION,
  collectDocumentImageAssets,
  parseDocumentSidecar,
  serializeDocumentSidecar,
} = modules["./schema"];
const { metadataEquivalent, mergeMetadata } = modules["./merge"];

function loadSnapshot(markdown, sidecarText, diskBase = null) {
  const parsed = parseDocumentSidecar(sidecarText);
  const baseDoc = diskBase ? parseDocumentSidecar(diskBase.metadata).sidecar.document : null;
  const document = parsed.source === "v1" || !baseDoc ? parsed.sidecar.document : baseDoc;
  const assets = collectDocumentImageAssets(markdown, parsed.sidecar.assets);
  const metadata = serializeDocumentSidecar({
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    document,
    assets,
    format: parsed.sidecar.format,
  });
  return { content: markdown, document, assets, format: parsed.sidecar.format, metadata, source: parsed.source };
}

const plain = (value) => JSON.parse(JSON.stringify(value));

function unchangedOnDisk(diskBase, loaded) {
  return loaded.content === diskBase.content && metadataEquivalent(loaded.metadata, diskBase.metadata);
}

test("unregistered external images receive a stable assetId across repeated disk reads and two consecutive saves", () => {
  const existingEmfAsset = {
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    assetId: "emf-asset-fixed-01",
    kind: "image",
    source: { format: "emf", path: "./assets/paper-01/fig1.emf" },
    preview: { format: "png", path: "./assets/paper-01/fig1.png", mimeType: "image/png" },
    display: { width: 420 },
  };
  const existingPngAsset = {
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    assetId: "png-asset-fixed-02",
    kind: "image",
    source: { format: "png", path: "./assets/paper-01/fig2.png", mimeType: "image/png" },
    preview: { format: "png", path: "./assets/paper-01/fig2.png", mimeType: "image/png" },
  };

  let diskSidecar = serializeDocumentSidecar({
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    document: { schemaVersion: HAKUROU_SCHEMA_VERSION, documentId: "doc-fixed-01", kind: "markdown" },
    assets: [existingEmfAsset, existingPngAsset],
    format: { version: 1, defaults: {}, text: [], tables: [] },
  });
  // External AI inserted fig6 and fig7 into Markdown without updating hakurou.json.
  let diskMarkdown = [
    "# 论文草稿",
    "",
    "![图1](./assets/paper-01/fig1.png)",
    "![图2](./assets/paper-01/fig2.png)",
    "![图6](./assets/paper-01/图6.png)",
    "![图7](./assets/paper-01/fig7.png \"结果图\")",
    "",
    "正文段落。",
  ].join("\n");

  const opened = loadSnapshot(diskMarkdown, diskSidecar);
  assert.equal(opened.assets.length, 4);
  assert.deepEqual(plain(opened.assets[0]), existingEmfAsset);
  assert.deepEqual(plain(opened.assets[1]), existingPngAsset);
  assert.equal(opened.assets[2].source.path, "./assets/paper-01/图6.png");
  assert.equal(opened.assets[3].source.path, "./assets/paper-01/fig7.png");
  assert.notEqual(opened.assets[2].assetId, opened.assets[3].assetId);

  // User edits text in memory; disk has not changed.
  let diskBase = { content: opened.content, metadata: opened.metadata };
  let localContent = diskMarkdown.replace("正文段落。", "正文段落（第一次修改）。");
  let localAssets = opened.assets;

  // Save #1 preflight check reads disk again while hakurou.json still lacks fig6/fig7.
  const preflight1 = loadSnapshot(diskMarkdown, diskSidecar, diskBase);
  assert.equal(unchangedOnDisk(diskBase, preflight1), true);
  assert.equal(preflight1.assets[2].assetId, opened.assets[2].assetId);
  assert.equal(preflight1.assets[3].assetId, opened.assets[3].assetId);

  // Save #1 writes updated Markdown and hakurou.json with the discovered assets persisted.
  localAssets = collectDocumentImageAssets(localContent, localAssets);
  diskMarkdown = localContent;
  diskSidecar = serializeDocumentSidecar({
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    document: opened.document,
    assets: localAssets,
    format: opened.format,
  });
  diskBase = { content: diskMarkdown, metadata: diskSidecar };

  // User edits text again; Save #2 preflight check reads persisted hakurou.json.
  localContent = diskMarkdown.replace("第一次修改", "第二次修改");
  const preflight2 = loadSnapshot(diskMarkdown, diskSidecar, diskBase);
  assert.equal(unchangedOnDisk(diskBase, preflight2), true);
  assert.deepEqual(plain(preflight2.assets[0]), existingEmfAsset);
  assert.deepEqual(plain(preflight2.assets[1]), existingPngAsset);
  assert.equal(preflight2.assets[2].assetId, opened.assets[2].assetId);
  assert.equal(preflight2.assets[3].assetId, opened.assets[3].assetId);
});

test("real external edits to Markdown or image metadata during editing still trigger conflict protection", () => {
  const initialSidecar = serializeDocumentSidecar({
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    document: { schemaVersion: HAKUROU_SCHEMA_VERSION, documentId: "doc-fixed-02", kind: "markdown" },
    assets: [{
      schemaVersion: HAKUROU_SCHEMA_VERSION,
      assetId: "fig1-id",
      kind: "image",
      source: { format: "png", path: "./assets/paper-02/fig1.png" },
      preview: { format: "png", path: "./assets/paper-02/fig1.png" },
      display: { width: 300 },
    }],
    format: { version: 1, defaults: {}, text: [], tables: [] },
  });
  const initialMarkdown = "# 标题\n\n![图1](./assets/paper-02/fig1.png)\n![图6](./assets/paper-02/fig6.png)\n\n正文。\n";
  const opened = loadSnapshot(initialMarkdown, initialSidecar);
  const diskBase = { content: opened.content, metadata: opened.metadata };

  // 1. External edit modifies Markdown text.
  const externalTextDisk = loadSnapshot(initialMarkdown.replace("正文。", "外部改过的正文。"), initialSidecar, diskBase);
  assert.equal(unchangedOnDisk(diskBase, externalTextDisk), false);

  // 2. External edit changes an image's display width in hakurou.json.
  const updatedImageSidecar = serializeDocumentSidecar({
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    document: opened.document,
    assets: [{
      ...opened.assets[0],
      display: { width: 480 },
    }],
    format: opened.format,
  });
  const externalImageDisk = loadSnapshot(initialMarkdown, updatedImageSidecar, diskBase);
  assert.equal(unchangedOnDisk(diskBase, externalImageDisk), false);

  // 3. External edit registers fig6 with its own explicit assetId and display width.
  const externallyRegisteredSidecar = serializeDocumentSidecar({
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    document: opened.document,
    assets: [
      opened.assets[0],
      {
        schemaVersion: HAKUROU_SCHEMA_VERSION,
        assetId: "external-explicit-fig6",
        kind: "image",
        source: { format: "png", path: "./assets/paper-02/fig6.png" },
        preview: { format: "png", path: "./assets/paper-02/fig6.png" },
        display: { width: 360 },
      },
    ],
    format: opened.format,
  });
  const externalRegisteredDisk = loadSnapshot(initialMarkdown, externallyRegisteredSidecar, diskBase);
  assert.equal(unchangedOnDisk(diskBase, externalRegisteredDisk), false);

  // 4. External edit deletes hakurou.json while an image had custom display settings.
  const deletedSidecarDisk = loadSnapshot(initialMarkdown, null, diskBase);
  assert.equal(unchangedOnDisk(diskBase, deletedSidecarDisk), false);
});

test("legacy sidecars and external 3-way merges with unregistered images remain deterministic", () => {
  const legacySidecar = JSON.stringify({
    images: [{
      originalFormat: "emf",
      originalPath: "./assets/legacy-01/chart.emf",
      previewPath: "./assets/legacy-01/chart.png",
    }],
    defaults: { tableStyle: "three-line" },
  });
  const markdown = "![图1](./assets/legacy-01/chart.png)\n![图2](./assets/legacy-01/extra.png)\n";

  const first = loadSnapshot(markdown, legacySidecar);
  const diskBase = { content: first.content, metadata: first.metadata };
  const second = loadSnapshot(markdown, legacySidecar, diskBase);
  assert.equal(unchangedOnDisk(diskBase, second), true);
  assert.equal(second.assets[0].source.format, "emf");
  assert.equal(second.assets[0].preview.path, "./assets/legacy-01/chart.png");
  assert.equal(second.assets[0].assetId, first.assets[0].assetId);
  assert.equal(second.assets[1].assetId, first.assets[1].assetId);

  // External edit adds another unregistered image while user edited text only.
  const externalMarkdown = `${markdown}![图3](./assets/legacy-01/added-by-ai.png)\n`;
  const externalFirst = loadSnapshot(externalMarkdown, legacySidecar, diskBase);
  const externalSecond = loadSnapshot(externalMarkdown, legacySidecar, diskBase);
  assert.equal(metadataEquivalent(externalFirst.metadata, externalSecond.metadata), true);

  const merged = mergeMetadata(JSON.parse(diskBase.metadata), JSON.parse(first.metadata), JSON.parse(externalFirst.metadata));
  assert.equal(merged.conflicts.length, 0);
  assert.equal(merged.value.assets.length, 3);
});

test("collision avoidance preserves existing assetId when an unregistered path hashes to a taken ID", () => {
  const markdown = "![图6](./assets/paper-03/fig6.png)\n";
  const initial = collectDocumentImageAssets(markdown, []);
  const generatedId = initial[0].assetId;

  const collidingExisting = [{
    schemaVersion: HAKUROU_SCHEMA_VERSION,
    assetId: generatedId,
    kind: "image",
    source: { format: "png", path: "./assets/paper-03/other.png" },
    preview: { format: "png", path: "./assets/paper-03/other.png" },
  }];
  const run1 = collectDocumentImageAssets(markdown, collidingExisting);
  const run2 = collectDocumentImageAssets(markdown, collidingExisting);

  assert.equal(run1.length, 2);
  assert.equal(run1[0].assetId, generatedId);
  assert.notEqual(run1[1].assetId, generatedId);
  assert.equal(run1[1].assetId, run2[1].assetId);
});
