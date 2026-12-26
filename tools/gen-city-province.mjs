/**
 * 生成 city-province.js：全国省/市/区 名称 → 省份（短名）映射，
 * 给城市切换面板「按省份归类」用（前端 window.CITY_PROVINCE）。
 *
 * 数据源：modood/Administrative-divisions-of-China 的 pca-code.json
 * （省 → 市 → 区 三级树，一次性抓取离线生成）。
 *
 * 键名统一做「去括号注记 + 去行政后缀」处理（深圳市→深圳、
 * 恩施土家族苗族自治州→恩施、长宁县→长宁），与前端 cityProvinceOf 一致。
 *
 * 区县级名全国有重名（朝阳区在京/长春/沈阳都有），只收录全国唯一的，
 * 避免归错省；重名的（极少用于城市名）落到前端「其他城市」组。
 *
 * 用法：node tools/gen-city-province.mjs [pca-code.json]
 */
import fs from 'node:fs';
import https from 'node:https';

const OUT = new URL('../app/assets/city-province.js', import.meta.url).pathname;
const SRC = process.argv[2] || '/tmp/pca-code.json';

/* 与前端 cityProvinceOf 完全一致的去后缀逻辑 */
function strip(name) {
  var n = String(name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
  /* 民族自治尾巴：凉山彝族自治州 → 凉山、恩施土家族苗族自治州 → 恩施 */
  var ETH = /(彝|回|苗|蒙古|藏|羌|维吾尔|壮|布依|满|侗|瑶|白|傣|土家|哈萨克|哈尼|黎|傈僳|佤|畲|拉祜|水|东乡|纳西|景颇|柯尔克孜|达斡尔|仫佬|布朗|撒拉|毛南|仡佬|锡伯|塔吉克|乌孜别克|俄罗斯|鄂温克|德昂|保安|裕固|京|塔塔尔|独龙|鄂伦春|赫哲|门巴|珞巴|基诺|高山)族(自治)?(县|州|旗)?$/;
  var SUF = ['特别行政区', '自治区', '自治州', '自治县', '自治旗', '地区', '林区', '矿区', '新区', '盟', '市', '县', '区', '旗'];
  for (var loop = 0; loop < 6; loop++) {
    var before = n;
    n = n.replace(ETH, '');
    for (var i = 0; i < SUF.length; i++) {
      if (n.length > 2 && n.slice(-SUF[i].length) === SUF[i]) { n = n.slice(0, -SUF[i].length); break; }
    }
    if (n === before) break;
  }
  return n.trim();
}

const DIRECT = { 北京市: 1, 上海市: 1, 天津市: 1, 重庆市: 1 };
const SHORT = (p) => p.replace(/(省|市|特别行政区|维吾尔自治区|回族自治区|壮族自治区|自治区)$/, '');

function fetch(url) {
  return new Promise((res, rej) => {
    const chunks = [];
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (r) => {
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => res(Buffer.concat(chunks).toString('utf8')));
    }).on('error', rej);
  });
}

(async () => {
  let raw;
  try {
    raw = fs.readFileSync(SRC, 'utf8');
    console.log('使用本地数据', SRC);
  } catch (e) {
    raw = await fetch('https://cdn.jsdelivr.net/gh/modood/Administrative-divisions-of-China@master/dist/pca-code.json');
    fs.writeFileSync(SRC, raw);
    console.log('已抓取并保存', SRC);
  }
  const tree = JSON.parse(raw);

  /* 两遍扫描：先收集每个键出现在哪些省（市级标 L2、区县级标 L3），
     再决定收录——
       · 键只出现在一个省 → 收录；
       · 键同时有市级和区县级（辽宁朝阳市 vs 北京朝阳区）→ 市级优先收录；
       · 键在多个省都只有区县级（上海长宁区 vs 四川长宁县）→ 跨省重名，放弃，
         避免直辖市组被重名区县污染。 */
  const keyProvs = {};     // key → { provs:Set, hasL2:bool, l2Prov }
  let dupCount = 0;

  const collect = (key, prov, level) => {
    if (!key || key.length < 2) return;
    if (/开发|工业园|产业园|管委会|管理|街道|\d|示范|市辖/.test(key)) return;
    if (!keyProvs[key]) keyProvs[key] = { provs: new Set(), hasL2: false, l2Prov: '' };
    const rec = keyProvs[key];
    rec.provs.add(prov);
    if (level === 2 && !rec.hasL2) { rec.hasL2 = true; rec.l2Prov = prov; }
  };

  for (const prov of tree) {
    const pShort = SHORT(prov.name);
    collect(strip(prov.name), pShort, 2);            // 省本体（北京市→北京）
    for (const city of prov.children || []) {
      if (DIRECT[prov.name]) {
        /* 直辖市：市级是「市辖区/县」容器，直接把区名映射到直辖市 */
        for (const area of city.children || []) collect(strip(area.name), pShort, 3);
        continue;
      }
      collect(strip(city.name), pShort, 2);
      for (const area of city.children || []) collect(strip(area.name), pShort, 3);
    }
  }

  const map = {};
  for (const [key, rec] of Object.entries(keyProvs)) {
    if (rec.provs.size === 1) { map[key] = [...rec.provs][0]; continue; }
    if (rec.hasL2) { map[key] = rec.l2Prov; continue; }   // 市级优先（朝阳市 vs 朝阳区）
    dupCount++;                                           // 跨省区县重名，放弃（长宁/滨海）
  }

  fs.writeFileSync(OUT, 'window.CITY_PROVINCE = ' + JSON.stringify(map) + ';\n');
  console.log('写出', OUT, '条目', Object.keys(map).length, '跨省重名放弃', dupCount);
})();
