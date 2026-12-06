import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../skills/hakurou-skills/scripts/office-version.mjs";

const file="C:\\论文 [A]\\答辩 初稿.pptx";
const clean={location:file,dirty:false,readOnly:false};
const state={state:"pinned",repo:{isRepository:true,hasCommits:true},nickname:"林"};
function store(data=state){
  const calls=[];
  return {calls,async send(doc,q){
    assert.equal(doc,file);
    calls.push(q);
    if(q.action==="inspect")return data;
    if(q.action==="history")return {repo:data.repo,historyAvailable:true,records:[{id:"id"}],more:false};
    if(q.action==="commit"||q.action==="init")return {message:"ok"};
    throw Error("unexpected action");
  }};
}
const create=["create",file,"--message","补充答辩说明"];
test("Skill version is available without Paper or a document",async()=>{
  assert.equal(await run(["--version"],assert.fail,assert.fail),"hakurou-skills 0.10.1-beta.3");
});
const current={...state,canPanelCommit:true,documentChanged:true};
test("before and after: add an unversioned document, reuse matching content, then record one revision",async()=>{
  let modified=true, checks=0;
  const versions=[];
  async function send(doc,q){
    assert.equal(doc,file);
    if(q.action==="inspect")return {...current,documentChanged:modified};
    if(q.action==="history")return {historyAvailable:true,records:versions.slice().reverse()};
    assert.deepEqual(q,{action:"panelCommit",state:"pinned",saved:true,nickname:"林",message:create[3]});
    assert.ok(modified);
    modified=false;
    const id="file-"+versions.length;
    versions.push({id});
    return {commitId:id};
  }
  const checkpoint=()=>run(create,send,()=>{checks++;return clean});
  assert.equal((await checkpoint()).commitId,"file-0");
  const existing=await checkpoint();
  assert.equal(existing.created,false);assert.equal(existing.commitId,"file-0");
  modified=true;
  assert.equal((await checkpoint()).commitId,"file-1");
  assert.equal((await checkpoint()).created,false);
  assert.equal(versions.length,2);assert.equal(checks,4);
});
test("disk-only, first identity and legacy requests retain confirmation",async()=>{
  for(const [s,flags] of [[current,["--saved"]],[{...current,nickname:null},["--nickname","林"]],[{...current,canPanelCommit:false},[]]]){
    const {send,calls}=store(s);
    await run([...create,...flags],send,()=>clean);
    assert.deepEqual(calls.map(c=>c.action),["inspect","commit"]);
  }
});
test("never use unrelated HEAD or a stale inspection as a document version",async()=>{
  for(const records of [[],[{id:"older"}]]){
    let n=0;
    await assert.rejects(run(create,async(_,q)=>{
      if(q.action==="inspect")return {...current,documentChanged:false,state:String(++n)};
      assert.equal(q.action,"history");
      return {records,historyAvailable:true};
    },()=>clean),/未找到|已变化/);
  }
});
test("only ask the host for one local commit with the inspected state",async()=>{
  const {send,calls}=store();
  await run(create,send,()=>clean);
  assert.deepEqual(calls,[{action:"inspect"},{action:"commit",saved:true,state:"pinned",message:"补充答辩说明",nickname:"林"}]);
});
test("refuse dirty, read-only, ambiguous and switched windows",async()=>{
  for(const check of [()=>({...clean,dirty:true}),()=>({...clean,readOnly:true}),()=>({...clean,location:"C:\\其他\\答辩 初稿.pptx"}),()=>{throw Error("ambiguous")}]) {
    const {send,calls}=store(current);
    await assert.rejects(run(create,send,check));
    assert.deepEqual(calls,[{action:"inspect"}]);
  }
});
test("creation does not silently initialize or choose a new profile",async()=>{
  for(const s of [{...state,nickname:null},{...state,repo:{isRepository:false}}]){
    const {send,calls}=store(s);
    await assert.rejects(run([...create,"--saved"],send));
    assert.deepEqual(calls,[{action:"inspect"}]);
  }
});
test("explicit saved copy, initial nickname and first-time setup are separate",async()=>{
  const first=store({...state,repo:{isRepository:false}});
  await run(["init",file,"--saved"],first.send);
  assert.deepEqual(first.calls.map(c=>c.action),["inspect","init"]);
  const next=store({...state,nickname:null});
  await run([...create,"--nickname","作者","--saved"],next.send,()=>assert.fail());
  assert.equal(next.calls[1].nickname,"作者");
});
test("cancellation does not trigger a second mutation",async()=>{
  const {send,calls}=store();
  await assert.rejects(run(create,async(d,q)=>{const r=await send(d,q);if(q.action==="commit")throw Error("cancel");return r},()=>clean),/cancel/);
  assert.deepEqual(calls.map(x=>x.action),["inspect","commit"]);
});
test("history is paged and dangerous or malformed requests never reach the host",async()=>{
  const {calls,send}=store();
  const h=await run(["history",file,"--offset","24"],send);
  assert.equal(h.records.length,1);
  for(const args of [["push",file],["create",file],["create",file,"--message","  "],["history","https://cloud/file.docx"],["status","C:\\notes.md"],["history",file,"--offset","-1"],[...create,"--push"]]){
    await assert.rejects(run(args,send));
  }
  assert.deepEqual(calls,[{action:"history",offset:24}]);
});
