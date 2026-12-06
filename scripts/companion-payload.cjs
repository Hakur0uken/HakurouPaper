// Build the signed application's companion data from the same files as setup.cjs.
// No machine-specific information or downloaded runtime code goes into this payload.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const root = path.resolve(__dirname, "..");
const disk = name => fs.readFileSync(path.join(root, name));
const names = { HakurouPaperWriter: "wps", HakurouPaperSlides: "wpp" };

function fingerprint(files) {
  const hash = createHash("sha256");
  for (const name of Object.keys(files).sort()) {
    const bytes = files[name];
    hash.update(JSON.stringify([name, bytes.length])).update(bytes);
  }
  return hash.digest("hex");
}

function components(read = disk) {
  const desktop = "tests/wps-panel/desktop/";
  const setup = read("tests/wps-panel/setup.cjs").toString();
  const version = /const version="(\d+\.\d+\.\d+)"/.exec(setup)?.[1];
  if (!version) throw Error("Missing WPS version");
  const icons = JSON.parse(/const icons=(\[.*?\])\.map/.exec(setup)[1]);
  const files = JSON.parse(/const assets=(\[.*?),\.\.\.icons\]/.exec(setup)[1] + "]");
  const templates = {};
  for (const file of files) {
    const shared = ["panel.js","panel.css","panel.html","compare.js"].includes(file);
    templates[file] = read((shared ? "src/features/office/versions/" : desktop) + file);
  }
  for (const id of icons) templates["images/"+id+".svg"] = read(desktop+"images/"+id+".svg");
  templates["panel.html"] = Buffer.from(templates["panel.html"].toString().replaceAll("__ADDON_VERSION__",version));
  templates["images/hakurou.png"] = read("src-tauri/icons/32x32.png");
  templates["panel.css"] = Buffer.concat([templates["panel.css"], Buffer.from("\n"), read("src/features/version-control/versionControls.css")]);
  const labels = JSON.parse(read("src/features/version-control/versionLabels.json")).zh;
  templates["version-ui.js"] = Buffer.from("window.HakurouVersionUI="+JSON.stringify(labels)+";");
  const skill = {
    "scripts/hakurou-agent.mjs": read("scripts/hakurou-agent.mjs"),
    "scripts/mathtype_official_batch.py": read("src-tauri/tools/mathtype_official_batch.py"),
    "scripts/office.ps1": read("src-tauri/src/office.ps1"),
  };
  for (const file of ["SKILL.md","scripts/office-version.mjs","references/markdown.md",
    "references/office.md","references/word-template.md","references/mathtype.md"]) {
    skill[file]=read("skills/hakurou-skills/"+file);
  }
  // Explicit source allowlist. No bin/obj outputs, private templates or user settings.
  for (const file of ["Hakurou.WordTemplatePoc.csproj","NuGet.Config","Program.cs","Models/Contracts.cs",
    ...["CapabilityReporter","DocxFragmentImporter","FixtureBuilder","PackageComparer",
      "PackageValidationService","RegressionSuite","RoundtripService","SemanticMarkdownParser",
      "TemplateAnalyzer","TemplateAnchors","TemplateRenderer","WindowsWordValidationService"]
      .map(name=>"Services/"+name+".cs")]) {
    skill["template/"+file]=read("skills/hakurou-word-template-export/"+file);
  }
  return {version, names, skill, templates};
}

function render(templates, type) {
  const files = {...templates};
  for (const file of ["index.html","main.js","panel.html"]) {
    files[file] = Buffer.from(files[file].toString().replaceAll("Hakurou Paper",type==="wps"?"Hakurou Word":"Hakurou PPT"));
  }
  return files;
}

function hashes(c) {
  return {version:c.version, skill:fingerprint(c.skill), wps:fingerprint(render(c.templates,"wps")), wpp:fingerprint(render(c.templates,"wpp"))};
}

function worker(read = disk) {
  const data = components(read);
  const baseline = JSON.parse(read("scripts/companion-releases.json"));
  const current = hashes(data);
  if (!baseline.some(r => Object.keys(current).every(k => r[k] === current[k])))
    throw Error("Record the official companion fingerprints before building. Run node scripts/companion-payload.cjs");
  for (const group of [data.skill, data.templates]) {
    for (const file in group) group[file] = group[file].toString("base64");
  }
  return [
    '"use strict";', 'const {createHash}=require("node:crypto");', fingerprint.toString(), render.toString(),
    read("scripts/companion-update.cjs").toString(),
    "start(JSON.parse(require('node:zlib').gunzipSync(Buffer.from('" +
      require("node:zlib").gzipSync(JSON.stringify({...data,baseline})).toString("base64") +
      "','base64')))).catch(()=>report('components','failed'));",
  ].join("\n");
}

module.exports = {components, hashes, render, fingerprint, worker};
if (require.main === module) {
  if (!process.argv[2]) console.log(JSON.stringify(hashes(components())));
  else fs.writeFileSync(process.argv[2], worker(name=>{
    console.log("cargo:rerun-if-changed=../"+name);
    return disk(name);
  }));
}
