// Run after npm run build. Exercise the production UI with an isolated, memory-only Tauri bridge.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const path=require("node:path");
(async()=>{
 const browser=await chromium.launch({channel:"msedge",headless:true});
 const dist=path.resolve(__dirname,"../../dist");
 try{
  const page=await browser.newPage({viewport:{width:1080,height:720}});
  page.setDefaultTimeout(5000);
  page.on("pageerror",e=>console.error(e.message));
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());
    if(u.hostname!=="paper.test")return route.abort();
    const file=path.resolve(dist,"."+(u.pathname==="/"?"/index.html":u.pathname));
    if(!file.startsWith(dist+path.sep))return route.abort();
    return route.fulfill({path:file});
  });
  await page.addInitScript(()=>{
    window.isTauri=true;
    window.calls=[];
    const rows=[{id:"codex",status:"current",revision:"a"},{id:"gemini",status:"absent",revision:"b"},{id:"claude",status:"custom",revision:"c"}];
    window.__TAURI_INTERNALS__={
      metadata:{currentWindow:{label:"main"},currentWebview:{label:"main"}},
      transformCallback:()=>1,unregisterCallback:()=>{},convertFileSrc:s=>s,
      invoke:async(cmd,args)=>{
        if(cmd==="plugin:app|version")return localStorage.getItem("testVersion")||"0.10.1-beta.3";
        if(cmd==="manage_skills"){
          if(args.pick){
            if(!window.pickerOpened){window.pickerOpened=true;throw "cancelled";}
            rows.push({id:"folder-"+"a".repeat(64),label:"DeepSeek Harness",directory:"D:/自定义工具/.dsh/skills",status:"absent",revision:"d"});
          }
          calls.push(args.changes);
          for(const row of rows) if(args.changes[row.id])row.status=args.changes[row.id].action==="disable"?"absent":"current";
          return structuredClone(rows);
        }
        if(cmd==="plugin:updater|check")return null;
        if(cmd==="companion_status")return {};
        return [];
      }
    };
  });
  await page.goto("https://paper.test/");
  const invite=page.locator(".ai-invite"), settings=page.locator(".ai-settings[open]");
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  await invite.waitFor();
  assert.deepEqual(await page.evaluate(()=>calls),[]);
  await click("暂不调整");
  await page.reload();
  await click("帮助");
  const menu=await page.locator(".app-menu-popup button").allTextContents();
  assert.equal(menu[menu.indexOf("检查软件更新")+1],"AI 协作");
  assert.equal(await invite.count(),0);
  await click("AI 协作");
  const boxes=settings.getByRole("checkbox");
  await boxes.nth(2).waitFor();
  assert.ok(await boxes.nth(0).isChecked());
  assert.ok(!await boxes.nth(1).isChecked());
  await boxes.nth(2).check();
  assert.ok(await settings.getByText(/\.hakurou-backups/).isVisible());
  await page.keyboard.press("Escape");
  await settings.waitFor({state:"detached"});
  assert.deepEqual(await page.evaluate(()=>calls),[{}]);
  await click("帮助");await click("AI 协作");
  await boxes.nth(1).check();
  await click("选择技能目录…");
  await settings.getByRole("button",{name:"应用更改"}).waitFor();
  assert.ok(await boxes.nth(1).isChecked());
  await click("选择技能目录…");
  await settings.getByText("D:/自定义工具/.dsh/skills").waitFor();
  assert.ok(await boxes.nth(1).isChecked());
  assert.ok(!await boxes.nth(3).isChecked());
  await boxes.nth(3).check();
  await click("应用更改");
  await settings.getByText(/设置已保存/).waitFor();
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{gemini:{action:"enable",revision:"b"},["folder-"+"a".repeat(64)]:{action:"enable",revision:"d"}});
  await settings.getByRole("button",{name:"关闭",exact:true}).click();
  await page.evaluate(()=>localStorage.setItem("testVersion","0.10.1-beta.4"));
  await page.reload();await invite.waitFor();
  await click("选择工具");
  await boxes.nth(0).waitFor();
  await page.setViewportSize({width:520,height:500});
  assert.ok(await settings.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  console.log("PASS · prompt, once per version, Help menu, tool states, cancel, apply, compact layout");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
