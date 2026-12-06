// Local pilot. Use the WPS SDK's offline publishing page and WPS's own installer.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {execFileSync}=require("node:child_process"), {randomBytes}=require("node:crypto");
const {chromium}=require("playwright-core");
const packages=path.join(__dirname,"tooling","node_modules");
const sdk=path.join(packages,"wpsjs","src","lib");
const home=path.join(process.env.LOCALAPPDATA,"com.hakurou.paper.wps-versions");
const addons=[["HakurouPaperWriter","wps"],["HakurouPaperSlides","wpp"]];
const version="0.2.15";
const icons=["history","changes","full","commit","push","fetch","copyAI"].map(id=>"images/"+id+".svg");
const assets=["ribbon.xml","index.html","main.js","copy-ai.js","panel.html","panel.css","compare.js","panel.js",...icons];
const current=a=>a.online==="false"&&a.version===version;
const ready=a=>current(a)&&[...assets,"pair.js","version-ui.js","images/hakurou.png"]
  .every(f=>fs.existsSync(path.join(process.env.APPDATA,"kingsoft","wps","jsaddons",a.name+"_"+a.version,f)));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function status(){
  const res=await fetch("http://127.0.0.1:58890/publishlist",{method:"POST",signal:AbortSignal.timeout(5000),redirect:"error"});
  const records=await res.json();
  if(res.ok&&records===null)return []; // WPS 1.0.3 returns null before the first installation.
  if(!Array.isArray(records))throw Error("WPS 未返回加载项列表");
  return records.filter(a=>addons.some(([name,type])=>a.name===name&&a.addonType===type)&&a.enable!=="false");
}
const report=items=>console.log("Hakurou 已启用组件",items.map(a=>[a.name,a.version,a.online==="false"?"offline":"online",current(a)?ready(a)?"文件就绪":"等待下载":"旧版"]));
function pendingPackages(items){
  const routes=new Map();
  for(const item of items.filter(a=>current(a)&&!ready(a))){
    const u=new URL(item.url);
    if(u.origin!=="http://127.0.0.1:60158"||!/^\/[a-f0-9]{48}\/HakurouPaper(Writer|Slides)\.7z$/.test(u.pathname)||
      !u.pathname.endsWith("/"+item.name+".7z")||u.search||u.hash)continue;
    for(const folder of fs.readdirSync(home).filter(f=>/^offline-[a-zA-Z0-9_-]+$/.test(f))){
      const dir=path.join(home,folder),manifest=path.join(dir,"sdk","publishlist.json");
      if(!fs.existsSync(manifest))continue;
      const entry=JSON.parse(fs.readFileSync(manifest,"utf8"))[item.name];
      if(entry?.url!==item.url||entry.version!==item.version)continue;
      const archive=path.join(dir,item.name,"wps-addon-build",item.name+".7z");
      if(fs.existsSync(archive))routes.set(u.pathname,fs.readFileSync(archive));
    }
    if(!routes.has(u.pathname))throw Error("找不到此电脑登记的原离线包。请核对配对信息，勿复制其他设备的文件。");
  }
  return routes;
}
// Bind the launcher at installation, never from a document, URL or HTTP reply.
function paperPath(file){
  const target=file??path.resolve(__dirname,"../../src-tauri/target/release/hakurou-paper.exe");
  const local=p=>/^[a-z]:\\[^:"<>|?*\x00-\x1f]+\\hakurou-?paper\.exe$/i.test(p);
  if(!local(target)||!fs.existsSync(target)||!fs.statSync(target).isFile()||!local(fs.realpathSync.native(target)))
    throw Error("请用 --paper 指定本机新版 HakurouPaper.exe 的完整路径。");
  return fs.realpathSync.native(target);
}
function build(base,url,files,executable){
  // Removing an add-in must work after the desktop app has been uninstalled.
  const paper=executable===null?"":paperPath(executable);
  const key=fs.readFileSync(path.join(home,"wps-versions-v2.key"),"utf8");
  if(!/^[a-zA-Z0-9+/]{43}=$/.test(key))throw Error("请先启动 Paper 侧栏试用版");
  const lib=path.join(base,"sdk");
  fs.mkdirSync(path.join(lib,"res"),{recursive:true});
  for(const f of ["util.js","build.js","publish.js","res/publish.html"])
    fs.copyFileSync(path.join(sdk,f),path.join(lib,f));
  for(const [name,addonType] of addons){
    const cwd=path.join(base,name), folder=name+"_"+version;
    const archive=path.join(cwd,"wps-addon-build",name+".7z");
    fs.mkdirSync(path.join(cwd,folder),{recursive:true});
    fs.mkdirSync(path.dirname(archive));
    fs.writeFileSync(path.join(cwd,"package.json"),JSON.stringify({name,addonType,version,scripts:{}}));
    fs.mkdirSync(path.join(cwd,folder,"images"));
    // Bind the product to the installed WPS host, even before a file is opened.
    const product=addonType==="wps"?"Hakurou Word":"Hakurou PPT";
    for(const f of assets){
      const shared=["panel.js","compare.js","panel.html","panel.css"].includes(f);
      const src=path.join(__dirname,shared?"../../src/features/office/versions":"desktop",f),dest=path.join(cwd,folder,f);
      if(f==="panel.css"){
        const controls=path.resolve(__dirname,"../../src/features/version-control/versionControls.css");
        fs.writeFileSync(dest,fs.readFileSync(src,"utf8")+"\n"+fs.readFileSync(controls,"utf8"));
      }else if(["index.html","main.js","panel.html"].includes(f))
        fs.writeFileSync(dest,fs.readFileSync(src,"utf8").replaceAll("Hakurou Paper",product).replaceAll("__ADDON_VERSION__",version));
      else fs.copyFileSync(src,dest);
    }
    fs.copyFileSync(path.resolve(__dirname,"../../src-tauri/icons/32x32.png"),path.join(cwd,folder,"images","hakurou.png"));
    const labels=require("../../src/features/version-control/versionLabels.json").zh;
    fs.writeFileSync(path.join(cwd,folder,"version-ui.js"),"window.HakurouVersionUI="+JSON.stringify(labels)+";");
    fs.writeFileSync(path.join(cwd,folder,"pair.js"),"const PAPER_DEVICE_KEY="+JSON.stringify(key)+";\nconst PAPER_LAUNCH_PATH="+JSON.stringify(paper)+";");
    execFileSync(require(path.join(packages,"7zip-bin")).path7za,["a","-t7z",archive,folder],{cwd,windowsHide:true,stdio:"pipe"});
    execFileSync(process.execPath,["-e","require('../sdk/publish.js')({serverUrl:process.env.PAPER_INSTALL_URL})"],{
      cwd,windowsHide:true,env:{...process.env,NODE_PATH:packages,PAPER_INSTALL_URL:url},stdio:"pipe"});
    files.set(name+".7z",fs.readFileSync(archive));
    const html=fs.readFileSync(path.join(cwd,"wps-addon-publish","publish.html"),"utf8")
      .replaceAll("http://localhost:58890/", "http://127.0.0.1:58890/")
      .replace("curList.forEach(", "(curList || []).forEach(");
    files.set("publish.html",Buffer.from(html));
  }
}
async function main(){
  const mode=process.argv[2];
  const selected=process.argv.includes("--slides-only")?addons.filter(([,type])=>type==="wpp"):addons;
  const readSelected=async()=> (await status()).filter(a=>selected.some(([name])=>a.name===name));
  const before=await readSelected();
  report(before);
  if(mode==="--status")return;
  if(!["--install","--remove","--resume"].includes(mode))throw Error("选择 --status、--install、--resume 或 --remove");
  const remove=mode==="--remove";
  if(before.some(a=>!/^http:\/\/127\.0\.0\.1:60158\/[a-f0-9]{48}\/HakurouPaper(Writer|Slides)\.7z$/.test(a.url)||
    !["0.1.0","0.2.0","0.2.1","0.2.2","0.2.3","0.2.4","0.2.5","0.2.6","0.2.7","0.2.8","0.2.9","0.2.10","0.2.11","0.2.12","0.2.13","0.2.14",version].includes(a.version)||a.online!=="false"))throw Error("发现不同来源或版本的同名组件，请先核对，未改动。");
  if(remove&&!before.length || !remove&&before.filter(ready).length===selected.length)return;
  const previous=remove?new Map():pendingPackages(before);
  const resume=mode==="--resume"||!remove&&before.filter(current).length===selected.length;
  if(resume&&!previous.size){console.log("没有等待下载的新版组件。");return;}
  const files=new Map(), prefix="/"+randomBytes(24).toString("hex")+"/";
  const server=http.createServer((req,res)=>{
    const file=previous.has(req.url)?path.basename(req.url):req.url.startsWith(prefix)?req.url.slice(prefix.length):"";
    if(req.headers.host!=="127.0.0.1:"+server.address().port||!["GET","HEAD"].includes(req.method)||(!files.has(file)&&!previous.has(req.url))){
      res.writeHead(404).end();return;
    }
    const body=previous.get(req.url)||files.get(file);
    res.writeHead(200,{"Content-Type":file.endsWith(".7z")?"application/x-7z-compressed":"text/html; charset=utf-8","Content-Length":body.length,"Cache-Control":"no-store","Referrer-Policy":"strict-origin"});
    res.end(req.method==="HEAD"?undefined:body);
    console.log("本机请求",req.method,file);
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(60158,"127.0.0.1",resolve)});
  console.log("本机安装页 http://127.0.0.1:60158");
  const url="http://127.0.0.1:"+server.address().port+prefix;
  let browser;
  try{
    if(resume){
      console.log("正在恢复下载，请在 8 分钟内启动 WPS 文字和演示。");
      const done=()=>before.filter(current).every(ready);
      for(let i=0;i<480&&!done();i++)await wait(1000);
      report(before);
      if(!done())throw Error("等待下载超时。请检查 WPS 组件状态。");
      return;
    }
    const paper=remove?null:paperPath(process.argv[3]==="--paper"?process.argv[4]||"":undefined);
    build(fs.mkdtempSync(path.join(home,"offline-")),url,files,paper);
    browser=await chromium.launch({channel:"msedge",headless:true});
    const page=await browser.newPage();
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());
      if(u.href.startsWith(url)||(["localhost","127.0.0.1"].includes(u.hostname)&&u.port==="58890"&&u.protocol==="http:"))return route.continue();
      return route.abort();
    });
    page.on("dialog",async d=>{
      if(d.type()==="alert"){console.log("WPS",d.message().slice(0,50));await d.dismiss();}
      else await d.dismiss();
    });
    page.on("response",r=>{const u=new URL(r.url());if(u.port==="58890")console.log("WPS 服务",u.pathname,r.status())});
    page.on("pageerror",e=>console.log("安装页面",e.message.slice(0,90)));
    await page.goto(url+"publish.html");
    await page.waitForFunction(()=>document.querySelectorAll(".addonItem").length>=2,null,{timeout:10000});
    for(const [name,type] of selected){
      const existing=before.find(a=>a.name===name);
      if(remove?!existing:existing&&current(existing))continue;
      const done=async()=>{const item=(await status()).find(a=>a.name===name);return remove?!item:!!item&&current(item)};
      const pending=page.waitForResponse(r=>new URL(r.url()).pathname==="/deployaddons/runParams"&&r.request().method()==="POST",{timeout:30000}).catch(()=>null);
      await page.evaluate(({name,type,existing,remove,version})=>{
        const elem=Array.from(document.querySelectorAll(".addonItem")).find(item=>item.wpsaddon&&item.wpsaddon.name===name&&item.wpsaddon.addonType===type);
        if(!elem||elem.wpsaddon.online!=="false")throw Error("加载项身份不符");
        if(remove && !existing.url.startsWith("http://127.0.0.1:60158/"))throw Error("非本次试用组件");
        if(!remove&&elem.wpsaddon.version!==version)throw Error("发布页未指向新版，请检查安装包。");
        WpsAddonHandleEx(remove?existing:elem.wpsaddon,remove?"disable":"enable");
      },{name,type,existing,remove,version});
      const resp=await pending;
      if(!resp)throw Error("WPS 安装服务未返回结果，请检查本机 WPS 授权提示。");
      console.log(name,resp.status(),(await resp.text()).slice(0,65));
      if(resp.status()===503||resp.ok()&&!await done()) {
        // On current personal WPS, an interactive permission prompt can outlive
        // the HTTP request. Do not resubmit or answer a security prompt.
        console.log("正在等待 WPS 确认。请核对组件名和来源。");
        for(let i=0;i<150;i++){
          if(await done())break;
          await wait(1000);
        }
      }
      if(!await done())break;
      await wait(500);
    }
    await wait(2000);
    const after=await readSelected();report(after);
    if(!remove&&after.some(current)){
      const installed=()=>after.filter(current).every(ready);
      if(!installed())console.log(selected.length===1?"请在 5 分钟内重开 WPS 演示，以便下载新版组件。":"请在 5 分钟内打开 WPS 文字和演示，以便下载新版组件。");
      for(let i=0;i<300&&!installed();i++)await wait(1000);
      console.log("离线文件已就绪",installed());
      if(!installed())throw Error("登记已完成，离线包尚未全部下载。请运行 resume-download.cjs 并打开 WPS 文字和演示。");
    }
    if(remove?after.length!==0:after.filter(current).length!==selected.length)throw Error("WPS 未确认全部新版组件状态，稍后可再次检查。");
  }finally{
    if(browser)await browser.close();
    server.close();
  }
}
module.exports={build,version,home,addons,main,pendingPackages,ready};
if(require.main===module)main().catch(e=>{console.error(e.stderr?.toString().slice(0,450)||e.message);process.exitCode=1});
