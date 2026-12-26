import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (rel) => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const chelaileJava = read('app/src/com/chengdu/bus/ChelaileClient.java');
const chelaileJs = read('lib/chelaile.mjs');
const bridge = read('app/src/com/chengdu/bus/BusBridge.java');
const html = read('app/assets/index.html');

/* 车来了时刻表：今日无数据时要请求 tabType=1 历史班次，优先昨日/前日实际 */
assert.ok(/extra\.put\("tabType", "0"\)/.test(chelaileJava)
  && /extra\.put\("tabType", "1"\)/.test(chelaileJava),
  'ChelaileClient 缺少 tabType=1 历史班次请求');
assert.ok(/hasTimetableSegments\(hYest\)[\s\S]{0,120}source = "昨日实际"/.test(chelaileJava),
  'Java 历史班次没有优先用昨日实际');
assert.ok(/hasTimetableSegments\(hBefore\)[\s\S]{0,120}source = "前日实际"/.test(chelaileJava),
  'Java 历史班次缺少前日实际兜底');
assert.ok(/hasTimetableSegments\(hToday\)[\s\S]{0,120}source = "今日实际"/.test(chelaileJava),
  'Java 历史班次缺少今日实际兜底');

assert.ok(/preferHistory = false/.test(chelaileJs), 'Node 时刻表没有历史优先开关');
assert.ok(/\[[\s\S]{0,50}'昨日实际', data\.yesterdayTimetable[\s\S]{0,120}'前日实际', data\.beforeYesterdayTimetable/.test(chelaileJs),
  'Node 历史班次顺序不是昨日→前日');
assert.ok(/tabType: '1'/.test(chelaileJs), 'Node 时刻表没有请求 tabType=1');
assert.ok(/const out = normalizeChelaileTimetable\(hist, detail, lineId, true\)/.test(chelaileJs),
  'Node 时刻表没有使用历史班次结果');

/* 车来了/历史班次都没有时，回退线路再用掌上公交时刻表 */
assert.ok(/case "timetable":/.test(bridge), 'BusBridge 缺少 timetable 分支');
const ttAt = bridge.indexOf('case "timetable":');
const ttBlock = bridge.slice(ttAt, ttAt + 2200);
assert.ok(/fallbackMatchFor\(args, lineId, null\)/.test(ttBlock),
  '时刻表缺少无实时线路的掌上公交回退');
assert.ok(/fmg\.timetable\(match\.lineId\)/.test(ttBlock),
  '没有调用掌上公交 CMD207 时刻表');
assert.ok(/掌上公交/.test(ttBlock), '掌上公交时刻表没有标记来源');
assert.ok(/mgTt\.put\("lineId", lineId\)/.test(ttBlock), '回退时刻表没有保留车来了 lineId');
assert.ok(/data\.source/.test(html) && /data\.title/.test(html),
  '页面没有显示时刻表来源/标题');

console.log('PASS 时刻表历史补齐：今日缺失→昨日/前日实际，必要时回退掌上公交时刻表');
