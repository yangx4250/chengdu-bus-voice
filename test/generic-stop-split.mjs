import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

/* 招呼站不按站名归类，按坐标拆分：
   接口把多个共享 sId 的「招呼站」归成一张卡，线路 targetStation.order 对应
   自家站表的坐标不同，应按坐标拆成多个物理站台卡。Java 与 lib 同步。 */

const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/ChelaileClient.java', import.meta.url), 'utf8');
const lib = fs.readFileSync(new URL('../lib/chelaile.mjs', import.meta.url), 'utf8');
assert.ok(/splitGenericStopsByCoord\(stops, lat, lng\)/.test(java), 'Java nearby 没有按坐标拆分招呼站');
assert.ok(/splitGenericStopsByCoord\(stops, lat, lng\)/.test(lib), 'lib nearby 没有按坐标拆分招呼站');
assert.ok(/isGenericStopName/.test(java) && /isGenericStopName/.test(lib), '缺通用站名判断');
assert.ok(/wgsLat/.test(java) && /wgsLat/.test(lib), '站表缓存没记录站点坐标');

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
      { sId: '028-4519', sn: '招呼站', distance: 300, isSubway: 0, namesakeStSize: 27,
        lines: [
          { line: { lineId: '028-716-0', name: '716', endSn: '花园公交站' }, targetStation: { order: 42 }, stnStates: [] },
          { line: { lineId: '028-366-0', name: 'P36', endSn: '花园公交站' }, targetStation: { order: 21 }, stnStates: [] },
          { line: { lineId: '0028103570211', name: 'P46', endSn: '花园公交站' }, targetStation: { order: 5 }, stnStates: [] },
        ] },
    ] }) };
  }
  if (u.includes('line!encryptedLineDetail')) {
    const id = new URL(u).searchParams.get('lineId');
    const map = {
      '028-716-0': { 42: [30.862396, 103.757986] },
      '028-366-0': { 21: [30.862396, 103.757986] },
      '0028103570211': { 5: [30.866000, 103.754000] },
    }[id] || {};
    const stations = Object.entries(map).map(([order, c]) => ({
      order: Number(order), sId: '028-4519', sn: '招呼站', wgsLat: c[0], wgsLng: c[1],
    }));
    return { ok: true, text: async () => envelope({ line: { lineId: id }, stations }) };
  }
  throw new Error('unexpected fetch ' + u);
};

try {
  const { BusClient } = await import('../lib/chelaile.mjs');
  const client = new BusClient({ cityId: '007' });
  const near = await client.nearby(30.8643, 103.7598);
  const stops = near.stops.filter((s) => s.name === '招呼站');
  assert.equal(stops.length, 2, '招呼站应按坐标拆成 2 张卡');
  const nearA = stops.find((s) => Math.abs(s.lat - 30.862396) < 1e-6);
  const nearB = stops.find((s) => Math.abs(s.lat - 30.866) < 1e-6);
  assert.ok(nearA && nearB, '拆分后各卡应带自己的坐标');
  assert.deepEqual(nearA.lineNameList, ['716', 'P36'], '同一坐标的线路放同一张卡');
  assert.deepEqual(nearB.lineNameList, ['P46'], '不同坐标的线路拆到各自卡');
  assert.equal(nearA.namesakeStSize, 1, '拆分后不再显示 27 个同名站台');
  assert.ok(nearB.distanceMeters > nearA.distanceMeters, '按用户坐标重算距离并排序');
} finally {
  globalThis.fetch = realFetch;
}
console.log('PASS 招呼站按坐标拆分：同坐标同卡、不同坐标拆卡、距离重算');
