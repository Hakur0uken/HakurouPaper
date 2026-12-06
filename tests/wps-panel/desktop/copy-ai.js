// Shared by the WPS ribbon and sidebar. No Paper connection or document content.
window.HakurouCopyAI=(function(){
  "use strict";
  function active(app){
    let doc;
    try{doc=app.ActiveDocument;}catch(_){}
    if(!doc)try{doc=app.ActivePresentation;}catch(_){}
    if(!doc)throw Error("请先在 WPS 打开一份文档。");
    let path,readonly;
    try{
      path=doc.Path?String(doc.FullName):"";
      readonly=doc.ReadOnly;
    }catch(_){throw Error("无法读取当前文档，请返回 WPS 后重试。");}
    if(!path)throw Error("这份文档还没有路径，请先在本机保存一次。");
    if(!/^[a-z]:[\\/]/i.test(path)||/[\x00-\x1f\x7f-\x9f"\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(path)||path.slice(2).includes(":"))
      throw Error("无法复制此路径，请使用本地文件，云端链接和网络路径暂不支持。");
    if(!/\.(docx?|docm|wps|pptx?|pptm|dps)$/i.test(path))
      throw Error("请选择 Word 文档或演示文稿。");
    const versionable=/\.(docx?|wps|pptx?|dps)$/i.test(path);
    const edit=(readonly==null?"先核对读写权限，":"")+"勿直接写盘。改前有未保存内容先问我，"+
      (versionable?"查当前稿的本地版本，缺则补建，改后有变化再保存并留一版，不上传。":"保留原有修改。");
    return {path,text:'Hakurou Paper｜优先用 Hakurou Skills（hakurou-skills），通过 WPS COM 连接已打开的 "'+path+'"，'+(readonly?"文档只读，仅查看。":edit)};
  }
  function copySelection(text){
    // Ribbon callbacks can run in a hidden webview without clipboard permission.
    const input=document.createElement("textarea"),previous=document.activeElement;
    input.value=text;input.readOnly=true;
    input.style.cssText="position:fixed;left:-9999px;top:0;opacity:0";
    function plain(e){
      if(!e.clipboardData)return;
      e.clipboardData.setData("text/plain",text);e.preventDefault();
    }
    try{
      document.body.appendChild(input);input.focus();input.select();
      document.addEventListener("copy",plain);
      return document.execCommand("copy")===true;
    }catch(_){return false;}
    finally{
      document.removeEventListener("copy",plain);input.remove();
      if(previous&&previous!==document.body)previous.focus();
    }
  }
  let timer;
  async function run(app,button,expected){
    let item;
    try{
      item=active(app);
      if(expected!==undefined&&item.path!==expected)throw Error("文档已切换，请刷新后再复制。");
    }catch(e){alert(e.message);return false;}
    if(!copySelection(item.text)){
      try{await navigator.clipboard.writeText(item.text);}
      catch(_){
        // Never claim success if the host has blocked both clipboard APIs.
        try{window.prompt("请按 Ctrl+C 复制这一行，再粘贴到 AI 对话中。",item.text);}
        catch(_){alert("WPS 限制了自动复制，请在版本侧栏中重试。");}
        return false;
      }
    }
    clearTimeout(timer);
    if(button){
      button.textContent="已复制";
      timer=setTimeout(()=>{button.textContent="复制给 AI";},1600);
    }else{
      try{
        const message="已复制给 AI · 文档路径和连接提示";
        app.StatusBar=message;
        timer=setTimeout(()=>{try{if(app.StatusBar===message)app.StatusBar=false;}catch(_){}},1800);
      }catch(_){/* Some WPS hosts do not expose a writable status bar. */}
    }
    return true;
  }
  return {run};
})();
