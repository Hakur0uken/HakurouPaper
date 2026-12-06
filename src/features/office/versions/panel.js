"use strict";
// One instance per Office tab in Paper, or per offline WPS pane.
window.mountHakurouVersions=function(root,host){
const el=id=>root.getElementById(id), out=el("result");
const ui=host?.labels||window.HakurouVersionUI;
const scroller=host?root.host.parentElement:window;
root.querySelector(".brand img").src=host?.icon||"images/hakurou.png";
const append=(parent,tag,text,style="")=>{
  const node=document.createElement(tag);
  node.textContent=text;node.className=style;parent.appendChild(node);return node;
};
function bytes(s){
  if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(s);
  const raw=atob(s),out=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
  return out;
}
class PaperOffline extends Error {}
async function call(document,params,signal){
  if(!window.crypto || !crypto.subtle) throw Error("WPS 内核不支持本机加密连接。");
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",bytes(PAPER_DEVICE_KEY),"AES-GCM",false,["encrypt","decrypt"]);
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const raw=enc.encode(JSON.stringify({...params,document,at:Math.floor(Date.now()/1000)}));
  const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:enc.encode("hakurou:wps:versions:v2")},key,raw);
  const packet=new Uint8Array(12+encrypted.byteLength);packet.set(nonce);packet.set(new Uint8Array(encrypted),12);
  const response=await fetch("http://127.0.0.1:49338/paper/v2/versions",{
    method:"POST",credentials:"omit",redirect:"error",cache:"no-store",signal,
    body:btoa(String.fromCharCode(...packet))
  }).catch(e=>{
    if(signal?.aborted||!(e instanceof TypeError))throw e;
    throw new PaperOffline("本机版本服务未连接，请打开 Hakurou Paper 后刷新。");
  });
  if(!response.ok) throw Error("配对或系统时间有误，请核对本机的 Hakurou Paper。");
  const result=bytes(await response.text());
  const data=await crypto.subtle.decrypt({name:"AES-GCM",iv:result.slice(0,12),additionalData:nonce},key,result.slice(12));
  return JSON.parse(new TextDecoder().decode(data));
}
function current(){
  if(host)return host.current();
  const app=window.Application||window.wps;
  let d;
  try{d=app.ActiveDocument;}catch(_){}
  if(!d)try{d=app.ActivePresentation;}catch(_){}
  if(!d)return {};
  try{return {name:String(d.Name),path:d.Path?String(d.FullName):"",dirty:!d.Saved,readonly:Boolean(d.ReadOnly)};}catch(_){return {};}
}

