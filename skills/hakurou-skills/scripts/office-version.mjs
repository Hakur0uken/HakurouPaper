#!/usr/bin/env node
// Paper owns all Git writes. Only a verified open document can use direct local creation.
import { readFile } from "node:fs/promises";
import { randomBytes, webcrypto } from "node:crypto";
import { execFileSync } from "node:child_process";
import { resolve, join, win32 } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const usage = "office-version.mjs --version | history FILE [--offset N] | status FILE | init FILE [--saved] | create FILE --message TEXT [--nickname NAME] [--saved]";
const endpoint = "http://127.0.0.1:49338/paper/v2/versions";
const aad = Buffer.from("hakurou:wps:versions:v2");
async function send(document, params) {
  const dir = process.env.LOCALAPPDATA;
  if (process.platform !== "win32" || !dir) throw Error("需要 Windows 本机的 Hakurou Paper 版本服务。");
  const material = await readFile(join(dir,"com.hakurou.paper.wps-versions","wps-versions-v2.key"),"utf8")
    .catch(()=>{throw Error("请先启动支持 Office 版本管理的 Hakurou Paper。")});
  if (!/^[A-Za-z0-9+/]{43}=$/.test(material)) throw Error("本机配对信息无效。");
  const key = await webcrypto.subtle.importKey("raw",Buffer.from(material,"base64"),"AES-GCM",false,["encrypt","decrypt"]);
  const iv = randomBytes(12);
  const body = Buffer.from(JSON.stringify({...params,document,at:Math.floor(Date.now()/1000)}));
  const cipher = await webcrypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,body);
  let data;
  try {
    const response = await fetch(endpoint,{method:"POST",redirect:"error",credentials:"omit",
      body:Buffer.concat([iv,Buffer.from(cipher)]).toString("base64"),signal:AbortSignal.timeout(240000)});
    if(!response.ok)throw Error();
    const bytes=Buffer.from(await response.text(),"base64");
    const plain=await webcrypto.subtle.decrypt({name:"AES-GCM",iv:bytes.subarray(0,12),additionalData:iv},key,bytes.subarray(12));
    data=JSON.parse(Buffer.from(plain).toString("utf8"));
  } catch {throw Error("无法确认版本服务的响应。请检查 Hakurou Paper 是否运行，并先查历史再决定是否重试。")}
  if(data.error)throw Error(data.error);
  return data;
}

function checkOpen(file) {
  // Keep user paths out of the command source. The bridge only queries this exact document.
  const bridge=fileURLToPath(new URL("./office.ps1",import.meta.url));
  const ps="$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); & $env:HAKUROU_CHECK_BRIDGE -Path $env:HAKUROU_CHECK_FILE -Check | ConvertTo-Json -Compress";
  try {
    return JSON.parse(execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-STA","-Command",ps],
      {env:{...process.env,HAKUROU_CHECK_BRIDGE:bridge,HAKUROU_CHECK_FILE:file},timeout:25000,windowsHide:true,encoding:"utf8",stdio:["ignore","pipe","pipe"]}));
  } catch {throw Error("未能确认唯一打开的 Office 文档。请检查路径、窗口与桌面访问权限。若只需磁盘已保存稿，可明确指定 --saved。")}
}

export async function run(args, request=send, check=checkOpen) {
  const [action,file,...rest]=args;
  if(action==="--version"&&args.length===1)return "hakurou-skills 0.10.1-beta.3";
  if(!action||action==="--help")return usage;
  if(!["status","history","init","create"].includes(action)||!file)throw Error(usage);
  if(!/^[a-z]:[\\/]/i.test(file)||file.slice(2).includes(":")||/[\x00-\x1f]/.test(file)||!/\.(docx?|pptx?|wps|dps)$/i.test(file))throw Error("请指定本地 Word 或 PPT 文件的完整路径。");
  const document=win32.normalize(file);
  const options=new Map();
  while(rest.length){
    const flag=rest.shift();
    if(options.has(flag))throw Error(usage);
    if(flag==="--saved"&&["init","create"].includes(action)){options.set(flag,true);continue;}
    if(!(action==="history"&&flag==="--offset"||action==="create"&&["--message","--nickname"].includes(flag))||!rest.length)throw Error(usage);
    options.set(flag,rest.shift().trim());
  }
  if(action==="history"){
    const offset=options.get("--offset")??"0";
    if(!/^\d+$/.test(offset)||Number(offset)>1000000)throw Error(usage);
    const h=await request(document,{action,offset:Number(offset)});
    if(!h.repo||(!h.historyAvailable&&h.repo.isRepository&&h.repo.hasCommits))throw Error("无法读取此文档的版本历史。");
    return {document,repository:h.repo.isRepository,records:h.records,more:h.more};
  }
  const message=options.get("--message"),nickname=options.get("--nickname")||"";
  if(action==="create"&&(!message||message.length>160||/[\x00-\x1f]/.test(message)))throw Error("请提供 1–160 字的单行版本说明。");
  const s=await request(document,{action:"inspect"});
  if(!s.state||!s.repo)throw Error("无法核对当前仓库。");
  if(action==="status")return {document,repository:s.repo.repositoryRoot,branch:s.repo.currentBranch,nickname:s.nickname,hasCommits:s.repo.hasCommits,documentChanged:s.documentChanged};
  if(action==="init"&&s.repo.isRepository)throw Error("已启用版本管理。");
  if(action==="create"&&!s.repo.isRepository)throw Error("尚未启用版本管理。请先核对文档所在文件夹，再用 init。");
  const live=!options.has("--saved");
  if(live){
    const d=await check(document);
    if(!d?.location||win32.normalize(d.location).toLowerCase()!==document.toLowerCase()||d.readOnly!==false)
      throw Error("文档只读或已切换，请核对目标。");
    if(d.dirty!==false)throw Error("文档有未保存内容或无法确认保存状态。先询问用户是否保存，勿用 --saved 跳过。");
  }
  if(action==="init")return request(document,{action:"init",state:s.state,saved:true});
  if(s.documentChanged===false){
    // HEAD can belong to an unrelated file. An ignored file can also look clean.
    const h=await request(document,{action:"history",offset:0});
    const id=h.records?.[0]?.id;
    if(!h.historyAvailable||!id)throw Error("未找到当前文档的有效版本，请检查 Git 忽略规则和文档历史。");
    if((await request(document,{action:"inspect"})).state!==s.state)throw Error("文档或分支已变化，请重新核对。");
    return {created:false,commitId:id,message:"当前稿已有对应版本，已复用。"};
  }
  if(!s.nickname&&!nickname)throw Error("请用 --nickname 指定首次创建本地版本的提交昵称。");
  // panelCommit is the v2 direct single-file operation shared with WPS.
  // First identity selection and explicit disk-only requests still use the dialog.
  const direct=live&&s.canPanelCommit===true&&s.documentChanged===true&&!!s.nickname;
  return request(document,{action:direct?"panelCommit":"commit",state:s.state,saved:true,message,nickname:s.nickname||nickname});
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  run(process.argv.slice(2)).then(data=>console.log(typeof data==="string"?data:JSON.stringify(data,null,2)))
    .catch(e=>{console.error(e.message);process.exitCode=1;});
