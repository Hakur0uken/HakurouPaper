// Render the real React sidebar with in-memory repository data. No live documents.
const {build}=require("esbuild");
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const path=require("node:path");
async function main(){
  const {outputFiles}=await build({
    write:false,bundle:true,outdir:"out",jsx:"automatic",format:"esm",loader:{".woff2":"empty",".woff":"empty",".ttf":"empty"},
    stdin:{resolveDir:process.cwd(),loader:"tsx",contents:`
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {VersionControlWorkspace} from "./src/features/version-control/VersionControlWorkspace";
      import {uiText} from "./src/i18n";
      import {platform} from "./src/platform";
      import "./src/hakurou.css";
      const history=Array.from({length:65},(_,i)=>({
        message:["合并审阅意见","修改摘要与样本量","补充讨论部分","整理实验初稿"][i] ?? "修订 "+(65-i),
        id:"v"+i,shortId:(0x59bb7f2-i).toString(16),timestamp:"2026-12-05T10:08:00",authorName:"Hakurou",
        parentIds:i===0 ? ["v2","v1"] : i===1 ? ["v3"] : i===64 ? [] : ["v"+(i+1)]
      }));
      window.calls=[];
      window.snapshot="one";
      Object.assign(platform.versionControl,{
        inspectGit:async()=>({available:true}),
        inspectRepository:async({documentPath})=>({isRepository:true,documentScope:{documentPath}}),
        getChanges:async()=>[],inspectIdentity:async()=>({nickname:"Hakurou"}),
        getHistory:async({documentPath,skip,limit,graph})=>{
          window.calls.push([skip,limit,graph]);
          if(window.failOnce){window.failOnce=false;throw new Error("retry test");}
          if(window.delayOnce) {
            window.delayOnce=false;
            await new Promise(resolve=>window.resume=resolve);
          }
          const versions=documentPath.endsWith("other.md") ? [history[64]] : history;
          return {versions:versions.slice(skip,skip+limit),hasMore:skip+limit<versions.length,
            snapshot:window.snapshot,refs:{v0:["HEAD","main"],v1:["review"]}};
        }
      });
      Object.assign(platform.remoteGit,{accounts:async()=>({accounts:[],credentialStorageAvailable:true}),inspect:async()=>({isRepository:true,remotes:[]})});
      const app=createRoot(document.querySelector("aside"));
      window.renderLang=(lang,file="C:/demo/manuscript.md")=>app.render(<VersionControlWorkspace document={{path:file,assetFolder:null,isDirty:false}}
        text={uiText[lang]} onOpenVersionHistoryComparison={v=>window.selected=v.id}
        showRevisionChanges={false} onShowRevisionChangesChange={()=>{}}/>);
      window.renderLang("zh");
    `}
  });
  const browser=await chromium.launch({channel:"msedge",headless:true});
  try{
    const page=await browser.newPage({locale:"zh-CN"});
    page.setDefaultTimeout(5000);
    page.on("pageerror",e=>console.error(e.message));
    await page.setContent('<aside class="feature-sidebar" style="width:340px;height:610px"></aside>');
    const content=ext=>outputFiles.find(f=>f.path.endsWith(ext)).text;
    await page.addStyleTag({content:content(".css")});
    await page.addScriptTag({type:"module",content:content(".js")});
    const nav=page.locator(".version-tabs");
    await page.locator(".version-history-item").first().waitFor();
    assert.deepEqual(await nav.locator("[aria-pressed]").allTextContents(),["历史","同步"]);
    const tab=nav.locator("[aria-pressed=true]");
    assert.equal(await tab.evaluate(t=>getComputedStyle(t).borderBottomColor),"rgb(84, 113, 90)");
    await page.locator("aside").screenshot({path:path.join(process.env.PAPER_PANEL_QA,"markdown-panel.png")});
    const items=page.locator(".version-history-item");
    const scrollEnd=()=>page.locator("aside").evaluate(node=>node.scrollTop=node.scrollHeight);
    assert.equal(await items.count(),30);
    await page.evaluate(()=>window.failOnce=true);
    await scrollEnd();
    await page.getByText("retry test").waitFor();
    assert.equal(await items.count(),30);
    await page.getByRole("button",{name:"重试"}).click();
    await items.nth(59).waitFor();
    assert.equal(await items.count(),60);
    await scrollEnd();
    await items.nth(64).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls),[[0,30,false],[30,30,false],[30,30,false],[60,30,false]]);
    assert.equal(await items.count(),65);
    await items.last().click();
    assert.equal(await page.evaluate(()=>window.selected),"v64");
    await page.getByRole("button",{name:"演化图"}).click();
    const rows=page.locator(".history-graph-row");
    await rows.first().waitFor();
    assert.equal(await rows.count(),30);
    assert.equal(await rows.first().locator("path").count(),2);
    assert.equal(await rows.nth(1).locator("path").count(),3);
    assert.equal(await rows.nth(3).locator("path").count(),3);
    assert.equal(await rows.nth(3).locator("circle").first().getAttribute("cx"),"8");
    await rows.nth(1).click();
    assert.equal(await page.evaluate(()=>window.selected),"v64");
    await page.locator("aside").screenshot({path:path.join(process.env.PAPER_PANEL_QA,"markdown-graph.png")});
    await scrollEnd();
    await rows.nth(59).waitFor();
    await page.evaluate(()=>window.snapshot="two");
    await scrollEnd();
    await page.getByText("版本历史已更新，请重新加载。").waitFor();
    assert.equal(await rows.count(),60);
    await page.locator(".history-footer button").click();
    await rows.first().waitFor();
    assert.equal(await rows.count(),30);
    await page.getByRole("button",{name:"列表",exact:true}).click();
    await items.first().waitFor();
    await page.evaluate(()=>window.delayOnce=true);
    await scrollEnd();
    await page.waitForFunction(()=>!!window.resume);
    await page.evaluate(()=>window.renderLang("zh","C:/demo/other.md"));
    await page.getByText("修订 1",{exact:true}).waitFor();
    await page.evaluate(()=>window.resume());
    assert.equal(await items.count(),1);
    await page.evaluate(()=>window.renderLang("zh"));
    await items.nth(29).waitFor();
    await nav.locator(".version-action").click();
    assert.ok(await page.locator(".version-create-card").isVisible());
    await nav.locator(".version-action").click();
    await page.getByRole("button",{name:"查看对比"}).click();
    assert.equal(await page.evaluate(()=>window.selected),"v0");
    await nav.locator("[data-page=sync]").click();
    assert.equal(await tab.innerText(),"同步");
    assert.ok(!await page.locator(".version-create-card").isVisible());
    for(const lang of ["zh","en"]){
      await page.evaluate(lang=>window.renderLang(lang),lang);
      await nav.getByText(lang==="zh"?"历史":"History",{exact:true}).waitFor();
      for(const width of [244,286,340]){
        await page.locator("aside").evaluate((node,w)=>node.style.width=w+"px",width);
        assert.ok(await nav.evaluate(n=>n.scrollWidth<=n.clientWidth),lang+" "+width);
        await nav.locator(".version-action").click();
        assert.ok(await nav.evaluate(n=>n.scrollWidth<=n.clientWidth),lang+" back "+width);
        await nav.locator(".version-action").click();
      }
    }
    console.log("PASS: Markdown pagination, graph, stale requests, retry, review, create, sync and layout");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
