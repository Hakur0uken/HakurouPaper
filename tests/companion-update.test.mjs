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
const {manageSkills,changeSkill,inspectClient,put,installed,paired,updateWps,checkAddon,plan}=mod.exports;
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
  const codex=path.join(root,".codex"), env={USERPROFILE:root};
  fs.mkdirSync(path.join(codex,"skills"),{recursive:true});
  return {root,previous,data,env,codex,skill:path.join(codex,"skills","hakurou-skills"),opt,pair,row,location,c:{name,type,from,marker:path.join(home,"marker")}};
}
test("release inputs and packaged worker agree",()=>{
  const result=hashes(components());
  assert.ok(require("../scripts/companion-releases.json").some(r=>Object.keys(result).every(k=>result[k]===r[k])));
  const text=worker();
  assert.ok(text.length<220000);
  assert.doesNotThrow(()=>compileFunction(text));
});
test("no first install, exact stock upgrade, repeated runs are inert",t=>{
  const {previous,data,skill,env}=fixture(t);
  const run=()=>{const log=[];manageSkills(data,env,null,(id,s)=>log.push([id,s]));return log;};
  assert.deepEqual(run(),[]);
  assert.equal(fs.existsSync(skill),false);
  const old=path.join(path.dirname(skill),"hakurou-paper");
  put(old,previous.skill);
  assert.deepEqual(run(),[["codex","updated"]]);
  assert.equal(fs.existsSync(old),false);
  assert.equal(fingerprint(installed(skill)),fingerprint(data.skill));
  assert.deepEqual(run(),[["codex","current"]]);
});
test("edits, missing files, extra scripts and links are never overwritten",t=>{
  const {root,previous,data,skill,env}=fixture(t);
  function upgradeSkill(){
    let state;manageSkills(data,env,null,(id,s)=>{state=s});return state;
  }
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
  const link=path.join(path.dirname(skill),"hakurou-paper");
  fs.symlinkSync(skill,link,windows?"junction":"dir");
  assert.equal(upgradeSkill(link,data),"custom");
  fs.unlinkSync(link);
  fs.linkSync(file,path.join(root,"other.md"));
  assert.equal(upgradeSkill(skill,data),"custom");
});
test("an interrupted skill replacement restores the previous directory",t=>{
  const {previous,data,skill,codex}=fixture(t);
  put(skill,previous.skill);
  assert.throws(()=>changeSkill(codex,data,inspectClient(codex,data),"update",(src,to)=>{
    if(to===skill) throw Error("busy");
    fs.renameSync(src,to);
  }),/busy/);
  assert.equal(fingerprint(installed(skill)),fingerprint(previous.skill));
});
test("one choice per detected client, stale selections rejected, no automatic re-install",t=>{
  const {root,data,env,skill}=fixture(t);
  fs.mkdirSync(path.join(root,".claude"));
  const list=()=>manageSkills(data,env,{});
  const [first,second]=list();
  assert.deepEqual([first.id,second.id],["codex","claude"]);
  assert.equal(first.status,"absent");
  const enable={codex:{action:"enable",revision:first.revision}};
  const rows=manageSkills(data,env,enable);
  assert.equal(rows[0].status,"current");
  assert.equal(rows[1].status,"absent");
  assert.equal(fs.existsSync(path.join(root,".claude","skills")),false);
  assert.equal(manageSkills(data,env,enable)[0].failed,true);
  assert.equal(fingerprint(installed(skill)),fingerprint(data.skill));
  assert.throws(()=>manageSkills(data,env,{"../other":{action:"enable"}}));
  assert.equal(manageSkills(data,env,{codex:{action:"disable",revision:rows[0].revision}})[0].status,"absent");
  manageSkills(data,env,null,assert.fail);
  assert.equal(fs.existsSync(skill),false);
});
test("a custom legacy suite needs explicit migration and is backed up intact",t=>{
  const {data,env,skill}=fixture(t);
  const names=["hakurou-paper","hakurou-word-template-export","hakurou-mathtype-batch"];
  for(const name of names) put(path.join(path.dirname(skill),name),{"SKILL.md":Buffer.from(name)});
  manageSkills(data,env,null,(_,s)=>assert.equal(s,"custom"));
  const [old]=manageSkills(data,env,{});
  assert.equal(old.status,"custom");
  const act=action=>manageSkills(data,env,{codex:{action,revision:old.revision}})[0];
  assert.equal(act("disable").failed,true);
  assert.equal(act("enable").failed,true);
  const row=act("migrate");
  assert.equal(row.status,"current");
  assert.deepEqual(fs.readdirSync(path.dirname(skill)),["hakurou-skills"]);
  for(const name of names) assert.equal(fs.readFileSync(path.join(row.backup,name,"SKILL.md"),"utf8"),name);
});
test("embedded settings route installs all workflows offline without starting WPS",{skip:!windows},t=>{
  const {root,skill}=fixture(t);
  const env={USERPROFILE:root,SystemRoot:process.env.SystemRoot};
  const run=changes=>JSON.parse(execFileSync(process.execPath,["--input-type=commonjs","-"],{
    input:worker(),cwd:root,env:{...env,PAPER_SKILLS_REQUEST:JSON.stringify(changes)},encoding:"utf8"}));
  const [initial]=run({});
  assert.equal(run({codex:{action:"enable",revision:initial.revision}})[0].status,"current");
  const files=installed(skill);
  assert.equal(Object.keys(files).filter(f=>f.endsWith("SKILL.md")).length,1);
  for(const file of ["scripts/hakurou-agent.mjs","scripts/office.ps1","scripts/office-version.mjs",
    "scripts/mathtype_official_batch.py","template/Services/TemplateRenderer.cs"]) assert.ok(files[file],file);
  assert.match(execFileSync(process.execPath,["scripts/hakurou-agent.mjs","--help"],{cwd:skill,encoding:"utf8"}),/revision/);
  assert.match(execFileSync(process.execPath,["scripts/office-version.mjs","--version"],{cwd:skill,encoding:"utf8"}),/^hakurou-skills /);
});
test("detect DeepSeek Harness and generic layouts without reading or changing unrelated skills",t=>{
  const {root,data,env}=fixture(t);
  env.LOCALAPPDATA=root;
  const layout=(parent,name="demo")=>{
    const folder=path.join(root,parent,"skills",name);
    fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,"SKILL.md"),"unrelated");
    return folder;
  };
  const template=layout(".dsh","hakurou-word-template-export");
  fs.mkdirSync(path.join(template,"bin"));
  layout(".unknown");
  layout(".config/小工具");
  layout("work/project");
  layout(".codex");
  fs.mkdirSync(path.join(root,".cache","skills"),{recursive:true});
  const rows=manageSkills(data,env,{});
  assert.deepEqual(rows.map(r=>r.label||r.id).sort(),[".unknown","DeepSeek Harness","codex","小工具"].sort());
  const dsh=rows.find(r=>r.label==="DeepSeek Harness");
  assert.equal(dsh.status,"absent");
  assert.match(dsh.id,/^folder-[0-9a-f]{64}$/);
  assert.equal(fs.existsSync(path.join(root,"com.hakurou.paper")),false);
  const change=(action,row)=>manageSkills(data,env,{[row.id]:{action,revision:row.revision}}).find(r=>r.id===row.id);
  const enabled=change("enable",dsh);
  assert.equal(enabled.status,"current");
  assert.equal(change("disable",enabled).status,"absent");
  assert.equal(fs.readFileSync(path.join(template,"SKILL.md"),"utf8"),"unrelated");
  assert.ok(fs.existsSync(path.join(template,"bin")));
});
test("a picked external folder is remembered after apply, updated offline and forgotten after disable",t=>{
  const {root,data,env,previous}=fixture(t);
  env.LOCALAPPDATA=root;
  const parent=path.join(root,"custom","user one");
  const dir=path.join(parent,"skills"), target=path.join(dir,"hakurou-skills");
  fs.mkdirSync(dir,{recursive:true});
  const selected={...env,PAPER_PICKED_ROOTS:JSON.stringify([parent,parent])};
  const extra=(e,delta={})=>manageSkills(data,e,delta).filter(r=>r.directory);
  const [picked]=extra(selected);
  assert.equal(extra(selected).length,1);
  assert.equal(extra(env).length,0);
  assert.throws(()=>extra(env,{[picked.id]:{action:"enable",revision:picked.revision}}));
  const first=extra(selected,{[picked.id]:{action:"enable",revision:picked.revision}});
  assert.equal(first[0].status,"current");
  assert.deepEqual(extra(env),first);
  fs.writeFileSync(path.join(target,"SKILL.md"),previous.skill["SKILL.md"]);
  const events=[];
  manageSkills(data,env,null,(id,status)=>events.push([id,status]));
  assert.deepEqual(events,[[picked.id,"updated"]]);
  assert.equal(fingerprint(installed(target)),fingerprint(data.skill));
  const [row]=extra(env);
  extra(env,{[row.id]:{action:"disable",revision:row.revision}});
  assert.equal(extra(env).length,0);
  manageSkills(data,env,null,assert.fail);
  assert.equal(fs.existsSync(target),false);
});
test("unknown tools are not enrolled by detection, links are not followed, and overrides deduplicate",t=>{
  const {root,data,env,previous}=fixture(t);
  const base=path.join(root,".other");
  const dir=path.join(base,"skills"), target=path.join(dir,"hakurou-skills");
  fs.mkdirSync(dir,{recursive:true});put(target,previous.skill);
  env.LOCALAPPDATA=root;
  env.DSH_HOME=base;
  fs.symlinkSync(dir,path.join(root,".codex","skills","linked"),windows?"junction":"dir");
  fs.symlinkSync(base,path.join(root,".linked"),windows?"junction":"dir");
  const rows=manageSkills(data,env,{});
  assert.equal(rows.filter(r=>r.directory).length,1);
  assert.equal(rows.find(r=>r.directory).status,"unmanaged");
  manageSkills(data,env,null,assert.fail);
  assert.equal(fingerprint(installed(target)),fingerprint(previous.skill));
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
