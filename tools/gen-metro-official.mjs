/**
 * 把高德地铁 drw/info 数据转成地铁线路图静态数据（metro-*-official.js）。
 *
 * 用法：
 *   node tools/gen-metro-official.mjs <drw.json> <info.json> <out.js> \
 *        <varName> <city> <adcode> <title> [colorMap.json]
 *
 * colorMap.json（可选）：{ "1号线": "#E10413", ... } 覆盖高德配色，
 * 让图上颜色和地铁页/官方接口一致。
 *
 * 输出结构与 metro-tianjin-official.js 一致：
 *   { city, adcode, title, origin, lines:[{name,key,color,stations:[{name,x,y,sid,lnglat}],poly,ls}],
 *     stations:{ name:{x,y,lines,lat,lng} }, bounds:{minX,maxX,minY,maxY} }
 * stations 里额外带 lat/lng（真实经纬度），给站点详情的附近公交/路线规划用。
 */
import fs from 'node:fs';

const [, , drwPath, infoPath, outPath, varName, city, adcodeArg, title, colorMapPath] = process.argv;
if (!drwPath || !outPath || !varName || !city || !adcodeArg || !title) {
  console.error('参数：drw.json info.json out.js varName city adcode title [colorMap.json]');
  process.exit(1);
}

const drw = JSON.parse(fs.readFileSync(drwPath, 'utf8'));
const info = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
const colorMap = colorMapPath ? JSON.parse(fs.readFileSync(colorMapPath, 'utf8')) : null;

const adcode = Number(adcodeArg) || info.i || 0;
const origin = drw.o || null;

function px(s) {
  const [x, y] = String(s).trim().split(/\s+/).map(Number);
  return { x, y };
}
function ll(s) {
  const [lng, lat] = String(s).split(',').map(Number);
  return isFinite(lat) && isFinite(lng) ? { lat, lng } : null;
}

const lines = [];
const stations = {};
const stLines = new Map();

for (const ln of drw.l || []) {
  const name = String(ln.ln || '').trim();
  if (!name) continue;
  const color = (colorMap && colorMap[name]) ? colorMap[name] : '#' + String(ln.cl || '1B2A7A');
  const st = (ln.st || []).filter((s) => s && s.n && s.p);
  if (st.length < 2) continue;

  const lineStations = st.map((s) => {
    const { x, y } = px(s.p);
    const geo = ll(s.sl);
    return {
      name: s.n,
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      sid: s.sid || '',
      lnglat: s.sl || '',
    };
  });
  const poly = lineStations.map((s) => [s.x, s.y]);
  lines.push({
    name,
    key: String(ln.kn || ln.ln || ''),
    color,
    ls: String(ln.ls || ''),
    stations: lineStations,
    poly,
  });

  for (const s of lineStations) {
    if (!stLines.has(s.name)) stLines.set(s.name, []);
    const arr = stLines.get(s.name);
    if (!arr.includes(name)) arr.push(name);
    if (!stations[s.name]) {
      const geo = ll((st.find((q) => q.n === s.name) || {}).sl);
      stations[s.name] = { x: s.x, y: s.y, lines: arr.slice(), lat: geo ? geo.lat : null, lng: geo ? geo.lng : null };
    }
  }
}

let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (const s of Object.values(stations)) {
  if (s.x < minX) minX = s.x;
  if (s.x > maxX) maxX = s.x;
  if (s.y < minY) minY = s.y;
  if (s.y > maxY) maxY = s.y;
}

const out = {
  city,
  adcode,
  title: String(title),
  origin,
  lines,
  stations,
  bounds: { minX: Math.floor(minX), maxX: Math.ceil(maxX), minY: Math.floor(minY), maxY: Math.ceil(maxY) },
};

fs.writeFileSync(outPath, 'window.' + varName + ' = ' + JSON.stringify(out) + ';\n');
console.log('写出', outPath, 'lines=' + lines.length, 'stations=' + Object.keys(stations).length,
  'bounds=' + JSON.stringify(out.bounds));
