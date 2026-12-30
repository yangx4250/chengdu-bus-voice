import fs from 'node:fs';
import assert from 'node:assert/strict';
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../lib/mygolbs.mjs', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

assert.ok(/bus_lat/.test(java) && /bus_lng/.test(java) && /Geo\.gcjToWgs\(blat, blng\)/.test(java),
  'Java 掌上公交没有读取并转换车辆实时经纬度');
assert.ok(/item\.put\("lat", busLat\.get\(plate\)\)/.test(java) && /meta\.put\("lat", bus\.optDouble\("lat", 0\)\)/.test(java),
  'Java 掌上公交 arrivals / matrix 没有带出车辆坐标');
assert.ok(/gcjToWgs\(/.test(js) && /bus_lat/.test(js) && /meta\.lat = bus\.lat/.test(js),
  'Node 掌上公交没有读取并转换车辆实时经纬度');
assert.ok(/lineMapBusHeading\(g\.lat, g\.lng, stations, b\.moveTo \|\| b\.order, pathInfo\.points\)/.test(html),
  '掌上公交车头方向要按 moveTo 和道路局部切线计算');
console.log('PASS 掌上公交车辆坐标：bus_lat/bus_lng → arrivals/matrix，地图车标随实时 GPS 移动');
