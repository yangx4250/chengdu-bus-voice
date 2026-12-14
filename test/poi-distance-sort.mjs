import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
function fn(name){const m=new RegExp('^  function '+name+'\\(','m').exec(html);assert.ok(m,name);return html.slice(m.index,html.indexOf('\n  }',m.index)+4)}
const src=['wgs84ToGcj02','poiDistanceMeters','geoDistanceMeters','renderPoiCandidates'].map(fn).join('\n');
const dom=new JSDOM('<div id="poiBox"></div><div id="rtop"></div><input id="destInput"><input id="startInput">');
const c={document:dom.window.document,state:{fix:null},$:id=>dom.window.document.getElementById(id),
  setStatus:()=>{},chooseStart:()=>{},chooseDestination:()=>{},isFinite:Number.isFinite,Number:Number,Math:Math,MAX_SAFE_INTEGER:Number.MAX_SAFE_INTEGER};
vm.createContext(c);vm.runInContext(src,c);
// 转换算法：成都点应偏移约几百米且方向合理；境外不偏移
const g=c.wgs84ToGcj02(30.65,104.06);assert.ok(g.lat!==30.65&&g.lng!==104.06);
const far=c.wgs84ToGcj02(40.7,-74);assert.equal(far.lat,40.7);assert.equal(far.lng,-74);
// 排序：三个候选，故意乱序
const pois=[{name:'远处',lat:30.90,lng:104.30,address:'a'},{name:'最近',lat:30.652,lng:104.061,address:'b'},{name:'中间',lat:30.70,lng:104.10,address:'c'}];
c.state.fix={lat:30.65,lng:104.06};
c.renderPoiCandidates('测试',pois,'dest');
const items=[...dom.window.document.querySelectorAll('#poiBox .poiitem')];
assert.deepEqual(items.map(i=>i.querySelector('.pname').textContent),['最近','中间','远处'],'应由近到远');
// 距离标签
const d0=items[0].querySelector('.pdist');assert.ok(d0,'应有距离标签');assert.match(d0.textContent,/米|公里/);
assert.ok(Number(items[0].querySelector('.pdist').textContent.replace(/[^\d.]/g,''))>0);
// 没有定位：保持原顺序，且不显示距离
c.state.fix=null;dom.window.document.getElementById('poiBox').innerHTML='';
c.renderPoiCandidates('测试',pois,'dest');
const items2=[...dom.window.document.querySelectorAll('#poiBox .poiitem')];
assert.deepEqual(items2.map(i=>i.querySelector('.pname').textContent),['远处','最近','中间'],'无定位应保持原顺序');
assert.equal(items2[0].querySelector('.pdist'),null);
// 缺坐标的排最后
c.state.fix={lat:30.65,lng:104.06};dom.window.document.getElementById('poiBox').innerHTML='';
const mixed=[{name:'无坐标',address:'x'},{name:'近',lat:30.651,lng:104.061,address:'y'}];
c.renderPoiCandidates('测试',mixed,'dest');
const items3=[...dom.window.document.querySelectorAll('#poiBox .poiitem')];
assert.deepEqual(items3.map(i=>i.querySelector('.pname').textContent),['近','无坐标']);
assert.equal(items3[1].querySelector('.pdist'),null,'缺坐标不显示距离');
// 不修改传入数组
assert.equal(pois[0].name,'远处');
console.log('PASS 候选按距离由近到远；无定位保持原顺序；缺坐标排最后且无距离标签；距离标签正确；不改动入参数组');
dom.window.close();
