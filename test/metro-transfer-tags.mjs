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
 check('带方位后缀的远距离同名站也执行距离过滤',()=>assert.equal(tags('西大街东',30.813,103.883).some(t=>String(t.id)==='17'),false));
 check('成都锦城学院去市名前缀后仍可匹配蓉2号线',()=>{
  const st=data.lines.find(l=>l.id==='T2').stations.find(s=>s.name==='锦城学院');assert.ok(tags('成都锦城学院',st.lat,st.lng).some(t=>t.id==='T2'));
 });
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('换乘标签回归通过：'+count+'项，无网络请求');
}finally{dom.window.close();}
