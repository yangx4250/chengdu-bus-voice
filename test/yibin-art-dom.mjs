import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
let html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const helper = fs.readFileSync(new URL('../app/assets/yibin-art.js', import.meta.url), 'utf8');
html = html.replace('<script src="yibin-art.js"></script>', '<script>' + helper + '</script>');
const staticData = JSON.parse(/<script type="application\/json" id="metroData">([\s\S]*?)<\/script>/.exec(html)[1]);
const lines = staticData.lines.filter(l => l.source === 'yibin-art');
const calls = [], errors = [], tasks = new Map(); let seq = 0;
let pending = null;
const dom = new JSDOM(html, { runScripts:'dangerously', pretendToBeVisual:true, url:'https://local/', virtualConsole:new VirtualConsole(),
 beforeParse(w) {
  w.addEventListener('error', ev => errors.push(ev.error || ev.message));
  w.scrollTo = () => {};
  w.HTMLMediaElement.prototype.load = () => {};
  w.HTMLMediaElement.prototype.pause = () => {};
  w.AndroidBus = {
   start(method,payload) {
    const args=JSON.parse(payload); calls.push({method,args}); const id='test'+(++seq);
    let value;
    if (method==='yibinTrains') {
      const l=lines.find(l=>l.artLineName===args.lineName), a=l.stations[2],b=l.stations[3];
      const stamp=new Date(Date.now()+8*3600000).toISOString().replace(/[-:TZ.]/g,'').slice(0,14);
      value={updatedAt:Date.now(),trams:[{tramCode:'fixture-1',fromTerminusName:a.name,toTerminusName:b.name,fromTerminus:'not-a-seq',toTerminus:'another-id',isUpDown:'up',atStation:false,latitude:(a.lat+b.lat)/2,longitude:(a.lng+b.lng)/2,infoUpdateTime:stamp,speed:0}]};
      if (pending) { pending.id=id; pending.value=value; tasks.set(id,null); return id; }
    } else if (method==='yibinSites') value={lineInfo:[]};
    else if (method==='location') value={lat:30.65,lng:104.06,accuracy:10,stale:false};
    else if (method==='city') value={cityId:'001',city:'成都',covered:true};
    else if (method==='nearby' || method==='nearbyPhysical') value={stops:[]};
    else if (method==='metroTrains') value={trains:[]};
    else value={};
    tasks.set(id,value);return id;
   },
   poll(id) { const value=tasks.get(id); return JSON.stringify(value===null?{state:'running'}:{state:'ok',data:value}); },
   appInfo:()=>JSON.stringify({version:'2.5.5',code:276}), updateVersion:()=>JSON.stringify({name:'2.5.5',code:276}),
   setView(){},setUiMode(){},setVolume(){},note(){},alightStatus:()=>'{"running":false}',backend:()=>'{}',
  };
 }
});
const w=dom.window,doc=w.document;
const settle = async(ms=100)=>new Promise(r=>setTimeout(r,ms));
try {
 await settle(); assert.equal(errors.length,0,String(errors[0]));
 doc.getElementById('tabMetro').click(); await settle();
 assert.equal(doc.querySelectorAll('#mpList .mprow').length,staticData.lines.length);
 assert.ok(doc.getElementById('mpList').textContent.includes('宜宾智轨'));
 assert.equal(lines.length,6);
 const original=lines.find(l=>l.id==='YB-T1-1');
 const before=calls.length;
 // 直接点击已渲染的选择行，不通过会先选成都1号线的测试兼容入口。
 const rows=[...doc.querySelectorAll('#mpList .mprow')]; rows.find(r=>r.textContent.includes(original.shortName)).click();
 await settle();
 assert.equal(doc.getElementById('metro').classList.contains('hidden'),false);
 assert.ok(doc.getElementById('mhead').textContent.includes(original.shortName));
 assert.equal(doc.getElementById('mhead').textContent.split(original.from).length - 1, 1, '起点只显示一次');
 assert.equal(doc.getElementById('mhead').textContent.split(original.to).length - 1, 1, '终点只显示一次');
 assert.ok(!doc.getElementById('mlines').textContent.includes(original.from), '顶部芯片不拼首末站');
 assert.equal(doc.querySelectorAll('#mlist .mtrow2').length,original.stations.length);
 assert.ok(calls.slice(before).some(c=>c.method==='yibinTrains'));
 assert.ok(!calls.slice(before).some(c=>['metroDistances','metroStationNames','metroTrains','metroNearby'].includes(c.method)));
 const stationRows=doc.querySelectorAll('#mlist .mtrow2');
 stationRows[4].querySelector('.mtrail.left .mtdot').click(); await settle();
 assert.ok(doc.getElementById('marrWrap').textContent.includes('预计'));
 assert.ok(doc.getElementById('marrWrap').textContent.includes('非') || doc.getElementById('marrWrap').textContent.includes('估算'));
 assert.ok(!doc.getElementById('marrWrap').textContent.includes('NaN'));
 assert.ok(doc.getElementById('mdrawerBtns').textContent.includes('待实机定位校准'));
 console.log('✓ 选择页六分支、原生查询分流、轨道站序、预计到站抽屉和定位提醒提示通过');
 // 换到不同线路时，前一个响应迟到不能覆盖新选择。
 pending={}; doc.querySelectorAll('#mlines .chip')[staticData.lines.findIndex(l=>l.id==='YB-T4-1')].click(); await settle();
 const held=pending; pending=null;
 doc.querySelectorAll('#mlines .chip')[staticData.lines.findIndex(l=>l.id==='YB-T2-1')].click(); await settle();
 tasks.set(held.id,held.value); await settle(150);
 assert.ok(doc.getElementById('mhead').textContent.includes('T2'));
 assert.equal(doc.querySelectorAll('#mlist .mtrow2').length,lines.find(l=>l.id==='YB-T2-1').stations.length);
 assert.equal(errors.length,0,String(errors[0]));
 console.log('✓ T4 迟到响应不覆盖 T2 选择，整页无未捕获异常');
} finally { w.close(); }
