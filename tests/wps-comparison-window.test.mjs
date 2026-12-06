import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {runInNewContext} from "node:vm";
const {components,render}=createRequire(import.meta.url)("../scripts/companion-payload.cjs");
for(const type of ["wps","wpp"]) {
  const files=render(components().templates,type);
  function harness(show) {
    const dialogs=[],panes=[];
    const app={
      ShowDialog(...args){dialogs.push(args);return show();},
      CreateTaskPane(url){panes.push(url);return {Navigate(next){panes.push(next);}};},
      set WindowState(_){assert.fail("changing the WPS window state");},
      Activate(){assert.fail("stealing focus");}
    };
    const context={URL,window:{Application:app,devicePixelRatio:1},location:{href:"file:///plugin/index.html"},screen:{availWidth:1920,availHeight:1080}};
    runInNewContext(files["main.js"].toString(),context);
    return {context,dialogs,panes,app};
  }
  test(type+" comparison buttons and pane enlargement use independent dialogs",()=>{
    const {context,dialogs,panes,app}=harness(()=>true);
    for(const Id of ["changes","changes","full","changes"])assert.equal(context.HakurouAction({Id}),true);
    const link=new URL("file:///plugin/panel.html?mode=full&base=123&target=saved");
    assert.ok(context.HakurouOpenComparison(app,link));
    assert.match(files["panel.html"].toString(),/src="main.js".*src="panel.js"/);
    assert.match(files["panel.js"].toString(),/HakurouOpenComparison\(app,url\)/);
    assert.equal(dialogs.length,5);
    for(const [url,title,width,height,modal,caption,resize,error,timeout,child,cookies,raise] of dialogs) {
      assert.equal(new URL(url).searchParams.get("wide"),"1");
      assert.match(title,/版本对比$/);
      assert.ok(width>0&&height>0);
      assert.deepEqual([modal,caption,resize,error,timeout,child,cookies,raise],[false,true,2,"",0,false,false,true]);
    }
    assert.equal(new URL(dialogs[4][0]).searchParams.get("base"),"123");
    assert.equal(panes.length,0);
  });
  test(type+" rejected or unsupported dialog reuses the normal version pane",()=>{
    for(const show of [()=>false,()=>{throw Error("unsupported");}]) {
      const {context,panes}=harness(show);
      for(const Id of ["changes","full"])assert.equal(context.HakurouAction({Id}),true);
      assert.deepEqual(panes.map(s=>new URL(s).searchParams.get("mode")),["changes","full"]);
      assert.ok(panes.every(s=>!new URL(s).searchParams.has("wide")));
    }
  });
}
