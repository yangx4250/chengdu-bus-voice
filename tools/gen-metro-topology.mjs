/**
 * 把真实经纬度转成拓扑坐标（横/竖/45°斜线），供地铁线路图渲染。
 *
 * 正确做法：保留真实地理的相对位置，只把每段的方向量化为 8 个方向，
 * 再把每段拉成固定长度，这样线路走向正确、位置正确、站点不挤。
 */
const DIRS = 8;

function quantizeAngle(deg) {
  const step = 360 / DIRS;
  return Math.round(deg / step) * step;
}

export function buildTopology(lines) {
  // 收集所有站点
  const byName = new Map();
  for (const ln of lines) {
    for (const st of ln.stations) {
      if (!isFinite(st.lng) || !isFinite(st.lat)) continue;
      if (!byName.has(st.name)) byName.set(st.name, st);
    }
  }
  if (!byName.size) return {};

  // 等距投影：经度按纬度余弦缩放，y 轴向下
  const lat0 = [...byName.values()].reduce((a, s) => a + s.lat, 0) / byName.size;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const geo = new Map();
  for (const [name, st] of byName) {
    geo.set(name, { x: st.lng * kx, y: -st.lat });
  }

  // 每站对应哪些线路
  const stationLines = new Map();
  for (const ln of lines) {
    for (const st of ln.stations) {
      if (!byName.has(st.name)) continue;
      if (!stationLines.has(st.name)) stationLines.set(st.name, []);
      const arr = stationLines.get(st.name);
      if (!arr.includes(ln.id)) arr.push(ln.id);
    }
  }
  const isTransfer = (name) => (stationLines.get(name)?.length || 0) > 1;

  // 用 BFS 从多个锚点开始，沿量化方向前进
  // 锚点：地理边界上的站（最左/最右/最上/最下）
  // 每条线路从自己的第一个站开始，沿量化方向逐站前进

  // 先算出所有站的地理边界
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const p of geo.values()) {
    if (p.x < minLng) minLng = p.x;
    if (p.x > maxLng) maxLng = p.x;
    if (p.y < minLat) minLat = p.y;
    if (p.y > maxLat) maxLat = p.y;
  }
  const spanX = maxLng - minLng || 1, spanY = maxLat - minLat || 1;
  const span = Math.max(spanX, spanY);

  // 步长：所有线路段的中位地理长度
  const segLens = [];
  for (const ln of lines) {
    const vs = ln.stations.filter(s => geo.has(s.name));
    for (let i = 1; i < vs.length; i++) {
      const a = geo.get(vs[i-1].name), b = geo.get(vs[i].name);
      segLens.push(Math.hypot(b.x-a.x, b.y-a.y));
    }
  }
  segLens.sort((a,b)=>a-b);
  const medianLen = segLens.length ? segLens[Math.floor(segLens.length/2)] : 1;
  const STEP = medianLen * 1.6; // 稍微放大，给标签留空间

  // 初始位置：每个站的地理坐标归一化（相对位置正确）
  const pos = new Map();
  for (const [name, p] of geo) {
    pos.set(name, {
      x: (p.x - minLng) / span,
      y: (p.y - minLat) / span,
    });
  }

  // 迭代：对每条线路，把站点位置"拉"到量化方向 + 固定步长
  for (let iter = 0; iter < 30; iter++) {
    const newPos = new Map();
    const acc = new Map();
    const add = (name, x, y, w=1) => {
      const a = acc.get(name) || { sx: 0, sy: 0, n: 0 };
      a.sx += x*w; a.sy += y*w; a.n += w;
      acc.set(name, a);
    };

    for (const ln of lines) {
      const vs = ln.stations.filter(s => pos.has(s.name));
      if (vs.length < 2) continue;
      // 锚点：线路起点用当前位置
      let cur = { ...pos.get(vs[0].name) };
      add(vs[0].name, cur.x, cur.y, 0.5);
      for (let i = 1; i < vs.length; i++) {
        const gA = geo.get(vs[i-1].name), gB = geo.get(vs[i].name);
        const rawDeg = (Math.atan2(gB.y - gA.y, gB.x - gA.x) * 180) / Math.PI;
        const deg = quantizeAngle(rawDeg);
        const rad = (deg * Math.PI) / 180;
        const gLen = Math.hypot(gB.x - gA.x, gB.y - gA.y);
        // 固定步长（略按地理距离缩放，但不至于太小）
        const len = Math.max(STEP * 0.6, Math.min(STEP * 1.4, gLen * 1.6));
        cur = { x: cur.x + Math.cos(rad) * len, y: cur.y + Math.sin(rad) * len };
        // 换乘站：用当前全局位置的均值，让各线路汇聚
        if (isTransfer(vs[i].name)) {
          const g = pos.get(vs[i].name);
          const w = 0.7;
          cur = { x: cur.x * w + g.x * (1-w), y: cur.y * w + g.y * (1-w) };
        }
        add(vs[i].name, cur.x, cur.y, isTransfer(vs[i].name) ? 1.5 : 1);
      }
    }

    // 更新位置
    for (const [name, a] of acc) {
      const old = pos.get(name);
      const nx = a.sx / a.n, ny = a.sy / a.n;
      // 平滑过渡，保持结构稳定
      const w = isTransfer(name) ? 0.6 : 0.7;
      pos.set(name, { x: old.x * (1-w) + nx * w, y: old.y * (1-w) + ny * w });
    }
  }

  // 中心区放大：以所有站点的质心为中心，越靠近中心放大越多
  // 这样中心城区（汉口/武昌）站距被拉开，外围保持原比例
  {
    let cx0 = 0, cy0 = 0;
    for (const p of pos.values()) { cx0 += p.x; cy0 += p.y; }
    cx0 /= pos.size; cy0 /= pos.size;
    const MAX_BOOST = 2.8;
    const R0 = 0.26; // 中心区半径（相对归一化坐标）
    for (const [name, p] of pos) {
      const dx = p.x - cx0, dy = p.y - cy0;
      const r = Math.hypot(dx, dy);
      // 越近中心，放大倍数越大；超过 R0 线性衰减
      const t = Math.max(0, 1 - r / R0);
      const boost = 1 + (MAX_BOOST - 1) * t * t;
      pos.set(name, { x: cx0 + dx * boost, y: cy0 + dy * boost });
    }
  }

  // 归一化
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of pos.values()) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX || 1, h = maxY - minY || 1;
  const out = {};
  for (const [name, p] of pos) {
    out[name] = { x: (p.x - minX) / w, y: (p.y - minY) / h };
  }
  return out;
}

/**
 * 标签避让：把站名放到站点外侧，减少重叠。
 */
export function placeLabels(topo, stationLines, W, H) {
  const cx = W / 2, cy = H / 2;
  const out = {};
  for (const [name, p] of Object.entries(topo)) {
    const px = p.x * W, py = p.y * H;
    const isT = (stationLines[name]?.length || 0) > 1;
    const dx = px - cx, dy = py - cy;
    let ang = Math.atan2(dy, dx);
    ang = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    const r = isT ? 11 : 9;
    const lx = Math.cos(ang) * r, ly = Math.sin(ang) * r;
    let anchor = "start";
    if (Math.cos(ang) < -0.3) anchor = "end";
    else if (Math.abs(Math.cos(ang)) <= 0.3) anchor = "middle";
    out[name] = { dx: lx, dy: ly, anchor, isTransfer: isT };
  }
  return out;
}
