// Executed from the signed desktop binary via stdin. Only Node built-ins.
// fingerprint() and render() are supplied by companion-payload.cjs at build time.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const {randomBytes} = require("node:crypto");
const {execFileSync} = require("node:child_process");
const {setTimeout:wait} = require("node:timers/promises");
const origin = "http://127.0.0.1:60158";
const relay = "http://127.0.0.1:58890";
const report = (component,status) => console.log(JSON.stringify({component,status}));
const nonce = () => randomBytes(24).toString("hex");

function decode(group) {
  return Object.fromEntries(Object.entries(group).map(([k,v])=>[k,Buffer.from(v,"base64")]));
}

// Do not follow a junction, symlink or hardlink into an unrelated installation.
function realDirectory(dir) {
  if (!path.isAbsolute(dir) || (process.platform==="win32" && !/^[a-z]:\\/i.test(dir))) return false;
  for (let p=dir; path.dirname(p)!==p; p=path.dirname(p)) {
    const s=fs.lstatSync(p);
    if (!s.isDirectory() || s.isSymbolicLink()) return false;
  }
  return true;
}
function regular(file) {
  const s=fs.lstatSync(file);
  if (!s.isFile() || s.isSymbolicLink() || s.nlink!==1 || s.size>1024*1024) throw Error("Unexpected file");
  return fs.readFileSync(file);
}
function installed(dir) {
  if (!realDirectory(dir)) throw Error("Unexpected path");
  const files=Object.create(null);
  function walk(prefix) {
    const items=fs.readdirSync(path.join(dir,prefix),{withFileTypes:true});
    if (!items.length || items.length>32) throw Error("Unexpected directory");
    for (const e of items) {
      const name=prefix+e.name;
      if (e.isSymbolicLink()) throw Error("Link");
      if (e.isDirectory()) {
        if (!["scripts","images","references","agents","template","template/Models","template/Services"].includes(name)) throw Error("Custom directory");
        walk(name+"/");
      } else files[name]=regular(path.join(dir,name));
    }
  }
  walk("");
  return files;
}
function put(dir,files) {
  fs.mkdirSync(dir);
  for (const [name,bytes] of Object.entries(files)) {
    const target=path.join(dir,name);
    if (path.dirname(target)!==dir) fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,bytes,{flag:"wx"});
  }
}
function removeKnown(dir,hash) {
  if (fingerprint(installed(dir))!==hash) throw Error("Changed during update");
  fs.rmSync(dir,{recursive:true,maxRetries:2});
}
function paired(key,exe) {
  return Buffer.from("const PAPER_DEVICE_KEY="+JSON.stringify(key)+";\nconst PAPER_LAUNCH_PATH="+JSON.stringify(exe)+";");
}
function checkAddon(dir,name,version,data,pair) {
  const type=data.names[name];
  const releases=data.baseline.filter(r=>r.version===version);
  if (!type || !releases.length) return "custom";
  try {
    const files=installed(path.join(dir,name+"_"+version));
    if (!files["pair.js"]?.equals(pair)) return "custom";
    delete files["pair.js"];
    const hash=fingerprint(files);
    if (!releases.some(r=>r[type]===hash)) return "custom";
    return version===data.version ? "current" : "eligible";
  } catch { return "custom"; }
}
function official(rows,name,type) {
  const matches=rows.filter(a=>a.name===name);
  if (matches.length!==1) return;
  const a=matches[0];
  if (a.addonType!==type || a.enable==="false" || a.enable===false || a.online!=="false" ||
      !/^http:\/\/127\.0\.0\.1:60158\/[a-f0-9]{48}\/HakurouPaper(Writer|Slides)\.7z$/.test(a.url) ||
      !a.url.endsWith("/"+name+".7z")) return;
  return a;
}
async function registrations() {
  const res=await fetch(relay+"/publishlist",{method:"POST",redirect:"error",signal:AbortSignal.timeout(4000)});
  if (!res.ok) throw Error("WPS unavailable");
  const rows=await res.json();
  if (rows===null) return [];
  if (!Array.isArray(rows)) throw Error("WPS reply");
  return rows;
}
function archive(home,name,data,pair,tar) {
  const stage=fs.mkdtempSync(path.join(home,"sync-"));
  const folder=name+"_"+data.version;
  try {
    put(path.join(stage,folder),{...render(data.templates,data.names[name]),"pair.js":pair});
    execFileSync(tar,["--format","7zip","-cf","addon.7z","--",folder],
      {cwd:stage,timeout:20000,windowsHide:true,stdio:"ignore"});
    const bytes=regular(path.join(stage,"addon.7z"));
    if (bytes.subarray(0,6).toString("hex")!=="377abcaf271c") throw Error("Invalid offline package");
    return bytes;
  } finally { fs.rmSync(stage,{recursive:true,maxRetries:3}); }
}

