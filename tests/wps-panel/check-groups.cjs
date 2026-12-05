const assert=require("node:assert/strict");
const path=require("node:path");
const {chromium}=require("playwright-core");
(async()=>{
  const browser=await chromium.launch({channel:"msedge",headless:true});
  try{
    const page=await browser.newPage();
    await page.addScriptTag({path:path.resolve(__dirname,"../../src/features/office/versions/compare.js")});
    const actual=await page.evaluate(()=>{
      function deck(group,shift,move,remove){
        const transform=(x,g=false)=>'<xfrm><off x="'+x+'" y="100000"/><ext cx="5000000" cy="5000000"/>'+
          (g?'<chOff x="100000" y="100000"/><chExt cx="5000000" cy="5000000"/>':'')+'</xfrm>';
        const shape=(id,x)=>'<sp><cNvPr id="'+id+'"/>'+transform(x)+'<p><t>Shape '+id+'</t></p></sp>';
        const children=shape(4,100000+shift)+shape(5,210000+shift+move)+shape(6,220000+shift)+(remove?'':shape(7,230000+shift));
        const inner='<grpSp><cNvPr id="3"/>'+transform(100000,true)+children+'</grpSp>';
        const content=group?'<grpSp><cNvPr id="2"/>'+transform(100000,true)+inner+shape(8,320000)+'</grpSp>':inner+shape(8,320000);
        return {parts:{
          "ppt/presentation.xml":'<p xmlns:r="urn:r"><sldSz cx="5940425" cy="6858000"/><sldIdLst><sldId id="21" r:id="x"/></sldIdLst></p>',
          "ppt/_rels/presentation.xml.rels":'<r><Relationship Id="x" Target="slides/slide1.xml"/></r>',
          "ppt/slides/slide1.xml":"<sld><spTree>"+content+"</spTree></sld>"
        },media:{}};
      }
      return [[false,-317,-6032,true],[false,-317,0,false],[true,0,0,true],[true,0,0,false],[true,0,635,false]].map(args=>{
        const row=HakurouCompare.pair({before:deck(true,0,0,false),after:deck(...args)}).rows[0];
        return [row.kind,row.groups?.removed,row.groups?.added,row.changes.map(c=>[c.reason,c.o?.key])];
      });
    });
    assert.deepEqual(actual,[
      ["edit",1,0,[["位置或尺寸","5"],["删除","7"]]],
      ["edit",1,0,[]],["edit",0,0,[["删除","7"]]],["same",0,0,[]],
      ["edit",0,0,[["位置或尺寸","5"]]]
    ]);
    console.log("PASS nested groups, rounding, direct small move, ungroup only and deletion");
    const formulas=await page.evaluate(()=>{
      function deck(x,fallbackX=777000,unknown=false){
        const shape=(id,pos,body)=>`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Equation 7"/></p:nvSpPr>
          <p:spPr><a:xfrm><a:off x="${pos}" y="200000"/><a:ext cx="400000" cy="50000"/></a:xfrm></p:spPr>
          <p:txBody><a:p>${body}</a:p></p:txBody></p:sp>`;
        const math='<a14:m><m:oMath><m:r><m:t>t</m:t></m:r></m:oMath></a14:m>';
        const xml=`<p:sld xmlns:p="urn:p" xmlns:a="urn:a" xmlns:m="urn:m" xmlns:a14="urn:a14"
            xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
          <p:spTree><p:grpSp><p:cNvPr id="3"/><p:grpSpPr><a:xfrm>
            <a:off x="100000" y="0"/><a:ext cx="500000" cy="500000"/>
            <a:chOff x="0" y="0"/><a:chExt cx="1000000" cy="1000000"/>
          </a:xfrm></p:grpSpPr>
          <mc:AlternateContent><mc:Choice Requires="a14">${unknown?'<a14:unsupported/>':shape(38,x,math)}</mc:Choice>
            <mc:Fallback>${shape(38,fallbackX,"<a:t>preview</a:t>")}</mc:Fallback></mc:AlternateContent>
          </p:grpSp></p:spTree></p:sld>`;
        return {parts:{
          "ppt/presentation.xml":'<p xmlns:r="urn:r"><sldSz cx="1000000" cy="1000000"/><sldIdLst><sldId id="21" r:id="x"/></sldIdLst></p>',
          "ppt/_rels/presentation.xml.rels":'<r><Relationship Id="x" Target="slides/slide1.xml"/></r>',
          "ppt/slides/slide1.xml":xml
        },media:{}};
      }
      const before=deck(600000);
      const diff=after=>HakurouCompare.pair({before,after}).rows[0];
      const row=diff(deck(400000));
      return [row.changes.map(c=>[c.reason,c.o.key,c.o.kind,c.o.text,c.o.box[0],c.n.box[0]]),
        row.a.shapes.length,diff(deck(600000,100000)).kind,HakurouCompare.deck(deck(0,100000,true))[0].shapes[0]?.text];
    });
    assert.deepEqual(formulas,[[["位置或尺寸","38","公式","t",0.4,0.3]],1,"same","preview"]);
    console.log("PASS grouped equation move, single representation and unsupported choice fallback");
  }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
