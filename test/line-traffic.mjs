import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java',import.meta.url),'utf8');
const lib=fs.readFileSync(new URL('../lib/chelaile.mjs',import.meta.url),'utf8');

/* Java：详情接口解析 roads 并透传给 matrix */
assert.ok(/normalizeRoads\(JSONArray raw\)/.test(java),'缺少 roads 规范化');
assert.ok(/normalizeRoads\(data\.optJSONArray\("roads"\)\)/.test(java),'lineDetail 没解析 roads');
assert.ok(/roadsOut = detail\.optJSONArray\("roads"\)/.test(java),'stationMatrix 没透传 roads');
assert.ok(/o\.put\("TVL"/.test(java) && /o\.put\("TPC"/.test(java),'路况分级/占比未输出');
/* lib：详情结果带 roads */
assert.ok(/traffic: Number\(data\.traffic\)/.test(lib) && /roads,/.test(lib),'lib lineDetail 没带 roads');

/* CSS + 调用链 */
assert.ok(/\.chip \.ltraffic \{/.test(html) && /\.tvl-1 \{ background: var\(--c-2ea46e\)/.test(html) && /\.tvl-4 \{ background: var\(--c-9b1c2c\)/.test(html) && /--c-2ea46e: #2ea46e/.test(html) && /--c-9b1c2c: #9b1c2c/.test(html),'路况条样式缺失（统一颜色 token）');
assert.ok(/if \(updateBusMarksOnly\(box\)\) \{ paintLineTraffic\(box\); scheduleTrackLayout\(\); return; \}/.test(html),'自动刷新轻量分支没更新路况');
assert.ok(/paintLineTraffic\(box\);\s*\n\s*scheduleTrackLayout\(\);/.test(html),'完整重建后没画路况');
assert.ok(/lv\.roads = Array\.isArray\(data\.roads\) \? data\.roads : \[\]/.test(html),'loadMatrix 没接 roads');
assert.ok(/chip\.setAttribute\("data-road-index", String\(si\)\)/.test(html),'站名芯片没记路况索引');

/* 运行真实的 paintLineTraffic / roadTrafficPieces */
function fn(name){
  const m=new RegExp('^  (?:async )?function '+name+'\\(','m').exec(html);
  assert.ok(m,'missing '+name);
  return html.slice(m.index,html.indexOf('\n  }',m.index)+4);
}
const dom=new JSDOM('<div id="box"></div>',{url:'https://fixture.local/',runScripts:'outside-only'});
const w=dom.window;
const box=w.document.getElementById('box');
for(let i=0;i<4;i++){
  const c=w.document.createElement('div');c.className='chip';c.setAttribute('data-road-index',String(i));c.textContent='S'+i;box.appendChild(c);
}
const ctx={document:w.document,state:{lineView:{roads:[
  [{TPC:0.4,TVL:1},{TPC:0.6,TVL:2}],
  [{TPC:1,TVL:3}],
  [{TPC:1,TVL:0}],
  [{TPC:1,TVL:4}]
]}}};
vm.createContext(ctx);
vm.runInContext(fn('roadTrafficPieces')+'\n'+fn('paintLineTraffic'),ctx);
ctx.paintLineTraffic(box);
const chips=[...box.children];
assert.equal(chips[0].querySelectorAll('.ltraffic-seg').length,2,'首段应有 2 个路况细分');
assert.equal(chips[0].querySelectorAll('.ltraffic-seg')[0].className,'ltraffic-seg tvl-1');
assert.equal(chips[0].querySelectorAll('.ltraffic-seg')[1].className,'ltraffic-seg tvl-2');
assert.match(chips[0].querySelectorAll('.ltraffic-seg')[0].style.flex,/0\.4/);
assert.ok(chips[0].classList.contains('traffic-on'));
assert.equal(chips[1].querySelectorAll('.ltraffic-seg')[0].className,'ltraffic-seg tvl-3');
assert.ok(!chips[2].classList.contains('traffic-on'),'TVL=0 的段不画彩色路况条');
assert.equal(chips[3].querySelector('.ltraffic'),null,'最后一站没有下一段');
// 更新路况后再画不能重复叠加
ctx.state.lineView.roads=[[{TPC:1,TVL:4}]];
ctx.paintLineTraffic(box);
assert.equal(chips[0].querySelectorAll('.ltraffic').length,1,'重复刷新不能叠加多条路况');
assert.equal(chips[0].querySelectorAll('.ltraffic-seg')[0].className,'ltraffic-seg tvl-4');
assert.ok(!chips[1].classList.contains('traffic-on'),'新数据没有该段时应清除旧路况');
dom.window.close();
console.log('PASS 路况接入：详情解析 roads、matrix 透传、站间路段按 TVL 分级上色');