// The same single-user offline deployment protocol as the WPS SDK publishing
// page. The browser supplies the real loopback origin. WPS owns every prompt.
function pageFor(item) {
  const body=Buffer.from(JSON.stringify({...item,cmd:"enable",online:"false"})).toString("base64");
  return Buffer.from('<!doctype html><meta charset="utf-8"><script>fetch("'+relay+
    '/deployaddons/runParams",{method:"POST",redirect:"error",body:"'+body+'"}).catch(()=>{});</script>');
}
function serve(routes) {
  const server=http.createServer((req,res)=>{
    const route=routes.get(req.url);
    if (!route || req.headers.host!=="127.0.0.1:60158" || !["HEAD","GET"].includes(req.method)) {
      res.writeHead(404).end();return;
    }
    if (route.once && req.method==="GET") routes.delete(req.url);
    res.writeHead(200,{"Content-Type":route.once?"text/html; charset=utf-8":"application/x-7z-compressed",
      "Cache-Control":"no-store","Content-Length":route.bytes.length,"Referrer-Policy":"strict-origin",
      "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; connect-src "+relay+"; frame-ancestors 'none'"});
    res.end(req.method==="HEAD"?undefined:route.bytes);
  });
  return new Promise((resolve,reject)=>{
    server.once("error",reject);server.listen(60158,"127.0.0.1",()=>resolve(server));
  });
}

function candidates(dir,home,data,pair,send) {
  const result=[];
  for (const [name,type] of Object.entries(data.names)) {
    const current=path.join(dir,name+"_"+data.version);
    const marker=path.join(home,"update-"+name+"-"+data.version+".json");
    if (fs.existsSync(current)) {
      send(type,checkAddon(dir,name,data.version,data,pair));
      continue;
    }
    for (const r of data.baseline) {
      if (r.version===data.version || !fs.existsSync(path.join(dir,name+"_"+r.version))) continue;
      const status=checkAddon(dir,name,r.version,data,pair);
      if (status!=="eligible") {send(type,status);continue;}
      result.push({name,type,from:r.version,marker});
    }
    if (!result.some(c=>c.name===name) && fs.existsSync(marker)) {
      result.push({name,type,marker});
    }
  }
  return result;
}
function resumeId(marker,pair) {
  try {
    const p=JSON.parse(regular(marker));
    if (/^[a-f0-9]{48}$/.test(p.id) && p.binding===fingerprint({pair})) return p.id;
  } catch {}
}
function plan(rows,c,data,pair,dir) {
  const a=official(rows,c.name,c.type);
  if (!a || fs.existsSync(path.join(dir,c.name+"_"+data.version))) return;
  const prior=resumeId(c.marker,pair);
  if (a.version===data.version && prior && a.url===origin+"/"+prior+"/"+c.name+".7z") return {id:prior,resume:true};
  if (!c.from || a.version!==c.from || checkAddon(dir,c.name,c.from,data,pair)!=="eligible") return;
  if (fs.existsSync(c.marker)) return; // An interrupted or declined registration needs manual review.
  return {id:nonce(),resume:false};
}