const query=new URLSearchParams(host?"":location.search);
let wakeRequested=query.get("wake")==="1",lastLaunch=0;
async function readHistory(ref,params,signal){
  const canStart=wakeRequested;
  wakeRequested=false;
  try{return await call(ref,params,signal);}
  catch(e){
    if(!canStart||!(e instanceof PaperOffline)||signal.aborted||!sameDoc())throw e;
  }
  if(!lastLaunch||Date.now()-lastLaunch>12000){
    try{
      let oa;
      try{oa=window.wps?.OAAssist;}catch(_){}
      if(!oa)oa=window.Application?.OAAssist;
      if(!oa||!PAPER_LAUNCH_PATH||oa.ShellExecute(PAPER_LAUNCH_PATH,"--wps-background")===false)throw Error();
      lastLaunch=Date.now();
    }catch(_){
      lastLaunch=0;
      throw Error("WPS 未能启动 Hakurou Paper，请手动启动后刷新。");
    }
  }
  out.textContent="";note(out,"正在后台启动 Hakurou Paper…");
  // Never replay a write. Each read makes a fresh authenticated packet.
  const until=Date.now()+12000;
  for(let delay=180;Date.now()<until;delay=Math.min(delay*2,1000)){
    await new Promise(resolve=>setTimeout(resolve,delay));
    if(signal.aborted||!sameDoc())throw Error("文档已切换，请刷新。");
    try{return await call(ref,params,signal);}
    catch(e){if(!(e instanceof PaperOffline))throw e;}
  }
  throw Error("未连接到 Hakurou Paper，请检查启动提示或安装路径，再点刷新。");
}
const initial=query.get("mode")||"history";
let page=["changes","full"].includes(initial)?"compare":["push","fetch"].includes(initial)?"sync":initial==="commit"?"commit":"history";
let only=initial!=="full",doc={},seq=0,controller,writing=false,loading=false;
let log=[],history={},selection={},pair,limit=0,details,notice="",remoteName="",compared="",form={};
let showing="",pending="",first=true,focusRow=null,automatic=true,previous=false;
const rendered=new Map();
let imageRequest;
const box=(parent,style="")=>append(parent,"div","",style);
const note=(p,s)=>append(p,"p",s,"muted");
const title=(p,s)=>append(p,"h2",s);
function button(p,text,action,style=""){
  const b=append(p,"button",text,style);b.type="button";b.onclick=e=>{if(!writing)action(e);};return b;
}
function field(p,label,value,placeholder,max){
  const holder=append(p,"label",label);
  const input=append(holder,"input","");input.value=value||"";input.placeholder=placeholder;input.maxLength=max;return input;
}
function select(p,label,options,value,fn){
  const wrap=append(p,"label",label),node=append(wrap,"select","");
  for(const [id,text] of options){const op=append(node,"option",text);op.value=id;op.title=text;}
  node.value=value;node.onchange=()=>fn(node.value);return node;
}
// The WPS dialog can position a native <select> popup at the screen origin
// before it has applied its window offset. Keep this list inside the panel.
function versionPicker(parent,id,label,options,value,fn){
  const wrap=box(parent,"picker"),caption=append(wrap,"span",label);
  const trigger=button(wrap,"",()=>list.hidden?open():close(),"pick-value");
  const list=box(wrap,"pick-list");
  list.id="versions-"+id;list.hidden=true;list.setAttribute("role","listbox");
  list.setAttribute("aria-label",label);
  caption.id=list.id+"-label";trigger.id=list.id+"-value";
  trigger.setAttribute("role","combobox");trigger.setAttribute("aria-controls",list.id);
  trigger.setAttribute("aria-labelledby",caption.id+" "+trigger.id);
  trigger.setAttribute("aria-expanded","false");
  let selected=options.findIndex(([key])=>key===value),active=selected;
  const show=()=>{trigger.textContent=trigger.title=options[selected]?.[1]||"请选择版本";};
  function close(){
    list.hidden=true;trigger.setAttribute("aria-expanded","false");
    trigger.removeAttribute("aria-activedescendant");
  }
  function highlight(i){
    list.children[active]?.classList.remove("active");
    active=Math.max(0,Math.min(i,options.length-1));
    const item=list.children[active];if(!item)return;
    item.classList.add("active");trigger.setAttribute("aria-activedescendant",item.id);
    if(item.offsetTop<list.scrollTop)list.scrollTop=item.offsetTop;
    if(item.offsetTop+item.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=item.offsetTop+item.offsetHeight-list.clientHeight;
  }
  function open(){
    const rect=trigger.getBoundingClientRect();
    const area=host?scroller.getBoundingClientRect():{top:0,bottom:innerHeight};
    const above=rect.top-Math.max(0,area.top),below=Math.min(innerHeight,area.bottom)-rect.bottom;
    const up=below<180&&above>below;
    list.classList.toggle("up",up);
    list.style.bottom=up?(wrap.getBoundingClientRect().bottom-rect.top+4)+"px":"auto";
    list.style.maxHeight=Math.max(48,Math.min(260,(up?above:below)-10))+"px";
    list.hidden=false;trigger.setAttribute("aria-expanded","true");highlight(selected);
  }
  function choose(i){
    if(!options[i])return;
    close();if(i===selected)return;
    list.children[selected]?.setAttribute("aria-selected","false");selected=i;
    list.children[i].setAttribute("aria-selected","true");show();fn(options[i][0]);
  }
  options.forEach(([key,text],i)=>{
    const item=append(list,"div",text);item.id=list.id+"-"+i;item.title=text;
    item.setAttribute("role","option");item.setAttribute("aria-selected",String(key===value));
    item.onmousedown=e=>e.preventDefault();item.onclick=()=>{if(!writing)choose(i);};
  });
  trigger.onblur=close;
  trigger.onkeydown=e=>{
    if(e.key==="Tab"){close();return;}
    if(!["ArrowDown","ArrowUp","Home","End","Enter"," ","Escape"].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(e.key==="Escape"){close();return;}
    if(list.hidden){open();return;}
    if(e.key==="Enter"||e.key===" "){choose(active);return;}
    highlight(e.key==="Home"?0:e.key==="End"?options.length-1:active+(e.key==="ArrowDown"?1:-1));
  };
  show();
}
function alertBar(s,error=false){
  const bar=el("notice");bar.hidden=!s;bar.textContent=s;bar.className=error?"error":"";
}
function date(record){
  const d=new Date(record.timestamp);
  return isNaN(d)?"":d.toLocaleDateString("zh-CN")+" "+d.toTimeString().slice(0,5);
}
const titleOf=r=>r.shortId+" · "+r.message;
const sameDoc=()=>{const c=current();return c.path===doc.path&&!!doc.path;};
function checkSaved(){
  const c=current();
  if(!sameDoc()||c.dirty||c.readonly)throw Error("请在原文档保存，确认可编辑后刷新。");
}
async function request(params,mutate=false){
  const ref=doc.path,stamp=seq;
  if(!sameDoc())throw Error("文档已切换，请刷新。");
  const ctrl=new AbortController();
  if(!mutate){controller?.abort();controller=ctrl;}
  const timer=setTimeout(()=>ctrl.abort(),mutate?300000:50000);
  try{
    const value=host?await host.request(ref,params,mutate)
      :!mutate&&params.action==="history"?await readHistory(ref,params,ctrl.signal):await call(ref,params,ctrl.signal);
    if(!mutate&&controller!==ctrl)return null;
    if(stamp!==seq||!sameDoc()){if(mutate)throw Error("文档已切换，请到原文件核对结果。");return null;}
    if(value.error)throw Error(value.error);
    return value;
  }catch(e){
    if(stamp!==seq||(!mutate&&ctrl.signal.aborted&&controller!==ctrl))return null;
    if(e.name==="AbortError")throw Error(mutate?"等待超时，操作可能仍在进行。请先刷新核对。":"读取超时，请刷新重试。");
    if(!host&&e instanceof TypeError)throw Error("连接不到本机服务，请启动 Hakurou Paper，再点刷新。");
    if(mutate&&e instanceof PaperOffline)throw Error("连接中断，请刷新并检查操作结果，确认前请勿重复提交。");
    if(typeof e==="string")throw Error(e);
    throw e;
  }finally{clearTimeout(timer);}
}
function nav(){
  const active=page==="sync"||(page==="compare"&&selection.target==="remote")?"sync":"history";
  for(const b of root.querySelectorAll("nav button[data-page]")){
    b.setAttribute("aria-pressed",String(b.dataset.page===active));b.disabled=writing;
  }
  const back=page==="commit"||page==="compare";
  actionButton.textContent=back?"← "+(active==="sync"?ui.tabs.sync:ui.back):"＋ "+ui.create;
  actionButton.disabled=writing||!!unavailable();
  actionButton.dataset.action=back?active:"commit";
  el("refresh").disabled=writing;
  el("name").textContent=doc.name||"文档版本";
  el("name").title=doc.path||"";
  const tag=el("status");
  tag.className=doc.dirty?"dirty":"";
  tag.textContent=!doc.name?"请打开一份文档":!doc.path?"首次保存后可创建版本":doc.dirty?"有未保存的修改 · 对比按上次保存的内容显示":doc.readonly?"只读文档":"已保存";
}
function unavailable(){
  if(!doc.path)return "请先打开并保存本地文件。";
  if(!/^[a-z]:[\\/]/i.test(doc.path))return "云端链接和网络路径暂不支持。请打开本地文件。";
  if(!/\.(docx?|pptx?|wps|dps)$/i.test(doc.path))return "请选择 Word 或演示文稿。";
}
function failed(e){
  loading=false;alertBar(e.message||"操作失败，请刷新。",true);
  if(!out.children.length)button(out,"重新连接",reconnect);
}
async function refresh(force=false){
  const next=current(),key=JSON.stringify(next);
  if(writing||(!force&&key===showing))return;
  const switched=next.path!==doc.path;
  showing=key;doc=next;seq++;controller?.abort();pair=null;compared="";details=null;
  imageRequest?.abort();rendered.clear();
  if(switched){selection={};remoteName="";form={};log=[];history={};notice="";automatic=true;}
  previous=false;focusRow=null;
  nav();out.textContent="";alertBar(notice);notice="";
  const reason=unavailable();
  if(reason){note(out,reason);return;}
  const task=seq;
  loading=true;note(out,"正在读取文档版本…");
  try{
    const h=await request({action:"history"});if(!h)return;
    history=h;log=h.records;out.textContent="";
    host?.history(log[0]?.id);
    if(!h.repo)throw Error("无法读取版本库。请检查 Git 和文件权限。");
    if(first){
      first=false;
      for(const key of ["base","target","remote","tip"])if(query.has(key)){selection[key]=query.get(key);automatic=false;}
    }
    if(automatic)selection={base:log[0]?.id||"",target:"saved"};
    if(!log.some(r=>r.id===selection.base)&&!(selection.base==="saved"&&selection.tip))selection.base=log[0]?.id||"";
    if(!log.some(r=>r.id===selection.target)&&!(selection.target==="remote"&&selection.tip))selection.target="saved";
    await loadPage();
  }catch(e){if(task===seq){out.textContent="";failed(e);}}
  finally{if(task===seq)loading=false;}
}
async function loadPage(){
  nav();
  if(!history.repo||unavailable())return;
  if(page==="sync"||page==="commit"){
    out.textContent="";note(out,"正在核对仓库…");
    const local=page==="commit"&&history.localInspect;
    const d=await request(local?{action:"inspect",localOnly:true}:{action:"inspect"});if(!d)return;details=d;
  }
  render();
  if(page==="compare"&&log.length&&supported())await compare();
}
function jump(next){
  if(writing)return;
  if(loading||!history.repo){page=next;refresh(true);return;}
  seq++;controller?.abort();imageRequest?.abort();page=next;alertBar("");out.textContent="";
  loadPage().catch(e=>{out.textContent="";failed(e);});scroller.scrollTo(0,0);
}
function render(){
  nav();out.textContent="";
  if(page==="history")showHistory();
  if(page==="compare")showCompare();
  if(page==="commit")showCommit();
  if(page==="sync")showSync();
}
async function more(){
  try{
    const h=await request({action:"history",offset:log.length});if(!h)return;
    history.more=h.more;
    for(const item of h.records)if(!log.some(r=>r.id===item.id))log.push(item);
    render();
  }catch(e){failed(e);}
}
function empty(p){
  const card=box(p,"empty");
  title(card,history.repo?.isRepository?"这个文件还没有版本":"开始记录这份文档");
  note(card,"保存后，可以给当前文件创建一个带说明的本地版本。");
  button(card,"创建首个版本",()=>jump("commit"),"primary");
}
function showHistory(){
  if(history.source&&!host){
    const source=box(out,"source");
    append(source,"small","关联的 Markdown");
    append(source,"strong",history.source);
    if(history.markdownState==="changed")note(source,"源稿已修改");
    const rows=history.changes?.rows;
    if(rows){
      const expand=append(source,"details","");
      append(expand,"summary",rows.length?"导出后的正文变化  +"+history.changes.added+"  −"+history.changes.removed:"导出后正文无变化");
      for(const r of rows.slice(0,20))append(expand,"p",(r.kind==="remove"?"− ":"＋ ")+r.text,r.kind);
      if(rows.length>20||history.changes.next!=null)note(expand,"此处展示前 20 段。");
    }
  }
  if(!log.length){empty(out);return;}
  const line=box(out,"line");title(line,ui.history);
  if(supported())button(line,ui.review,()=>{
    automatic=true;previous=false;selection={base:log[0].id,target:"saved"};pair=null;only=true;jump("compare");
  },"version-action");
  const list=box(out,"timeline");
  for(const r of log){
    const card=append(list,"article","");
    const meta=box(card,"line");
    append(meta,"small",date(r)+" · "+(r.authorName||"匿名"));
    append(meta,"code",r.shortId);
    const view=(base,target)=>{automatic=false;previous=false;selection={base,target};pair=null;only=true;jump("compare");};
    if(supported())button(card,r.message||"无说明",()=>view(r.id,"saved"),"revision-title").title="与当前稿对比";
    else append(card,"strong",r.message||"无说明");
    const footer=box(card,"line revision-actions");
    if(supported()){
      const older=log[log.indexOf(r)+1];
      if(older)button(footer,"与上一版对比",()=>view(older.id,r.id),"link");
      button(footer,"与当前稿对比",()=>view(r.id,"saved"),"link");
    }
    if(history.restoreCopy)button(footer,"恢复为副本",()=>write("restoreCopy",{base:r.id}),"link");
  }
  if(history.more)button(out,"加载更早的版本",more,"block");
  note(out,"Git 记录仅包含已创建的版本。");
}
function supported(){return /\.(docx|pptx)$/i.test(doc.path);}
function showCommit(){
  title(out,ui.create);
  if(doc.dirty||doc.readonly){note(out,"请先在原窗口保存可编辑的本地文档。保存后侧栏会自动刷新。");return;}
  if(!details.repo.isRepository){
    note(out,"在文档所在文件夹启用 Git。不会自动上传文件。");
    button(out,"启用本地版本管理",()=>write("init"),"primary block");return;
  }
  const card=box(out,"card");
  if(details.documentChanged===false){
    note(card,log.length?"当前保存稿与最新版本「"+log[0].message+"」一致。":"当前保存稿没有可提交的更改。");
    note(card,"修改并保存后，就可以创建新版本。");
    button(card,"重新检查",()=>refresh(true),"link");
    if(log.length&&supported())button(card,ui.compare,()=>{automatic=true;selection={};page="compare";refresh(true);},"block");
    return;
  }
  note(card,"当前分支 · "+(details.repo.currentBranch||"未选择分支"));
  if(!details.nickname){
    const nick=field(card,"昵称",form.nick,"例如：小林",80);nick.oninput=()=>form.nick=nick.value;
  }else note(card,"昵称 · "+details.nickname);
  const input=field(card,ui.description,form.message,"简要说明本版本的主要修改（最多 160 字）",160);
  input.oninput=()=>form.message=input.value;
  note(card,"仅记录当前文件已保存的内容。其他暂存文件保持不变。");
  const create=button(card,ui.create,e=>{
    if(!e.isTrusted)return;
    write("commit",{message:input.value.trim(),nickname:form.nick?.trim()||""});
  },"primary block");
  create.dataset.direct=String(details.canPanelCommit===true);
  const validate=()=>{create.disabled=!input.value.trim()||!(details.nickname||form.nick?.trim());};
  card.addEventListener("input",validate);validate();
}
function showSync(){
  title(out,ui.sync);
  if(!details.repo.isRepository){empty(out);return;}
  if(details.remoteError){note(out,details.remoteError);return;}
  const sync=details.sync,remotes=sync?.remotes||[];
  if(details.documentChanged||doc.dirty)note(out,"当前文稿有未记录的修改。上传只包含已创建的版本。");
  if(remotes.length){
    const card=box(out,"card");
    if(!remotes.some(r=>r.name===remoteName))remoteName=sync.defaultRemote||remotes[0].name;
    select(card,"远程仓库",remotes.map(r=>[r.name,r.name]),remoteName,v=>{remoteName=v;render();});
    const r=remotes.find(r=>r.name===remoteName);
    note(card,r.pushUrl);append(card,"strong",(sync.branch||"未选择分支")+" → "+r.targetBranch);
    if(r.accountIssue)note(card,r.accountIssue);
    const counts=r.ahead==null?"尚无远程分支记录，请先检查更新。空仓库可直接上传首个版本。":"待上传 "+r.ahead+" 个版本 · 待获取 "+r.behind+" 个版本（本地记录）";
    note(card,counts);
    if(!sync.hasCommits)note(card,"请先创建本地版本。");
    if(!sync.branch){note(card,"请先切换到本地分支。");return;}
    if(sync.dirty)note(card,"工作区有未提交的文件。上传仅包含已提交的历史。");
    const upload=()=>{
      note(card,"同步整个仓库分支，包括该分支全部已提交的文稿和资源。未提交的修改不会上传。");
      button(card,ui.push,()=>write("push",{remote:r.name}),initial==="push"?"primary block":"block")
        .disabled=!sync.hasCommits||!!r.accountIssue||!!(r.ahead&&r.behind);
    };
    const download=()=>{
      button(card,ui.fetch,()=>write("fetch",{remote:r.name}),initial==="push"?"block":"block primary").disabled=!sync.hasCommits;
      button(card,"对比本地与远程",()=>{
        selection={base:"saved",target:"remote",remote:r.name,tip:r.tip};automatic=false;previous=false;pair=null;only=true;jump("compare");
      },"block").disabled=!r.tip||!supported();
      const pull=button(card,ui.pull,()=>write("apply",{remote:r.name,target:r.tip}),"block");
      pull.disabled=doc.dirty||doc.readonly||sync.dirty||!r.tip||!(r.behind>0&&r.ahead===0);
      if(r.behind>0&&r.ahead===0){
        note(card,sync.dirty?"请先保存并创建版本，保持工作目录干净。":"确认窗口出现后，关闭这份文档再确认。只允许当前文件单独快进。");
      }else if(r.behind>0&&r.ahead>0)note(card,"历史已分叉，请先在 Git 中处理。");
    };
    download();upload();
  }
  const add=append(out,"details","","card");add.open=!remotes.length;
  append(add,"summary","添加仓库地址");
  const nick=field(add,"远程名称","origin","origin",64);
  const url=field(add,"仓库地址","","HTTPS 或 git@…",900);
  note(add,"使用本机 Git 凭据或 SSH。不要在地址里填写密码或令牌。");
  button(add,"连接仓库",()=>write("addRemote",{remote:nick.value.trim(),url:url.value.trim()}),"block");
}
async function write(action,params={}){
  if(writing)return;
  try{
    if(["init","commit","apply"].includes(action))checkSaved();
    if(action==="commit"&&(!params.message||(!params.nickname&&!details.nickname)))throw Error("请填写提交昵称和版本说明。");
    if(action==="addRemote"&&(!params.remote||!params.url))throw Error("请填写名称和仓库地址。");
    writing=true;nav();out.inert=true;
    const direct=action==="commit"&&details.canPanelCommit===true;
    alertBar(action==="restoreCopy"?"请选择副本的保存文件夹。不会替换原稿。":direct?"正在创建本地版本…":"请核对 Hakurou Paper 确认窗口。操作完成前请勿重复点击。");
    const reply=await request({action:direct?"panelCommit":action,...params,state:details.state,saved:!doc.dirty&&!doc.readonly},true);
    if(!reply)return;
    if(action==="restoreCopy"){alertBar(reply.message);return;}
    if(action==="commit"){form={};page="history";selection={};automatic=true;scroller.scrollTo(0,0);}
    if(action==="addRemote")remoteName=params.remote;
    notice=reply.message;
    writing=false;await refresh(true);
  }catch(e){failed(e);}
  finally{writing=false;out.inert=false;nav();}
}
function openWide(){
  if(host){host.expand();render();return;}
  try{
    const app=window.Application||window.wps;
    const url=new URL("panel.html",location.href);
    url.searchParams.set("mode",only?"changes":"full");url.searchParams.set("wide","1");
    for(const [key,value] of Object.entries(selection))if(value)url.searchParams.set(key,value);
    const scale=window.devicePixelRatio||1;
    app.ShowDialog(url.href,document.querySelector(".brand").textContent+" · 版本对比",Math.floor(Math.min(1160,screen.availWidth*.88)*scale),Math.floor(Math.min(800,screen.availHeight*.82)*scale),false);
  }catch(_){alertBar("此窗口不支持放大，可在侧栏内继续查看。",true);}
}
function showCompare(){
  if(!supported()){note(out,"正文与页面对比支持 DOCX 和 PPTX。请先将旧格式另存为新格式。");return;}
  if(!log.length&&selection.target!=="remote"){empty(out);return;}
  const controls=box(out,"compare-controls");
  const modes=box(controls,"line modes");
  for(const [value,text] of [[true,ui.changes],[false,ui.full]]){
    const b=button(modes,text,()=>{only=value;limit=0;render();});
    b.setAttribute("aria-pressed",String(only===value));
  }
  if(!query.has("wide"))button(modes,host?.expanded()?"收起":"放大",openWide,"link");
  const options=log.map(r=>[r.id,titleOf(r)]);
  const latest=["saved","当前已保存稿"];
  const picks=box(controls,"picks");
  const oldOptions=selection.tip?[latest,...options]:options;
  const newOptions=[latest,...options];
  if(selection.tip)newOptions.unshift(["remote","远程 · "+selection.remote+" / "+selection.tip.slice(0,8)]);
  for(const [id,label,list] of [["base","基准版本",oldOptions],["target","对照版本",newOptions]]){
    versionPicker(picks,id,label,list,selection[id],v=>{automatic=false;previous=false;selection[id]=v;compare().catch(failed);});
  }
  if(history.more)button(controls,"加载更早的版本",more,"link");
  box(out,"stats").id="stats";box(out,"review").id="review";
  if(pair)display();
}
async function compare(){
  if(!el("review"))return;
  const s=selection;
  const tag=JSON.stringify(s);
  if(compared===tag&&pair){display();return;}
  const ticket=pending=Symbol();
  imageRequest?.abort();
  pair=null;limit=0;focusRow=null;el("review").textContent="";el("stats").textContent="正在对齐版本…";
  if(s.base===s.target){el("stats").textContent="请选择两个不同的版本。";return;}
  try{
    const auto=automatic&&log.length>1&&s.base===log[0].id&&s.target==="saved";
    const options=history.compactCompare?{compact:true,previous:auto?log[1].id:""}:{};
    const data=await request({action:"compare",base:s.base,target:s.target,remote:s.remote||"",state:s.tip||"",...options});
    if(!data||ticket!==pending||!el("review"))return;
    if(auto&&data.previous){
      previous=true;selection={base:log[1].id,target:"saved"};
      render();
    }else if(auto&&!options.compact&&data.before.digest===data.after.digest){
      previous=true;selection={base:log[1].id,target:"saved"};render();return compare();
    }
    pair=window.HakurouCompare.pair(data);compared=JSON.stringify(selection);display();
  }catch(e){if(ticket===pending&&el("stats")){el("stats").textContent="";el("review").textContent=e.message;}}
}
function textDiff(holder,value,other,style){
  if(other==null){append(holder,"mark",value||"空段落",style);return;}
  if(value===other){append(holder,"span",value||"空段落");return;}
  const a=Array.from(value),b=Array.from(other);let i=0,j=0;
  while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;
  append(holder,"span",a.slice(0,i).join(""));
  if(a.length>i+j)append(holder,"mark",a.slice(i,a.length-j).join(""),style);
  append(holder,"span",a.slice(a.length-j).join(""));
}
// A text/image excerpt remains legible even when a native render is not
// available. Do not draw placeholder rectangles over the slide text.
function excerpt(canvas,slide,reason){
  canvas.className="board excerpt";canvas.replaceChildren();
  append(canvas,"small",reason+" · 内容摘录");
  const pictures=slide.shapes.filter(s=>s.src);
  if(pictures.length){
    const thumbs=box(canvas,"thumbs");
    for(const obj of pictures.slice(0,4)){const img=append(thumbs,"img","");img.src=obj.src;img.alt=obj.label;}
  }
  const texts=slide.shapes.map(s=>s.text.trim()).filter(Boolean);
  for(const text of texts.slice(0,5))append(canvas,"p",text.slice(0,180)+(text.length>180?"…":""));
  if(texts.length>5||pictures.length>4)note(canvas,"其余内容见下方对象列表。");
  if(!texts.length&&!pictures.length)note(canvas,"没有可直接显示的文字或图片，请在原稿中查看。");
}
function paintSlide(canvas,slide,image,changed,old,deleted,changes){
  canvas.replaceChildren();canvas.className="board native";
  canvas.style.setProperty("--aspect",String(slide.aspect));
  const picture=append(canvas,"img","","slide-image");
  picture.alt="第 "+slide.num+" 页原生预览";
  picture.onerror=()=>excerpt(canvas,slide,"原图加载失败");
  picture.src="data:image/png;base64,"+image;
  for(const obj of [...changed,...deleted]){
    if(!obj?.box||obj.box[2]<0||obj.box[3]<0)continue;
    const [x,y,w,h,rot]=obj.box;
    const removed=deleted.includes(obj);
    const change=changes.find(c=>(old?c.o:c.n)===obj);
    const status=removed||change&&!change.n?"deleted-mark":change&&!change.o?"added-mark":old?"before-mark":"after-mark";
    const mark=box(canvas,"outline "+status);
    Object.assign(mark.style,{left:x*100+"%",top:y*100+"%",width:w*100+"%",height:h*100+"%",transform:"rotate("+rot+"deg)"});
    mark.title=(removed?"已删除":change?.reason||"修改")+" · "+obj.label;
  }
  if(canvas.querySelector(".outline")){
    const toggle=button(canvas,"隐藏标记",()=>{
      toggle.textContent=canvas.classList.toggle("unmarked")?"显示标记":"隐藏标记";
    },"mark-toggle");
  }
}
// WPS may expose a different process through the COM running-object table.
// For saved content only, use the add-in's own window after the service has
// checked the disk digest and reported that it cannot reach that instance.
function exportFromWindow(ref,args){
  const app=window.Application||window.wps;
  const deck=app.ActivePresentation,fs=app.FileSystem;
  const valid=()=>deck.Saved&&String(deck.FullName)===ref&&Number(deck.Slides.Item(args.page).SlideID)===args.slideId;
  if(!fs||!valid())throw Error();
  const dir=String(app.Env.GetTempPath()).replace(/[\\/]+$/,"");
  if(!/^[A-Za-z]:[\\/]/.test(dir))throw Error();
  const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join("");
  const file=dir+"\\HakurouSlide-"+nonce+".png";
  if(fs.Exists(file)||typeof fs.readAsBinaryString!=="function"||typeof fs.Remove!=="function")throw Error();
  const w=Number(deck.PageSetup.SlideWidth),h=Number(deck.PageSetup.SlideHeight);
  if(!(w>0&&h>0))throw Error();
  const scale=1600/Math.max(w,h);
  try{
    deck.Slides.Item(args.page).Export(file,"PNG",Math.round(w*scale),Math.round(h*scale));
    const raw=fs.readAsBinaryString(file);
    if(!valid()||typeof raw!=="string"||raw.length>16*1024*1024)throw Error();
    const image=raw.startsWith("iVBORw0KGgo")?raw:btoa(raw);
    return {page:args.page,slideId:args.slideId,image};
  }finally{if(fs.Exists(file))fs.Remove(file);}
}
async function renderSlide(canvas,slide,changed,old,deleted,changes){
  const digest=old?pair.beforeDigest:pair.afterDigest;
  const version=old?selection.base:selection.target;
  const key=[digest,slide.num,slide.id].join("/");
  if(rendered.has(key)){paintSlide(canvas,slide,rendered.get(key),changed,old,deleted,changes);return;}
  const preview=only&&changed.size?{...slide,shapes:[...changed]}:slide;
  const historical=version!=="saved";
  const canRenderHistory=history.staticSlides&&historical&&version!=="remote";
  if(historical&&!canRenderHistory&&(version!==log[0]?.id||selection.target==="saved"||selection.base==="saved")){
    excerpt(canvas,preview,"历史版本");return;
  }
  if(!canRenderHistory&&(doc.dirty||current().dirty)){excerpt(canvas,preview,"原稿尚未保存");return;}
  const ref=doc.path,token=imageRequest,view=pair;
  const active=()=>!token.signal.aborted&&canvas.isConnected&&view===pair&&sameDoc()&&(canRenderHistory||!current().dirty);
  canvas.className="board loading";
  note(canvas,"正在读取第 "+slide.num+" 页原图…");
  const args={action:"slideImage",page:slide.num,slideId:Number(slide.id),digest,suite:doc.suite||"wps"};
  try{
    // Debounce arrow navigation. A stale reply cannot replace another page.
    await new Promise(resolve=>setTimeout(resolve,100));
    if(!active())return;
    const fetchPage=params=>host?host.request(ref,params,false):call(ref,params,token.signal);
    const tryLive=!canRenderHistory||version===log[0]?.id&&!current().dirty;
    let result=tryLive?await fetchPage(args).catch(error=>{if(!canRenderHistory)throw error;return {error:"bridge"};}):null;
    if(!active())return;
    if(canRenderHistory&&(!result||result.error)){
      result=await fetchPage({...args,base:version});
    }
    if(!active())return;
    if(!host&&version==="saved"&&["closed","busy","bridge","timeout"].includes(result.error)){
      result=exportFromWindow(ref,args);
      if(!active())return;
    }
    if(result.error||result.page!==slide.num||result.slideId!==args.slideId||!result.image?.startsWith("iVBORw0KGgo"))throw Error();
    rendered.set(key,result.image);
    while(rendered.size>4)rendered.delete(rendered.keys().next().value);
    paintSlide(canvas,slide,result.image,changed,old,deleted,changes);
  }catch(_){
    if(active())excerpt(canvas,preview,version==="saved"?"暂时无法读取原图，请刷新重试":"历史页无法生成静态预览");
  }
}
function board(holder,slide,row,old){
  const changed=new Set(row.changes.map(c=>old?c.o:c.n).filter(Boolean));
  const deleted=!old&&row.a?.aspect===slide.aspect?row.changes.filter(c=>c.o&&!c.n).map(c=>c.o):[];
  renderSlide(box(holder,"board"),slide,changed,old,deleted,row.changes);
  if(!slide.shapes.length){note(holder,"此页无可提取对象。");return;}
  const showAll=!only||!row.a||!row.b||row.kind!=="edit";
  if(!showAll&&!changed.size)return;
  const list=append(holder,"details","","object-list");
  const count=showAll?slide.shapes.length:slide.shapes.filter(s=>changed.has(s)).length;
  if(!count)return;
  append(list,"summary",showAll?"查看 "+count+" 个对象":"修改涉及 "+count+" 个对象");
  list.open=row.kind==="edit";
  for(const obj of slide.shapes){
    const touched=changed.has(obj);
    if(!showAll&&!touched)continue;
    const entry=box(list,touched?(old?"was":"now"):"");
    const change=touched&&row.changes.find(c=>(old?c.o:c.n)===obj);
    append(entry,"small",obj.label+(change?" · "+change.reason:""));
    if(obj.text){
      const txt=append(entry,"p","");
      textDiff(txt,obj.text,change?(old?change.n:change.o)?.text:obj.text,old?"remove":"add");
    }
  }
}
function locate(part){
  if(!sameDoc()||current().dirty){alertBar("请先保存并刷新文档再定位。",true);return;}
  if(host){host.locate(part);return;}
  try{
    const app=window.Application||window.wps;
    if(pair.ppt){
      const slide=app.ActivePresentation.Slides.Item(part.num);
      if(Number(slide.SlideID)!==Number(part.id))throw Error();
      app.ActiveWindow.View.GotoSlide(part.num);
    }else{
      const p=app.ActiveDocument.Paragraphs.Item(part.num).Range;
      if(p.Text.replace(/[\r\u0007]+$/g,"").trim()!==part.text.trim())throw Error();
      p.Select();
    }
  }catch(_){alertBar("原稿位置已变化或当前视图不支持定位。请刷新后重试。",true);}
}
function slideReview(review,shown,changed,labels){
  imageRequest?.abort();imageRequest=new AbortController();
  if(!shown.length)return;
  if(!shown.includes(focusRow))focusRow=changed[0]||shown[0];
  const row=focusRow,idx=shown.indexOf(row),num=r=>(r.b||r.a).num;
  const choose=r=>{focusRow=r;display();};
  const frame=box(review,"slide-review"),rail=box(frame,"rail");
  const step=box(rail,"line step");
  const jumpBy=delta=>{
    for(let i=idx+delta;i>=0&&i<shown.length;i+=delta)if(shown[i].kind!=="same")return shown[i];
  };
  const back=jumpBy(-1),next=jumpBy(1);
  button(step,ui.previous,()=>choose(back)).disabled=!back;
  append(step,"small",(idx+1)+" / "+shown.length);
  button(step,ui.next,()=>choose(next)).disabled=!next;
  const tabs=box(rail,"pages");
  tabs.setAttribute("aria-label",only?"变动页面":"全部页面");
  for(const item of shown){
    const tab=button(tabs,"",()=>choose(item),"page-chip "+item.kind);
    const caption="第 "+num(item)+" 页";
    append(tab,"span",caption);append(tab,"small",labels[item.kind]);
    tab.setAttribute("aria-pressed",String(item===row));
    tab.title=caption+" · "+labels[item.kind]+(item.source?" · 与原第 "+item.source+" 页相同":"");
    tab.onkeydown=e=>{
      const dir={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key];
      if(!dir)return;
      e.preventDefault();
      const dst=shown[shown.indexOf(item)+dir];
      if(dst){choose(dst);el("review").querySelector('[aria-pressed="true"]').focus({preventScroll:true});}
    };
  }
  const active=tabs.children[idx];
  if(shown.length===1){rail.hidden=true;frame.classList.add("one-page");}
  const block=append(frame,"section","","revision "+row.kind);
  const line=box(block,"line");
  const pos=row.a&&row.b&&row.a.num!==row.b.num?"原第 "+row.a.num+" 页 → ":"";
  append(line,"strong",pos+"第 "+num(row)+" 页 · "+labels[row.kind]);
  const saved=selection.target==="saved"?row.b:selection.base==="saved"?row.a:null;
  if(saved&&!doc.dirty)button(line,"定位第 "+saved.num+" 页",()=>locate(saved),"link");
  if(row.source)append(block,"p","新增第 "+row.b.num+" 页，与原第 "+row.source+" 页的可识别内容相同。","copy-note");
  else if(row.kind==="edit"){
    const notes=[],counts=new Map();
    if(row.groups.removed)notes.push("取消组合 "+row.groups.removed+" 处");
    if(row.groups.added)notes.push("新增组合 "+row.groups.added+" 处");
    for(const c of row.changes)counts.set(c.reason,(counts.get(c.reason)||0)+1);
    for(const [reason,count] of counts)notes.push(reason+" "+count+" 处");
    append(block,"p",notes.join(" · "),"copy-note");
    const legend=box(block,"diff-legend");
    if(row.changes.some(c=>c.o&&c.n))append(legend,"span","修改前 / 后","legend-edit");
    if(row.changes.some(c=>c.o&&!c.n))append(legend,"span","已删除","legend-delete");
    if(row.changes.some(c=>!c.o&&c.n))append(legend,"span","新增","legend-add");
    if(!legend.childElementCount)legend.remove();
  }
  const single=only&&row.kind!=="edit"||!row.a||!row.b;
  const cols=box(block,single?"sides single":"sides");
  for(const old of [true,false]){
    const part=old?row.a:row.b;
    if(!part||single&&old&&row.b)continue;
    const side=box(cols,old?"before":"after");
    if(!single)append(side,"small",(old?"修改前":"修改后")+" · 第 "+part.num+" 页","side-label");
    else if(!row.a||!row.b)append(side,"small",old?"修改前 · 整页删除":"修改后 · 整页新增","side-label");
    board(side,part,row,old);
  }
  if(!rail.hidden){
    const reveal=()=>{
      if(!active.isConnected)return;
      tabs.scrollTop=active.offsetTop-(tabs.clientHeight-active.offsetHeight)/2;
      tabs.scrollLeft=active.offsetLeft-(tabs.clientWidth-active.offsetWidth)/2;
    };
    reveal();requestAnimationFrame(reveal);
  }
}
function display(){
  const stats=el("stats"),review=el("review");
  if(!review||!pair)return;
  const {rows,ppt,different}=pair;
  const changed=rows.filter(r=>r.kind!=="same");
  const shown=only?changed:rows;
  stats.textContent="";review.textContent="";
  const unit=ppt?"页":"段";
  if(previous)note(stats,"当前稿与最新版相同，已自动与上一版对比。");
  append(stats,"strong",ppt?rows.filter(r=>r.a).length+" 页 → "+rows.filter(r=>r.b).length+" 页":changed.length+" 段有变化");
  const labels={edit:"修改",move:"移页",add:"新增",remove:"删除",same:"未变"};
  for(const k of ["edit","add","remove","move"]){
    const n=changed.filter(r=>r.kind===k).length;
    if(n)append(stats,"span",labels[k]+" "+n,"tag "+k);
  }
  if(!ppt)note(stats,"按正文段落对齐 · 不含图片、批注和版式变化。");
  if(!changed.length){
    note(stats,different?"文件内容不同，未检测到上述范围内的变化。":"这两个版本的文件完全相同。");
    if(log.length>1&&selection.base===log[0].id&&selection.target==="saved")
      button(stats,"对比最近两次提交",()=>{selection={base:log[1].id,target:log[0].id};pair=null;render();compare().catch(failed);},"link");
  }
  if(ppt){slideReview(review,shown,changed,labels);return;}
  limit=limit||80;
  const slice=shown.slice(0,limit);
  for(const row of slice){
    const block=append(review,"section","","revision "+row.kind);
    const line=box(block,"line");
    append(line,"strong",(row.kind==="same"?"":labels[row.kind]+" · ")+(row.a?"第 "+row.a.num+" "+unit:"")+(row.a&&row.b?" → ":"")+(row.b?"第 "+row.b.num+" "+unit:"")+(row.moved&&row.kind!=="move"?" · 已移页":""));
    const saved=selection.target==="saved"?row.b:selection.base==="saved"?row.a:null;
    if(saved&&!doc.dirty&&!host)button(line,"定位",()=>locate(saved),"link");
    const cols=box(block,"sides");
    for(const old of [true,false]){
      const part=old?row.a:row.b,other=old?row.b:row.a;
      const side=box(cols,old?"before":"after");
      append(side,"small",old?"修改前":"修改后");
      if(!part){note(side,"—");continue;}
      textDiff(append(side,"p",""),part.text,other?.text,old?"remove":"add");
    }
  }
  if(shown.length>limit)button(review,"继续查看 · 还有 "+(shown.length-limit)+" "+unit,()=>{
    const y=host?scroller.scrollTop:window.scrollY;limit+=80;display();scroller.scrollTo(0,y);
  },"block");
}
const navigation=root.querySelector("nav");
for(const [id,label] of Object.entries(ui.tabs))button(navigation,label,()=>jump(id)).dataset.page=id;
const actionButton=button(navigation,"",()=>jump(actionButton.dataset.action),"version-action");
function reconnect(){if(!writing){wakeRequested=true;return refresh(true);}}
el("refresh").onclick=reconnect;
if(!host)el("copyAI").onclick=()=>window.HakurouCopyAI.run(window.Application||window.wps,el("copyAI"),doc.path);
refresh();
// Saved can transition true -> false -> true between WPS polls. A cheap
// stat keeps the creation form current without running Git every second.
let checking=false;
const timer=setInterval(async()=>{
  if(document.hidden||writing||checking)return;
  await refresh();
  if(loading||writing||page!=="commit"||!details?.fileStamp||doc.dirty)return;
  const previous=details,stamp=seq,ref=doc.path;
  checking=true;
  try{
    const args={action:"fileStamp"};
    const result=host?await host.request(ref,args,false):await call(ref,args,AbortSignal.timeout?.(4000));
    if(stamp===seq&&details===previous&&!writing&&page==="commit"&&result.fileStamp&&
       result.fileStamp!==previous.fileStamp)await refresh(true);
  }catch(_){/* A transient save or service restart can be retried next tick. */}
  finally{checking=false;}
},1000);
return ()=>{clearInterval(timer);seq++;pending=null;controller?.abort();imageRequest?.abort();rendered.clear();};
};
if(document.body?.hasAttribute("data-hakurou-panel"))window.mountHakurouVersions(document);
