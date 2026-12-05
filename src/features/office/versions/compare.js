"use strict";
// Match identical paragraphs, preserving both orders. For long manuscripts,
// split on unique common paragraphs rather than allocating a quadratic matrix.
window.HakurouCompare=(()=>{
  function chain(pairs){
    const tail=[],prev=[];
    pairs.forEach((p,i)=>{
      let lo=0,hi=tail.length;
      while(lo<hi){const m=(lo+hi)>>1;if(pairs[tail[m]][1]<p[1])lo=m+1;else hi=m;}
      prev[i]=lo?tail[lo-1]:-1;tail[lo]=i;
    });
    const result=[];
    for(let k=tail[tail.length-1];k>=0;k=prev[k])result.push(pairs[k]);
    return result.reverse();
  }
  function anchors(a,b){
    const hits=[];
    function segment(l,r,u,v,depth){
      while(l<r&&u<v&&a[l]===b[u])hits.push([l++,u++]);
      const end=r;
      while(l<r&&u<v&&a[r-1]===b[v-1]){--r;--v;}
      const m=r-l,n=v-u;
      if(m&&n&&m*n<=1600000){
        const stride=n+1,dp=new Uint16Array((m+1)*stride);
        for(let i=m-1;i>=0;i--)for(let j=n-1;j>=0;j--){
          const k=i*stride+j;
          dp[k]=a[l+i]===b[u+j]?dp[k+stride+1]+1:Math.max(dp[k+1],dp[k+stride]);
        }
        for(let i=0,j=0;i<m&&j<n;){
          if(a[l+i]===b[u+j])hits.push([l+i++,u+j++]);
          else if(dp[(i+1)*stride+j]>=dp[i*stride+j+1])i++;else j++;
        }
      }else if(m&&n&&depth<16){
        const index=(arr,lo,hi)=>{
          const map=new Map();
          for(let i=lo;i<hi;i++)map.set(arr[i],map.has(arr[i])?-1:i);
          return map;
        };
        const left=index(a,l,r),right=index(b,u,v),pairs=[];
        left.forEach((i,key)=>{const j=right.get(key);if(i>=0&&j>=0)pairs.push([i,j]);});
        const stable=chain(pairs);
        let x=l,y=u;
        for(const [i,j] of stable){segment(x,i,y,j,depth+1);hits.push([i,j]);x=i+1;y=j+1;}
        if(stable.length)segment(x,r,y,v,depth+1);
      }
      for(let i=r;i<end;i++)hits.push([i,v+i-r]);
    }
    segment(0,a.length,0,b.length,0);
    return hits;
  }
  function paragraphs(a,b){
    function lines(s){return s===""?[]:s.replace(/\r\n?/g,"\n").replace(/\n$/,"").split("\n");}
    const left=lines(a),right=lines(b);
    if(left.length+right.length>160000)throw Error("段落过多，请分章比较。");
    let x=0,y=0;const rows=[];
    const emit=(i,j,kind)=>rows.push({kind,a:i==null?null:{num:i+1,text:left[i]},b:j==null?null:{num:j+1,text:right[j]}});
    for(const [i,j] of [...anchors(left,right),[left.length,right.length]]){
      while(x<i&&y<j)emit(x++,y++,"edit");
      while(x<i)emit(x++,null,"remove");
      while(y<j)emit(null,y++,"add");
      if(i<left.length)emit(x++,y++,"same");
    }
    return rows;
  }
  const all=(e,name)=>Array.from(e.getElementsByTagNameNS("*",name));
  const one=(e,name)=>e&&e.getElementsByTagNameNS("*",name)[0];
  const attr=(e,name)=>e&&e.getAttribute(name);
  const rel=(e,name)=>e&&Array.from(e.attributes).find(a=>a.localName===name&&a.prefix)?.value;
  function xml(s){
    if(!s||/<!DOCTYPE|<!ENTITY/i.test(s))throw Error("幻灯片结构不完整。");
    const doc=new DOMParser().parseFromString(s,"application/xml");
    if(doc.getElementsByTagName("parsererror").length)throw Error("幻灯片 XML 无法解析。");
    return doc;
  }
  function references(parts,base){
    const split=base.lastIndexOf("/")+1,dir=base.slice(0,split);
    const s=parts[dir+"_rels/"+base.slice(split)+".rels"],map=new Map();
    if(s)for(const e of all(xml(s),"Relationship")){
      const path=attr(e,"Target")||"";
      if(attr(e,"TargetMode")==="External"||/[:\\?#]/.test(path))continue;
      const stack=[];
      for(const part of (path[0]==="/"?path:dir+path).split("/")){
        if(part==="..")stack.pop();else if(part&&part!==".")stack.push(part);
      }
      map.set(attr(e,"Id"),stack.join("/"));
    }
    return map;
  }
  const shapeNames=new Set(["sp","pic","graphicFrame","cxnSp","grpSp"]);
  // Office writes an editable equation and a legacy preview for the same
  // object. Only traverse one branch, in the containing group's coordinates.
  function shapeBranch(wrapper){
    const branches=Array.from(wrapper.children);
    return branches.find(b=>b.localName==="Choice"&&Array.from(b.children).some(c=>shapeNames.has(c.localName)))||
      branches.find(b=>b.localName==="Fallback");
  }
  function deck(data){
    const p=data.parts,base="ppt/presentation.xml",root=xml(p[base]),refs=references(p,base);
    const size=one(root,"sldSz"),w=+attr(size,"cx")||12192000,h=+attr(size,"cy")||6858000;
    const order=one(root,"sldIdLst");
    if(!order)return [];
    const seen=new Set();
    return all(order,"sldId").map((entry,num)=>{
      const file=refs.get(rel(entry,"id")),id=attr(entry,"id");
      if(!id||seen.has(id))throw Error("演示页标识重复或缺失，无法可靠配对。");
      seen.add(id);
      const doc=xml(p[file]),links=references(p,file),shapes=[],groups=[];
      function walk(parent,tx,ty,sx,sy,level,ancestry=""){
        if(!parent||level>18)throw Error("无法解析幻灯片分组。");
        for(const e of parent.children){
          if(e.localName==="AlternateContent"){
            const branch=shapeBranch(e);
            if(branch)walk(branch,tx,ty,sx,sy,level+1,ancestry);
            continue;
          }
          if(!shapeNames.has(e.localName))continue;
          const nv=one(e,"cNvPr"),xf=one(e,"xfrm"),off=one(xf,"off"),ext=one(xf,"ext");
          const x=tx+sx*Number(attr(off,"x")||0),y=ty+sy*Number(attr(off,"y")||0);
          const width=sx*Number(attr(ext,"cx")||0),height=sy*Number(attr(ext,"cy")||0);
          if(e.localName==="grpSp"){
            const start=one(xf,"chOff"),end=one(xf,"chExt");
            const dx=width/Number(attr(end,"cx"))||sx,dy=height/Number(attr(end,"cy"))||sy;
            const from=shapes.length;
            walk(e,x-dx*Number(attr(start,"x")||0),y-dy*Number(attr(start,"y")||0),dx,dy,level+1,
              ancestry+"/"+(attr(nv,"id")||"?"));
            if(shapes.length>from)groups.push(shapes.slice(from).map(s=>s.key));
            continue;
          }
          const text=all(e,"p").map(par=>all(par,"t").map(t=>t.textContent).join("")).filter(Boolean).join("\n");
          const pic=one(e,"blip"),chart=one(e,"chart");
          const target=links.get(rel(pic,"embed")||rel(chart,"id"));
          const media=target&&data.media[target];
          const kind=one(e,"oMath")?"公式":pic?"图片":chart?"图表":one(e,"tbl")?"表格":text?"文字":"形状";
          const box=off&&ext?[x/w,y/h,width/w,height/h,Number(attr(xf,"rot")||0)/60000].map(v=>Math.round(v*10000)/10000):null;
          const styles=["srgbClr","schemeClr","prstGeom","rPr","latin","ea"].flatMap(name=>all(e,name).map(el=>
            [name,...["val","prst","b","i","sz","u","typeface"].map(a=>attr(el,a)||"")].join("/")));
          const name=attr(nv,"name");
          shapes.push({key:attr(nv,"id")||String(shapes.length),label:kind==="公式"&&name?"公式 · "+name:name||kind,kind,text,box,
            ancestry,geometry:off&&ext?[x,y,width,height]:null,
            src:media?.src,hash:media?.hash,style:styles.join("|"),order:shapes.length});
          if(shapes.length>3000)throw Error("单页对象过多，暂时无法展开。");
        }
      }
      walk(one(doc,"spTree"),0,0,1,1,0);
      // Ignore generated object names, relationship IDs and part filenames.
      // Only claim a match for objects we can actually read.
      const content=JSON.stringify([w/h,shapes.map(s=>[s.kind,s.text,s.box,s.hash,s.style])]);
      const identifiable=shapes.some(s=>s.text.trim()||s.hash)&&
        !shapes.some(s=>["图片","图表"].includes(s.kind)&&!s.hash);
      return {num:num+1,id,shapes,groups,aspect:w/h,content,identifiable};
    });
  }
  // Compare the membership of surviving objects, not generated group IDs.
  // Removing a child from an existing group is one deletion, not a regroup.
  function groupChanges(a,b){
    const shared=new Set(a.shapes.map(s=>s.key));
    const right=new Set(b.shapes.map(s=>s.key));
    for(const id of shared)if(!right.has(id))shared.delete(id);
    const counts=new Map();
    for(const slide of [a,b])for(const group of slide.groups){
      const keys=group.filter(k=>shared.has(k)).sort();
      if(keys.length<2)continue;
      const key=JSON.stringify(keys);
      counts.set(key,(counts.get(key)||0)+(slide===a?-1:1));
    }
    let removed=0,added=0;
    for(const n of counts.values()){if(n<0)removed-=n;else added+=n;}
    return {removed,added};
  }
  function geometryChanged(o,n){
    if(!o.geometry||!n.geometry)return !!o.geometry!==!!n.geometry;
    // WPS rounds transformed coordinates on ungroup. Compare in EMUs before
    // normalising for display. Limit the 0.05 pt tolerance to changed ancestry.
    const epsilon=o.ancestry===n.ancestry?0.5:635;
    return o.box[4]!==n.box[4]||o.geometry.some((v,i)=>Math.abs(v-n.geometry[i])>epsilon);
  }
  function slides(before,after){
    const left=deck(before),right=deck(after);
    const originals=new Map(left.map(s=>[s.id,s])),byContent=new Map();
    const A=new Map(),B=new Map();
    function link(a,b){A.set(b.id,a);B.set(a.id,b);}
    for(const a of left){
      if(!a.identifiable)continue;
      if(!byContent.has(a.content))byContent.set(a.content,[]);
      byContent.get(a.content).push(a);
    }
    // Keep stable identical IDs first, so a pasted copy before its original
    // cannot steal that original. Recover exact slides after WPS renumbers IDs.
    for(const b of right){
      const a=originals.get(b.id);
      if(a?.content===b.content)link(a,b);
    }
    const remaining=new Map();
    for(const b of right)if(!A.has(b.id))remaining.set(b.content,(remaining.get(b.content)||0)+1);
    for(const b of right){
      if(A.has(b.id)||!b.identifiable||remaining.get(b.content)!==1)continue;
      const matches=byContent.get(b.content)?.filter(a=>!B.has(a.id));
      if(matches?.length===1)link(matches[0],b);
    }
    for(const b of right){
      const a=originals.get(b.id);
      if(a&&!B.has(a.id)&&!A.has(b.id))link(a,b);
    }
    const stable=new Set(chain(right.filter(b=>A.has(b.id)).map(b=>[b.num,A.get(b.id).num])).map(pair=>pair[0]));
    const rows=[];
    function row(a,b){
      const changes=[];
      const old=new Map((a?.shapes||[]).map(e=>[e.key,e]));
      const moved=!!(a&&b&&!stable.has(b.num));
      const groups=a&&b?groupChanges(a,b):{added:0,removed:0};
      if(a&&b&&(a.content!==b.content||groups.added||groups.removed)){
        for(const n of b.shapes){
          const o=old.get(n.key);old.delete(n.key);
          const reasons=[];
          if(!o)reasons.push("新增");
          else{
            if(o.text!==n.text)reasons.push("文字");
            if(o.hash!==n.hash||o.kind!==n.kind)reasons.push("内容");
            if(geometryChanged(o,n))reasons.push("位置或尺寸");
            if(o.style!==n.style)reasons.push("样式");
          }
          if(reasons.length)changes.push({o,n,reason:reasons.join("、")});
        }
        for(const o of old.values())changes.push({o,reason:"删除"});
        if(a.aspect!==b.aspect)changes.push({reason:"页面比例"});
      }
      const matches=!a&&b.identifiable?byContent.get(b.content):null;
      const source=matches?.length===1?matches[0].num:null;
      rows.push({a,b,moved,changes,groups,source,kind:!a?"add":!b?"remove":changes.length||groups.removed||groups.added?"edit":moved?"move":"same"});
    }
    // Keep deleted slides adjacent to the next surviving slide, even after insertions.
    const pending=new Map();let lost=[];
    for(const a of left){
      if(!B.has(a.id))lost.push(a);
      else if(lost.length){pending.set(B.get(a.id).id,lost);lost=[];}
    }
    for(const b of right){for(const a of pending.get(b.id)||[])row(a,null);row(A.get(b.id),b);}
    for(const a of lost)row(a,null);
    return rows;
  }
  function pair(data){
    // Only explicit null entries are shared. An absent part may have been deleted.
    for(const group of ["parts","media"]){
      const left=data.before[group],right=data.after[group];
      if(left)for(const name of Object.keys(left)){
        if(left[name]===null){
          if(!right?.[name])throw Error("对比内容不完整，请重新读取版本。");
          left[name]=right[name];
        }
      }
    }
    const ppt=!!data.before.parts;
    const rows=ppt?slides(data.before,data.after):paragraphs(data.before.text,data.after.text);
    return {rows,ppt,different:data.before.digest!==data.after.digest,
      beforeDigest:data.before.digest,afterDigest:data.after.digest};
  }
  return {pair,paragraphs,deck};
})();
