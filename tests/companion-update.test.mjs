import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";
import {compileFunction} from "node:vm";
const require=createRequire(import.meta.url);
const {components,hashes,fingerprint,render,worker}=require("../scripts/companion-payload.cjs");
const mod={exports:{}};
compileFunction(fs.readFileSync(new URL("../scripts/companion-update.cjs",import.meta.url),"utf8"),
  ["module","require","fingerprint","render"])(mod,require,fingerprint,render);
const {upgradeSkill,put,installed,paired,updateWps,checkAddon,plan}=mod.exports;
const windows=process.platform==="win32";
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"Paper-Companions-"));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:3}));
  const data=components(), previous=components();
  previous.version="0.2.1";
  previous.skill["SKILL.md"]=Buffer.from("previous skill");
  previous.templates["main.js"]=Buffer.from("old add-in");
  data.baseline=[hashes(previous),hashes(data)];
  const dir=path.join(root,"jsaddons"), home=path.join(root,"local");
  fs.mkdirSync(dir);fs.mkdirSync(home);
  const key=Buffer.alloc(32,7).toString("base64"), exe=path.join(root,"Paper.exe");
  fs.writeFileSync(path.join(home,"wps-versions-v2.key"),key);
  const pair=paired(key,exe);
  const opt={dir,home,exe,tar:path.join(process.env.SystemRoot||"","System32","tar.exe")};
  const name="HakurouPaperSlides",type="wpp",from=previous.version;
  const row={name,addonType:type,version:from,online:"false",enable:"true",url:"http://127.0.0.1:60158/"+"a".repeat(48)+"/"+name+".7z"};
  const location=path.join(dir,name+"_"+from);
  put(location,{...render(previous.templates,type),"pair.js":pair});
  return {root,previous,data,skill:path.join(root,"hakurou-paper"),opt,pair,row,location,c:{name,type,from,marker:path.join(home,"marker")}};
}
test("release inputs and packaged worker agree",()=>{
  const result=hashes(components());
  assert.ok(require("../scripts/companion-releases.json").some(r=>Object.keys(result).every(k=>result[k]===r[k])));
  const text=worker();
  assert.ok(text.length<220000);
  assert.doesNotThrow(()=>compileFunction(text));
});
test("no first install, exact stock upgrade, repeated runs are inert",t=>{
  const {previous,data,skill}=fixture(t);
  assert.equal(upgradeSkill(skill,data),"absent");
  assert.equal(fs.existsSync(skill),false);
  put(skill,previous.skill);
  assert.equal(upgradeSkill(skill,data),"updated");
  assert.equal(fingerprint(installed(skill)),fingerprint(data.skill));
  assert.equal(upgradeSkill(skill,data),"current");
});
test("edits, missing files, extra scripts and links are never overwritten",t=>{
  const {root,previous,data,skill}=fixture(t);
  put(skill,previous.skill);
  fs.writeFileSync(path.join(skill,"extra.md"),"custom");
  assert.equal(upgradeSkill(skill,data),"custom");
  fs.unlinkSync(path.join(skill,"extra.md"));
  const file=path.join(skill,"SKILL.md");
  fs.writeFileSync(file,"my instructions");
  assert.equal(upgradeSkill(skill,data),"custom");
  assert.equal(fs.readFileSync(file,"utf8"),"my instructions");
  fs.unlinkSync(file);
  assert.equal(upgradeSkill(skill,data),"custom");
  fs.writeFileSync(file,previous.skill["SKILL.md"]);
  const link=path.join(root,"other-skill");
  fs.symlinkSync(skill,link,windows?"junction":"dir");
  assert.equal(upgradeSkill(link,data),"custom");
  fs.linkSync(file,path.join(root,"other.md"));
  assert.equal(upgradeSkill(skill,data),"custom");
});
test("an interrupted skill replacement restores the previous directory",t=>{
  const {previous,data,skill}=fixture(t);
  put(skill,previous.skill);
  assert.throws(()=>upgradeSkill(skill,data,(src,to)=>{
    if(to===skill) throw Error("busy");
    fs.renameSync(src,to);
  }),/busy/);
  assert.equal(fingerprint(installed(skill)),fingerprint(previous.skill));
});
test("only enabled, paired, unmodified add-ins from the expected offline source qualify",t=>{
  const {data,opt,c,row,location,pair}=fixture(t);
  const decide=rows=>plan(rows,c,data,pair,opt.dir);
  assert.ok(decide([row]));
  assert.equal(decide([]),undefined);
  assert.equal(decide([row,row]),undefined);
  for (const override of [{enable:"false"},{version:"0.99.0"},{addonType:"wps"},{online:"true"},{url:"https://example.com/a.7z"}]) {
    assert.equal(decide([{...row,...override}]),undefined);
  }
  assert.equal(checkAddon(opt.dir,row.name,row.version,data,Buffer.from("wrong pairing")),"custom");
  fs.appendFileSync(path.join(location,"panel.js"),"custom");
  assert.equal(decide([row]),undefined);
});
test("offline update preserves binding, serves just the enabled add-in, and resumes without asking again",{skip:!windows},async t=>{
  const {root,data,opt,c,row,location,pair}=fixture(t);
  let rows=[row],routes,requests=0;
  const io={list:async()=>rows,wait:async()=>{},serve:async r=>{routes=r;return {close(){}}},send:(name,status)=>{
    if(name!=="page")return;
    requests++;
    const page=routes.get(status).bytes.toString();
    const body=JSON.parse(Buffer.from(/body:"([^"]+)"/.exec(page)[1],"base64"));
    assert.equal(body.name,c.name);assert.equal(body.cmd,"enable");assert.equal(body.version,data.version);
    rows=[body];
  }};
  const before=fingerprint(installed(location));
  await updateWps(data,opt,io);
  assert.equal(requests,1);
  assert.equal(routes.size,1);
  await updateWps(data,opt,io);
  assert.equal(requests,1);
  const bytes=routes.get(new URL(rows[0].url).pathname).bytes;
  const archive=path.join(root,"package.7z");
  fs.writeFileSync(archive,bytes);
  execFileSync(opt.tar,["-xf",archive],{cwd:opt.dir,windowsHide:true});
  assert.equal(checkAddon(opt.dir,c.name,data.version,data,pair),"current");
  assert.equal(fingerprint(installed(location)),before);
  await updateWps(data,opt,{list:async()=>assert.fail("current add-in must not contact WPS")});
});
test("unconfirmed registration is not resubmitted on restart",{skip:!windows},async t=>{
  const {opt,data,row}=fixture(t);
  let attempts=0;
  const io={list:async()=>[row],wait:async()=>{},serve:async()=>({close(){}}),send:key=>{if(key==="page")attempts++}};
  await updateWps(data,opt,io);
  await updateWps(data,opt,io);
  assert.equal(attempts,1);
});
test("embedded update script runs with no npm dependencies or live profile",{skip:!windows},t=>{
  const {root}=fixture(t);
  const env={...process.env,USERPROFILE:root,APPDATA:root,LOCALAPPDATA:root,CODEX_HOME:root,CLAUDE_CONFIG_DIR:root,PAPER_UPDATE_EXE:path.join(root,"paper.exe")};
  const output=execFileSync(process.execPath,["--input-type=commonjs","-"],{input:worker(),cwd:root,env,encoding:"utf8"});
  assert.equal(output,"");
});
