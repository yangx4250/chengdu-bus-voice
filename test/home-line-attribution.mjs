import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

/* 首页线路归属（2026-12-27 晚）：
   车来了 encryptedHomePage 的 nearSts[].lines[] 会把同名/近似名站的线路混在一起：
   用户截图里都江堰201A（真实站点 sId 028-23801「龙溪村村委会」）挂在了
   sId 028-23590「龙溪村委会」卡上。修复：用线路自己的站表按 targetStation.order
   核对 sId，对不上就剔除（Java 与 lib 同步）。 */

const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const lib = fs.readFileSync(new URL('../lib/chelaile.mjs', import.meta.url), 'utf8');

assert.ok(/filterMisattributedLines\(stops\)/.test(java), 'Java nearbyFromHomePage 没有调用串线过滤');
assert.ok(/private void filterMisattributedLines\(JSONArray stops\)/.test(java), 'Java 缺 filterMisattributedLines');
assert.ok(/lineStationSids\(/.test(java) && /line!encryptedLineDetail\.action/.test(java),
  'Java 没按线路站表核对归属');
assert.ok(/LINE_STATION_CACHE/.test(java) && /LINE_STATION_TTL/.test(java), 'Java 站表没做缓存');
assert.ok(/!realSid\.equals\(sid\)/.test(java), 'Java 过滤没有比对 sId');

assert.ok(/串线校验/.test(lib) && /#lineStationSids\(/.test(lib), 'lib nearby 没同步串线校验');
assert.ok(/realSid !== s\.stationId/.test(lib), 'lib 过滤没有比对 sId');

/* 真跑一遍 lib 的 nearby：201A 应只出现在龙溪村村委会卡片上 */
const KEY = Buffer.from('FF32AE65FBFD19414EAAFF6291A54B42', 'utf8');
function envelope(obj) {
  const cipher = crypto.createCipheriv('aes-256-ecb', KEY, null);
  cipher.setAutoPadding(true);
  const b64 = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]).toString('base64');
  return 'YGKJ' + JSON.stringify({ jsonr: { status: '00', data: { encryptResult: b64 } } }) + 'YGKJ##';
}
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.includes('stop!encryptedHomePage')) {
    return { ok: true, text: async () => envelope({ nearSts: [
      { sId: '028-23590', sn: '龙溪村委会', distance: 0, isSubway: 0, lines: [
        { line: { lineId: '028-716-0', name: '716', endSn: '花园公交站' }, targetStation: { order: 43 }, stnStates: [] },
        { line: { lineId: '028-366-0', name: 'P36', endSn: '花园公交站' }, targetStation: { order: 22 }, stnStates: [] },
        { line: { lineId: '00007312158728284', name: '都江堰201A', endSn: '龙溪村村委会' }, targetStation: { order: 34 }, stnStates: [] },
      ] },
      { sId: '028-23801', sn: '龙溪村村委会', distance: 24, isSubway: 0, lines: [
        { line: { lineId: '00007312158734055', name: '都江堰201A', endSn: '李冰广场' }, targetStation: { order: 1 }, stnStates: [] },
      ] },
    ] }) };
  }
  if (u.includes('line!encryptedLineDetail')) {
    const id = new URL(u).searchParams.get('lineId');
    const map = {
      '028-716-0': { 43: '028-23590' },
      '028-366-0': { 22: '028-23590' },
      '00007312158728284': { 34: '028-23801' },   // 201A 对应的是龙溪村村委会
      '00007312158734055': { 1: '028-23801' },
    }[id] || {};
    const stations = Object.entries(map).map(([order, sId]) => ({ order: Number(order), sId, sn: '' }));
    return { ok: true, text: async () => envelope({ line: { lineId: id }, stations }) };
  }
  throw new Error('unexpected fetch ' + u);
};

try {
  const { BusClient } = await import('../lib/chelaile.mjs');
  const client = new BusClient({ cityId: '007' });
  const near = await client.nearby(30.864216, 103.759756);
  const top = near.stops.find((s) => s.stationId === '028-23590');
  const bottom = near.stops.find((s) => s.stationId === '028-23801');
  assert.deepEqual(top.arrivals.map((a) => a.lineName), ['716', 'P36'],
    '201A 串线到龙溪村委会卡上，应剔除');
  assert.deepEqual(top.lineNameList, ['716', 'P36'], '龙溪村委会线路名也要同步剔除');
  assert.deepEqual(bottom.arrivals.map((a) => a.lineName), ['都江堰201A'], '201A 应留在龙溪村村委会卡上');
  assert.equal(bottom.arrivals[0].toward, '李冰广场', '方向保持 201A 自己的方向');
} finally {
  globalThis.fetch = realFetch;
}

console.log('PASS 首页线路归属：串线到同名站的线路按线路站表剔除（201A 只留在龙溪村村委会）');
