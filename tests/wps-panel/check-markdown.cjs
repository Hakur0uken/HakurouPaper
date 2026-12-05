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
      const file="C:/demo/manuscript.md";
      const history=["修改摘要与样本量","整理实验初稿"].map((message,i)=>({
        message,id:"v"+i,shortId:["59bb7f2","a85fcae"][i],timestamp:"2026-12-05T10:08:00",authorName:"Hakurou"
      }));
      Object.assign(platform.versionControl,{
        inspectGit:async()=>({available:true}),
        inspectRepository:async()=>({isRepository:true,documentScope:{documentPath:file}}),
        getChanges:async()=>[],getHistory:async()=>history,inspectIdentity:async()=>({nickname:"Hakurou"})
      });
      Object.assign(platform.remoteGit,{accounts:async()=>({accounts:[],credentialStorageAvailable:true}),inspect:async()=>({isRepository:true,remotes:[]})});
      const app=createRoot(document.querySelector("aside"));
      window.renderLang=lang=>app.render(<VersionControlWorkspace document={{path:file,assetFolder:null,isDirty:false}}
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
    await page.setContent('<aside class="feature-sidebar" style="width:340px"></aside>');
    const content=ext=>outputFiles.find(f=>f.path.endsWith(ext)).text;
    await page.addStyleTag({content:content(".css")});
    await page.addScriptTag({type:"module",content:content(".js")});
    const nav=page.locator(".version-tabs");
    await page.locator(".version-history-item").first().waitFor();
    assert.deepEqual(await nav.locator("[aria-pressed]").allTextContents(),["历史","同步"]);
    const tab=nav.locator("[aria-pressed=true]");
    assert.equal(await tab.evaluate(t=>getComputedStyle(t).borderBottomColor),"rgb(84, 113, 90)");
    await page.locator("aside").screenshot({path:path.join(process.env.PAPER_PANEL_QA,"markdown-panel.png")});
    await page.locator(".version-history-item").last().click();
    assert.equal(await page.evaluate(()=>window.selected),"v1");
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
    console.log("PASS: Markdown history, review, create, sync, Chinese and English widths");
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
