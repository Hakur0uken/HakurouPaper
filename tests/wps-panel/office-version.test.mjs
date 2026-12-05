import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../../skills/hakurou-paper/scripts/office-version.mjs";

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
test("only ask the host for one local commit with the inspected state",async()=>{
  const {send,calls}=store();
  await run(create,send,()=>clean);
  assert.deepEqual(calls,[{action:"inspect"},{action:"commit",saved:true,state:"pinned",message:"补充答辩说明",nickname:"林"}]);
});
test("refuse dirty, read-only, ambiguous and switched windows",async()=>{
  for(const check of [()=>({...clean,dirty:true}),()=>({...clean,readOnly:true}),()=>({...clean,location:"C:\\其他\\答辩 初稿.pptx"}),()=>{throw Error("ambiguous")}]) {
    const {send,calls}=store();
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
