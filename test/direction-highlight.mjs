import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
function block(startPat,endPat){
  const m=new RegExp(startPat,'m').exec(html);assert.ok(m,startPat);
  const e=new RegExp(endPat,'m').exec(html.slice(m.index+1));
  assert.ok(e,endPat);
  return html.slice(m.index,m.index+1+e.index);
}
const helper=block('^  /\\* 方向芯片是否高亮','^  function renderLineDirections\\(\\) \\{');
const rdd=block('^  function renderDetailDirections\\(\\) \\{','^  /\\* 详情页切方向');
const dom=new JSDOM('<div id="ddirs"></div>');
const c={document:dom.window.document,$:id=>dom.window.document.getElementById(id),
 centerActiveChip:()=>{},dirLabel:d=>d.name,serviceTimeText:(a,b)=>(a||'')+'·'+(b||''),
 state:{lineView:{lineId:'16路|1',startSn:'川北幼专',endSn:'川陕甘市场'}},
 view:{directions:[{lineId:'16路|0',name:'往 川北幼专',startSn:'川陕甘市场',endSn:'川北幼专',firstTime:'06:40',lastTime:'20:30'},
                   {lineId:'16路|1',name:'往 川陕甘市场',startSn:'川北幼专',endSn:'川陕甘市场',firstTime:'06:40',lastTime:'20:00'}],
       lineId:'16路|1',routeDirId:'16路|1',activeDirIdx:-1}};
vm.createContext(c);vm.runInContext(helper+rdd,c);
c.renderDetailDirections();
let chips=[...c.document.querySelectorAll('#ddirs .chip')];
assert.equal(chips.length,2);
assert.ok(chips[1].classList.contains('on'),'按 lineId 应高亮第二个方向');
assert.ok(!chips[0].classList.contains('on'));

// E交通：lineId 是数字，方向 id 格式不同 —— 必须靠起终点兜底，仍然有高亮
c.view={lineId:'130',routeDirId:'130',activeDirIdx:-1,
 directions:[{lineId:'16路|0',name:'往 川北幼专',startSn:'川陕甘市场',endSn:'川北幼专'},
             {lineId:'16路|1',name:'往 川陕甘市场',startSn:'川北幼专',endSn:'川陕甘市场'}]};
c.state.lineView={lineId:'130'};
c.renderDetailDirections();
chips=[...c.document.querySelectorAll('#ddirs .chip')];
assert.ok(chips.filter(x=>x.classList.contains('on')).length===1,'id 对不上时也必须恰好一条高亮');

// 点击换向后按下标高亮
c.view.activeDirIdx=0;
c.renderDetailDirections();
chips=[...c.document.querySelectorAll('#ddirs .chip')];
assert.ok(chips[0].classList.contains('on')&&!chips[1].classList.contains('on'),'点击后按下标高亮');

// renderLineDirections 同样能高亮（lv 的 lineId 对不上时靠起终点/兜底）
const rld=block('^  function renderLineDirections\\(\\) \\{','^  var nearestRetrying');
c.fillDirectionTimes=async d=>d;
vm.runInContext(rld,c);
c.state.lineView={lineId:'130',directions:c.view.directions};
c.renderLineDirections();
chips=[...c.document.querySelectorAll('#ddirs .chip')];
assert.equal(chips.filter(x=>x.classList.contains('on')).length,1,'renderLineDirections 也必须有且仅有一条高亮');
console.log('PASS 两处方向渲染共用高亮判断：id 命中/起终点兜底/点击下标，任何数据源恰好一条高亮');
dom.window.close();process.exit(0);
