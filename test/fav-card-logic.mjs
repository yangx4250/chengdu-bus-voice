import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/DetailMap.java', import.meta.url), 'utf8');

/* 站名行吸顶：和收藏标题一样，气泡上方到屏幕顶整段不透明遮罩 */
assert.ok(/\.bus\.stop-tappable:not\(\.collapsed\) \.head\.stuck::before \{[^}]*bottom: 100%[^}]*height: calc\(var\(--homeTopH, 64px\) \+ 34px\)[^}]*background: var\(--bg\)/.test(html),
  '站名行吸顶（.stuck）时上方必须整段遮住，未吸顶时不遮上方内容');

/* 首页站点卡：站名不可点击跳转，整卡（含站名）只能展开/收起 */
const renderStopsFn = (html.match(/function renderStops\(stops, budget\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(renderStopsFn.length > 0, '缺少 renderStops');
assert.ok(!/classList\.contains\("stopname"\)/.test(renderStopsFn), '首页站名不应再触发跳转站点页');
assert.ok(/card\.onclick = function \(ev\) \{\s*if \(ev && ev\.stopPropagation\) ev\.stopPropagation\(\);\s*toggleExpand\(\);\s*\};/.test(renderStopsFn),
  '首页站点卡点击应只控制展开/收起');

/* 收藏卡：方向、站点、点击参数与下面附近线路卡一致 */
const cardFn = (html.match(/function renderFavLineCard\(fav\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(cardFn.length > 0, '缺少 renderFavLineCard');
assert.ok(/openDetail\(\{[\s\S]*?lineId: lineId,[\s\S]*?routeDirId: info\.routeDirId \|\| "",[\s\S]*?stationId: sid,[\s\S]*?fromOrder: info\.stationOrder \|\| 0,[\s\S]*?nearLat: fx1\.lat,[\s\S]*?nearLng: fx1\.lng/.test(cardFn),
  '收藏卡点击应和线路卡一样带 routeDirId/stationId/fromOrder/nearLat/nearLng 进详情');
const etaFn = (html.match(/async function refreshFavLineEta\(fav, ui\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(etaFn.length > 0, '缺少 refreshFavLineEta');
assert.ok(/getLineDirPref\(fav\.lineName\)/.test(etaFn), '收藏卡要读取用户上次选的方向偏好');
assert.ok(/etaFillCache\[key\]/.test(etaFn) && /rpc\("stationStatus"/.test(etaFn), '收藏卡到站补拉要和线路卡同一套 stationStatus 缓存');
assert.ok(/findStation\(detail/.test(etaFn) && /favStationGroup\(/.test(etaFn), '收藏卡方向与站点解析要与线路卡一致');
assert.ok(/function favGroupHasLine\(g, wantKey\)/.test(html) && /lineNameList/.test(html) && /!favGroupHasLine\(g, wantKey\)\) continue;/.test(html),
  '收藏卡候车站要按站点是否含该线路匹配，不能只看 arrivals（无实时线路会异步补拉）');
assert.ok(/先按站名找/.test(html) && /String\(g\.name \|\| ""\) !== String\(station\.name\)/.test(html),
  '收藏卡解析站点时同名站点优先，不能被更远的同线路站抢走');
assert.ok(/favNearbyArrival\(fav, preferId, pref && pref\.toward\)/.test(etaFn), '收藏卡按最近站点 + 方向偏好匹配');
assert.ok(/homeDirDirty\) \{[\s\S]{0,300}renderFavs\(\)/.test(html), '详情换向返回首页要立刻按新方向重画收藏卡');

/* 导航镜头方位：取当前所在路段方向，不再用最近点+2 前瞻吃进转角后路段 */
assert.ok(/function navBearingDeg\(a, b\)/.test(html) && /function navBearingAt\(path, p\)/.test(html), '缺少当前路段方位角计算');
assert.ok(/var deg = st\.guiding \? navBearingAt\(path, st\.me \|\| st\.origin\) : 0;/.test(html),
  '导航镜头方位应使用 navBearingAt（当前路段），不能用 +2 点前瞻');
assert.ok(!/\(prog\.nearest \|\| 0\) \+ 2\]/.test(html), '仍在用最近点+2 前瞻，会提前转到转角后的路段');
assert.ok(/me\.has\("deg"\)/.test(java) && /aheadBearing = \(float\) \(\(\(me\.optDouble\("deg"/.test(java),
  '原生开始导航过渡应直接采用 JS 算好的当前路段方位角');


/* 回归：最近站点 arrivals 为空但 lineNameList 有线路时，不能被更远站点抢走候车站 */
{
  const fns = (html.match(/function favGroupHasLine\(g, wantKey\) \{[\s\S]*?\n  \}\n  function favNearbyArrival[\s\S]*?\n  \}/) || [''])[0];
  assert.ok(fns, '缺少 favNearbyArrival/favGroupHasLine');
  const lineNameKey = (name) => String(name || '').trim().replace(/路$/, '');
  const favNearbyArrival = new Function('state', 'lineNameKey', fns + '\nreturn favNearbyArrival;')({
    groups: [
      { name: '花园永泉', distance: 35, lineNameList: ['P02路', 'P10路'], arrivals: [] },
      { name: '龙溪村委会', distance: 293, lineNameList: ['716路', 'P36路'], arrivals: [] },
      { name: '招呼站', distance: 581, lineNameList: ['716路', 'P36路'], arrivals: [
        { lineName: '716路', lineId: '028-716-0', toward: '花园公交站', etaSeconds: 600 }
      ] }
    ]
  }, lineNameKey);
  const hit = favNearbyArrival({ lineName: '716', lineId: '028-716-0' }, '028-716-0', '花园公交站');
  assert.equal(hit && hit.group && hit.group.name, '龙溪村委会', '最近站点含线路但 arrivals 为空时也必须选最近站，不能被更远招呼站抢走');
}

console.log('PASS 站名吸顶遮罩/站名不可点击/收藏卡与线路卡同逻辑/导航方位取当前路段');
