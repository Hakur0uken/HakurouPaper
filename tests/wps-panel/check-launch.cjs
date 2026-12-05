// Edge simulates WPS' ShellExecute. The optional cold run launches only the
// explicitly supplied local test binary, never an argument from the page.
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {spawn}=require("node:child_process");
const {pathToFileURL}=require("node:url");
const {chromium}=require("playwright-core");
const {build,version,home}=require("./setup.cjs");

async function run(){
  const exe=fs.realpathSync.native(process.argv[2]);
  const cold=process.argv.includes("--cold");
  const stage=fs.mkdtempSync(path.join(home,"review-"));
  let browser,launches=0;
  try{
    build(stage,"http://127.0.0.1:60158/"+require("node:crypto").randomBytes(24).toString("hex")+"/",new Map(),exe);
    browser=await chromium.launch({channel:"msedge",headless:true});
    for(const ppt of [false,true]){
      const addon=ppt?"HakurouPaperSlides":"HakurouPaperWriter";
      const dir=path.join(stage,addon,addon+"_"+version);
      const page=await browser.newPage();
      const name="HakurouReview."+(ppt?"pptx":"docx");
      const doc={Name:name,Path:process.env.PAPER_PANEL_QA,FullName:path.join(process.env.PAPER_PANEL_QA,name),Saved:true};
      assert.ok(fs.existsSync(doc.FullName));
      await page.exposeFunction("paperLaunch",(file,args)=>{
        assert.equal(file,exe);assert.equal(args,"--wps-background");
        launches++;
        if(cold&&launches===1){
          const child=spawn(exe,[args],{detached:true,windowsHide:false,stdio:"ignore"});
          child.unref();
        }
      });
      await page.addInitScript(({doc,ppt})=>{
        window.Application=ppt?{ActivePresentation:doc}:{ActiveDocument:doc};
        (ppt?window.Application:(window.wps={})).OAAssist={ShellExecute:(file,args)=>window.paperLaunch(file,args)};
        window.Application.CreateTaskPane=url=>{window.pane=url;return {};};
      },{doc,ppt});
      await page.goto(pathToFileURL(path.join(dir,"index.html")).href);
      const url=await page.evaluate(()=>{HakurouAction({Id:"history"});return window.pane;});
      assert.equal(new URL(url).searchParams.get("wake"),"1");
      const service="http://127.0.0.1:49338/paper/v2/versions";
      let failures=cold?0:2;
      await page.route(service,route=>failures-->0?route.abort():route.continue());
      const before=launches;
      await page.goto(url);
      await page.waitForFunction(()=>document.querySelector("#result button")&&!document.querySelector("#notice.error"),null,{timeout:18000});
      assert.equal(launches-before,cold&&ppt?0:1);
      const after=launches;
      await page.reload();
      await page.waitForFunction(()=>document.querySelector("#result button")&&!document.querySelector("#notice.error"));
      assert.equal(launches,after);
      await page.unroute(service);
      await page.route(service,route=>route.fulfill({status:403,headers:{"Access-Control-Allow-Origin":"*"}}));
      await page.reload();
      await page.locator("#notice.error").waitFor();
      assert.match(await page.locator("#notice").innerText(),/配对/);
      assert.equal(launches,after);
      await page.unroute(service);
      await page.route(service,route=>route.abort());
      await page.goto(url.split("?")[0]);
      await page.locator("#notice.error").waitFor();
      assert.equal(launches,after);
      await page.close();
      console.log(addon,"PASS: wake, reuse, no launch on invalid key or passive load");
    }
  }finally{
    await browser?.close();
    if(path.dirname(stage)===home&&/^review-[a-zA-Z0-9_-]{6}$/.test(path.basename(stage)))
      fs.rmSync(stage,{recursive:true,force:true,maxRetries:5});
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
