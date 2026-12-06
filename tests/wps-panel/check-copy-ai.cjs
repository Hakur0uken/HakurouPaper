// Test the offline bundles without reading or changing the user's clipboard.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const {chromium}=require("playwright-core");
const {build,home,version,addons}=require("./setup.cjs");
async function main(){
  const stage=fs.mkdtempSync(path.join(home,"review-"));
  let browser;
  try{
    build(stage,"http://127.0.0.1:60158/"+require("node:crypto").randomBytes(24).toString("hex")+"/",new Map(),process.argv[2]);
    browser=await chromium.launch({channel:"msedge",headless:true});
    for(const [addon,type] of addons){
      const dir=path.join(stage,addon,addon+"_"+version);
      const file=f=>pathToFileURL(path.join(dir,f)).href;
      const page=await browser.newPage({viewport:{width:265,height:640}});
      const errors=[];page.on("pageerror",e=>errors.push(e.message));
      const name="方案 A & B (终稿) "+(type==="wps"?".docx":".pptx");
      const full="E:\\文档与演示\\多窗口\\"+name;
      const ref='Hakurou Paper｜优先用 Hakurou Skills（hakurou-skills），通过 WPS COM 连接已打开的 "'+full+'"，勿直接写盘。改前有未保存内容先问我，查当前稿的本地版本，缺则补建，改后有变化再保存并留一版，不上传。';
      await page.addInitScript(({type,full,name})=>{
        const doc=window.fixture={Name:name,FullName:full,Path:"E:\\文档与演示\\多窗口",Saved:false,ReadOnly:false};
        window.Application=type==="wps"?{ActiveDocument:doc}:{ActivePresentation:doc};
        window.copies=[];window.alerts=[];window.manual=[];
        window.alert=s=>alerts.push(s);
        window.prompt=(s,value)=>manual.push(value);
        window.fetch=()=>{throw Error("Test offline")};
        document.execCommand=cmd=>{
          if(cmd!=="copy"||document.activeElement!==document.querySelector("textarea"))throw Error("bad selection");
          const data=new DataTransfer();
          document.dispatchEvent(new ClipboardEvent("copy",{clipboardData:data,cancelable:true}));
          copies.push([data.types,data.getData("text/plain")]);return true;
        };
        Object.defineProperty(navigator,"clipboard",{value:{writeText:async s=>{copies.push([["text/plain"],s]);}}});
      },{type,full,name});
      await page.goto(file("index.html"));
      assert.match(fs.readFileSync(path.join(dir,"ribbon.xml"),"utf8"),/id="copyAI" label="复制给 AI"/);
      assert.ok(fs.existsSync(path.join(dir,"images/copyAI.svg")));
      const result=await page.evaluate(async()=>{
        const action=()=>HakurouAction({Id:"copyAI"});
        const icon=HakurouImage({Id:"copyAI"}),original={...fixture};
        action();const intact=JSON.stringify(original)===JSON.stringify(fixture);
        fixture.Saved=true;fixture.ReadOnly=-1;action();
        fixture.ReadOnly=0;
        for(const bad of ["https://example.com/cloud.docx","E:\\foo\nbar.pptx","E:\\a.docx\u2028abc.pptx","E:\\test.exe"]){
          fixture.FullName=bad;action();
        }
        fixture.Path="";action();
        const app=window.Application;window.Application={};action();window.Application=app;
        Object.assign(fixture,original);
        fixture.FullName="D:\\另一份\\"+original.Name;
        document.execCommand=()=>false;await HakurouCopyAI.run(app);
        navigator.clipboard.writeText=()=>Promise.reject(Error("denied"));
        const ok=await HakurouCopyAI.run(app);
        return {icon,intact,copies,manual,alerts,ok,remaining:document.querySelectorAll("textarea").length};
      });
      assert.equal(result.icon,"images/copyAI.svg");assert.ok(result.intact);
      assert.deepEqual(result.copies[0],[["text/plain"],ref]);
      for(const [,line] of result.copies){
        assert.match(line,/^Hakurou Paper.*Hakurou Skills（hakurou-skills）.*WPS COM/);
        assert.doesNotMatch(line,/[\r\n\u2028\u2029]/);
      }
      assert.equal(result.copies.length,3);assert.match(result.copies[1][1],/只读.*仅查看/);
      assert.doesNotMatch(result.copies[1][1],/补建|留一版/);
      assert.equal(result.copies[2][1],ref.replace("E:\\文档与演示\\多窗口","D:\\另一份"));
      assert.equal(result.alerts.length,6);assert.deepEqual(result.manual,[result.copies[2][1]]);
      assert.equal(result.ok,false);assert.equal(result.remaining,0);
      await page.goto(file("panel.html"));
      assert.equal(await page.locator(".addon-version").innerText(),"v"+version);
      await page.locator("#copyAI").click({timeout:4000});
      assert.equal(await page.locator("#copyAI").innerText(),"已复制");
      assert.deepEqual(await page.evaluate(()=>copies),[[["text/plain"],ref]]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await page.evaluate(()=>{fixture.FullName="E:\\changed.pptx";document.querySelector("#copyAI").click();return copies.length===1&&alerts[0].includes("切换");}));
      assert.deepEqual(errors,[]);
      console.log(addon,version,"PASS: one line, dirty/read-only, switched tabs, unsafe paths, blocked clipboard, narrow panel");
      await page.close();
    }
  }finally{
    await browser?.close();
    if(path.dirname(stage)===home&&/^review-[a-zA-Z0-9_-]{6}$/.test(path.basename(stage)))fs.rmSync(stage,{recursive:true,force:true,maxRetries:4});
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