async function updateWps(data,{dir,home,exe,tar},io={}) {
  if (!fs.existsSync(dir) || !realDirectory(dir) || !realDirectory(home)) return;
  const key=regular(path.join(home,"wps-versions-v2.key")).toString();
  if (!/^[a-zA-Z0-9+/]{43}=$/.test(key)) throw Error("Missing pairing");
  const pair=paired(key,exe);
  const list=io.list||registrations, send=io.send||report, sleep=io.wait||wait;
  const possible=candidates(dir,home,data,pair,send);
  if (!possible.length) return;
  try {await list();} catch {send("relay","wake");await sleep(3000);await list();}
  const routes=new Map(), queued=new Map();
  let server;
  try {
    for (const c of possible) {
      if (queued.has(c.name)) continue;
      const rows=await list();
      const p=plan(rows,c,data,pair,dir);
      if (!p) {
        if (fs.existsSync(c.marker) && official(rows,c.name,c.type)?.version===c.from) send(c.type,"review");
        continue;
      }
      const uri="/"+p.id+"/"+c.name+".7z";
      const bytes=archive(home,c.name,data,pair,tar);
      if (!server) server=await (io.serve||serve)(routes);
      routes.set(uri,{bytes});
      const item={name:c.name,addonType:c.type,url:origin+uri,version:data.version};
      if (!p.resume) {
        if (!plan(await list(),c,data,pair,dir)) {routes.delete(uri);continue;}
        fs.writeFileSync(c.marker,JSON.stringify({id:p.id,binding:fingerprint({pair})}),{flag:"wx"});
        const page="/"+nonce()+"/publish.html";
        routes.set(page,{bytes:pageFor(item),once:true});
        send("page",page);
        let confirmed=false;
        for (let i=0;i<90;i++) {
          await sleep(1000);
          let active;
          try {active=official(await list(),c.name,c.type);} catch {continue;}
          if (active?.version===data.version && active.url===item.url) { confirmed=true;break; }
        }
        routes.delete(page);
        if (!confirmed) {send(c.type,"review");routes.delete(uri);continue;}
      }
      queued.set(c.name,c);
      send(c.type,"pending");
    }
    for (let i=0;i<480 && queued.size;i++) {
      for (const [name,c] of queued) {
        if (checkAddon(dir,name,data.version,data,pair)==="current") {
          queued.delete(name);
          send(c.type,"updated");
        }
      }
      if (queued.size) await sleep(1000);
    }
    for (const c of queued.values()) send(c.type,"deferred");
  } finally {server?.close();server?.closeAllConnections?.();}
}

