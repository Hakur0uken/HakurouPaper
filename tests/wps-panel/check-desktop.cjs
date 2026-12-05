// Real, encrypted service + genuine offline bundle. Only the JSAPI host is simulated.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const {chromium}=require("playwright-core");
const {build,version,home}=require("./setup.cjs");
const folder=process.env.PAPER_PANEL_QA;
if(!folder||!/^HakurouReview-[a-f0-9]{32}$/.test(path.basename(folder)))throw Error("Run fixture-review.ps1 first");
const stage=fs.mkdtempSync(path.join(home,"review-"));
const files=new Map();
const file=(name)=>({Path:folder,Name:name,FullName:path.join(folder,name),Saved:true,ReadOnly:false});
const w=file("HakurouReview.docx"),p=file("HakurouReview.pptx");
async function chooseVersion(page,field,index){
  const trigger=page.locator('.picks [role=combobox]').nth(field);
  await trigger.click();
  const list=page.locator('.picks [role=listbox]:visible');
  await list.waitFor();
  const a=await trigger.boundingBox(),b=await list.boundingBox();
  assert.ok(Math.abs(a.x-b.x)<2&&Math.abs(a.width-b.width)<2);
  assert.ok(Math.min(Math.abs(a.y+a.height-b.y),Math.abs(b.y+b.height-a.y))<8);
  await list.locator('[role=option]').nth(index).click();
  assert.equal(await list.count(),0);
}
async function main(){
  build(stage,"http://127.0.0.1:60158/"+require("node:crypto").randomBytes(24).toString("hex")+"/",files);
  const browser=await chromium.launch({channel:"msedge",headless:true});
  const errors=[];
  try{
    for(const [addon,fixture,ppt] of [["HakurouPaperWriter",w,false],["HakurouPaperSlides",p,true]]){
      if(!ppt&&process.env.PAPER_ONLY_NATIVE==="1")continue;
      const dir=path.join(stage,addon,addon+"_"+version),url=pathToFileURL(path.join(dir,"panel.html")).href;
      const page=await browser.newPage({viewport:{width:1100,height:820}});
      page.setDefaultTimeout(8500);
      page.on("pageerror",e=>errors.push(e.message));
      page.on("console",m=>{if(m.type()==="error")console.log("console",m.text().slice(0,135));});
      if(process.env.PAPER_ONLY_NATIVE!=="1")
        await page.addInitScript(({fixture,ppt})=>{window.Application=ppt?{ActivePresentation:fixture}:{ActiveDocument:fixture};},{fixture,ppt});
      const text=()=>page.locator("body").innerText();
      try{
        if(process.env.PAPER_ONLY_NATIVE==="1"){
          const copy=process.env.PAPER_PANEL_COPY;
          assert.match(path.basename(copy),/^HakurouCopy-[a-f0-9]{32}$/);
          const file=process.env.PAPER_VERIFY_OPEN||path.join(copy,"Copy.pptx");
          assert.ok(path.isAbsolute(file)&&path.extname(file).toLowerCase()===".pptx");
          const deck={...fixture,Path:path.dirname(file),Name:path.basename(file),FullName:file,ReadOnly:true};
          const responses=[];
          page.on("response",r=>{
            if(r.url().endsWith("/paper/v2/versions"))responses.push(Number(r.headers()["content-length"]));
          });
          const started=Date.now();
          await page.addInitScript(d=>{window.Application={ActivePresentation:d};},deck);
          await page.goto(url+"?mode=changes&wide=1");
          if(process.env.PAPER_TEST_WINDOW==="1"&&!process.env.PAPER_VERIFY_OPEN){
            const png=fs.readFileSync(path.join(copy,"sample-export.png")).toString("base64");
            await page.evaluate(({deck,png})=>{
              let created="";
              const slide={SlideID:269,Export:(file,format,w,h)=>{
                if(format!=="PNG"||w!==1600||h!==900||!/^C:\\QA\\HakurouSlide-[a-f0-9]{32}\.png$/.test(file))throw Error();
                created=file;window.exported=true;
              }};
              deck.PageSetup={SlideWidth:960,SlideHeight:540};
              deck.Slides={Item:i=>i===14?slide:null};
              window.Application={ActivePresentation:deck,Env:{GetTempPath:()=>"C:\\QA\\"},FileSystem:{
                Exists:file=>created===file,readAsBinaryString:file=>created===file?atob(png):"",
                Remove:file=>{if(file===created){created="";window.cleaned=true;}}
              }};
            },{deck,png});
          }
          await page.locator(".revision.add .board:not(.loading)").first().waitFor({timeout:30000});
          console.log("Slide review (ms, response bytes)",Date.now()-started,responses);
          assert.ok(await page.locator(".slide-image").count(),"Native image missing");
          // Default fallback to the previous version must not transfer two complete pairs.
          assert.equal(responses.length,3,"Expected history, one comparison and one native export");
          await page.waitForFunction(()=>document.querySelector(".slide-image")?.naturalWidth>0);
          if(process.env.PAPER_TEST_WINDOW==="1")assert.equal(await page.evaluate(()=>window.exported&&window.cleaned),true);
          console.log("rendered dimensions",await page.locator(".slide-image").evaluate(img=>[img.naturalWidth,img.naturalHeight]));
          if(!process.env.PAPER_VERIFY_OPEN)await page.screenshot({path:path.join(folder,"native-smoke.png"),fullPage:true});
          else{
            assert.match(await text(),/新增第 14 页，与原第 13 页/);
            await page.locator(".revision.add").screenshot({path:path.join(folder,"verified-local-slide.png")});
          }
          console.log("PASS: native slide smoke test");await page.close();continue;
        }
        await page.goto(url+"?mode=changes&wide=1");
        const brand=ppt?"Hakurou PPT":"Hakurou Word";
        assert.equal(await page.locator(".brand").innerText(),brand);
        assert.match(fs.readFileSync(path.join(dir,"ribbon.xml"),"utf8"),/id="hakurouTab" label="Hakurou"/);
        await page.locator(".revision").first().waitFor();
        const label=ppt?"slides":"writer";
        assert.match(await text(),/24 samples/);
        assert.match(await text(),/18 samples/);
        assert.equal(await page.locator(".revision.same").count(),0);
        if(ppt)assert.match(await text(),/移页/);
        await chooseVersion(page,0,1);
        await chooseVersion(page,1,1);
        await page.waitForFunction(ppt=>{const key=ppt?".page-chip":".revision";return document.querySelector(key+".remove")&&document.querySelector(key+".add");},ppt);
        const items=page.locator(ppt?".page-chip":".revision");
        const diff=await items.count();
        assert.match(await text(),/12 samples/);
        assert.match(await text(),/18 samples/);
        if(ppt){
          assert.match(await text(),/位置或尺寸/);
          await page.waitForFunction(()=>document.querySelectorAll(".board img").length>=2);
          assert.equal(await page.locator(".shape").count(),0);
          assert.doesNotMatch(await text(),/An unchanged slide/);
        }else assert.doesNotMatch(await text(),/One unchanged paragraph/);
        await page.screenshot({path:path.join(folder,label+"-changes.png"),fullPage:true});
        await page.getByRole("button",{name:"完整对比"}).click();
        assert.ok(await items.count()>diff);
        if(ppt){
          assert.ok(await page.locator('.page-chip.edit[aria-pressed=true]').count());
          await page.locator(".page-chip.same").first().click();
          await page.locator(".board.loading").first().waitFor({state:"hidden"});
          await page.locator(".object-list summary").first().click();
        }
        assert.match(await text(),/unchanged/);
        await page.screenshot({path:path.join(folder,label+"-full.png"),fullPage:true});
        await page.setViewportSize({width:315,height:710});
        await page.locator("nav [data-page=history]").click();
        await page.locator("article").first().waitFor();
        assert.equal(await page.locator("article").count(),2);
        assert.deepEqual(await page.locator("nav [aria-pressed]").allTextContents(),["历史","同步"]);
        assert.equal(await page.locator("nav [aria-pressed=true]").innerText(),"历史");
        assert.equal(await page.locator("nav [aria-pressed=true]").evaluate(b=>getComputedStyle(b).borderBottomColor),"rgb(84, 113, 90)");
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.mouse.move(2,2);
        await page.screenshot({path:path.join(folder,label+"-panel.png"),fullPage:true});
        await page.keyboard.press("Tab");
        assert.equal(await page.locator("nav [data-page=sync]").evaluate(b=>getComputedStyle(b).outlineColor),"rgb(111, 141, 114)");
        await page.locator("article .revision-title").last().click();
        await page.locator(".modes").waitFor();
        await page.getByRole("button",{name:/返回历史/}).click();
        await page.getByRole("button",{name:"查看对比"}).click();
        await page.locator(".modes").waitFor();
        await page.locator("nav [data-page=history]").click();
        await page.locator("nav [data-action=commit]").click();
        await page.locator("input").last().waitFor();
        await page.screenshot({path:path.join(folder,label+"-commit.png")});
        // Exercise the same click handler in an isolated copy. Never commit the
        // supplied fixture, use the user's nickname for setup or contact a remote.
        if(process.env.PAPER_PANEL_TEST_COMMIT==="1"){
          const {execFileSync}=require("node:child_process");
          const copy=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"HakurouClick-"));
          try {
          const target=path.join(copy,fixture.Name);
          fs.copyFileSync(fixture.FullName,target);
          const git=(...args)=>execFileSync("git",["-C",copy,...args],{encoding:"utf8",windowsHide:true}).trim();
          git("init","-q");
          // Force the actual post-commit worker over its loose byte threshold.
          // Keep the large object reachable via the index. Git versions differ
          // in whether they also pack loose unreachable objects.
          const sample=Buffer.from("unreferenced recovery data");
          const orphan=execFileSync("git",["-C",copy,"hash-object","-w","--stdin"],
            {input:sample,encoding:"utf8",windowsHide:true}).trim();
          fs.writeFileSync(path.join(copy,"other.txt"),require("node:crypto").randomBytes(4200000));
          git("add","--","other.txt");
          const stagedId=git("rev-parse",":other.txt");
          await page.evaluate(({target,copy})=>{
            const a=window.Application;
            Object.assign(a.ActiveDocument||a.ActivePresentation,{FullName:target,Path:copy});
          },{target,copy});
          await page.waitForFunction(target=>document.getElementById("name").title===target&&document.querySelector("input"),target);
          assert.equal(await page.locator("input").count(),1,"Set up a test author first");
          const create=page.getByRole("button",{name:"创建版本",exact:true});
          assert.equal(await create.getAttribute("data-direct"),"true","Requires the matching Paper service");
          await page.locator("input").fill("One click "+label);
          await create.evaluate(b=>b.click());
          assert.equal(await page.locator("article").count(),0);
          const start=Date.now();
          await create.click();
          await page.locator("article").first().waitFor();
          console.log(label,"click to visible history (ms)",Date.now()-start);
          assert.match(await text(),/已创建版本/);
          assert.equal(git("rev-list","--count","HEAD"),"1");
          assert.equal(git("ls-tree","--name-only","HEAD"),fixture.Name);
          assert.equal(git("diff","--cached","--name-only"),"other.txt");
          console.log(label,"PASS: one click created one local version, unrelated staged file preserved");
          const headBeforePack=git("rev-parse","HEAD");
          const deadline=Date.now()+10000;
          const packed=()=>{
            const stats=git("count-objects","-v");
            return /^packs: [1-9]/m.test(stats)&&Number(stats.match(/^size: (\d+)/m)?.[1])<1024;
          };
          while(!packed()&&Date.now()<deadline)
            await new Promise(resolve=>setTimeout(resolve,120));
          assert.ok(packed(),git("count-objects","-v"));
          assert.equal(git("rev-parse","HEAD"),headBeforePack);
          assert.equal(git("rev-parse",":other.txt"),stagedId);
          assert.equal(git("rev-parse","HEAD:"+fixture.Name),git("hash-object","--",fixture.Name));
          assert.equal(git("cat-file","-s",orphan),String(sample.length));
          console.log(label,"PASS: background packing preserved HEAD, document, staging and orphan");
          assert.equal(await page.getByRole("button",{name:"恢复为副本"}).count(),1);
          await page.locator("nav [data-action=commit]").click();
          await page.getByText(/当前保存稿与最新版本/).waitFor();
          assert.equal(await page.locator("#result input").count(),0);
          // The lightweight local check must still reject stale forms under
          // the write lock. These writes affect only a disposable scratch repo.
          fs.appendFileSync(target,"changed");
          await page.locator("#result input").last().waitFor({timeout:6000});
          console.log(label,"PASS: quick save detected while WPS Saved stayed true");
          const stale=async(change)=>{
            await page.locator("nav [data-page=history]").click();
            await page.locator("nav [data-action=commit]").click();
            await page.locator("#result input").last().fill("Must not commit");
            change();
            await create.click();
            await page.locator("#notice.error").waitFor();
            assert.equal(git("rev-list","--count","HEAD"),"1");
          };
          await stale(()=>fs.appendFileSync(target,"again"));
          await stale(()=>git("checkout","-q","-b","other-branch"));
          assert.equal(git("diff","--cached","--name-only"),"other.txt");
          console.log(label,"PASS: changed file and branch rejected");
          await page.locator("nav [data-page=history]").click();
          await page.evaluate(({fixture,ppt})=>{window.Application=ppt?{ActivePresentation:fixture}:{ActiveDocument:fixture};},{fixture,ppt});
          await page.waitForFunction(target=>document.getElementById("name").title===target&&document.querySelectorAll("article").length===2,fixture.FullName);
          } finally {
            const tmp=path.resolve(require("node:os").tmpdir());
            if(path.dirname(path.resolve(copy))===tmp&&/^HakurouClick-[a-zA-Z0-9]+$/.test(path.basename(copy)))
              fs.rmSync(copy,{recursive:true,force:true,maxRetries:5,retryDelay:150});
          }
        }
        await page.locator("nav [data-page=sync]").click();
        await page.locator("summary").first().waitFor();
        assert.match(await text(),/添加仓库地址/);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        if(process.env.PAPER_PANEL_MOCK_TRACKING==="1"){
          await page.getByRole("button",{name:"对比本地与远程"}).click();
          await page.locator(".revision").first().waitFor();
          assert.match(await text(),/24 samples/);
          assert.match(await text(),/12 samples/);
          assert.match(await text(),/远程 · example/);
          await page.locator("nav [data-page=sync]").click();
          await page.locator("summary").first().waitFor();
        }
        await page.evaluate(()=>{const a=window.Application;(a.ActiveDocument||a.ActivePresentation).Saved=false;});
        await page.waitForFunction(()=>document.body.innerText.includes("有未保存"));
        await page.locator("nav [data-action=commit]").click();
        await page.waitForFunction(()=>document.body.innerText.includes("请先在原窗口"));
        assert.equal(await page.locator("input").count(),0);
        await page.evaluate(()=>window.Application={ActiveDocument:{Name:"Blank",Path:"",Saved:false}});
        await page.waitForFunction(()=>document.body.innerText.includes("首次保存"));
        assert.doesNotMatch(await text(),/samples|实验|Revise sample/);
        const fresh=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"HakurouNew-"));
        fs.copyFileSync(fixture.FullName,path.join(fresh,fixture.Name));
        await page.evaluate(({fresh,fixture,ppt})=>{
          window.Application={[ppt?"ActivePresentation":"ActiveDocument"]:{...fixture,Path:fresh,FullName:fresh+"/"+fixture.Name}};
        },{fresh,fixture,ppt});
        await page.getByRole("button",{name:"启用本地版本管理"}).waitFor();
        assert.ok(!fs.existsSync(path.join(fresh,".git")));
        fs.unlinkSync(path.join(fresh,fixture.Name));fs.rmdirSync(fresh);
        if(ppt&&process.env.PAPER_PANEL_COPY){
          // Keep the original after an insertion and ignore WPS-generated object IDs.
          const alignment=await page.evaluate(()=>{
            const deck=slides=>{
              const parts={"ppt/presentation.xml":'<p xmlns:r="urn:rel"><sldIdLst>'+slides.map(([id],i)=>'<sldId id="'+id+'" r:id="r'+i+'"/>').join("")+'</sldIdLst></p>',
                "ppt/_rels/presentation.xml.rels":'<r>'+slides.map((_,i)=>'<Relationship Id="r'+i+'" Target="slides/slide'+i+'.xml"/>').join("")+'</r>'};
              slides.forEach(([,s],i)=>parts["ppt/slides/slide"+i+".xml"]='<sld><spTree><sp><cNvPr id="'+(i+2)+'"/><p><t>'+s+'</t></p></sp></spTree></sld>');
              return {parts,media:{}};
            };
            const changes=(a,b)=>window.HakurouCompare.pair({before:deck(a),after:deck(b)}).rows
              .filter(r=>r.kind!=="same").map(r=>[r.kind,r.b?.num,r.source]);
            const a=[[20,"One"],[21,"Two"],[22,"Three"]];
            return [
              changes(a,[a[0],[42,"Two"],a[1],a[2]]),
              changes(a,[[20,"One"],[21,"New"],[22,"Two"],[23,"Three"]]),
              changes([[1,""],[2,"A"],[3,"A"]],[[1,""],[2,"A"],[3,"A"],[4,"A"],[5,""]]),
            ];
          });
          assert.deepEqual(alignment,[[["add",2,2]],[["add",2,null]],[["add",4,null],["add",5,null]]]);
          const copy=process.env.PAPER_PANEL_COPY;
          assert.match(path.basename(copy),/^HakurouCopy-[a-f0-9]{32}$/);
          const deck={...fixture,Path:copy,Name:"Copy.pptx",FullName:path.join(copy,"Copy.pptx")};
          await page.setViewportSize({width:1100,height:850});
          await page.goto(url+"?mode=changes&wide=1");
          await page.evaluate(deck=>window.Application={ActivePresentation:deck},deck);
          await page.getByText(/新增第 14 页，与原第 13 页/).waitFor();
          assert.match(await text(),/13 页 → 14 页/);
          assert.match(await text(),/自动与上一版/);
          assert.equal(await page.locator(".page-chip").count(),1);
          assert.equal(await page.locator(".sides>div").count(),1);
          assert.equal(await page.locator(".shape.now").count(),0);
          if(process.env.PAPER_NATIVE_SLIDE==="1"){
            await page.waitForFunction(()=>document.querySelector(".slide-image")?.naturalWidth>500);
            assert.equal(await page.locator(".board.excerpt").count(),0);
            console.log("PASS: native WPS-rendered slide 14",await page.locator(".slide-image").evaluate(img=>[img.naturalWidth,img.naturalHeight]));
          }else await page.locator(".board.excerpt").first().waitFor();
          await page.screenshot({path:path.join(folder,"slides-copy.png"),fullPage:true});
          await page.getByRole("button",{name:"完整对比"}).click();
          assert.equal(await page.locator(".page-chip").count(),14);
          assert.match(await page.locator(".page-chip[aria-pressed=true]").innerText(),/第 14 页/);
          await page.locator(".page-chip").nth(12).click();
          assert.equal(await page.locator(".board").count(),2);
          await page.getByRole("button",{name:"下一处"}).click();
          assert.match(await page.locator(".revision").innerText(),/第 14 页/);
          await page.locator(".board:not(.loading)").first().waitFor();
          await page.waitForFunction(()=>{
            const t=document.querySelector(".pages"),a=t.querySelector("[aria-pressed=true]");
            return a.offsetTop>=t.scrollTop&&a.offsetTop+a.offsetHeight<=t.scrollTop+t.clientHeight+1;
          });
          await page.screenshot({path:path.join(folder,"slides-copy-full.png")});
          await page.setViewportSize({width:315,height:710});
          await page.getByRole("button",{name:"只看修改"}).click();
          await page.locator(".board:not(.loading)").first().waitFor();
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await page.screenshot({path:path.join(folder,"slides-copy-panel.png"),fullPage:true});
          await chooseVersion(page,0,0);
          await page.getByText("这两个版本的文件完全相同。").waitFor();
          assert.equal(await page.locator(".page-chip").count(),0);
          const picker=page.locator('.picks [role=combobox]').last();
          await picker.focus();await page.keyboard.press("ArrowDown");
          await page.locator('.picks [role=listbox]:visible').waitFor();
          await page.keyboard.press("Escape");
          assert.equal(await picker.getAttribute("aria-expanded"),"false");
          console.log("PASS: only slide 14 added, original 13 identified, full context, navigation, explicit selection");
        }
        await page.goto(pathToFileURL(path.join(dir,"index.html")).href);
        const resources=await page.evaluate(()=>{
          let created=0;const navigations=[],titles=[];
          window.Application.CreateTaskPane=(url,title)=>{created++;titles.push(title);navigations.push(url);return {Navigate:url=>navigations.push(url)};};
          window.Application.ShowDialog=(url,title)=>{titles.push(title);navigations.push(url);};
          const icons=[];
          for(const Id of ["history","commit","changes","full","push","fetch"]){icons.push(HakurouImage({Id}));HakurouAction({Id});}
          return {created,navigations,icons,titles};
        });
        assert.equal(resources.created,1);assert.equal(resources.navigations.length,6);
        assert.deepEqual(resources.titles,[brand+" · 版本管理",brand+" · 版本对比",brand+" · 版本对比"]);
        assert.equal(resources.icons[0],"images/history.svg");
        assert.equal(new Set(resources.icons).size,6);
        assert.ok(resources.icons.every(file=>file.endsWith(".svg")));
        for(const f of resources.icons)assert.ok(fs.existsSync(path.join(dir,f)));
        console.log(label,"PASS: comparisons, Git history, dirty gate, sync view, ribbon and icons");
      }catch(e){if(!process.env.PAPER_VERIFY_OPEN)console.error((await text()).slice(0,700),errors);throw e;}
      await page.close();
    }
    const r=await fetch("http://127.0.0.1:49338/paper/v2/versions",{method:"POST",body:"bad key"});
    assert.equal(r.status,403);assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
main().finally(()=>{
  if(path.dirname(path.resolve(stage))===path.resolve(home)&&/^review-[a-zA-Z0-9_-]{6}$/.test(path.basename(stage)))
    fs.rmSync(stage,{recursive:true,force:true,maxRetries:4,retryDelay:150});
}).catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1});
