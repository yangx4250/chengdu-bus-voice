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
// 精准匹配优先：搜「武侯祠」时同名最前，其次以它开头、再包含，最后才是其它（即便更近）
dom.window.document.getElementById('poiBox').innerHTML='';
c.state.fix={lat:30.65,lng:104.06};
const nameTest=[
  {name:'成都七中墨池书院中学',lat:30.652,lng:104.061,address:'武侯区-武青西三路666号'},
  {name:'武侯祠大街89号-27幢',lat:30.75,lng:104.15,address:'武侯区-武侯祠大街89号'},
  {name:'武侯祠',lat:30.80,lng:104.20,address:'武侯区-武侯祠'},
  {name:'成都融悦庭酒店(武侯祠宽窄巷子店)',lat:30.70,lng:104.10,address:'青羊区-芳邻路10号'},
];
c.renderPoiCandidates('武侯祠',nameTest,'dest');
const items4=[...dom.window.document.querySelectorAll('#poiBox .poiitem')];
assert.deepEqual(items4.map(i=>i.querySelector('.pname').textContent),
  ['武侯祠','武侯祠大街89号-27幢','成都融悦庭酒店(武侯祠宽窄巷子店)','成都七中墨池书院中学'],
  '精准匹配（同名→前缀→包含）应排在距离前面');
// 地址跟在公里数后面：同一行容器 .pmer 内先距离后地址
const mer0=items4[0].querySelector('.pmer');
assert.ok(mer0,'候选条目应有 .pmer 行');
assert.deepEqual([...mer0.children].map(k=>k.className),['pdist','paddr'],'地址应排在距离后面，同一行');
console.log('PASS 候选精准匹配优先（同名→前缀→包含→其它）再按距离；无定位保持原顺序；缺坐标排最后且无距离标签；地址排在距离后面同一行；不改动入参数组');
dom.window.close();