const skillName="hakurou-skills";
const knownSkills=[skillName,"hakurou-paper","hakurou-word-template-export","hakurou-mathtype-batch"];
function clientRoots(env) {
  const profile=env.USERPROFILE;
  return new Map([["codex",env.CODEX_HOME||path.join(profile,".codex")],
    ["claude",env.CLAUDE_CONFIG_DIR||path.join(profile,".claude")],
    ["gemini",path.join(profile,".gemini")],["opencode",path.join(profile,".config","opencode")],
    ["agents",path.join(profile,".agents")]]);
}
function present(dir) {
  // A dangling link counts as occupied, never as an empty install location.
  return !!fs.lstatSync(dir,{throwIfNoEntry:false});
}
// Look at conventional user-level locations only. We check the layout, never
// parse or execute third-party SKILL.md files and never search project trees.
function folderId(root) {
  return "folder-"+fingerprint({root:Buffer.from(path.resolve(root).toLowerCase())});
}
function skillLayout(root) {
  const dir=path.join(root,"skills");
  if(!present(dir) || !realDirectory(dir)) return false;
  for(const item of fs.readdirSync(dir,{withFileTypes:true})) {
    if(!item.isDirectory() || item.isSymbolicLink()) continue;
    const file=path.join(dir,item.name,"SKILL.md");
    if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile()) return true;
  }
  return false;
}
function discoverRoots(env,roots) {
  const profile=env.USERPROFILE;
  function scan(parent,hidden) {
    try {
      if(!realDirectory(parent)) return;
      for(const entry of fs.readdirSync(parent,{withFileTypes:true})) {
        if(!entry.isDirectory() || entry.isSymbolicLink() || (hidden && !entry.name.startsWith("."))) continue;
        const root=path.join(parent,entry.name);
        try { if(skillLayout(root)) roots.set(folderId(root),root); } catch { /* Inaccessible tool. */ }
      }
    } catch { /* Optional configuration location. */ }
  }
  scan(profile,true);
  scan(path.join(profile,".config"),false);
  for(const root of [env.DSH_HOME||path.join(profile,".dsh"),env.DSH_AGENTS_HOME]) {
    if(root && path.isAbsolute(root)) roots.set(folderId(root),root);
  }
}
// One record per explicitly enabled folder. Background updates never discover
// or enroll new locations. A missing skills directory is never recreated.
function registeredRoots(env,roots) {
  const ids=new Set();
  if(!env.LOCALAPPDATA) return ids;
  const dir=path.join(env.LOCALAPPDATA,"com.hakurou.paper","skill-folders-v1");
  let entries;
  try {
    if(!present(dir) || !realDirectory(dir)) return ids;
    entries=fs.readdirSync(dir);
  } catch { return ids; }
  for(const name of entries) {
    if(!/^folder-[0-9a-f]{64}\.json$/.test(name)) continue;
    try {
      const root=JSON.parse(regular(path.join(dir,name)));
      if(typeof root!=="string" || !path.isAbsolute(root) || folderId(root)+".json"!==name) continue;
      const id=folderId(root);
      ids.add(id);
      if(present(path.join(root,"skills")) && realDirectory(path.join(root,"skills"))) roots.set(id,root);
    } catch { /* An inaccessible or edited record is not a write target. */ }
  }
  return ids;
}
function registration(env,root,enabled) {
  if(!env.LOCALAPPDATA || !realDirectory(env.LOCALAPPDATA)) throw Error("Unavailable local data");
  let dir=env.LOCALAPPDATA;
  for(const name of ["com.hakurou.paper","skill-folders-v1"]) {
    dir=path.join(dir,name);
    if(!present(dir)) {
      if(!enabled) return;
      fs.mkdirSync(dir);
    }
    if(!realDirectory(dir)) throw Error("Unsafe settings folder");
  }
  const file=path.join(dir,folderId(root)+".json");
  if(present(file)) {
    const saved=JSON.parse(regular(file));
    if(typeof saved!=="string" || folderId(saved)!==folderId(root)) throw Error("Unexpected registration");
    if(!enabled) fs.unlinkSync(file);
  } else if(enabled) fs.writeFileSync(file,JSON.stringify(root),{flag:"wx"});
}
function folderLabel(env,root) {
  if(path.basename(root).toLowerCase()===".dsh" || root===env.DSH_HOME) return "DeepSeek Harness";
  if(root===env.DSH_AGENTS_HOME) return "DeepSeek Harness · .agents";
  return path.basename(root);
}
function inspectClient(root,data,extra=false) {
  const dir=path.join(root,"skills"), files={};
  if (!realDirectory(root) || (present(dir) && !realDirectory(dir))) throw Error("Unsafe root");
  // Independently installed template/MathType helpers can have their own build
  // output. Never read, move or remove those helpers in a generic folder.
  for(const name of extra?knownSkills.slice(0,2):knownSkills) {
    const folder=path.join(dir,name);
    if(present(folder)) files[name]=fingerprint(installed(folder));
  }
  const names=Object.keys(files), name=names[0], hash=files[name];
  let status="absent";
  if(names.length) {
    if(names.length!==1 || !knownSkills.slice(0,2).includes(name) ||
      !data.baseline.some(row=>row.skill===hash)) status="custom";
    else status=name===skillName && hash===fingerprint(data.skill)?"current":"eligible";
  }
  const revision=fingerprint({state:Buffer.from(JSON.stringify([root,files]))});
  return {dir,files,status,revision,extra};
}
function changeSkill(root,data,before,action,move=fs.renameSync) {
  const {dir,files,status,revision}=before;
  const valid={absent:["enable"],eligible:["update","disable"],current:["disable"],custom:["migrate"]};
  if(!valid[status]?.includes(action)) throw Error("Unexpected action");
  if(!present(dir)) fs.mkdirSync(dir);
  const target=path.join(dir,skillName), hash=fingerprint(data.skill);
  const temp=path.join(root,".paper-stage-"+nonce());
  const keep=action==="migrate";
  const backups=path.join(root,".hakurou-backups");
  const backup=keep?path.join(backups,new Date().toISOString().replace(/[:.]/g,"-")+"-"+nonce().slice(0,8)):temp+".previous";
  const moved=[];
  try {
    if(action!=="disable") {
      put(temp,data.skill);
      if(fingerprint(installed(temp))!==hash) throw Error("Staging failed");
    }
    if(inspectClient(root,data,before.extra).revision!==revision) throw Error("Changed during setup");
    if(Object.keys(files).length) {
      if(keep) {
        if(!present(backups)) fs.mkdirSync(backups);
        if(!realDirectory(backups)) throw Error("Unsafe backup directory");
      }
      fs.mkdirSync(backup);
      for(const [name,old] of Object.entries(files)) {
        const from=path.join(dir,name), to=path.join(backup,name);
        move(from,to);
        moved.push({from,to,old});
        if(fingerprint(installed(to))!==old) throw Error("Concurrent edit");
      }
    }
    if(action!=="disable") {
      if(present(target)) throw Error("Target appeared");
      move(temp,target);
    }
  } catch(error) {
    for(const {from,to} of moved.reverse()) if(!present(from)) fs.renameSync(to,from);
    throw error;
  } finally {
    if(present(temp)) removeKnown(temp,hash);
  }
  if(keep) return backup;
  for(const {to,old} of moved) removeKnown(to,old);
  if(moved.length) fs.rmdirSync(backup);
}
// The UI may only send a delta keyed by known or rediscovered IDs and a snapshot token.
// No paths or executable arguments are accepted from the webview.
function manageSkills(data,env,changes=null,send=report) {
  const roots=clientRoots(env), auto=changes===null, rows=[], seen=new Set();
  const registered=registeredRoots(env,roots);
  if(!auto) {
    discoverRoots(env,roots);
    for(const root of JSON.parse(env.PAPER_PICKED_ROOTS||"[]")) {
      if(typeof root==="string" && path.isAbsolute(root) && present(path.join(root,"skills")))
        roots.set(folderId(root),root);
    }
  }
  if(!auto && (typeof changes!=="object" || Array.isArray(changes) ||
    Object.keys(changes).some(key=>!roots.has(key)))) throw Error("Unknown client");
  for(const [id,root] of roots) {
    const change=auto?null:changes[id];
    const extra=id.startsWith("folder-");
    const details=extra?{label:folderLabel(env,root),directory:path.join(root,"skills")}:{};
    let updating=false;
    try {
      const key=path.resolve(root).toLowerCase();
      if(!path.isAbsolute(root) || !present(root) || seen.has(key)) {
        if(change) throw Error("Client unavailable");
        continue;
      }
      seen.add(key);
      let info=inspectClient(root,data,extra);
      if(auto) {
        if(extra && !Object.hasOwn(info.files,skillName)) continue;
        if(info.status==="eligible") {
          updating=true;
          changeSkill(root,data,info,"update");
          send(id,"updated");
        } else if(info.status!=="absent") send(id,info.status);
        continue;
      }
      let backup;
      if(change) {
        if(change.revision!==info.revision) throw Error("Stale selection");
        const enroll=extra && !registered.has(id) && change.action!=="disable";
        if(enroll) registration(env,root,true);
        try {
          if(!(enroll && info.status==="current" && change.action==="update"))
            backup=changeSkill(root,data,info,change.action);
        } catch(error) {
          if(enroll) registration(env,root,false);
          throw error;
        }
        if(extra && change.action==="disable") registration(env,root,false);
        info=inspectClient(root,data,extra);
        if(enroll) registered.add(id);
      }
      const unmanaged=extra && !registered.has(id) && ["current","eligible"].includes(info.status);
      rows.push({id,...details,status:unmanaged?"unmanaged":info.status,revision:info.revision,backup});
    } catch {
      if(auto) send(id,updating?"failed":"custom");
      else rows.push({id,...details,status:"blocked",failed:!!change});
    }
  }
  return rows;
}

async function start(data) {
  const env=process.env;
  if (process.platform!=="win32" || Number(process.versions.node.split(".")[0])<18) throw Error("Node 18+ required");
  data.skill=decode(data.skill);
  if(env.PAPER_SKILLS_REQUEST!==undefined) {
    const changes=JSON.parse(env.PAPER_SKILLS_REQUEST);
    if(!changes) throw Error("Missing request");
    console.log(JSON.stringify(manageSkills(data,env,changes)));
    return;
  }
  manageSkills(data,env);
  data.templates=decode(data.templates);
  try {
    await updateWps(data,{dir:path.join(env.APPDATA,"kingsoft","wps","jsaddons"),
      home:path.join(env.LOCALAPPDATA,"com.hakurou.paper.wps-versions"),exe:env.PAPER_UPDATE_EXE,
      tar:path.join(env.SystemRoot,"System32","tar.exe")});
  } catch {report("wpsAddons","failed");}
}
module.exports={manageSkills,changeSkill,inspectClient,installed,paired,put,checkAddon,updateWps,plan,pageFor,serve,archive};
