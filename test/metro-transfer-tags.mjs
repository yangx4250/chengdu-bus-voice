import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM,VirtualConsole} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const data=JSON.parse(/<script type="application\/json" id="metroData">([\s\S]*?)<\/script>/.exec(html)[1]);
const errors=[];
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://local/',virtualConsole:new VirtualConsole(),beforeParse(w){w.addEventListener('error',e=>errors.push(e.message));w.scrollTo=()=>{};}});
try{
 const tags=dom.window.cdBusMetroTagsFor;
 assert.equal(typeof tags,'function');
 const art=xs=>xs.filter(x=>String(x.id).startsWith('YB-'));
 let count=0;
 function check(name,fn){fn();count++;console.log('✓ '+name);}
 const cd={lat:30.81,lng:103.89};
 check('郫都区客运中心子串匹配不会挂宜宾T4',()=>assert.equal(art(tags('郫都区客运中心',cd.lat,cd.lng)).length,0));
 const t4=data.lines.find(l=>l.id==='YB-T4-1');
 const terminal=t4.stations.find(s=>s.name==='客运中心站');
 check('宜宾同名站在成都坐标仍被过滤',()=>assert.equal(art(tags(terminal.name,cd.lat,cd.lng)).length,0));
 check('无坐标、空坐标、零坐标、非法坐标均不凭名称标智轨',()=>{
  for(const [lat,lng] of [[undefined,undefined],[null,null],['',''],[0,0],[NaN,104],[200,104]]) assert.equal(art(tags(terminal.name,lat,lng)).length,0);
 });
 check('宜宾真实客运中心T4两分支合并为一个标签',()=>{
  const result=art(tags(terminal.name,terminal.lat,terminal.lng));assert.equal(result.length,1);assert.equal(result[0].label,'宜宾智轨 T4线');
 });
 check('真实宜宾站的方位/入口后缀匹配保留且不重复',()=>assert.equal(art(tags('客运中心站东',terminal.lat,terminal.lng)).length,1));
 check('宜宾坐标就近匹配保留T4标签',()=>assert.equal(art(tags('附近公交临时站',terminal.lat,terminal.lng)).length,1));
 check('成都所有轨道站点坐标与站名均不会挂宜宾标签',()=>{
  for(const line of data.lines.filter(l=>l.source!=='yibin-art')) for(const st of line.stations) if(st.lat&&st.lng) assert.equal(art(tags(st.name,st.lat,st.lng)).length,0,line.id+':'+st.name);
 });
 const chengdu=data.lines.find(l=>l.id==='1').stations.find(s=>s.name==='天府广场');
 check('成都正常地铁换乘1/2号线均保留',()=>{const ids=tags('地铁天府广场站',chengdu.lat,chengdu.lng).map(t=>String(t.id));assert.ok(ids.includes('1')&&ids.includes('2'));});
 const stationTags=dom.window.cdBusStationTransitTags;
 check('带方位后缀的火车北站西能匹配1/7号线',()=>{
   const ids=tags('火车北站西',undefined,undefined).map(t=>String(t.id));
   assert.ok(ids.includes('1')&&ids.includes('7'));
 });
 const k17_25={name:'火车北站西',stationTags:[{name:'BRT',color:'#66BE30'}],
   metros:[{lineId:'1218',lineNo:'1号线',color:'16,6,159'},{lineId:'1198',lineNo:'7号线',color:'106,209,227'}]};
 check('车来了 metros/stationTags 优先：火车北站西显示 BRT+1+7',()=>{
   const labels=Array.from(stationTags(k17_25),t=>t.label);
   assert.deepEqual(labels,['BRT','1号线','7号线']);
   assert.equal(stationTags(k17_25)[0].colour,'#66BE30');
 });
 const k17_27={name:'西南交大',stationTags:[{name:'BRT',color:'#66BE30'}],metros:[{lineId:'1198',lineNo:'7号线',color:'106,209,227'}]};
 check('上游只给7号线时不再凭静态数据误加6号线',()=>{
   assert.deepEqual(Array.from(stationTags(k17_27),t=>t.label),['BRT','7号线']);
 });
 const k17_23={name:'三环路（BRT）',stationTags:[{name:'BRT',color:'#66BE30'}],metros:[]};
 check('只有 BRT 的站也显示 BRT 标签',()=>assert.deepEqual(Array.from(stationTags(k17_23),t=>t.label),['BRT']));
 check('老数据没有 metros/stationTags 字段时仍走静态匹配',()=>{
   assert.ok(stationTags({name:'天府广场',lat:chengdu.lat,lng:chengdu.lng}).some(t=>t.id==='1'));
 });
 const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java',import.meta.url),'utf8');
 check('CheLaile 原生保留 metros/stationTags 并透传矩阵',()=>{
   assert.ok(/item\.put\("metros"/.test(java)&&/item\.put\("stationTags"/.test(java));
   assert.ok(/\.put\("metros", station\.optJSONArray\("metros"\)/.test(java));
   assert.ok(/\.put\("stationTags", station\.optJSONArray\("stationTags"\)/.test(java));
 });
 check('带方位后缀的远距离同名站也执行距离过滤',()=>assert.equal(tags('西大街东',30.813,103.883).some(t=>String(t.id)==='17'),false));
 check('成都锦城学院去市名前缀后仍可匹配蓉2号线',()=>{
  const st=data.lines.find(l=>l.id==='T2').stations.find(s=>s.name==='锦城学院');assert.ok(tags('成都锦城学院',st.lat,st.lng).some(t=>t.id==='T2'));
 });
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('换乘标签回归通过：'+count+'项，无网络请求');
}finally{dom.window.close();}
