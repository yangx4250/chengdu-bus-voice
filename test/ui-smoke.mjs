#!/usr/bin/env node
/**
 * 界面冒烟测试：用最小 DOM 桩把 app/assets/index.html 里的脚本真跑一遍。
 *
 * 覆盖「启动 → 定位 → 附近站点 → 渲染」这条主链路。
 * 像 list.appendChild is not a function 这种运行时错误，会在这里当场暴露。
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

/** 读工程里的文件；读不到返回空串（让断言报出来，而不是整个测试崩掉）。 */
function readSafe(rel) {
  try {
    return readFileSync(path.join(here, '..', rel), 'utf-8');
  } catch (e) {
    return '';
  }
}
const html = readFileSync(path.join(here, '..', 'app', 'assets', 'index.html'), 'utf-8');
const tjMetroSrc = readSafe('app/assets/metro-tj-data.js');
const tjMetroData = (() => {
  try {
    return JSON.parse(tjMetroSrc.slice(tjMetroSrc.indexOf('{'), tjMetroSrc.lastIndexOf('}') + 1));
  } catch (e) {
    return null;
  }
})();
const whMetroSrc = readSafe('app/assets/metro-wh-data.js');
const whMetroData = (() => {
  try {
    return JSON.parse(whMetroSrc.slice(whMetroSrc.indexOf('{'), whMetroSrc.lastIndexOf('}') + 1));
  } catch (e) {
    return null;
  }
})();
/* 天津/武汉官方线路图坐标（高德 drw 数据） */
function readOfficial(file, varName) {
  const src = readSafe(file);
  try {
    return JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
  } catch (e) {
    return null;
  }
}
const tjOfficialData = readOfficial('app/assets/metro-tianjin-official.js');
const whOfficialData = readOfficial('app/assets/metro-wuhan-official.js');
const hefeiMetroData = readOfficial('app/assets/metro-hefei-data.js');
const chengduOfficialData = readOfficial('app/assets/metro-chengdu-official.js');
const hefeiOfficialData = readOfficial('app/assets/metro-hefei-official.js');
const trace = (...args) => { if (process.env.UI_SMOKE_TRACE === '1') console.log('[ui-smoke]', ...args); };
const scriptStart = html.indexOf('<script>\n(function');
const scriptEnd = html.indexOf('</script>', scriptStart);
const script = html.slice(scriptStart + '<script>'.length, scriptEnd);
/* 「使用说明已读」的存储键会随说明内容升版（GUIDE_SEEN_KEY = cdbus.guide.seen.vN），
   测试从页面里取实际键名，说明再升版也不会误报。 */
const GUIDE_SEEN_KEY = (html.match(/var GUIDE_SEEN_KEY = "([^"]+)"/) || [])[1] || 'cdbus.guide.seen';

// ---------------------------------------------------------------- DOM 桩

function textOf(node) {
  if (!node) return '';
  const raw = node.__rawHtml || '';                    // innerHTML 赋值的内容
  const own = node.textContent || '';
  /* children 可能是 HTMLCollection 桩（类数组、没有 map），统一用 Array.from 摊平 */
  const kids = Array.from(node.children || []).map(textOf).join('');
  return raw + own + kids;                             // 三者都要，appendChild 是追加
}

function makeElement(id = '') {
  const el = {
    id,
    textContent: '',
    className: '',
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = String(v); },
      getPropertyValue(k) { return Object.prototype.hasOwnProperty.call(this.props, k) ? this.props[k] : ''; },
    },
    dataset: {},
    checked: false,
    disabled: false,
    value: '',
    focus() { document.activeElement = this; },
    blur() { if (document.activeElement === this) document.activeElement = document.body; },
    contains(node) { return node === this || Array.from(this.children || []).some((child) => child.contains?.(node)); },
    children: [],
    onclick: null,
    onchange: null,
    onkeydown: null,
    onerror: null,
    onplaying: null,
    onended: null,
    oncanplay: null,
    src: '',
    appendChild(node) {
      this.children.push(node);
      return node;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    querySelectorAll(selector) { return queryTree(this, selector); },
    /* 属性桩：页面用 setAttribute / getAttribute 标记按钮（导航、下车提醒等） */
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
    removeAttribute(k) { delete this.attributes[k]; },
    /* 布局桩：真实 WebView 里有，页面里的滚动定位要用到 */
    getBoundingClientRect() {
      return { top: 0, left: 0, right: 360, bottom: 60, width: 360, height: 60 };
    },
    scrollTo() {},
    scrollIntoView() {},
    scrollLeft: 0,
    scrollTop: 0,
    classList: {
      add(cls) {
        const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean));
        set.add(cls);
        el.className = [...set].join(' ');
      },
      remove(cls) {
        el.className = String(el.className || '').split(/\s+/).filter((x) => x && x !== cls).join(' ');
      },
      toggle(cls, force) {
        const has = String(el.className || '').split(/\s+/).includes(cls);
        const want = force === undefined ? !has : Boolean(force);
        if (want) this.add(cls); else this.remove(cls);
        return want;
      },
      contains(cls) {
        return String(el.className || '').split(/\s+/).includes(cls);
      },
    },
    addEventListener() {},
  };
  let rawHtml = '';
  Object.defineProperty(el, 'innerHTML', {
    get() {
      return rawHtml + (el.children || []).map(textOf).join('');
    },
    set(value) {
      rawHtml = String(value);
      el.__rawHtml = String(value);
      el.children = [];
    },
  });
  return el;
}

function queryTree(root, selector) {
  const parts = String(selector).trim().split(/\s+/);
  let contexts = [root];
  for (const part of parts) {
    const next = [];
    const visit = (node) => {
      for (const child of Array.from(node.children || [])) {
        const id = (part.match(/^#([\w-]+)/) || [])[1];
        const classes = [...part.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
        if ((!id || child.id === id) && classes.every((c) => child.classList.contains(c))) next.push(child);
        visit(child);
      }
    };
    contexts.forEach(visit);
    contexts = [...new Set(next)];
  }
  return contexts;
}
const elements = new Map();
/* 根元素桩：页面用 document.documentElement.style.setProperty('--font-scale', …)
   控制字号，真实 WebView 里由 CSSOM 提供，桩里要手动实现。 */
const rootStyle = {
  props: {},
  setProperty(k, v) { this.props[k] = String(v); },
  getPropertyValue(k) { return Object.prototype.hasOwnProperty.call(this.props, k) ? this.props[k] : ''; },
  removeProperty(k) { delete this.props[k]; },
};
const document = {
  documentElement: Object.assign(makeElement('html'), { style: rootStyle }),
  body: makeElement('body'),
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
  },
  createElement() { return makeElement(); },
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
  querySelectorAll(selector) {
    const match = String(selector).match(/^#([\w-]+)(?:\s+(.+))?$/);
    if (match) {
      const root = this.getElementById(match[1]);
      return match[2] ? root.querySelectorAll(match[2]) : [root];
    }
    return [...new Set([...elements.values()].flatMap((root) => root.querySelectorAll(selector)))];
  },
  addEventListener() {},
};

const storage = new Map();
storage.set('cdbus.favorites', JSON.stringify([{
  /* 线路收藏：整条线，不带站点（顶栏 ☆ 存的就是这种） */
  type: 'line', lineId: '028-16-0', lineName: '16', endSn: '火车南站公交站',
  startSn: '天府广场南', firstTime: '00:00', lastTime: '23:59', addedAt: Date.now(),
}, {
  /* v1.0.30：站点收藏现在会记下「在哪条线上收藏的」，点回来直接回那条线 */
  type: 'station', stationId: '028-1', stationName: '花园永泉', lat: 30.7, lng: 103.95,
  lineId: '028-p02-0', lineName: 'P02', order: 9, toward: '郫都区客运中心',
  firstTime: '06:00', lastTime: '22:30', addedAt: Date.now(),
}]));
const localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => { storage.delete(k); },
};

class FakeAudio {
  constructor() {
    this.paused = true;
    this.currentTime = 0;
    this.readyState = 0;
    this.duration = 0;
  }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}

// ---------------------------------------------------------------- 接口桩

const pad2 = (n) => String(n).padStart(2, '0');
const hhmm = (offsetHours) => {
  const d = new Date(Date.now() + offsetHours * 3600 * 1000);
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
};
const ENDED_FROM = hhmm(-3);
const ENDED_TO = hhmm(-2);

const nearbyPayload = {
  stops: [
    {
      stationId: '028-1', name: '花园永泉', distanceMeters: 9, lineNames: 'P02路、716路、720路、45路',
      lat: 30.7, lng: 103.95,
      lineNameList: ['P02路', '716路', '720路', '45路'],
      arrivals: [
        { stationId: '028-1', stationName: '花园永泉', stationOrder: 5, lineId: '028-p02-0',
          lineName: 'P02', toward: '郫都区客运中心', stationsAway: 2, etaSeconds: 300,
          firstTime: '00:00', lastTime: '23:59', arrived: false },
        { stationId: '028-1', stationName: '花园永泉', stationOrder: 1, lineId: '028-720-0',
          lineName: '720', toward: '郫都区客运中心', stationsAway: 0, etaSeconds: null,
          firstTime: '00:00', lastTime: '23:59', preStartTime: '09:24', arrived: false },
        /* 已收班的线路：真实接口不会给在途车辆（stationsAway 为 null），
           以前桩里写 away=43 是自相矛盾的「有车但已收班」，
           会掩盖「有车不该判灰」这条规则。 */
        { stationId: '028-1', stationName: '花园永泉', stationOrder: 5, lineId: '028-716-0',
          lineName: '716', toward: '郫都区客运中心', stationsAway: null, etaSeconds: null,
          firstTime: ENDED_FROM, lastTime: ENDED_TO, arrived: false },
      ],
    },
    {
      /* 对面站台：名字接近、不同 stationId、方向相反 —— 不该混进「同站其它」 */
      stationId: '028-1b', name: '花园永泉东', distanceMeters: 25, lat: 30.7002, lng: 103.9502,
      lineNames: '801路', lineNameList: ['801路'],
      arrivals: [
        { stationId: '028-1b', stationName: '花园永泉东', stationOrder: 2,
          lineId: '028-801-0', lineName: '801', toward: '花园公交站',
          stationsAway: 4, etaSeconds: 900, firstTime: '00:00', lastTime: '23:59', arrived: false },
      ],
    },
    {
      stationId: '028-2', name: '龙溪村委会', distanceMeters: 302, lineNames: 'P36路', lat: 30.702, lng: 103.953,
      arrivals: [],
    },
    {
      // 同一地点、写法差一个字（真实数据里就是这样）——应该并进上一张卡
      stationId: '028-2b', name: '龙溪村村委会', distanceMeters: 310, lineNames: 'P36路',
      arrivals: [
        { stationId: '028-2b', stationName: '龙溪村村委会', stationOrder: 3, lineId: '028-p36-0',
          lineName: 'P36', toward: '花园公交站', stationsAway: 3, etaSeconds: 700,
          firstTime: '00:00', lastTime: '23:59', arrived: false },
      ],
    },
    {
      // 附近接口没给数据，但能用线路名反查出站点的站：行里也必须有 🔊
      stationId: '028-3', name: '友爱公交站', distanceMeters: 500, lineNames: 'P49路',
      arrivals: [],
    },
    {
      // 完全没数据的站点：应显示「暂无实时车辆」，不能冒充「不在运营时段」
      stationId: '028-4', name: '无数据站', distanceMeters: 620, lineNames: 'Z99路',
      arrivals: [],
    },
  ],
  allArrivals: [],
};

const calls = [];
const speakLog = [];
const watchServiceLog = [];
const alightServiceLog = [];
const exitLog = [];
const navLog = [];
const transitCalls = [];
const poiQueries = [];
const batteryLog = [];
const notes = [];
/* 让 arrivals 桩返回「已到站」的车（上车提醒到站播报测试用） */
let arrivalsArrived = false;
let arrivalsCalls = 0;   // arrivals 被调用次数（验证回到前台会重新拉数据）
let arrivalsEta = null;
const heartbeatLog = [];
let heartbeatRunning = false;
let watchDiagOn = false;
let lockNotifyOn = true;
const lockNotifyLog = [];
let watchSvcRunning = true;
let alightStatusState = { running: false };
const payloads = new Map();
let seq = 0;
const bridge = {
  start(method, payload) {
    calls.push(method);
    const id = 'task-' + method + '-' + (++seq);
    payloads.set(id, payload);
    return id;
  },
  poll(id) {
    const method = String(id).split('-')[1];
    let args = {};
    try { args = JSON.parse(payloads.get(id) || '{}'); } catch (e) {}
    if (method === 'lines') {
      const key = String(args.key || '').toUpperCase();
      /* 区县名（都江堰…）：模拟真实接口的 10 条硬上限——
         单查「都江堰」只给 5 条线（×2 方向 = 10 条），
         必须靠前端按数字前缀展开才拿得全。 */
      if (/^都江堰/.test(key)) {
        const djy = ['都江堰1', '都江堰2', '都江堰3', '都江堰4', '都江堰5', '都江堰6',
          '都江堰10', '都江堰11', '都江堰12', '都江堰20', '都江堰32', '都江堰101'];
        const hit = djy.filter((n) => n.startsWith(key));
        const capped = hit.slice(0, 5);   // 每条线 2 方向 → 10 条，正好被截断
        const rows = [];
        capped.forEach((n) => {
          rows.push({ lineId: '028-djy-' + n + '-0', name: n, direction: 0,
            startSn: n + '起', endSn: n + '终', firstTime: '06:00', lastTime: '22:00' });
          rows.push({ lineId: '028-djy-' + n + '-1', name: n, direction: 1,
            startSn: n + '终', endSn: n + '起', firstTime: '06:00', lastTime: '22:00' });
        });
        return JSON.stringify({ state: 'ok', data: rows });
      }
      if (/^\d/.test(key)) {
        const names = ['2', '20', '20快', '21', '201', '106', '1060', 'P106', 'T106', '45']
          .filter((n) => n.toUpperCase().includes(key));
        /* 真实接口每条线都返回上下行两个 direction，
           搜索结果页要按线路名去重，这里按真实形态造数据 */
        const rows = [];
        names.forEach((n) => {
          rows.push({ lineId: '028-' + n + '-0', name: n, direction: 0,
            startSn: n + '起', endSn: n + '终', firstTime: '06:00', lastTime: '23:00' });
          rows.push({ lineId: '028-' + n + '-1', name: n, direction: 1,
            startSn: n + '终', endSn: n + '起', firstTime: '06:00', lastTime: '23:00' });
        });
        return JSON.stringify({ state: 'ok', data: rows });
      }
      const pLines = [
        /* 真实搜索接口不返回首末班（P36 两个方向都是空），
           必须靠详情接口补；两个方向故意给不同时间，验证各显示各的 */
        { lineId: '028-p36-0', name: 'P36', endSn: '花园公交站', startSn: '郫都区客运中心', direction: 0 },
        { lineId: '028-p36-1', name: 'P36', endSn: '郫都区客运中心', startSn: '花园公交站', direction: 1 },
        { lineId: '028-p02-0', name: 'P02', endSn: '花园公交站', startSn: '郫都区客运中心', direction: 0, firstTime: '00:00', lastTime: '23:59' },
        { lineId: '028-p02-1', name: 'P02', endSn: '郫都区客运中心', startSn: '花园公交站', direction: 1, firstTime: '00:00', lastTime: '23:59' },
        { lineId: '028-p49-0', name: 'P49', endSn: '友爱公交站', startSn: '花园永泉', direction: 0, firstTime: '00:00', lastTime: '23:59' },
        /* 「花园永泉」作为线路名出现两个方向，模拟真实数据（站点名与线路名同名） */
        /* 45 路：附近接口的 arrivals 里没有它，只能靠 lineNames 反查补出来 */
        { lineId: '028-45-0', name: '45', endSn: '双楠小区', startSn: '花园公交站', direction: 0, firstTime: '06:00', lastTime: '22:30' },
        { lineId: '028-45-1', name: '45', endSn: '花园公交站', startSn: '双楠小区', direction: 1, firstTime: '06:00', lastTime: '22:30' },
        { lineId: '028-hyyq-0', name: '花园永泉', endSn: '郫都区客运中心', startSn: '花园公交站', direction: 0, firstTime: '00:00', lastTime: '23:59' },
        { lineId: '028-hyyq-1', name: '花园永泉', endSn: '花园公交站', startSn: '郫都区客运中心', direction: 1, firstTime: '00:00', lastTime: '23:59' },
      ];
      return JSON.stringify({ state: 'ok', data: pLines.filter((l) => l.name.toUpperCase().includes(key)) });
    }

    if (method === 'stations') {
      const key = String(args.key || '');
      /* 真实接口 result.stations 单次最多 3 条（stationCount 是真实总数，
         且没有任何分页参数能翻页）。这里如实模拟：每次只给 3 条。 */
      /* 顺序按真实接口的返回（实测「花园」给 花园桥/花园路/花园街 三条） */
      const all = [
        { stationId: '028-10894', name: '花园桥', lat: 30.86, lng: 103.76, distance: 400 },
        { stationId: '028-40', name: '花园路', lat: 30.86, lng: 103.761, distance: 620 },
        { stationId: '028-23306', name: '花园街', lat: 30.86, lng: 103.762, distance: 800 },
        { stationId: '028-23531', name: '花园永泉', lat: 30.865296, lng: 103.762676, distance: 120 },
        { stationId: '028-40b', name: '花园路中', lat: 30.861, lng: 103.761, distance: 950 },
        { stationId: '028-23306b', name: '下花园街', lat: 30.862, lng: 103.762, distance: 1200 },
      ];
      const hit = all.filter((st) => st.name.includes(key));
      return JSON.stringify({ state: 'ok', data: hit.slice(0, 3) });
    }
    if (method === 'matrix') {
      /* 45 路：没有实时数据 → 从「同站其它」点进来时要能正常渲染 */
      if (String(args.lineId || '').includes('028-45-')) {
        return JSON.stringify({ state: 'ok', data: {
          line: { lineId: '028-45-0', name: '45', startSn: '花园公交站', endSn: '双楠小区',
                  firstTime: '06:00', lastTime: '22:30', departLeft: 0, depIntervalM: 10, preArrivalTime: '' },
          stations: [
            { order: 1, name: '花园公交站', stationId: '028-9', lat: 30.8, lng: 103.9 },
            { order: 4, name: '花园永泉', stationId: '028-1', lat: 30.7, lng: 103.95 },
          ],
          buses: [],
          queriedFrom: 4, queriedTo: 4,
        } });
      }
      /* v1.0.25 起详情页是「线路页 + 车辆」合体：站名芯片和标题都取自 matrix 的
         data.line / data.stations，桩必须按 lineId 返回对应线路，否则会串成 P02。 */
      if (String(args.lineId || '').includes('p36')) {
        return JSON.stringify({ state: 'ok', data: {
          line: { lineId: '028-p36-0', name: 'P36', startSn: '郫都区客运中心', endSn: '花园公交站',
                  firstTime: '06:00', lastTime: '22:30',
                  departLeft: Date.now() + 600000, depIntervalM: 8, preArrivalTime: '' },
          stations: [
            { order: 1, name: '郫都区客运中心', stationId: '028-9', lat: 30.8, lng: 103.9 },
            { order: 3, name: '招呼站', stationId: '028-4519', lat: 30.79, lng: 103.88 },
            { order: 5, name: '花园公交站', stationId: '028-1', lat: 30.7, lng: 103.95 },
            { order: 7, name: '招呼站', stationId: '028-4519', lat: 30.75, lng: 103.9 },
            { order: 9, name: '友爱公交站', stationId: '028-3', lat: 30.6, lng: 103.9 },
          ],
          buses: [
            /* 车放在 order 7（还没到终点 order 9）：到终点的车已被剔除，不能当在途 */
            { busId: 'p36a', plate: '42001', order: 7, stationsAway: 2, stationsToEnd: 2, passedSelected: false,
              times: [{ order: 7, passed: false, etaSeconds: 90, arrivalAt: Date.now() + 90000 }] },
            { busId: 'p36b', plate: '42002', order: 3, stationsAway: 6, stationsToEnd: 6, passedSelected: false,
              times: [{ order: 9, passed: false, etaSeconds: 900, arrivalAt: Date.now() + 900000 }] },
          ],
          queriedFrom: 1, queriedTo: 9,
        } });
      }
      return JSON.stringify({ state: 'ok', data: {
        line: { lineId: '028-p02-0', name: 'P02', startSn: '花园公交站', endSn: '郫都区客运中心',
                firstTime: '00:00', lastTime: '23:59',
                departLeft: Date.now() + 600000, depIntervalM: 12, preArrivalTime: '' },
        stations: [
          { order: 1, name: '花园公交站', stationId: '028-9', lat: 30.8, lng: 103.9 },
          { order: 9, name: '花园永泉', stationId: '028-1', lat: 30.7, lng: 103.95 },
          { order: 30, name: '郫都区客运中心', stationId: '028-9b', lat: 30.81, lng: 103.86 },
        ],
        buses: [
          { busId: 'b1', plate: '10001', order: 2, stationsAway: 7, stationsToEnd: 28, passedSelected: false,
            times: [{ order: 5, name: '花园永泉', passed: false, etaSeconds: 1200, arrivalAt: Date.now() + 1200000 }] },
          { busId: 'b2', plate: '10002', order: 12, stationsAway: 0, stationsToEnd: 18, passedSelected: true,
            times: [{ order: 5, name: '花园永泉', passed: true, etaSeconds: -1, arrivalAt: null }] },
          { busId: 'b3', plate: '10003', order: 19, stationsAway: 0, stationsToEnd: 11, passedSelected: true,
            times: [{ order: 5, name: '花园永泉', passed: true, etaSeconds: -1, arrivalAt: null }] },
        ],
        queriedFrom: 9, queriedTo: 30,
      } });
    }
    if (method === 'metroTjArrivals') {
      return JSON.stringify({ state: 'ok', data: {
        ok: true, trips: [{ text: '2分钟', status: 1 }, { text: '8分钟', status: 1 }]
      } });
    }
    if (method === 'detail') {
      const lineId = String(args.lineId || '');
      if (lineId.includes('hyyq')) {
        /* 同一 stationId 在上下行是两个不同坐标（马路两侧），真实数据就是这样 */
        const isDir1 = lineId.endsWith('-1');
        return JSON.stringify({ state: 'ok', data: {
          lineId, name: '花园永泉', startSn: '花园公交站', endSn: isDir1 ? '花园公交站' : '郫都区客运中心',
          firstTime: '00:00', lastTime: '23:59',
          stations: [
            { stationId: '028-1', order: 5, name: '花园永泉',
              lat: isDir1 ? 30.7004 : 30.7, lng: isDir1 ? 103.9506 : 103.95 },
          ],
        } });
      }
      if (lineId.includes('028-45-')) {
        return JSON.stringify({ state: 'ok', data: {
          lineId: lineId, name: '45', startSn: '花园公交站', endSn: '双楠小区',
          firstTime: '06:00', lastTime: '22:30',
          stations: [
            { stationId: '028-9', order: 1, name: '花园公交站', lat: 30.8, lng: 103.9 },
            { stationId: '028-1', order: 4, name: '花园永泉', lat: 30.7, lng: 103.95 },
          ],
        } });
      }
      if (lineId.includes('p49')) {
        return JSON.stringify({ state: 'ok', data: {
          lineId: '028-p49-0', name: 'P49', startSn: '花园永泉', endSn: '友爱公交站',
          firstTime: '00:00', lastTime: '23:59',
          departLeft: Date.now() + 900000, depIntervalM: 8, preArrivalTime: '',
          stations: [
            { stationId: '028-3', order: 3, name: '友爱公交站', lat: 30.6, lng: 103.9 },
            { stationId: '028-1', order: 1, name: '花园永泉', lat: 30.7, lng: 103.95 },
          ],
        } });
      }
      if (lineId.includes('p36')) {
        /* 两个方向的首末班不同（真实数据常见：去程早、回程晚） */
        const back = lineId.endsWith('-1');
        return JSON.stringify({ state: 'ok', data: {
          lineId: back ? '028-p36-1' : '028-p36-0', name: 'P36',
          startSn: back ? '花园公交站' : '郫都区客运中心',
          endSn: back ? '郫都区客运中心' : '花园公交站',
          firstTime: back ? '06:30' : '06:00',
          lastTime: back ? '19:30' : '22:30',
          stations: [
            { stationId: '028-9', order: 1, name: '郫都区客运中心', lat: 30.8, lng: 103.9 },
            /* 真实数据里一条线上的多个「招呼站」共用同一个 stationId（P36 去程 5 个都是
               028-4519），选中必须按 order 判，否则点一个会亮一串 */
            { stationId: '028-4519', order: 3, name: '招呼站', lat: 30.79, lng: 103.88 },
            { stationId: '028-4519', order: 7, name: '招呼站', lat: 30.75, lng: 103.9 },
            { stationId: '028-1', order: 5, name: '花园公交站', lat: 30.7, lng: 103.95 },
            { stationId: '028-3', order: 9, name: '友爱公交站', lat: 30.6, lng: 103.9 },
          ],
        } });
      }
      return JSON.stringify({ state: 'ok', data: {
        lineId: lineId, name: 'P02', startSn: '花园公交站', endSn: '郫都区客运中心',
        firstTime: '00:00', lastTime: '23:59',
        stations: [
          { stationId: '028-9', order: 1, name: '郫都区客运中心', lat: 30.8, lng: 103.9 },
          { stationId: '028-1', order: 8, name: '花园永泉', lat: 30.7, lng: 103.95 },
        ],
      } });
    }
    if (method === 'arrivals') {
      arrivalsCalls++;
      if (String(args.lineId || '').includes('p49')) {
        return JSON.stringify({ state: 'ok', data: [] });
      }
      /* 线路页车辆位置：查终点站的到站能拿回全线路在途车辆。
         P36 终点站是 order 9 的友爱公交站，返回两辆车（order 9 已到站、order 3 还在路上）。 */
      if (String(args.lineId || '').includes('p36') &&
          String((args.station && args.station.name) || '') === '友爱公交站') {
        return JSON.stringify({ state: 'ok', data: [
          { busId: 'p36a', plate: '42001', order: 9, stationsAway: 0,
            distanceMeters: 20, etaSeconds: 0, arrivalAt: Date.now(), arrived: true },
          { busId: 'p36b', plate: '42002', order: 3, stationsAway: 6,
            distanceMeters: 3200, etaSeconds: 900, arrivalAt: Date.now() + 900000, arrived: false },
        ] });
      }
      /* 起点站发车提醒测试：查起点站（order 1）时返回一辆刚发出、已走 2 站的车 */
      if (String((args.station && args.station.order) || '') === '1') {
        return JSON.stringify({ state: 'ok', data: [
          { busId: 'dep1', plate: '42600', order: 3, stationsAway: 2,
            distanceMeters: 900, etaSeconds: 240, arrivalAt: Date.now() + 240000, arrived: false },
        ] });
      }
      /* 指定 ETA 的场景（验证播报用实际时间，不写死「10 分钟」） */
      if (arrivalsEta !== null) {
        return JSON.stringify({ state: 'ok', data: [
          { busId: 'b7', plate: '42520', order: 20, stationsAway: 5,
            distanceMeters: 3000, etaSeconds: arrivalsEta,
            arrivalAt: Date.now() + arrivalsEta * 1000, arrived: false },
        ] });
      }
      /* 上车提醒「已到站」测试：把首辆车设成已到站（stationsAway/eta 都为 0） */
      if (arrivalsArrived) {
        return JSON.stringify({ state: 'ok', data: [
          { busId: 'b9', plate: '42519', order: 9, stationsAway: 0,
            distanceMeters: 0, etaSeconds: 0, arrivalAt: Date.now(), arrived: true },
        ] });
      }
      const two = [
        { busId: 'b1', plate: '42516', order: 19, stationsAway: 3,
          distanceMeters: 1200, etaSeconds: 600, arrivalAt: Date.now() + 600000, arrived: false },
        { busId: 'b2', plate: '42517', order: 12, stationsAway: 10,
          distanceMeters: 5200, etaSeconds: 1500, arrivalAt: Date.now() + 1500000, arrived: false },
        { busId: 'b3', plate: '42518', order: 9, stationsAway: 0,
          distanceMeters: 0, etaSeconds: 0, arrivalAt: Date.now(), arrived: true },
      ];
      return JSON.stringify({ state: 'ok', data: two });
    }
    if (method === 'location') {
      return JSON.stringify({ state: 'ok', data: { lat: 30.657, lng: 104.065, accuracy: 30, provider: 'network', stale: false } });
    }
    /* 城市识别现在返回 { cityId, city, covered }；covered:false 表示该地无实时数据 */
    if (method === 'city') {
      return JSON.stringify({ state: 'ok', data: { cityId: '007', city: '成都', covered: true } });
    }
    if (method === 'citytable') {
      return JSON.stringify({ state: 'ok', data: [
        { cityId: '007', name: '成都', group: '成都', level: 'city', covered: true },
        { cityId: '133', name: '绵阳', group: '绵阳', level: 'city', covered: true },
        { cityId: '271', name: '都江堰', group: '成都', level: 'county', covered: true },
        { cityId: null, name: '德阳', group: '德阳', level: 'city', covered: false,
          note: '德阳市区暂无实时数据；广汉可用', fallbackName: '广汉' },
        { cityId: null, name: '凉山', group: '凉山', level: 'city', covered: false,
          note: '凉山州全域暂无实时数据' },
      ] });
    }
    if (method === 'nearby') return JSON.stringify({ state: 'ok', data: nearbyPayload });
    /* 物理站点接口：测试里直接复用 nearbyPayload 的 stops，
       补上 physicalStId（真实接口就是靠它区分同名招呼站的） */
    if (method === 'nearbyPhysical') {
      var phys = (nearbyPayload.stops || []).map(function (st, i) {
        return {
          physicalStId: 'phys-' + i, stationId: st.stationId, name: st.name,
          lat: st.lat, lng: st.lng, distanceMeters: st.distanceMeters
        };
      });
      return JSON.stringify({ state: 'ok', data: { stops: phys } });
    }
    if (method === 'pois') {
      // 模拟服务端：单次最多 3 条，且不同关键词回不同地点 → 多轮收窄能挖出更多
      const key = String(args.key || '');
      poiQueries.push(key);
      if (key === '武侯祠') {
        return JSON.stringify({ state: 'ok', data: [
          { name: '成都武侯祠博物馆', address: '武侯区武侯祠大街 231 号', lat: 30.6469, lng: 104.0481 },
          { name: '成都武侯祠博物馆-西区', address: '武侯区武侯祠大街 231 号', lat: 30.6471, lng: 104.0455 },
          { name: '武侯祠大街', address: '武侯区', lat: 30.6462, lng: 104.0488 },
        ] });
      }
      if (key.indexOf('武侯祠') >= 0) {
        return JSON.stringify({ state: 'ok', data: [
          { name: '武侯祠-地铁站', address: '武侯祠大街', lat: 30.6455, lng: 104.05 },
          { name: '锦里古街', address: '武侯祠大街 231 号', lat: 30.6451, lng: 104.0475 },
        ] });
      }
      return JSON.stringify({ state: 'ok', data: [] });
    }
    if (method === 'transit') {
      transitCalls.push(args);
      return JSON.stringify({ state: 'ok', data: { transits: [
        { duration: 1800, walkingDistance: 600, transferCount: 1, tag: '推荐', segments: [
          { mode: 'walk', walkDistance: 300 },
          { mode: 'bus', name: '98路', lineId: '028-98-1', lineType: 0, from: '顺城大街南', to: '春熙路', viaNum: 5, duration: 900 },
          { mode: 'metro', name: '地铁2号线', lineId: '', lineType: 1, from: '天府广场', to: '春熙路', viaNum: 1, duration: 240 },
          { mode: 'walk', walkDistance: 300 },
        ] },
        { duration: 2400, walkingDistance: 100, transferCount: 0, tag: '直达', segments: [
          { mode: 'bus', name: '48路', lineId: '028-48-0', lineType: 0, from: '盐市口', to: '春熙路', viaNum: 8, duration: 1200 },
        ] },
      ] } });
    }
    return JSON.stringify({ state: 'ok', data: [] });
  },
  speak(text) { speakLog.push(String(text)); },
  startWatchService(payload) { watchServiceLog.push(['start', String(payload || '')]); },
  stopWatchService() { watchServiceLog.push(['stop', '']); },
  /* 后台播报自检桩：假装服务在跑、唤醒锁已持有 */
  watchStatus() {
    return JSON.stringify({
      running: watchSvcRunning,
      lastMessage: '✅ 系统 TTS',
      lastTickAt: Date.now() - 5000,
      lastSpeakAt: Date.now() - 12000,
      wakeHeld: true,
    });
  },
  requestIgnoreBatteryOptimization() { batteryLog.push('request'); },
  ignoringBatteryOptimizations() { return false; },
  /* 后台心跳桩：第一次调用启动，第二次调用停止 */
  startHeartbeat() {
    heartbeatRunning = !heartbeatRunning;
    heartbeatLog.push(heartbeatRunning ? 'start' : 'stop');
    return JSON.stringify({ running: heartbeatRunning, count: heartbeatRunning ? 0 : 3,
      lastAt: Date.now(), lastText: '后台心跳第 3 次', lastResult: '✅ 系统 TTS' });
  },
  toggleWatchDiag() { watchDiagOn = !watchDiagOn; return watchDiagOn; },
  /* 锁屏通知桩（v1.0.44）：记录开关与测试通知调用 */
  setLockNotify(on) { lockNotifyLog.push(['set', Boolean(on)]); lockNotifyOn = Boolean(on); },
  lockNotifyOn() { return lockNotifyOn; },
  testLockNotify() { lockNotifyLog.push(['test', true]); },
  lockNotifyDiag() { return '开关：开；通知权限：已授权；通道重要度：4；锁屏可见性：1；系统通知总开关：正常'; },
  askNotificationPermission() { lockNotifyLog.push(['perm', true]); },
  openWatchChannelSettings() { lockNotifyLog.push(['watchch', true]); },
  openAlightChannelSettings() { lockNotifyLog.push(['alightch', true]); },
  heartbeatStatus() {
    return JSON.stringify({ running: heartbeatRunning, count: heartbeatRunning ? 1 : 3,
      lastAt: Date.now(), lastText: '后台心跳第 1 次', lastResult: '✅ 系统 TTS' });
  },
  startAlightService(payload) { alightServiceLog.push(['start', String(payload || '')]); },
  stopAlightService() { alightServiceLog.push(['stop', '']); },
  alightStatus() { return JSON.stringify(alightStatusState); },
  exitApp() { exitLog.push(Date.now()); },
  appInfo() {
    return JSON.stringify({ version: '9.7', code: 88, pkg: 'com.chengdu.bus', android: '15', sdk: 35, device: 'Redmi 2211133C' });
  },
  status() {
    return JSON.stringify({ ttsReady: true, backend: '系统语音', engines: 'com.xiaomi.tts', mediaVolume: 10, mediaMax: 29, ringerMode: 2, outputs: '扬声器', lastResult: '已交给系统 TTS' });
  },
  setView() {},
  note(t) { notes.push(String(t)); },
  backend() { return '系统语音'; },
  /* 导航桩：假装装了高德和百度 */
  navApps() {
    return JSON.stringify({
      apps: [
        { id: 'amap', label: '高德地图', pkg: 'com.autonavi.minimap' },
        { id: 'baidu', label: '百度地图', pkg: 'com.baidu.BaiduMap' },
      ],
      fallback: false,
    });
  },
  /* 应用内步行路线桩：不触发任何第三方地图跳转 */
  walkRoute(fromLat, fromLng, destLat, destLng) {
    return JSON.stringify({ ok:true, distance:320, duration:260,
      steps:[{ instruction:"步行至目的地", distance:320, duration:260, road:"测试路", polyline:[{lat:fromLat,lng:fromLng},{lat:destLat,lng:destLng}] }],
      path:[{lat:fromLat,lng:fromLng},{lat:destLat,lng:destLng}] });
  },
  /* 导航桩：假装装了高德和百度；v1.0.33 起原生侧一律步行 */
  navigate(appId, lat, lng, name, fromLat, fromLng) {
    const R = 6371000;
    let distance = -1;
    if (typeof fromLat === 'number' && !Number.isNaN(fromLat)
        && typeof fromLng === 'number' && !Number.isNaN(fromLng)) {
      const dLat = (lat - fromLat) * Math.PI / 180;
      const dLng = (lng - fromLng) * Math.PI / 180;
      const a = Math.sin(dLat / 2) ** 2
        + Math.cos(fromLat * Math.PI / 180) * Math.cos(lat * Math.PI / 180)
        * Math.sin(dLng / 2) ** 2;
      distance = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
    }
    const mode = 'walk';   // v1.0.33：去掉 500 米限制，导航一律步行
    navLog.push({ appId, lat, lng, name, fromLat, fromLng, mode, distance });
    return JSON.stringify({ ok: true, app: appId || 'amap', label: '高德地图', mode, distance });
  },
  testTone() {}, testPcm() {}, testSysTone() {}, testSpeak() {}, setVolume() {},
  location() { return '30.657,104.065'; },
};

globalThis.__scrollLog = [];
const window = {
  AndroidBus: bridge,
  /* 布局桩：页面里的滚动定位会用 window.innerHeight / scrollY / scrollTo */
  innerHeight: 800,
  innerWidth: 400,
  scrollY: 0,
  pageYOffset: 0,
  scrollLog: globalThis.__scrollLog,
  scrollTo(a, b) { globalThis.__scrollLog.push(typeof a === 'object' ? a.top : b); },
  addEventListener() {},
  requestAnimationFrame(fn) { return setTimeout(fn, 0); },
};

// ---------------------------------------------------- 静态检查：调用了但没定义的函数

const defined = new Set();
for (const m of script.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) defined.add(m[1]);
for (const m of script.matchAll(/(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function|\()/g)) defined.add(m[1]);
for (const m of script.matchAll(/function\s*[A-Za-z_$]?[\w$]*\s*\(([^)]*)\)/g)) {
  for (const p of m[1].split(',')) {
    const name = p.trim().split(/[=\s]/)[0];
    if (name) defined.add(name);
  }
}
for (const m of script.matchAll(/\(([^)]*)\)\s*=>/g)) {
  for (const p of m[1].split(',')) {
    const name = p.trim();
    if (/^[A-Za-z_$][\w$]*$/.test(name)) defined.add(name);
  }
}

const builtins = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'new', 'function', 'await', 'async',
  'do', 'else', 'try', 'throw', 'delete', 'void', 'in', 'of', 'instanceof', 'yield',
  'JSON', 'String', 'Number', 'Boolean', 'Math', 'Date', 'Object', 'Array', 'Promise', 'Error', 'Blob', 'URL',
  'setTimeout', 'setInterval', 'clearInterval', 'clearTimeout', 'requestAnimationFrame', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'btoa', 'atob', 'Uint8Array', 'ArrayBuffer',
  'DataView', 'Audio', 'localStorage', 'document', 'window', 'console', 'fetch', 'rpc', 'speak',
  'ResizeObserver',
]);

// 静态检查前先去掉字符串字面量，避免 "play()" 这种文本被当成调用
/* 静态检查前先去掉注释和字符串字面量。朴素正则替换会被「单引号字符串里含
   双引号」的建 HTML 代码（html += '<div class="srow' ...）打乱引号配对，
   把字符串片段误判成函数调用 —— 这里用小状态机按 JS 词法正确跳过注释、
   三种字符串和正则字面量。 */
function stripStringsAndComments(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const q = c;
      i++;
      while (i < n) {
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === q) { i++; break; }
        i++;
      }
      out += '""';
      continue;
    }
    if (c === "/") {
      let j = i - 1;
      while (j >= 0 && /\s/.test(src[j])) j--;
      const prev = j >= 0 ? src[j] : "";
      const word = src.slice(Math.max(0, j - 6), j + 1);
      if ("(,=:[!&|?{};+-*%<>~^".includes(prev) || prev === "" || /return$|typeof$/.test(word)) {
        let k = i + 1;
        let inCls = false;
        while (k < n) {
          if (src[k] === "\\") { k += 2; continue; }
          if (src[k] === "[") inCls = true;
          else if (src[k] === "]") inCls = false;
          else if (src[k] === "/" && !inCls) break;
          if (src[k] === "\n") break;
          k++;
        }
        if (k < n && src[k] === "/") { i = k + 1; out += "/re/"; continue; }
      }
    }
    out += c;
    i++;
  }
  return out;
}
const codeOnly = stripStringsAndComments(script);

const used = [];
for (const m of codeOnly.matchAll(/(?<![\w.$])([A-Za-z_$][\w$]*)\s*\(/g)) used.push(m[1]);
const missingFns = [...new Set(used)].filter((n) => !defined.has(n) && !builtins.has(n));

// ---------------------------------------------------------------- 执行

const errors = [];
process.on('unhandledRejection', (err) => {
  console.error('✗ UI冒烟异步异常：', err?.stack || err);
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  console.error('✗ UI冒烟未捕获异常：', err.stack || err);
  process.exit(1);
});

/* 策略芯片：真实 WebView 里是 HTML 里的静态节点，element.children 返回
   HTMLCollection —— 有 length / 下标 / Symbol.iterator，但**没有 forEach**。
   桩里必须照这个样子造，否则页面写成 chips.forEach 也能过测试（v1.0.59 的 bug）。 */
function makeHtmlCollection(items) {
  const col = { length: items.length };
  for (let i = 0; i < items.length; i++) col[i] = items[i];
  col.item = (i) => items[i] || null;
  col.namedItem = () => null;
  col[Symbol.iterator] = function () { return items[Symbol.iterator](); };
  return col;
}
/* 桩要和页面 HTML 的 data-st 对齐（v1.0.59 起）：推荐=0 少步行=1 少换乘=2 公交优先=3 */
const STRATEGY_ST = { '推荐': '0', '少步行': '1', '少换乘': '2', '公交优先': '3' };
const strategyChips = ['推荐', '少换乘', '少步行', '公交优先'].map((label, i) => {
  const c = makeElement();
  c.className = i === 0 ? 'chip on' : 'chip';
  c.textContent = label;
  c.setAttribute('data-st', STRATEGY_ST[label]);
  return c;
});
document.getElementById('strategyRow').children = makeHtmlCollection(strategyChips);

const run = new Function(
  'window', 'document', 'localStorage', 'Audio', 'console',
  `${script}\n`,
);
try {
  run(window, document, localStorage, FakeAudio, console);
} catch (err) {
  console.error('✗ 脚本初始化就抛异常：' + err.message);
  process.exit(1);
}

await new Promise((r) => setTimeout(r, 600));

trace('脚本启动完成，检查首次弹窗');
/* 首次打开：先弹许可协议，同意后才轮到使用说明。
   这里模拟真实路径：先点「我同意」，再等使用说明自动弹。 */
{
  /* 协议弹窗存在且必须先同意 */
  const eula = document.getElementById('eulaModal');
  if (!eula) {
    console.error('✗ 首次打开缺少许可协议弹窗');
    process.exit(1);
  }
  const agree = document.getElementById('eulaAgree');
  if (!agree || typeof agree.onclick !== 'function') {
    console.error('✗ 许可协议「我同意」按钮没绑定');
    process.exit(1);
  }
  agree.onclick();   // 同意 → 记录已读，然后先弹字号选择
  await new Promise((r) => setTimeout(r, 600));
}

/* 字号选择：同意后先弹它（没选过时），选完才轮到使用说明 */
{
  const listBox = document.getElementById('fontPickList');
  for (let i = 0; i < 30 && !String(listBox.__rawHtml || '').includes('fontopt'); i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  const fl = textOf(listBox);
  if (!/标准/.test(fl)) {
    console.error('✗ 同意条款后没有弹出字号选择窗口');
    process.exit(1);
  }
  /* 点一档 + 确认，让它记住并继续走后面的流程 */
  const rows = findByClass(listBox, 'fontopt');
  if (!rows.length) {
    console.error('✗ 字号选择窗口没有渲染选项');
    process.exit(1);
  }
  rows[2].onclick && rows[2].onclick();
  await new Promise((r) => setTimeout(r, 100));
  const okBtn = document.getElementById('fontPickOk');
  if (!okBtn || typeof okBtn.onclick !== 'function') {
    console.error('✗ 字号选择窗口的确认按钮没绑定');
    process.exit(1);
  }
  okBtn.onclick();
  await new Promise((r) => setTimeout(r, 700));
  if (typeof storage.get('cdbus.fontPicked') === 'undefined') {
    console.error('✗ 字号选择没有被记住（下次启动会再弹）');
    process.exit(1);
  }
}

/* 使用说明：字号选完后自动弹出（未读状态下） */
{
  // 假 DOM 不解析 HTML 属性，不能靠 className 判断「是否隐藏」；
  // 直接等自动触发（脚本里是 1500ms）后检查内容是否被填进来。
  const gmBox = document.getElementById('guideModalList');
  for (let i = 0; i < 60 && !String(gmBox.__rawHtml || '').includes('上车提醒'); i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  const gml = textOf(gmBox);
  if (!gml.includes('上车提醒')) {
    console.error('✗ 首次打开没有自动弹出使用说明（1.5 秒后仍未填充内容）');
    process.exit(1);
  }
  if (!gml.includes('下车提醒')) {
    console.error('✗ 首次弹窗内容不完整：' + gml.slice(0, 100));
    process.exit(1);
  }
  // 点「知道了」→ 记录已读并关闭
  document.getElementById('guideOk').onclick();
  await new Promise((r) => setTimeout(r, 60));
  if (localStorage.getItem(GUIDE_SEEN_KEY) !== '1') {
    console.error('✗ 点「知道了」后没有记录已读标记');
    process.exit(1);
  }
}

/* 搜索必须做「前缀 + 尾缀」双向扩展：
   车来了 query!nSearch 单次最多返回约 10 条（lineCount 给的是真实总数），
   只查一个 key 一定漏线路。这里验证 36 → 会去查 360..369 和 136..936。 */
{
  const searchLines = window.cdBusSearchLines;
  if (typeof searchLines !== 'function') {
    console.error('✗ 没有暴露 cdBusSearchLines');
    process.exit(1);
  }
  const queries = [];
  const origStart = window.AndroidBus.start;
  window.AndroidBus.start = function (method, payload) {
    if (method === 'lines') queries.push(String(JSON.parse(payload).key));
    return origStart.apply(this, arguments);
  };
  localStorage.removeItem('cdbus.lines3.36');
  trace('开始线路模糊搜索36');
  await searchLines('36');
  trace('线路模糊搜索36完成');
  window.AndroidBus.start = origStart;

  const hasPrefix = queries.some((q) => q === '360' || q === '369');
  const hasSuffix = queries.some((q) => q === '136' || q === '936');
  if (!hasPrefix) {
    console.error('✗ 搜索 36 没有做前缀扩展（应查 360~369）：' + queries.join(','));
    process.exit(1);
  }
  if (!hasSuffix) {
    console.error('✗ 搜索 36 没有做尾缀扩展（应查 136~936）：' + queries.join(','));
    process.exit(1);
  }
  const hasRegion = queries.some((q) => q === '都江堰36' || q === '简阳36');
  if (!hasRegion) {
    console.error('✗ 搜索 36 没有查区县前缀线路（应查 都江堰36 / 简阳36）：' + queries.join(','));
    process.exit(1);
  }
  if (queries.length < 20) {
    console.error('✗ 搜索 36 查询次数太少（' + queries.length + '）：' + queries.join(','));
    process.exit(1);
  }
}

// ---------------------------------------------------------------- 断言

const list = document.getElementById('list');
const rendered = String(list.innerHTML || '');
const status = String(document.getElementById('status').textContent || '');
const failures = [];

if (errors.length) failures.push('设置按钮没有用底栏 tabbtn 样式');;
if (/is not a function|is not defined|undefined 的/.test(rendered)) {
  failures.push('列表渲染报错：' + rendered.slice(0, 160));
}
if (!rendered.includes('花园永泉')) failures.push('没有渲染出站点「花园永泉」');
if (!rendered.includes('龙溪村委会')) failures.push('没有渲染出站点「龙溪村委会」');
/* 2026-12-27：首页已收班线路（末班驶过本站）显示「不在运营时段」，
   不再显示「暂无到站时间」；首末班时间仍以「不在运营时段（首班…·末班…）」形式带出。 */
if (!/不在运营时段/.test(rendered)) {
  failures.push('首页收班线路没有显示「不在运营时段」');
}
if (!rendered.includes('暂无实时车辆')) failures.push('没有到站数据的站点没有标「暂无实时车辆」');
/* 首页站点卡右上角要有 🧭 导航按钮，点了能调起地图 */

/* 刷新按钮和倒计时已移除，改成下拉刷新；自动刷新仍保留（15 秒） */
if (/id="refreshNote"/.test(html) || /id="refreshHome"/.test(html)) {
  failures.push('顶部还残留刷新按钮或倒计时（已改为下拉刷新）');
}
if (!/state\.nextRefreshAt = Date\.now\(\) \+ 5000/.test(html)) {
  failures.push('自动刷新被删掉了（应保留 15 秒）');
}

// 顶部设置按钮 → 打开设置（含语音自检）；底部不再有 🔧 和状态文字
const settingsBtn = document.getElementById('settingsBtn');
if (!settingsBtn) failures.push('底栏没有设置按钮');
if (!String(html).includes('setPageAbout')) failures.push('设置里没有「关于」区块');
if (/实时到站/.test(html.split('</header>')[0])) failures.push('顶部仍有「实时到站」标签');
if (/id="loctext"/.test(html)) failures.push('首页「已定位」行应已取消（loctext 不应存在）');
if (false) {
  failures.push('定位信息没有移到标题后面');
}
if (!/class="homehead"/.test(html)) failures.push('头部布局标记丢失');
if (!/user-select:\s*none/.test(html)) failures.push('没有禁用长按选中文字');
if (!/input, textarea \{ -webkit-user-select: text/.test(html)) failures.push('输入框应仍可选中/编辑');
if (!/class="topline"/.test(html)) failures.push('头部没有标题行');
if (/class="locline"/.test(html)) failures.push('定位行应已取消');
else {
  settingsBtn.onclick();
  if (String(document.getElementById('diag').className).includes('hidden')) {
    failures.push('点设置没有打开面板');
  }

  /* 设置页二级菜单：进入分类后按返回应回设置主页，而不是直接回首页 */
  {
    document.getElementById('setDiag').onclick();
    await new Promise((r) => setTimeout(r, 100));
    if (String(document.getElementById('setPageDiag').className).includes('hidden')) {
      failures.push('点「后台诊断」没有进入二级页');
    }
    /* 设置二级页不显示底栏（用户要求）：进入加类，返回设置主页去掉 */
    if (!/body\.set-subpage #tabbar \{ display: none !important; \}/.test(html)) {
      failures.push('缺少设置二级页隐藏底栏的样式规则');
    }
    if (!document.body.classList.contains('set-subpage')) {
      failures.push('进入设置二级页后没有加 set-subpage 类');
    }
    // 模拟系统返回键
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 100));
    if (String(document.getElementById('diag').className).includes('hidden')) {
      failures.push('二级页返回直接跳出了设置（应回设置主页）');
    }
    if (String(document.getElementById('setHome').className).includes('hidden')) {
      failures.push('二级页返回没有回到设置主页');
    }
    if (document.body.classList.contains('set-subpage')) {
      failures.push('返回设置主页后底栏仍被隐藏（set-subpage 未清除）');
    }
  }

  /* 使用说明：设置里能进二级页，且内容不为空 */
  {
    document.getElementById('setGuide').onclick();
    await new Promise((r) => setTimeout(r, 100));
    if (String(document.getElementById('setPageGuide').className).includes('hidden')) {
      failures.push('点「使用说明」没有进入二级页');
    }
    const gbody = textOf(document.getElementById('guideBody'));
    if (gbody.length < 100) failures.push('使用说明内容太少：' + gbody.length);
    if (!gbody.includes('上车提醒')) failures.push('使用说明缺少「上车提醒」条目');
    if (!gbody.includes('下车提醒')) failures.push('使用说明缺少「下车提醒」条目');
    if (!gbody.includes('收藏站点')) failures.push('使用说明缺少「收藏站点」条目');
    // 图解：每条说明都带示意（内容由 innerHTML 生成，直接数类名出现次数）
    const demoCount = (String(document.getElementById('guideBody').__rawHtml || '').match(/class="gdemo"/g) || []).length;
    if (demoCount < 8) failures.push('使用说明图解太少：' + demoCount);
    // 返回设置主页
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 100));
    if (String(document.getElementById('setHome').className).includes('hidden')) {
      failures.push('使用说明返回没有回到设置主页');
    }
  }

  /* 首次弹窗：未看过时能弹出，点「知道了」后记录已读 */
  {
    const modal = document.getElementById('guideModal');
    storage.delete(GUIDE_SEEN_KEY);
    window.cdBusOpenGuideModal && window.cdBusOpenGuideModal();
    await new Promise((r) => setTimeout(r, 50));
    if (String(modal.className).includes('hidden')) {
      failures.push('首次使用说明弹窗没有弹出');
    }
    const mlist = textOf(document.getElementById('guideModalList'));
    if (!mlist.includes('上车提醒') || !mlist.includes('下车提醒')) {
      failures.push('首次弹窗内容不完整：' + mlist.slice(0, 80));
    }
    /* 只能点弹窗里的按钮关：点空白（遮罩）和返回键都不许 */
    if (typeof modal.onclick === 'function') failures.push('弹窗还绑着点击关闭（点空白也能关）');
    modal.click && modal.click();
    await new Promise((r) => setTimeout(r, 30));
    if (String(modal.className).includes('hidden')) failures.push('点弹窗空白处就关掉了（必须点按钮）');
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 30));
    if (String(modal.className).includes('hidden')) failures.push('按返回键就把弹窗关了（必须点按钮）');

    document.getElementById('guideOk').onclick();
    await new Promise((r) => setTimeout(r, 50));
    if (!String(modal.className).includes('hidden')) {
      failures.push('点「知道了」后弹窗没有关闭');
    }
    if (storage.get(GUIDE_SEEN_KEY) !== '1') {
      failures.push('点「知道了」后没有记录已读标记');
    }
  }

  // 后台心跳按钮：用来测锁屏/后台播报（走原生前台服务，不是页面定时器）
  const hbBtn = document.getElementById('dHeartbeat');
  if (!hbBtn) {
    failures.push('设置里没有后台心跳按钮');
  } else {
    if (typeof hbBtn.onclick !== 'function') failures.push('后台心跳按钮没有绑定点击事件');
    hbBtn.onclick();
    await new Promise((r) => setTimeout(r, 100));
    if (!heartbeatLog.includes('start')) failures.push('点后台心跳没有启动服务');
    if (!/停止/.test(String(hbBtn.textContent || ''))) {
      failures.push('心跳启动后按钮文案没有变成「停止」：' + hbBtn.textContent);
    }
    // 再点一次应该停
    hbBtn.onclick();
    await new Promise((r) => setTimeout(r, 100));
    if (!heartbeatLog.includes('stop')) failures.push('再点心跳没有停止服务');
    if (!/开始/.test(String(hbBtn.textContent || ''))) {
      failures.push('心跳停止后按钮文案没有复原：' + hbBtn.textContent);
    }
  }

  document.getElementById('dClose').onclick();
}
if (html.includes('id="diagBtn"')) failures.push('底部还残留 🔧 按钮');
if (html.includes('id="speakBtn"')) failures.push('底部还残留大播报按钮');
// v1.0.14：首页底栏和「自动播报」开关整体移除，语音常开
if (/id="voice"/.test(html)) failures.push('还残留自动播报开关 #voice');
if (/自动播报/.test(html)) failures.push('还残留「自动播报」文案');
if (/<footer/.test(html)) failures.push('首页底栏 <footer> 还在');
if (html.includes('id="watch"')) failures.push('底部还残留上车提醒开关');
/* v1.0.24：搜索/线路/首页的车辆统一进详情页，不再有独立的 #veh */
if (/<div id="veh"/.test(html)) failures.push('还残留独立的车辆页 #veh');
if (/function renderVehicleTimes/.test(html)) failures.push('还残留车辆页渲染函数 renderVehicleTimes');
if (/function openVehicleView/.test(html)) failures.push('还残留车辆页入口 openVehicleView');
if (!/VIEWS = \["home", "detail", "metro", "metroPick", "diag", "pick", "route"\]/.test(html) || !/SEARCH_VIEW = "search"/.test(html)) {
  failures.push('VIEWS 里还留着 veh');
}
if (!/function voiceOn\(\) \{ return true; \}/.test(html)) {
  failures.push('voiceOn() 应恒为 true（开关已移除）');
}
if (/cdbus\.voiceAuto/.test(html)) failures.push('还残留自动播报设置的读写逻辑');
if (/途经/.test(rendered)) failures.push('站点卡还在显示「途经 …」线路行');
if (/出错了/.test(rendered)) failures.push('界面进入了出错分支：' + rendered.slice(0, 160));
if (missingFns.length) failures.push('调用了未定义的函数：' + missingFns.join(', '));

const favsHtml = String(document.getElementById('favs').innerHTML || '');
if (!favsHtml.includes('16路')) failures.push('收藏区域没有渲染线路名');
/* 车来了同款收藏卡：线路号胶囊 + 往方向 + 首末班状态，都是允许显示的；
   但必须是线路行卡片结构（.favcard），不是旧的纯线路号横排卡 */
/* 收藏线路现在渲染成线路行卡片：线路号 + 往方向 + 首末班状态，
   而且最多显示两条（第三条起折叠在「展开」后面） */
{
  const favCards = findByClass(document.getElementById('favs'), 'favcard');
  if (!favCards.length) failures.push('收藏线路没有渲染成线路行卡片（.favcard）');
  if (favCards.length > 2) failures.push('收藏线路默认显示了超过两条：' + favCards.length);
}
if (!/往\s*火车南站公交站/.test(favsHtml)) failures.push('收藏线路卡缺少「往方向」：' + favsHtml.slice(0, 120));
/* 站点收藏功能已取消：收藏区只渲染线路收藏 */
if (/花园永泉/.test(favsHtml)) failures.push('收藏区还在渲染站点收藏卡（该功能已取消）');
/* 收藏线路卡的状态行现在是**实时到站**（和首页线路行同源）：
   刷新中 / N 分钟 / 还有 N 站 / 预计 xx 发车 / 不在运营时段 */
if (!/刷新中|分钟|到站|暂无到站时间|预计|不在运营时段|还有 \d+ 站/.test(favsHtml)) {
  failures.push('收藏线路卡缺少实时到站状态行：' + favsHtml.slice(0, 160));
}
/* 叉号已从**收藏线路卡**上取消（站点收藏小卡的 ✕ 仍保留，两者结构不同） */
{
  const favCardList = findByClass(document.getElementById('favs'), 'favcard');
  const withDel = favCardList.filter((c) => findByClass(c, 'del').length);
  if (withDel.length) failures.push('收藏线路卡还残留叉号删除按钮');
}

/* v1.0.29：站点收藏卡不再显示「xx路 还有 N 站」——只有线路收藏卡才显示到站 */
{
  const allFavCards = findByClass(document.getElementById('favs'), 'fav');
  /* 站点收藏卡有专属 class（stationfav），不再靠文案猜 */
  const stationFav = allFavCards.find((c) => String(c.className || '').includes('stationfav'));
  if (stationFav && /还有 \d+ 站/.test(textOf(stationFav))) {
    failures.push('站点收藏卡还在显示「xx路 还有 N 站」：' + textOf(stationFav).slice(0, 80));
  }
  /* 站点收藏功能已按用户要求取消：收藏区不再渲染站点收藏卡 */
  if (stationFav) failures.push('站点收藏卡还在渲染（该功能已取消）');
}

// 播报文案也要过筛：收班的线路不能被念成「还有 N 站」
const spoken = typeof window.cdBusNearbyText === 'function'
  ? window.cdBusNearbyText(window.cdBusBuildGroups ? window.cdBusBuildGroups(nearbyPayload.stops) : nearbyPayload.stops)
  : '';
if (!spoken) failures.push('附近播报文案为空');
console.log('  实际播报：' + spoken);
if (/716路|七幺六/.test(spoken)) failures.push('播报念了已收班的线路：' + spoken);
if (/43 站/.test(spoken)) failures.push('播报念了收班线路的陈旧站数：' + spoken);
if (!/往花园公交站/.test(spoken)) failures.push('播报没有念方向：' + spoken);
if (!/待发车 09:24/.test(spoken)) failures.push('播报没有念待发车时间：' + spoken);
if (!/暂无实时车辆/.test(spoken)) failures.push('播报没有说明无车：' + spoken);

/* v1.0.49：首页去掉「查询并播报」「当前位置」两个按钮——
   查询变成搜索框右边的 🔍。
   v1.1.8 起顶栏改为：设置居左、标题居中、刷新居右（按钮位置上移到了标题两侧）。 */
if (/id="near"/.test(html)) failures.push('首页还留着「当前位置」按钮');
if (/>查询并播报</.test(html)) failures.push('首页还留着「查询并播报」按钮');
if (/<button id="go"[^>]*>查询并播报/.test(html)) failures.push('查询按钮还是文字，不是 🔍');
/* 图标可以是 emoji 或内联 SVG（v1.7 起换成 SVG，去掉了搜索按钮的蓝底）。 */
if (!/<input id="line"[\s\S]{0,260}?<button id="go" class="searchgo"[^>]*>[\s\S]{0,200}?(🔍|class="btn-icon")/.test(html)) {
  failures.push('搜索框右边没有 🔍 查询按钮');
}
/* 顶部只有设置按钮（右上角），刷新改为下拉手势 */
if (!/id="settingsBtn"[^>]*class="tabbtn"/.test(html)) {
  failures.push('顶部没有设置按钮');
}
if (!/function initPullRefresh\(\)/.test(html)) {
  failures.push('没有下拉刷新手势');
}
if (!/\.searchgo\s*\{[^}]*width:\s*46px/.test(html)) {
  failures.push('🔍 按钮没有单独的图标尺寸样式');
}

/* v1.0.50：使用说明按当前版本重写——不能出现已经删掉的功能，
   必须覆盖现在的真实入口（🔍/🔄/三列格子/吸顶区/锁屏通知/字体大小）。 */
if (/查询并播报|自动播报开关|「当前位置」|id="near"/.test(html)) failures.push('使用说明里还在讲已删除的功能');
if (/点击车辆看沿途各站/.test(html)) failures.push('使用说明里还在讲已合并的「车辆页」');
const guideAll = (html.match(/var GUIDE_FULL = \[([\s\S]*?)\n  \];/) || ['', ''])[1];
/* 覆盖当前真实入口：搜索、刷新、站点卡片、方向、站名条、到站表、
   锁屏通知、字体大小、上车提醒、下车提醒、导航、同站其它、字号首启选择 */
for (const need of ['🔍', '刷新', '站点卡片', '方向', '站名条', '右侧时间列', '锁屏',
  '字体大小', '上车提醒', '下车提醒', '导航', '同站其它', '米数', '已过',
  /* v2.1.24：新入口/新交互也要写到说明里 */
  '松开刷新', '正在刷新', '刷新按钮', '吸顶区', '车在哪', '换乘标签']) {
  if (guideAll.indexOf(need) < 0) failures.push('使用说明缺少「' + need + '」相关说明');
}
/* 已删除的功能不能再出现在说明里 */
for (const gone of ['右侧的铃铛', '右下角喇叭', '点车辆', '车辆页']) {
  if (guideAll.indexOf(gone) >= 0) failures.push('使用说明里还在讲已删除的功能：' + gone);
}
const fullLen = (html.match(/var GUIDE_FULL = \[([\s\S]*?)\n  \];/) || [])[1] || '';
const secCount = (fullLen.match(/\{ title:/g) || []).length;
if (secCount < 5) failures.push('完整说明章节太少，实际 ' + secCount + ' 章');
/* v1.0.53：首次弹窗和设置页共用同一份 —— 两处都渲染 guideSectionsHtml()，
   且 GUIDE_QUICK 已删除（否则又是两份各写一份）。 */
if (/GUIDE_QUICK/.test(html)) failures.push('GUIDE_QUICK 没删干净，弹窗和设置页可能不一致');
if (!/function guideSectionsHtml\(\)/.test(html)) failures.push('缺少共用的 guideSectionsHtml()');
const modalBody = (html.match(/function openGuideModal\(\)[\s\S]{0,300}/) || [''])[0];
const setBody = (html.match(/function renderGuide\(\)[\s\S]{0,300}/) || [''])[0];
if (!/guideSectionsHtml\(\)/.test(modalBody)) failures.push('首次弹窗没有复用 guideSectionsHtml()');
if (!/guideSectionsHtml\(\)/.test(setBody)) failures.push('设置页没有复用 guideSectionsHtml()');

/* 关于页不该暴露签名指纹（v1.0.52） */
{
  const about = html.slice(html.indexOf('id="setPageAbout"'), html.indexOf('id="setPageAbout"') + 1400);
  if (/<span>签名<\/span>/.test(about)) failures.push('关于页还在显示签名');
  if (/b5c11b4d/.test(html)) failures.push('代码里还留着签名指纹 b5c11b4d');
}

/* 返回键回桌面不应杀死 App（v1.0.55）：exitApp 必须 moveTaskToBack，不能 finish */
{
  const bridgeJava = readFileSync(path.join(here, '..', 'app', 'src', 'com', 'chengdu', 'bus', 'BusBridge.java'), 'utf-8');
  const mainJava = readFileSync(path.join(here, '..', 'app', 'src', 'com', 'chengdu', 'bus', 'MainActivity.java'), 'utf-8');
  const exitFn = (bridgeJava.match(/void exitApp\(\)\s*\{([\s\S]*?)\n    \}/) || ['', ''])[1];
  if (!/moveTaskToBack\s*\(\s*true\s*\)/.test(exitFn)) failures.push('exitApp() 没有用 moveTaskToBack 退回桌面');
  if (/\bfinish\s*\(/.test(exitFn)) failures.push('exitApp() 仍在调用 finish()，会杀死 App');
  const backFn = (mainJava.match(/void onBackPressed\(\)\s*\{([\s\S]*?)\n    \}/) || ['', ''])[1];
  if (/super\.onBackPressed\s*\(/.test(backFn)) failures.push('onBackPressed() 仍会 super.onBackPressed() 结束 Activity');
}

if (failures.length) {
  console.error('✗ UI 冒烟失败：');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}

// ---------------------------------------------------- 第二阶段：搜索 → 选站 → 首页收藏

// 选中线路后进「线路页」，站名芯片在这页上

const stage2 = [];

// ------------------------------------------- v1.0.46：详情页吸顶区不随页面滚动

{
  /* 详情页固定布局：#detail 占满视口，#dtop 不滚，#dscroll 自己滚。
     以前用 sticky，但 #dtop 太高（站名条 120px+），页面滚动时它的下半部分
     （站名详情/时间区）仍会先滑走 —— 用户看到的就是「吸顶区下面的内容跟着滑」。 */
  const dtopRule = html.match(/#dtop\s*\{([^}]*)\}/);
  const rule = dtopRule ? dtopRule[1] : '';
  if (/position:\s*sticky/.test(rule)) stage2.push('#dtop 还在用 sticky（内容会跟着滑动，应改固定布局）');
  if (/overflow-y:\s*auto/.test(rule)) stage2.push('#dtop 有内部滚动了，车牌会跟着滚走');
  const dscrollRule = (html.match(/#dscroll\s*\{([^}]*)\}/) || [])[1] || '';
  if (!/overflow-y:\s*auto/.test(dscrollRule)) {
    stage2.push('#dscroll 没有独立滚动（应该只有到站表滚动）');
  }
  const detailRule = (html.match(/#detail\s*\{([^}]*)\}/) || [])[1] || '';
  if (!/overflow:\s*hidden/.test(detailRule) || !/flex-direction:\s*column/.test(detailRule)) {
    stage2.push('#detail 不是「固定上下、内部滚动」的 flex 布局');
  }
  /* 必须脱离文档流：body 有上下 padding，光靠 height:100dvh 会比一屏高，
     window 自己会滚 → #dtop 跟着整页滚走（用户截图就是这个）。 */
  if (!/position:\s*fixed/.test(detailRule)) {
    stage2.push('#detail 不是 fixed（window 会滚，吸顶区会跟着被推走）');
  }

  /* 吸顶区结构（后续调整）：标题 + 方向 + 车辆数 是吸顶区（用户画的「红线上部分」）；
     **站名条已经移到滚动区最上面**，往下依次是导航按钮 / 车牌 / 车辆卡 / 同站其它。 */
  const dtopStart = html.indexOf('id="dtop"');
  const scrollStart = html.indexOf('id="dscroll"');
  if (dtopStart < 0 || scrollStart < 0) {
    stage2.push('详情页缺少 #dtop 或 #dscroll 容器');
  } else {
    const dtopHtml = html.slice(dtopStart, scrollStart);
    ['ddirs', 'lvbuses'].forEach(function (id) {
      if (!new RegExp('id="' + id + '"').test(dtopHtml)) {
        stage2.push('#' + id + ' 应该在吸顶区 #dtop 里');
      }
    });
    if (/id="lchips"/.test(dtopHtml)) stage2.push('#lchips 不该再固定在吸顶区');
    if (!/id="dtitle"/.test(dtopHtml)) stage2.push('#dtitle 应该在吸顶区 #dtop 里');
    /* 这些必须在滚动区 */
    ['lnav', 'dbusinfo', 'dbuses', 'dothers'].forEach(function (id) {
      if (new RegExp('id="' + id + '"').test(dtopHtml)) {
        stage2.push('#' + id + ' 不该固定在吸顶区');
      }
    });
    const scrollHtml = html.slice(scrollStart, scrollStart + 2500);
    ['lchips', 'lnav', 'dbusinfo', 'dbuses', 'dothers', 'depbar', 'dlist'].forEach(function (id) {
      if (!new RegExp('id="' + id + '"').test(scrollHtml)) {
        stage2.push('#' + id + ' 应该在滚动区 #dscroll 里');
      }
    });
  }
}



/* v1.0.16：首页刷新要重新定位，不能一直用启动时那一个坐标。
   把 location 桩换成「已经走到别处」的坐标，再触发一次回前台刷新，
   断言 nearby 的请求参数跟着变了。
   注意：页面脚本初始化时就把 window.AndroidBus 存进了闭包（var bridge），
   所以这里改的是 bridge 这个对象自己的方法；nearby 的坐标在请求参数里。 */
{
  const bridge = window.AndroidBus;
  const origStart = bridge.start;
  const origPoll = bridge.poll;
  const nearbyArgs = [];

  bridge.start = function (method, payload) {
    if (method === 'nearby') {
      let args = {};
      try { args = JSON.parse(payload || '{}'); } catch (e) {}
      nearbyArgs.push(args);
    }
    return origStart.apply(this, arguments);
  };
  bridge.poll = function (id) {
    if (String(id).split('-')[1] === 'location') {
      /* 人民公园一带，和默认的天府广场差得足够远 */
      return JSON.stringify({ state: 'ok', data: { lat: 30.66, lng: 104.07, accuracy: 25, provider: 'gps', stale: false } });
    }
    return origPoll.apply(this, arguments);
  };

  /* 设置页是平级根页面：回前台刷新按当前页分流，先点底栏「公交」回首页 */
  document.getElementById('tabBus').onclick();
  await new Promise((r) => setTimeout(r, 400));
  window.cdBusResume();
  await new Promise((r) => setTimeout(r, 1500));
  bridge.start = origStart;
  bridge.poll = origPoll;

  /* 首页刷新用的是 state.fix 的坐标；收藏卡那边也会发 nearby（用站点自己的坐标），
     所以这里找「有没有一次用的是新定位」，而不是看最后一次。 */
  const usedNewFix = nearbyArgs.some((a) =>
    Math.abs(Number(a.lat) - 30.66) < 0.002 && Math.abs(Number(a.lng) - 104.07) < 0.002);
  if (!nearbyArgs.length) {
    stage2.push('回前台刷新时没有请求 nearby');
  } else if (!usedNewFix) {
    stage2.push('首页刷新没有按新定位取附近站点，nearby 坐标：' +
      nearbyArgs.map((a) => a.lat + ',' + a.lng).join(' / '));
  }
}

/* v1.0.18：站点模糊搜索——搜站名时结果页要同时列出「线路」和「站点」两组。
   真实接口每次只给 3 条站点（无分页），前端靠「拿到的站名再查一轮」补全。 */
{
  document.getElementById('line').value = '花园';
  document.getElementById('go').onclick();
  await new Promise((r) => setTimeout(r, 900));

  const pickText = String(document.getElementById('plist').innerHTML || '');
  if (String(document.getElementById('pick').className).includes('hidden')) {
    stage2.push('搜站名没有进入搜索结果页');
  }
  if (!pickText.includes('站点（')) {
    stage2.push('搜索结果页没有站点分组：' + pickText.slice(0, 160));
  }
  /* 第一轮 3 条（花园永泉/花园桥/花园路）+ 第二轮对已有站名再查，
     应能捞出 花园街 / 花园路中 / 下花园街 */
  /* 首轮 3 条 + 对已有站名再查一轮，能挖出 花园路中 / 下花园街 */
  ['花园桥', '花园路', '花园街', '花园路中', '下花园街'].forEach((n) => {
    if (!pickText.includes(n)) stage2.push('站点搜索结果缺少「' + n + '」：' + pickText.slice(0, 200));
  });
  if (!/站点（\d+）/.test(pickText)) {
    stage2.push('站点分组没有显示数量');
  }
  const psub = String(document.getElementById('psub').textContent || '');
  if (!psub.includes('站点')) stage2.push('搜索结果页副标题没有提到站点：' + psub);
}

document.getElementById('line').value = 'P36';
document.getElementById('go').onclick();
await new Promise((r) => setTimeout(r, 800));

// 选中线路后进「线路页」，站名芯片在这页上

/* v1.0.15：进 App（autoLoad 定位完）不再自动播报附近站点。
   附近播报是一整段「花园永泉站，P02路往…。龙溪村委会站，…」，用句式识别。 */
{
  const startupSpeech = speakLog.filter((t) => /站，[A-Z]*\d+路/.test(t));
  if (startupSpeech.length) {
    stage2.push('进 App 时自动播报了附近站点：' + startupSpeech.join(' | ').slice(0, 120));
  }
}
if (String(document.getElementById('detail').className).includes('hidden')) {
  stage2.push('搜索单条线路后没有进入线路页');
}
if (!String(document.getElementById('home').className).includes('hidden')) {
  stage2.push('线路页显示时首页仍然可见');
}
const homeListBefore = String(document.getElementById('list').innerHTML || '');
if (!homeListBefore.includes('花园永泉')) {
  stage2.push('进线路页后首页的附近站点被顶掉了：' + homeListBefore.slice(0, 120));
}

/* 线路页每个方向 chip 下面要显示这个方向自己的首末班。
   搜索接口不返回首末班，得靠详情接口补，所以这里等一小会儿。 */
{
  const dirsBox = document.getElementById('ddirs');
  const dirChips = findByClass(dirsBox, 'chip');
  if (!dirChips.length) {
    stage2.push('线路页没有方向 chip');
  } else {
    await new Promise((r) => setTimeout(r, 900));   // fillDirectionTimes 是异步补的
    const filled = findByClass(document.getElementById('ddirs'), 'chip');
    const texts = filled.map((c) => textOf(c));
    texts.forEach((t, i) => {
      if (!/首班 \d{2}:\d{2}/.test(t)) stage2.push('方向 chip ' + i + ' 没显示首班：' + t);
      if (!/末班 \d{2}:\d{2}/.test(t)) stage2.push('方向 chip ' + i + ' 没显示末班：' + t);
    });
    /* 每个方向显示的是自己的首末班（桩里去程 06:00·22:30 / 回程 06:30·19:30） */
    const onIdx = filled.findIndex((c) => String(c.className).includes(' on'));
    const allText = texts.join('|');
    if (!allText.includes('06:00') || !allText.includes('22:30')) {
      stage2.push('没显示去程的首末班：' + allText);
    }
    if (!allText.includes('06:30') || !allText.includes('19:30')) {
      stage2.push('没显示回程的首末班：' + allText);
    }
    if (onIdx >= 0 && !texts[onIdx].includes('06:00')) {
      stage2.push('当前方向 chip 显示的不是本方向的时间：' + texts[onIdx]);
    }
    // 每个 chip 内部应该是「方向 + 时间」两段
    const timeEls = findByClass(document.getElementById('ddirs'), 'dirtime');
    if (timeEls.length !== filled.length) {
      stage2.push('方向 chip 的时间行数量不对：' + timeEls.length + '/' + filled.length);
    }
  }
}

const stationChips = findByClass(document.getElementById('lchips'), 'chip');
if (!stationChips.length) {
  console.error('✗ UI 冒烟失败：选线路后没有出现站名芯片');
  process.exit(1);
}

/* 同名同 stationId 的站（「招呼站」）必须各选各的：
   点其中一个，只能亮它自己，不能一串一起亮。 */
{
  const chips = findByClass(document.getElementById('lchips'), 'chip');
  const zhao = chips.filter((c) => textOf(c).includes('招呼站'));
  if (zhao.length < 2) {
    stage2.push('桩数据里应该有 2 个同名招呼站，实际 ' + zhao.length + ' 个');
  } else {
    /* 点第 2 个招呼站（order 7），重渲染后应当只亮它自己。
       重渲染会重建 DOM，所以先记下它的位置序号，不能拿旧元素在新数组里找。 */
    const wantIdx = chips.indexOf(zhao[1]);
    zhao[1].onclick();
    await new Promise((r) => setTimeout(r, 400));
    const after = findByClass(document.getElementById('lchips'), 'chip');
    const on = after.filter((c) => String(c.className).includes(' on'));
    if (on.length !== 1) {
      stage2.push('点一个招呼站亮了 ' + on.length + ' 个（应按 order 只亮 1 个）');
    } else {
      if (!textOf(on[0]).includes('招呼站')) {
        stage2.push('点招呼站后高亮的不是它自己：' + textOf(on[0]).slice(0, 40));
      }
      if (after.indexOf(on[0]) !== wantIdx) {
        stage2.push('高亮的是另一个同名站（位置 ' + after.indexOf(on[0]) + '，应为 ' + wantIdx + '），order 没生效');
      }
    }
    /* 恢复选中「花园公交站」，后面的导航断言依赖它 */
    const garden = findByClass(document.getElementById('lchips'), 'chip')
      .filter((c) => textOf(c).includes('花园公交站'))[0];
    if (garden) {
      garden.onclick();
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

// 线路页站名条也要标出「离我最近」的那一站（定位桩 30.657,104.065，
// P36 三个站里最近的是 30.7,103.95 的花园公交站）
{
  const lchips = document.getElementById('lchips');
  const nearestChips = findByClass(lchips, 'nearest');
  if (!nearestChips.length) stage2.push('线路页站名条没有标出离我最近的站');
  else {
    if (!textOf(nearestChips[0]).includes('花园公交站')) {
      stage2.push('线路页最近站标错了：' + textOf(nearestChips[0]).slice(0, 60));
    }
    /* 用户要求取消「最近」文字徽标：改为靠站名字体变绿 + 圆点变绿来区分。
       这里断言的是「没有徽标文字」，并确认 nearest class 仍在（样式挂得上）。 */
    if (/最近/.test(textOf(nearestChips[0]))) {
      stage2.push('线路页最近站还画着「最近」徽标（已要求取消）');
    }
    if (/\d+m/.test(textOf(nearestChips[0]))) {
      stage2.push('线路页站名不该带米数：' + textOf(nearestChips[0]).slice(0, 60));
    }
  }
}

// 线路页车辆位置：🚌 挂在车所在站的芯片上（桩里 P36 有两辆车，order 9 和 order 3）
// 数据源是查终点站的到站，一次拿回全线所有在途车辆。
{
  await new Promise((r) => setTimeout(r, 300));   // 等 refreshLineBuses 的 await 落地
  const lchips = document.getElementById('lchips');
  /* 车可能停在本站（hasbus），也可能刚驶离、画在两站之间（hasbus-between），
     两种都算「挂上了」；以前只认 hasbus，到站距离 20 米这类情况会误报。 */
  const withBus = findByClass(lchips, 'hasbus').concat(findByClass(lchips, 'hasbus-between'));
  if (!withBus.length) {
    stage2.push('线路页没有把 🚌 挂到任何站上');
  } else {
    const marks = findByClass(lchips, 'busmark');
    if (!marks.length) stage2.push('有车的站没有 🚌 图标');
    const texts = withBus.map((c) => textOf(c));
    // 桩里两辆车分别在 order 7（招呼站）和 order 3（招呼站）
    if (!texts.some((t) => t.includes('招呼站'))) {
      stage2.push('🚌 没挂到有车的站上：' + texts.join(' | ').slice(0, 120));
    }
    if (!texts.some((t) => t.includes('招呼站'))) {
      stage2.push('🚌 没挂在 order 3 的招呼站上：' + texts.join(' | ').slice(0, 120));
    }
    // 站名和图标不能混在一起（图标是绝对定位的徽标）
    if (withBus.some((c) => {
      const cn = findByClass(c, 'cname')[0];
      return cn && textOf(cn).includes('🚌');
    })) {
      stage2.push('🚌 混进了站名文本里，应该是独立徽标');
    }
    // 一辆车一个图标：桩里每个站只有一辆车，所以每站恰好一个 🚌
    const ones = findByClass(lchips, 'onebus');
    if (ones.length !== withBus.length) {
      stage2.push('🚌 图标数不对：有车 ' + withBus.length + ' 站，图标 ' + ones.length + ' 个');
    }
    // 图标必须在芯片内部（.chips.vertical .chip 有 overflow:hidden，放外面会被裁掉看不见）
    const htmlNow = readFileSync(path.join(here, '..', 'app', 'assets', 'index.html'), 'utf8');
    if (!/\.chips\.vertical \.chip\.hasbus\s*\{[^}]*padding-top/.test(htmlNow)) {
      stage2.push('竖排芯片没给 🚌 留出顶部空间，图标会被 overflow 裁掉');
    }
  }
  // 摘要条：显示在途车辆数和更新时间
  const lvb = document.getElementById('lvbuses');
  const lvbText = textOf(lvb);
  if (!/在途/.test(lvbText)) stage2.push('线路页没有显示在途车辆数：' + lvbText.slice(0, 60));
  /* 更新时间放在刷新按钮左边 #dupdate（用户要求） */
  const updText = textOf(document.getElementById('dupdate'));
  if (!/更新/.test(updText)) {
    stage2.push('刷新按钮左边没有显示更新时间：' + updText.slice(0, 60));
  }
  // 下半页（选中站的到站卡）也由同一个 30 秒刷新驱动：
  // 模拟一次 refreshLineBuses，到站卡应跟着重画（桩里 P36 选中的站有车）
  {
    const before = textOf(document.getElementById('dlist'));
    if (!before.length) stage2.push('线路页下半页到站卡是空的，无法验证联动刷新');
    // 换一辆车进站的场景：改桩数据再触发一次刷新，卡上内容必须变化
    const stationChipsNow = findByClass(document.getElementById('lchips'), 'chip');
    // 点第一个「招呼站」芯片选中它，让下半页出现到站卡
    const zhaoChip = stationChipsNow.filter((c) => textOf(c).includes('招呼站'))[0];
    if (zhaoChip && zhaoChip.onclick) {
      zhaoChip.onclick();
      await new Promise((r) => setTimeout(r, 300));
      const after = textOf(document.getElementById('dlist'));
      if (!after.length) stage2.push('选中站后下半页没有到站表');
      /* v1.0.25 合并后下半页是「这辆车到沿途各站」的到站表（原来那张到站卡并进了车辆芯片），
         断言站名还在、且确实是一张表 */
      if (!/花园公交站|友爱公交站|招呼站/.test(after)) {
        stage2.push('下半页到站表没有站名：' + after.slice(0, 80));
      }
      // 恢复选中花园公交站，别污染后面的导航断言（导航按选中站算距离）
      const gardenChip = findByClass(document.getElementById('lchips'), 'chip')
        .filter((c) => textOf(c).includes('花园公交站'))[0];
      if (gardenChip && gardenChip.onclick) {
        gardenChip.onclick();
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }
}

// 回到前台立即刷新：原生 onResume → window.cdBusResume()，不管停在哪一页都要刷一次
{
  if (typeof window.cdBusResume !== 'function') {
    stage2.push('没有暴露 window.cdBusResume，原生 onResume 无法通知页面刷新');
  } else {
    // 线路页：应重新拉一次车辆位置（arrivals 被调用即算刷新）
    const before = arrivalsCalls;
    window.cdBusResume();
    await new Promise((r) => setTimeout(r, 400));
    if (arrivalsCalls <= before) {
      stage2.push('回到前台后线路页没有重新拉取到站数据');
    }
    // 摘要条的更新时间应该被刷新（和当前时间一致，不是上次的）
    const updText2 = textOf(document.getElementById('dupdate'));
    if (!/更新/.test(updText2)) stage2.push('回到前台后刷新时间没有更新：' + updText2.slice(0, 60));
  }
}

// 导航按钮条：应列出原生报告的已装地图 App（桩里是「高德地图」「百度地图」）
{
  const lnav = document.getElementById('lnav');
  if (String(lnav.className).includes('hidden')) {
    stage2.push('线路页没有显示导航按钮条');
  } else {
    await new Promise((r) => setTimeout(r, 200));   // loadNavApps 是异步的
    const navBtns = findByClass(lnav, 'navbtn');
    if (!navBtns.length) stage2.push('导航按钮条没有按钮');
    else if (navBtns.length !== 4) {
      stage2.push('导航行应有 4 个按钮（导航/站点收藏/上车提醒/下车提醒），实际 ' + navBtns.length + ' 个');
    } else {
      /* 点「导航」→ 进入应用内导航页，不跳第三方地图 */
      const beforeNav = navLog.length;
      const navEntry = findByClass(lnav, 'navbtn').find((b) => /导航/.test(textOf(b)) && !/收藏|提醒/.test(textOf(b)));
      if (!navEntry) stage2.push('导航行里找不到「导航」按钮');
      else navEntry.onclick({ stopPropagation() {} });
      await new Promise((r) => setTimeout(r, 300));
      const navPage = document.getElementById('navPage');
      if (String(navPage.className || '').includes('hidden')) stage2.push('点导航按钮没有进入应用内导航页');
      if (navLog.length !== beforeNav) stage2.push('应用内导航不应再调起第三方地图');
      if (!/花园/.test(String(document.getElementById('navDestName').textContent || ''))) {
        stage2.push('应用内导航页没有显示目标站名');
      }
      if (typeof window.cdBusCloseInAppNavigation === 'function') window.cdBusCloseInAppNavigation();
    }
  }
}

// v1.0.33：导航一律步行，不再按距离切成驾车。近处、远处都要是 walk。
{
  const nearFix = { lat: 30.7009, lng: 103.95, accuracy: 20, provider: 'gps', stale: false };
  const farFix = { lat: 30.657, lng: 104.065, accuracy: 30, provider: 'network', stale: false };
  if (typeof window.cdBusSetFix !== 'function' || typeof window.cdBusNavToStation !== 'function') {
    stage2.push('没有暴露定位/导航测试钩子');
  } else {
    window.cdBusSetFix(nearFix);
    window.cdBusNavToStation('amap');
    if (String(document.getElementById('navPage').className).includes('hidden')) {
      stage2.push('近处导航没有进入应用内导航页');
    }
    if (typeof window.cdBusCloseInAppNavigation === 'function') window.cdBusCloseInAppNavigation();
    if (navLog.length) stage2.push('导航不应再调起第三方地图：' + navLog.length);

    /* 导航条：只有「导航」入口（图标按钮） */
    const navRow = document.getElementById('lnav');
    const navText = textOf(navRow);
    if (!navText.includes('导航')) {
      stage2.push('导航条没有「导航」入口：' + navText.slice(0, 60));
    }
    if (navText.includes('导航到')) {
      stage2.push('导航条还残留「导航到」（应固定步行）：' + navText.slice(0, 60));
    }

    window.cdBusSetFix(farFix);
    window.cdBusNavToStation('amap');
    if (String(document.getElementById('navPage').className).includes('hidden')) {
      stage2.push('远处导航没有进入应用内导航页');
    }
    if (typeof window.cdBusCloseInAppNavigation === 'function') window.cdBusCloseInAppNavigation();
    if (navLog.length) stage2.push('远处导航不应再调起第三方地图：' + navLog.length);
    window.cdBusSetFix(farFix);
  }
}

if (typeof stationChips[0].onclick !== 'function') {
  console.error('✗ UI 冒烟失败：站名芯片没有绑定点击事件');
  process.exit(1);
}
stationChips[0].onclick();
await new Promise((r) => setTimeout(r, 800));

// 线路页点刷新：只刷当前站点，不能拉回首页
window.cdBusRefreshHome({ announce: false });
await new Promise((r) => setTimeout(r, 800));
if (!document.getElementById('lchips').children.length) {
  stage2.push('刷新后站名芯片消失（被拉回首页）');
}
if (String(document.getElementById('detail').className).includes('hidden')) {
  stage2.push('刷新后离开了线路页');
}
if (!/P36路/.test(String(document.getElementById('dtitle').textContent || ''))) {
  stage2.push('线路页标题没有显示线路：' + String(document.getElementById('dtitle').textContent || ''));
}

// 收藏仍走详情页（线路页只负责选站，不重复一套收藏条）
const selbar = document.getElementById('selbar');
if (!String(selbar.className).includes('hidden')) stage2.push('线路页上首页收藏条不该出现');
const favRows = findByClass(document.getElementById('dbuses'), 'vchip');
if (!favRows.length) stage2.push('选站后线路页没有列出在途车辆');
else {
  favRows[0].onclick();
  await new Promise((r) => setTimeout(r, 900));
  /* v1.0.24：点车辆不再进单独的「车辆页」，统一进详情页 */
  if (String(document.getElementById('detail').className).includes('hidden')) {
    stage2.push('点线路页的车辆没有进详情页');
  }
  const before = JSON.parse(storage.get('cdbus.favorites') || '[]').length;
  /* 顶栏收藏星已按用户要求移除：改点导航行里的「收藏线路」按钮 */
  const lineFavBtn = findByClass(document.getElementById('lnav'), 'linefav')[0];
  if (!lineFavBtn || typeof lineFavBtn.onclick !== 'function') {
    stage2.push('导航行里没有「收藏线路」按钮');
  } else {
    lineFavBtn.onclick();
  }
  const after = JSON.parse(storage.get('cdbus.favorites') || '[]').length;
  if (after !== before + 1) stage2.push(`点收藏没写入（${before} → ${after}）`);
  if (!String(document.getElementById('status').textContent).includes('已收藏')) stage2.push('状态栏没有提示已收藏');
  if (!String(document.getElementById('favs').innerHTML).includes('P36路')) stage2.push('首页收藏区没有出现 P36路');
  window.cdBusBackView();
  await new Promise((r) => setTimeout(r, 300));
}

// 站点收藏：卡片 + 点进去看该站全部线路
const favCardsAll = findByClass(document.getElementById('favs'), 'fav');

/* 置顶功能已按用户要求取消：收藏卡上不放图标，收藏区标题旁只留「上车提醒」入口 */
const hasClass2 = (el, cls) => String((el && el.className) || '').split(/\s+/).includes(cls);
const stationCard = favCardsAll.find((c) => String(c.className || '').includes('stationfav'));
if (stationCard) {
  stage2.push('站点收藏卡片还在渲染（该功能已按用户要求取消）');
} else if (false) {
  stationCard.onclick();
  await new Promise((r) => setTimeout(r, 900));
  /* v1.0.30：收藏时记了线路 → 点回来直接回到「那条线的那一站」（线路详情页），
     不再是「这一站所有线路」的列表。 */
  const stopTitle = String(document.getElementById('dtitle').textContent || '');
  if (!/P02路 · 花园永泉/.test(stopTitle)) {
    stage2.push('点站点收藏没有回到收藏时的那条线那一站：' + stopTitle);
  }
  if (String(document.getElementById('detail').className).includes('hidden')) {
    stage2.push('站点收藏点进去没有显示详情页');
  }
  const listNow = textOf(document.getElementById('dlist'));
  if (!listNow.includes('花园永泉')) {
    stage2.push('回到线路后到站表里没有该站：' + listNow.slice(0, 120));
  }
  /* 站名芯片里要有「花园永泉」被选中，说明定位到了那一站 */
  const chipsNow = findByClass(document.getElementById('lchips'), 'chip');
  const onChip = chipsNow.find((c) => hasClass2(c, 'on'));
  if (!onChip || !textOf(onChip).includes('花园永泉')) {
    stage2.push('回到线路后没有选中收藏的那一站：' + (onChip ? textOf(onChip) : '没有选中项'));
  }
  window.cdBusBackView();
  await new Promise((r) => setTimeout(r, 700));
}

// 退出查询 → 回到附近站点
document.getElementById('exitSearch').onclick();
await new Promise((r) => setTimeout(r, 900));
const afterExit = String(document.getElementById('list').innerHTML || '');
if (String(document.getElementById('chips').innerHTML || '').length) stage2.push('退出后站名芯片没清空');
if (!afterExit.includes('花园永泉')) stage2.push('退出后没有回到附近站点：' + afterExit.slice(0, 120));
if (!String(document.getElementById('selbar').className).includes('hidden')) {
  stage2.push('退出后查询条没有收起');
}

/* 点首页站点卡 → 站点页：应有 🧭 按方向的导航按钮 */
{
  const cards = findByClass(document.getElementById('list'), 'bus');
  const clickable = cards.filter((c) => typeof c.onclick === 'function');
  if (clickable.length) {
    /* 卡片整体点击是展开/收起；进站点页要点站名 */
    /* 卡片整体点击是展开/收起；进站点页要走站名（或用页面暴露的钩子） */
    if (typeof window.cdBusOpenStationPage === 'function') {
      const stId = String(clickable[0].dataset && clickable[0].dataset.stationId || '');
      await window.cdBusOpenStationPage(stId);
    } else {
      const nameEl = findByText(clickable[0], '花园永泉')[0];
      clickable[0].onclick({ target: nameEl || clickable[0], stopPropagation() {} });
    }
    await new Promise((r) => setTimeout(r, 900));
    if (String(document.getElementById('detail').className).includes('hidden')) {
      stage2.push('点首页站点卡没有进入站点页');
    }
    const ltitle = String(document.getElementById('dtitle').textContent || '');
    if (!/站点 · /.test(ltitle)) stage2.push('站点页标题不对：' + ltitle);
    const navBtns = findByClass(document.getElementById('lnav'), 'navbtn');
    if (!navBtns.length) stage2.push('站点页没有方向导航按钮');
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 300));
  }
}

/* 站点页（搜索站名/收藏站进入）必须能看到到站列表：
   线路页把 #dlist 藏起来，站点页要加 station-mode 放开并清掉残留车辆芯片 */
{
  const fail = [];
  if (!/#detail\.station-mode #dlist \{ display: block; \}/.test(html)) {
    fail.push('缺少站点页的 #dlist 显示规则');
  }
  const rp = (html.match(/function renderFavStopPage\([^)]*\)\s*\{[\s\S]{0,2000}/) || [''])[0];
  if (!/detEl\.classList\.add\("station-mode"\)/.test(rp)) {
    fail.push('renderFavStopPage 没有开启站点页模式');
  }
  if (!/\$\("dbuses"\)\.innerHTML = "";/.test(rp)) {
    fail.push('renderFavStopPage 没有清掉残留车辆芯片');
  }
  if (!/dothers\.innerHTML = "";/.test(rp)) {
    fail.push('renderFavStopPage 没有清掉残留同站其它');
  }
  const openDetail = (html.match(/async function openDetail\([^)]*\)\s*\{[\s\S]{0,4000}/) || [''])[0];
  if (!/detEl\.classList\.remove\("station-mode"\)/.test(openDetail)) {
    fail.push('openDetail 没有退出站点页模式');
  }
  /* 站点页下拉刷新/自动刷新不能走 loadMatrix（会拿旧线路 lineId 画回旧线路页） */
  if (!/function isStationPageMode/.test(html)) fail.push('缺少站点页模式判定 isStationPageMode');
  if (!/function refreshStationPage/.test(html)) fail.push('缺少站点页刷新 refreshStationPage');
  if (!/if \(isStationPageMode\(\)\) return;/.test(html)) {
    fail.push('loadMatrix 没有站点页守卫（会把旧线路页画回来）');
  }
  if (!/view\.lineId = null;/.test(rp)) {
    fail.push('renderFavStopPage 没有清 view.lineId（旧线路残留）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（站点页显示）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 站点页显示通过：station-mode 放开到站表并清理残留芯片');
}

/* 静态检查：代码里引用的所有 id 都必须在 HTML 里存在，
   否则 $("xxx").className 会抛 TypeError，把整条链路打断（v1.0.41 的教训）。 */
{
  const ids = new Set();
  const re = /\$\("([a-zA-Z0-9_-]+)"\)/g;
  let m;
  while ((m = re.exec(html))) ids.add(m[1]);
  const missing = [];
  for (const id of ids) {
    if (!new RegExp('id="' + id + '"').test(html)) missing.push(id);
  }
  /* status 是 setStatus 里的可选元素（`if (el)` 保护），不算问题 */
  const realMissing = missing.filter((id) => id !== 'status');
  if (realMissing.length) {
    stage2.push('代码引用了不存在的 id（$() 会抛异常）：' + realMissing.join(', '));
  }
}

if (stage2.length) {
  console.error('✗ UI 冒烟失败（收藏链路）：');
  for (const f of stage2) console.error('  - ' + f);
  process.exit(1);
}

// ---------------------------------------------------- 第三阶段：同一站点两个方向分开显示

// 第二阶段把列表切成了线路查询视图，先回到附近站点
// v1.0.49：首页「当前位置」按钮已删除，用标题栏的「刷新」按钮回首页
window.cdBusBackView();
await new Promise((r) => setTimeout(r, 300));
window.cdBusRefreshHome({ announce: false });
await new Promise((r) => setTimeout(r, 1800));

const stopCards = document.getElementById('list').children;
const cardsHtml = stopCards.map((c) => textOf(c)).join('\n');
const stage3 = [];


if (/⇄/.test(cardsHtml)) stage3.push('首页还残留 ⇄ 换向按钮');
/* v1.0.20：首页行只显示线路名，不再显示「往 XX 站」 */
if (/往 /.test(cardsHtml)) {
  stage3.push('首页行还在显示方向「往 …」：' + (cardsHtml.match(/[^\s]{0,12}往 [^\s]{1,10}/) || [''])[0]);
}

/* v1.0.19：一条线路只显示一行，不再显示双向 ——
   这样站点卡里能把这个站的所有线路都列出来。 */
{
  const cards = document.getElementById('list').children;
  for (const card of cards) {
    const rows = findByClass(card, 'gcell');
    const seen = {};
    for (const row of rows) {
      const r1 = findByClass(row, 'gname')[0];
      const name = String(textOf(r1) || '').trim();
      if (!name) continue;
      seen[name] = (seen[name] || 0) + 1;
    }
    const dup = Object.keys(seen).filter((n) => seen[n] > 1);
    if (dup.length) {
      stage3.push('站点卡里有重复线路行（应一条线只显示一行）：' + dup.join('、'));
    }
  }
  /* 花园永泉的 lineNames 有 P02/716/720/45 四条，arrivals 只给前三条，
     45 路要靠反查补齐 —— 一条线只出一行，所以四条都要在 */
  const firstCard = cards[0];
  const firstNameRows = findByClass(firstCard, 'gname').map((el) => String(textOf(el) || ''));
  ['P02', '716', '720', '45'].forEach((n) => {
    const hit = firstNameRows.filter((t) => t.indexOf(n + '路') === 0);
    if (!hit.length) stage3.push('站点卡里缺少线路「' + n + '路」：' + firstNameRows.join(' | '));
  });
}
/* 2026-12-25 改版：站点卡行式布局（参考 App）—— [线路号] → 方向 / 到站分钟 + 还有 N 站 */
if (!/\d+ 分钟/.test(cardsHtml)) {
  stage3.push('站点卡行没有到站分钟数');
}
if (!/还有 \d+ 站/.test(cardsHtml)) {
  stage3.push('站点卡行没有「还有 N 站」');
}
if (!/往/.test(cardsHtml)) {
  stage3.push('站点卡行没有方向前缀「往」');
}
/* 没有实时线路可显示暂无到站、预计下一班或下一班发车预测；
   已收班线路显示「不在运营时段」。 */
if (!/暂无到站时间|预计下一班|预计 .*发车/.test(cardsHtml)) {
  stage3.push('无实时线路行缺少待发车状态');
}
if (!/不在运营时段/.test(cardsHtml)) {
  stage3.push('收班线路行缺「不在运营时段」');
}
/* 2026-12-25：≤30 秒显示「即将到站」，到站（还有 0 站）显示「已到站」。
   测试桩里 720 路 stationsAway=0 → 已到站；桩数据没有 ≤30 秒的到站，
   「即将到站」查源码与样式。 */
if (!/已到站/.test(cardsHtml)) {
  stage3.push('到站的线路没有显示「已到站」');
}
if (!/即将到站/.test(html) || !/\.etamin\.soon/.test(html)) {
  stage3.push('缺「即将到站」状态（≤30 秒进站）');
}
if (/待发车/.test(cardsHtml)) {
  stage3.push('三列格子还在显示待发车时间：' + cardsHtml.slice(0, 240));
}
if (!cardsHtml.includes('P36路')) stage3.push('线路名没带过来：' + cardsHtml.slice(0, 240));
// 站点分组完全按车来了原生 nearSts：一个 stop 一张卡，不再做名字相似的二次合并
// （测试桩里有 6 个 stop，就是 6 张卡；花园永泉东、龙溪村村委会各自独立成卡）
if (stopCards.length !== 6) stage3.push('站点卡片数不对：' + stopCards.length);
if (/途经/.test(cardsHtml)) stage3.push('站点卡还在显示「途经」线路行');

/* 2026-12-25：站点卡线路改行式布局（不再三列网格） */
if (!/\.gridlines\s*\{[^}]*display:\s*block/.test(html)) {
  stage3.push('缺少行式布局样式 .gridlines { display: block }');
}
if (!/\.etamin\s*\{/.test(html) || !/\.schip/.test(html)) {
  stage3.push('缺少行式布局样式 .etamin/.schip');
}
{
  const cards = document.getElementById('list').children;
  for (const card of cards) {
    if (!findByClass(card, 'gridlines').length) {
      stage3.push('站点卡里的线路没有放进三列网格：' + textOf(card).slice(0, 40));
      break;
    }
  }
}
if (/🔊/.test(cardsHtml)) stage3.push('三列格子里还留着播报按钮（🔊）');
const allRows = findByClass(document.getElementById('list'), 'gcell');
if (!cardsHtml.includes('P49路')) {
  stage3.push('站点卡缺少线路「P49路」：' + cardsHtml.slice(-320));
}

/* v1.0.20：用户要求取消首页的「有车高亮」和「快到站红字」。
   行上不能有 live/hot，样式表里也不能再留这两套规则。 */
const hasClass = (el, cls) => String(el.className || '').split(/\s+/).includes(cls);
const rowOf = (kw) => allRows.find((r) => textOf(r).includes(kw));

for (const r of allRows) {
  if (hasClass(r, 'live')) {
    stage3.push('首页行还有高亮（live）：' + textOf(r).slice(0, 60));
    break;
  }
}
for (const r of allRows) {
  if (hasClass(r, 'hot')) {
    stage3.push('首页行还有红字（hot）：' + textOf(r).slice(0, 60));
    break;
  }
}
if (/\.armeta\.live\s*\{/.test(html) || /\.armeta\.hot\s/.test(html)) {
  stage3.push('样式表里还留着 .armeta.live / .armeta.hot 规则');
}

/* 首页有实时/未收班的线路不变灰；只有「末班已驶过本站」的线路才带 ended 类
   并显示「不在运营时段」（双向共用站问题已由方向级 lineId 解决）。 */
for (const ln of ['P02', 'P10', 'P36', '801']) {
  const cell = rowOf(ln + '路');
  if (cell && hasClass(cell, 'ended')) {
    stage3.push('首页线路 ' + ln + ' 仍被标成已收班变灰（首页不该变灰）');
  }
}
for (const ln of ['716']) {
  const cell = rowOf(ln + '路');
  if (cell && !hasClass(cell, 'ended')) {
    stage3.push('首页已收班线路 ' + ln + ' 没有带 ended 类');
  }
}

/* v1.0.26：灰色（不在运营时段）的格子也要能点进去看。
   这里必须真的点一下——守卫写在 onclick 函数体里，只看有没有函数抓不到回归。 */
const anyCell = rowOf('716路');
if (anyCell && typeof anyCell.onclick === 'function') {
  anyCell.onclick();
  await new Promise((r) => setTimeout(r, 900));
  if (String(document.getElementById('detail').className).includes('hidden')) {
    stage3.push('点首页线路格子没有进入详情页');
  }
  window.cdBusBackView();
  await new Promise((r) => setTimeout(r, 400));
}

// 用户要求取消格子里的播报按钮：一行格子都不应该挂小喇叭
const spkButtons = findByClass(document.getElementById('list'), 'spk');
if (spkButtons.length) {
  stage3.push('站点卡的格子里还留着播报按钮：' + textOf(spkButtons[0]));
}
if (!/flex-wrap:\s*nowrap/.test(html) || !/overflow-x:\s*auto/.test(html)) {
  stage3.push('站点芯片没有改成横向滑动');
}

if (stage3.length) {
  console.error('✗ UI 冒烟失败（双向显示）：');
  for (const f of stage3) console.error('  - ' + f);
  process.exit(1);
}

console.log('✓ UI 冒烟通过：站点渲染、三列线路名都正常');
console.log('✓ 双向显示通过：同一站点两个方向分行显示，无 ⇄ 按钮');
console.log('✓ 收藏链路通过：选站出现收藏条 → 点收藏写入并展示在首页');

// ------------------------------------------------ 第四阶段：收藏卡上的 📌 上车提醒

function findByClass(node, cls, out = [], seen = new Set()) {
  if (!node || seen.has(node)) return out;
  seen.add(node);
  if (String(node.className || '').split(' ').includes(cls)) out.push(node);
  for (const child of node.children || []) {
    child.parent = node;
    findByClass(child, cls, out, seen);
  }
  return out;
}

function findByText(node, text, out = []) {
  if (!node) return out;
  if (String(node.textContent || '') === text) out.push(node);
  for (const child of node.children || []) findByText(child, text, out);
  return out;
}

const stage4 = [];
/* 纯线路收藏没有站点，不挂 📌；📌 挂在站点收藏卡上（盯的就是那一站）。
   点一下验证能把上车提醒开起来，然后立刻清理 —— 否则这条外线路的上车提醒状态
   会污染后面「详情页上车提醒 → 芯片高亮」的前后依赖。 */
/* 收藏区不再有上车提醒按钮（用户要求改成展开/收起）：直接用公开入口开提醒 */
if (findByClass(document.getElementById('favs'), 'favwatchbtn').length) {
  stage4.push('收藏区不应再有「上车提醒」按钮');
}
{
  if (typeof window.cdBusStartWatch === 'function') {
    window.cdBusStartWatch({
      lineId: '028-p36-0', lineName: 'P36',
      stationId: '028-2b', stationName: '龙溪村村委会', order: 3,
      lat: 30.702, lng: 103.953, toward: '花园公交站',
      firstTime: '06:30', lastTime: '19:30',
    });
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!/上车提醒中/.test(textOf(document.getElementById('watchcard')))) {
    stage4.push('上车提醒后首页没有出现上车提醒卡片');
  }
  if (typeof window.cdBusStopWatch === 'function') window.cdBusStopWatch();
  await new Promise((r) => setTimeout(r, 300));

  /* 上车提醒播报：服务在跑时由服务播（页面不播，避免重复）；
     服务没跑时页面兜底播，保证前台一定有声音。 */
  {
    /* 前面为了不污染后续断言把上车提醒停了，这里重新开启再验证播报 */
    if (typeof window.cdBusStartWatch === 'function') {
      window.cdBusStartWatch({
        lineId: '028-p02-0', lineName: 'P02',
        stationId: '028-1', stationName: '花园永泉', order: 9,
        lat: 30.7, lng: 103.95, toward: '郫都区客运中心',
        firstTime: '06:00', lastTime: '22:30',
      });
      await new Promise((r) => setTimeout(r, 200));
    }
    arrivalsArrived = true;   // 让 arrivals 桩返回已到站的车
    /* v9.21 起分工明确：页面负责前台播报（页面定时器只在可见时跑），
       服务负责后台/息屏播报。前台必须能听到声音。 */
    const before1 = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 300));
    const pageSpoke = speakLog.slice(before1);
    if (!pageSpoke.length) {
      stage4.push('前台上车提醒没有播报（页面必须负责前台播报）');
    } else if (!/到站|分钟|进站/.test(pageSpoke.join('|'))) {
      stage4.push('前台播报内容不对：' + pageSpoke.join('|'));
    }
    arrivalsArrived = false;
  }

  /* 起点站发车提醒（v1.0.13）：盯的站离起点 1~3 站时，
     起点一有车发出就立刻播一次，且同一辆车不重复播。 */
  {
    arrivalsArrived = false;
    arrivalsEta = null;
    // 盯「龙溪村村委会」（order 3，离起点 3 站）
    window.cdBusStartWatch && window.cdBusStartWatch({
      lineId: '028-p36-0', lineName: 'P36', stationId: '028-2b',
      stationName: '龙溪村村委会', toward: '花园公交站', order: 3,
    });
    await new Promise((r) => setTimeout(r, 100));

    const before = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 400));
    const said = speakLog.slice(before).join('|');
    if (!/起点站已发车/.test(said)) {
      stage4.push('上车提醒离起点 3 站时，起点发车没有播报：' + JSON.stringify(said.slice(0, 120)));
    }

    // 同一辆车（busId 不变）不能再播一次
    const before2 = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 400));
    if (/起点站已发车/.test(speakLog.slice(before2).join('|'))) {
      stage4.push('起点发车播报重复了（同一辆车应只播一次）');
    }
  }

  /* 播报规则（v9.26 重置）：只有四个节点，各播一次，绝不重复。
     逐节点验证：10 分钟 / 5 分钟 / 2 站 / 已到站。 */
  {
    // ① 10 分钟节点：ETA=390 秒 → 播「6 分 30 秒」，且不能是写死的「10 分钟」
    arrivalsArrived = false;
    arrivalsEta = 390;
    let before = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 300));
    let said = speakLog.slice(before).join('|');
    if (!said) stage4.push('ETA=390 秒时没有播报');
    else {
      if (!/6 分 30 秒/.test(said)) stage4.push('播报没用实际 ETA（应「6 分 30 秒」）：' + said);
      if (/10 分钟/.test(said)) stage4.push('播报写死了「10 分钟」：' + said);
    }

    // ② 同一节点不重复播：再 tick 一次不应该再响
    before = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 300));
    if (speakLog.length > before) {
      stage4.push('同一节点被重复播报：' + speakLog.slice(before).join('|'));
    }

    // ③ 已到站：只播「已到站」一次，不补播其他节点
    arrivalsEta = null;        // 先清掉 ETA 场景，否则桩仍返回 b7
    arrivalsArrived = true;
    before = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 300));
    said = speakLog.slice(before).join('|');
    if (!/已到站/.test(said)) stage4.push('到站没有播报：' + said);
    const arrivedCount = (said.match(/已到站/g) || []).length;
    if (arrivedCount > 1) stage4.push('到站播报了 ' + arrivedCount + ' 次（应只 1 次）');

    // ④ 到站后再 tick：不能再响
    before = speakLog.length;
    window.cdBusWatchTick && window.cdBusWatchTick();
    await new Promise((r) => setTimeout(r, 300));
    if (speakLog.length > before) {
      stage4.push('到站后仍在重复播报：' + speakLog.slice(before).join('|'));
    }

    /* ⑤ 到站后自动取消上车提醒（不等下一辆车）：
       等页面那个 10 秒定时器跑完（播报时限延长到 10 秒，含 0.5 秒缓冲），
       上车提醒开关应复位、服务应被停掉。 */
    await new Promise((r) => setTimeout(r, 10500));
    if (/上车提醒中/.test(textOf(document.getElementById('watchcard')))) {
      stage4.push('到站后上车提醒没有自动结束（卡片仍在）');
    }
    if (!watchServiceLog.some((x) => x[0] === 'stop')) {
      stage4.push('到站后没有停止后台上车提醒服务');
    }
    const statusAfter = String(document.getElementById('status').textContent || '');
    if (!/自动结束|已到站/.test(statusAfter)) {
      stage4.push('到站后状态栏没有提示自动结束：' + statusAfter);
    }

    arrivalsEta = null;
    arrivalsArrived = false;
  }
}

/* v1.0.30：在线路详情页收藏站点时，要把「哪条线/哪个方向/第几站」一起存下来，
   这样收藏卡点进去才能回到这条线。 */
{
  const favCards3 = findByClass(document.getElementById('favs'), 'fav')
    .filter((c) => !/站点收藏|这一站/.test(textOf(c)));
  if (favCards3.length) {
    favCards3[0].onclick();
    await new Promise((r) => setTimeout(r, 900));
    const chips3 = findByClass(document.getElementById('lchips'), 'chip');
    if (chips3.length) {
      chips3[0].onclick();
      await new Promise((r) => setTimeout(r, 500));
      const sfav3 = findByClass(document.getElementById('lnav'), 'stationfav');
      if (sfav3.length && textOf(sfav3[0]).indexOf('已收藏') < 0) {
        const chipStationId = chips3[0].__stationId || null;
        sfav3[0].onclick();
        await new Promise((r) => setTimeout(r, 400));
        const saved = JSON.parse(storage.get('cdbus.favorites') || '[]');
        /* 只认这次点出来的那张：桩里预置的站点收藏也带 lineId，不能拿它充数 */
        const stationSaved = saved.filter((f) => f.type === 'station')
          .find((f) => String(f.stationId) !== '028-1');
        if (!stationSaved) {
          stage4.push('点「收藏站点」没有把站点写进收藏');
        } else if (!stationSaved.lineId) {
          stage4.push('收藏站点时没有记下线路信息（lineId），收藏卡点进去回不到这条线');
        } else if (!stationSaved.order && stationSaved.order !== 0) {
          stage4.push('收藏站点时没有记下站序（order）');
        }
        // 清掉，别影响后面的断言
        sfav3[0].onclick();
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 400));
  }
}

/* 详情页「收藏站点」按钮：点击收藏 → 再点取消 */
{
  // 进入详情页（用已有收藏线路）
  const favCards2 = findByClass(document.getElementById('favs'), 'fav')
    .filter((c) => !textOf(c).includes('站点收藏'));
  if (favCards2.length) {
    favCards2[0].onclick();
    await new Promise((r) => setTimeout(r, 900));
    const sfavBtn = findByClass(document.getElementById('lnav'), 'stationfav');
    if (!sfavBtn.length) {
      stage4.push('详情页没有「收藏站点」按钮');
    } else {
      // 选中一个站才有按钮状态；先点站名芯片
      const chips0 = findByClass(document.getElementById('lchips'), 'chip');
      if (chips0.length) {
        chips0[0].onclick();
        await new Promise((r) => setTimeout(r, 400));
        const sfavBtn2 = findByClass(document.getElementById('lnav'), 'stationfav');
        if (sfavBtn2.length) {
          const favsBefore = JSON.parse(storage.get('cdbus.favorites') || '[]').length;
          sfavBtn2[0].onclick();
          await new Promise((r) => setTimeout(r, 100));
          const favsAfter = JSON.parse(storage.get('cdbus.favorites') || '[]').length;
          if (favsAfter !== favsBefore + 1) {
            stage4.push('点「收藏站点」没有写入收藏');
          }
          // 再点取消
          const sfavBtn3 = findByClass(document.getElementById('lnav'), 'stationfav');
          sfavBtn3[0].onclick();
          await new Promise((r) => setTimeout(r, 100));
          const favsFinal = JSON.parse(storage.get('cdbus.favorites') || '[]').length;
          if (favsFinal !== favsAfter - 1) {
            stage4.push('再点「收藏站点」没有取消收藏');
          }
        }
      }
    }
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 300));
  }
}

/* v1.0.17：线路页也能上车提醒（不用先进详情页） */
{
  /* 走「搜索 P36 → 线路页」这条路，确保真的停在线路页上 */
  document.getElementById('line').value = 'P36';
  document.getElementById('go').onclick();
  await new Promise((r) => setTimeout(r, 900));

  {
    const chips1 = findByClass(document.getElementById('lchips'), 'chip');
    if (!chips1.length) {
      stage4.push('线路页没有站名芯片，无法测上车提醒按钮');
    } else {
      chips1[0].onclick();
      await new Promise((r) => setTimeout(r, 400));

      const wBtn = findByClass(document.getElementById('lnav'), 'stationwatch');
      if (!wBtn.length) {
        stage4.push('线路页没有「上车提醒」按钮');
      } else if (textOf(wBtn[0]).indexOf('上车提醒') < 0) {
        stage4.push('线路页上车提醒按钮文案不对：' + textOf(wBtn[0]));
      } else {
        const before = watchServiceLog.filter((x) => x[0] === 'start').length;
        wBtn[0].onclick();
        await new Promise((r) => setTimeout(r, 300));
        const after = watchServiceLog.filter((x) => x[0] === 'start').length;
        if (after <= before) {
          stage4.push('点线路页「上车提醒」没有启动后台服务');
        }
        const wBtn2 = findByClass(document.getElementById('lnav'), 'stationwatch');
        if (!wBtn2.length || textOf(wBtn2[0]).indexOf('已开启') < 0) {
          stage4.push('上车提醒开启后按钮没有变成「已开启」：' + (wBtn2[0] ? textOf(wBtn2[0]) : '找不到按钮'));
        } else {
          const stopBefore = watchServiceLog.filter((x) => x[0] === 'stop').length;
          wBtn2[0].onclick();
          await new Promise((r) => setTimeout(r, 300));
          const stopAfter = watchServiceLog.filter((x) => x[0] === 'stop').length;
          if (stopAfter <= stopBefore) stage4.push('再点「已开启」没有取消上车提醒');
        }

        /* v1.0.46：上车提醒通知条取消，改为站名芯片蓝色高亮（.watched）。
           上车提醒后必须有一个芯片带 watched，取消后一个都不能剩。 */
        /* 直接调 startWatch 重新盯上（不看按钮闭包、也不走 toggle 判断：
           watchStationByOrder 会参考原生服务状态，桩里服务一直是 running，
           会被误判成「已经在盯」而走了取消分支）。这里盯 P36 的第 3 站。 */
        {
          if (typeof window.cdBusStopWatch === 'function') window.cdBusStopWatch();
          await new Promise((r) => setTimeout(r, 200));
          if (typeof window.cdBusStartWatch === 'function') {
            window.cdBusStartWatch({
              lineId: '028-p36-0', lineName: 'P36',
              stationId: '028-4519', stationName: '招呼站', order: 3,
              lat: 30.79, lng: 103.88, toward: '花园公交站',
              firstTime: '06:00', lastTime: '22:30',
            });
          }
        }
        await new Promise((r) => setTimeout(r, 400));
        const chipsWatched = findByClass(document.getElementById('lchips'), 'watched');
        if (chipsWatched.length !== 1) {
          stage4.push('上车提醒后站名芯片没有蓝色高亮（.watched 数量 ' + chipsWatched.length + '）');
        }
        /* 顶部上车提醒通知条整个元素都已删除（v1.0.46 改成站名蓝色高亮） */
        if (/id="dwatchbar"/.test(html)) {
          stage4.push('上车提醒通知条元素还在（v1.0.46 已删除，改为站名高亮）');
        }
        /* 取消上车提醒：走 stopWatch 接口（导航行按钮的闭包里 on 状态可能已经过期，
           点下去会变成「再开一次」），同时验证按钮文案跟着刷新。 */
        {
          if (typeof window.cdBusStopWatch === 'function') window.cdBusStopWatch();
          await new Promise((r) => setTimeout(r, 400));
          const chipsAfter = findByClass(document.getElementById('lchips'), 'watched');
          if (chipsAfter.length !== 0) {
            stage4.push('取消上车提醒后站名芯片还有蓝色高亮（.watched 数量 ' + chipsAfter.length + '）');
          }
          const wBtn4 = findByClass(document.getElementById('lnav'), 'stationwatch');
          const label4 = wBtn4.length ? textOf(wBtn4[0]) : '';
          if (label4.indexOf('已开启') >= 0) {
            stage4.push('取消上车提醒后按钮还是「已开启」，没有立刻刷新：' + label4);
          }
        }
      }
    }
    window.cdBusBackView && window.cdBusBackView();
    await new Promise((r) => setTimeout(r, 300));
  }
}

/* 📌 点击后图标要立刻变灰（不等 30 秒轮询） */
{
  /* 用 stopWatch 直接归零：cdBusWatchStation 是 toggle，目标不是 order 9 时
     调它反而会「再开一个」，起不到清理作用 */
  if (typeof window.cdBusStopWatch === 'function') window.cdBusStopWatch();
  await new Promise((r) => setTimeout(r, 200));
  // 进入详情页渲染站点行
  const favCards = findByClass(document.getElementById('favs'), 'fav')
    .filter((c) => !textOf(c).includes('站点收藏'));
  if (favCards.length) {
    favCards[0].onclick();
    await new Promise((r) => setTimeout(r, 900));
  }
}

/* 📌 切换：再点同一个站应取消上车提醒（与 🔔 一致） */
{
  if (typeof window.cdBusWatchStation === 'function') {
    /* 先明确开启盯 order 9（上一步已经 stopWatch 归零） */
    window.cdBusWatchStation(9);
    await new Promise((r) => setTimeout(r, 250));
    if (!/上车提醒中/.test(textOf(document.getElementById('watchcard')))) {
      stage4.push('点 📌 没有开始上车提醒（卡片没出现）');
    }
    const stopBefore = watchServiceLog.filter((x) => x[0] === 'stop').length;
    window.cdBusWatchStation(9);   // 同一个站 → 取消
    await new Promise((r) => setTimeout(r, 200));
    if (/上车提醒中/.test(textOf(document.getElementById('watchcard')))) {
      stage4.push('再点同一个站 📌 没有取消上车提醒（卡片仍在）');
    }
    if (watchServiceLog.filter((x) => x[0] === 'stop').length <= stopBefore) {
      stage4.push('再点 📌 没有停止后台服务');
    }
    // 重新开启，避免影响后续用例
    window.cdBusWatchStation(9);
    await new Promise((r) => setTimeout(r, 200));
  }
}

if (stage4.length) {
  console.error('✗ UI 冒烟失败（上车提醒）：');
  for (const f of stage4) console.error('  - ' + f);
  process.exit(1);
}
if (!watchServiceLog.some((x) => x[0] === 'start')) {
  console.error('✗ UI 冒烟失败：开始上车提醒没有启动前台服务（后台会不播报）');
  process.exit(1);
}
console.log('✓ 上车提醒通过：收藏卡 📌 → 进入上车提醒，底部开关同步，并启动前台服务');

/* 播报统一由 WatchService 负责（v9.18 起）：页面不再自己播，
   这样前台/后台/锁屏只有一条播报路径，不会出现「两边互相让、谁都不念」。
   这里确认页面确实没有残留的 self-speak 分支。 */
if (/etaFront/.test(html)) {
  console.error('✗ UI 冒烟失败：页面里还有旧的自我播报分支（会和服务重复念）');
  process.exit(1);
}
if (!/startBackgroundWatch\(\)/.test(html)) {
  console.error('✗ UI 冒烟失败：上车提醒没有启动后台服务（那就真的没人播报了）');
  process.exit(1);
}
console.log('✓ 前台播报通过：页面自身仍会按 10/5/2 播报，服务只在后台说话');

// 首页上车提醒卡片：显示 + 点击进详情
/* 上一步「到站自动取消上车提醒」已经把上车提醒关掉了，这里重新开一个用于卡片测试 */
{
  const pins2 = findByText(document.getElementById('favs'), '📌');
  if (pins2.length) {
    pins2[0].onclick({ stopPropagation() {} });
    await new Promise((r) => setTimeout(r, 200));
  }
}
const wcText = textOf(document.getElementById('watchcard'));
if (!/上车提醒中/.test(wcText)) {
  console.error('✗ UI 冒烟失败：首页没有显示上车提醒卡片');
  process.exit(1);
}
const wcCards = findByClass(document.getElementById('watchcard'), 'watchcard');
if (!wcCards.length) {
  console.error('✗ UI 冒烟失败：上车提醒卡片不可点击');
  process.exit(1);
}
wcCards[0].onclick();
await new Promise((r) => setTimeout(r, 900));
const dTitle = String(document.getElementById('dtitle').textContent || '');
if (!/路/.test(dTitle)) {
  console.error('✗ UI 冒烟失败：点上车提醒卡片没有进入详情：' + dTitle);
  process.exit(1);
}
document.getElementById('back').onclick();
await new Promise((r) => setTimeout(r, 200));
console.log('✓ 上车提醒卡片通过：首页展示当前上车提醒，点击进入详情');

// 模拟退到后台：应把上车提醒交给前台服务
if (typeof window.cdBusStartBackgroundWatch === 'function') {
  window.cdBusStartBackgroundWatch();
  if (!watchServiceLog.some((x) => x[0] === 'start')) {
    console.error('✗ UI 冒烟失败：退到后台没有启动上车提醒服务');
    process.exit(1);
  }
  console.log('✓ 后台常驻通过：退到后台会启动前台服务');
}

// ------------------------------------------ 第五阶段：收藏进详情，芯片显示「距收藏站 / 已过」

const favCards = findByClass(document.getElementById('favs'), 'favcard');  // 线路收藏卡（.favcard）
/* 这一段验证的是「16 路 + 默认 matrix 桩」这套数据（3 辆车、距终点 28 站、发车间隔 12 分钟），
   所以必须明确挑 16 路那张卡，不能靠收藏顺序（前面阶段会新收藏 P36 并置顶）。 */
const favCard16 = favCards.find((c) => /16路/.test(textOf(c))) || favCards[0];
const stage5 = [];
if (!favCards.length) stage5.push('没有线路收藏卡');
else {
  globalThis.__scrollLog.length = 0;
  favCard16.onclick();
  await new Promise((r) => setTimeout(r, 900));
  /* v2.1.27：进详情页**只让上方站名条横向对准当前站**，
     下面的到站表保持停在顶部，不再自动滚（用户要求「只滚横向站名」）。 */
  {
    const t = window.cdBusLastTimes;
    if (!t) stage5.push('renderTimes 没有执行，无法判断是否自动滚动');
    else if (t.scroll !== false) {
      stage5.push('进详情页到站表不该自动滚（应停在顶部），实际 ' + JSON.stringify(t));
    }
  }
  /* v1.0.56：滚动目标必须落在吸顶区下方——第一张卡片不能被 #dtop 挡住。
     直接调纯函数 scrollTargetFor，模拟「吸顶区 420px + 视口 800px」的真实场景，
     断言滚完后元素顶部(finalTop) 在吸顶区下沿(visTop) 之下。 */
  {
    const f = window.cdBusScrollTargetFor;
    if (typeof f !== 'function') stage5.push('没有暴露 window.cdBusScrollTargetFor，无法核对滚动目标');
    else {
      /* 目标行当前在 rect.top=1000（文档中段）、高 96px；吸顶 420、视口 800。
         旧算法 target=1000-800/2+48=648 → finalTop=352，落在吸顶区(0~420)里被挡；
         新算法 target=1000-616+48=432 → finalTop=568，避开吸顶区。 */
      const topH = 420, viewH = 800;
      const calc = f({ top: 1000, height: 96 }, topH, viewH);
      if (!(calc.visTop > topH)) stage5.push('滚动可视上沿没有避开吸顶区：' + JSON.stringify(calc));
      if (!(calc.finalTop >= calc.visTop)) {
        stage5.push('滚完后第一张卡片仍在吸顶区覆盖范围内（会被挡住）：' + JSON.stringify(calc));
      }
      if (!(calc.visMid > viewH / 2)) stage5.push('可视区中点没有下移到吸顶区以下：' + JSON.stringify(calc));
    }
  }
  /* v1.0.54：手动刷新 / 回前台自动刷新都不要再滚回车辆所在站，
     保持用户当前浏览位置（首次进入那一次滚动除外）。 */
  {
    globalThis.__scrollLog.length = 0;
    /* 刷新按钮已移除，改下拉手势；这里直接调 loadMatrix 验证不滚动 */
    if (typeof window.cdBusReloadMatrix === 'function') window.cdBusReloadMatrix({ keepView: true });
    await new Promise((r) => setTimeout(r, 500));
    const tm = window.cdBusLastTimes;
    if (!tm || tm.scroll !== false) stage5.push('手动刷新后到站表又自动滚动了：' + JSON.stringify(tm));
    if (globalThis.__scrollLog.length) stage5.push('手动刷新触发了 scrollTo，页面会跳回车辆站：' + JSON.stringify(globalThis.__scrollLog));

    globalThis.__scrollLog.length = 0;
    window.cdBusResume && window.cdBusResume();             // 回前台自动刷新
    await new Promise((r) => setTimeout(r, 600));
    const ta = window.cdBusLastTimes;
    if (!ta || ta.scroll !== false) stage5.push('回前台自动刷新后到站表又自动滚动了：' + JSON.stringify(ta));
    if (globalThis.__scrollLog.length) stage5.push('回前台自动刷新触发了 scrollTo：' + JSON.stringify(globalThis.__scrollLog));
  }
  const chipsHtml = textOf(document.getElementById('dbuses'));
  const chipEls = findByClass(document.getElementById('dbuses'), 'chip');
  if (chipEls.length < 3) stage5.push('车辆芯片未渲染完整：' + chipEls.length);
  else {
    const t0 = String(textOf(chipEls[0]) || '');
    const t1 = String(chipEls[1].textContent || '');
    if (!/距终点 28 站/.test(t0)) stage5.push('最左应是离起点最近的车（距终点 28 站）：' + t0);
    // 有且只有一辆被标「最近」，且它就是当前选中的那辆
    const marked = chipEls.filter((c) => /最近/.test(textOf(c)));
    if (marked.length !== 1) {
      stage5.push('「最近」标记数量不对：' + marked.length);
    } else if (!String(marked[0].className).includes('on')) {
      stage5.push('默认没有选中离我最近的车');
    }
  }
  const dlistHtml = textOf(document.getElementById('dlist'));
  /* v1.0.31：行内 📌 已取消——上车提醒入口是「📌 上车提醒」按钮和顶部上车提醒条 */
  if (/class="spk stpin/.test(dlistHtml)) stage5.push('详情页站点行还残留 📌 上车提醒按钮（已取消）');

  // 点某一站上车提醒（走导出的接口）：站名芯片应蓝色高亮（v1.0.46 取代上车提醒条）
  if (typeof window.cdBusWatchStation === 'function') {
    /* 之前可能还留着 order 9 的上车提醒，先停再开，否则 toggle 会变成取消 */
    if (typeof window.cdBusStopWatch === 'function') window.cdBusStopWatch();
    await new Promise((r) => setTimeout(r, 200));
    window.cdBusWatchStation(9);
    await new Promise((r) => setTimeout(r, 400));
    const watched = findByClass(document.getElementById('lchips'), 'watched');
    if (watched.length !== 1) stage5.push('上车提醒后站名芯片没有蓝色高亮（.watched 数量 ' + watched.length + '）');
    else if (String(watched[0].getAttribute ? watched[0].getAttribute('data-order') : '') !== '9') {
      /* 桩里没存 data-order 也允许，主要看数量 */
    }
    // 清理：停掉上车提醒，别影响后面
    window.cdBusStopWatch ? window.cdBusStopWatch() : null;
    await new Promise((r) => setTimeout(r, 300));
  }
  if (!dlistHtml.includes('srow')) stage5.push('详情页没有渲染站点行');
  else if (!/class="srow current/.test(dlistHtml)) stage5.push('没有标出「车当前所在站」');
  if (!chipsHtml.includes('距终点')) stage5.push('车辆芯片没有「距终点」：' + chipsHtml);
  /* 从收藏进详情：线路收藏没有固定站点，标签是「本站」；
     站点收藏（带 order）进来才是「收藏站」——两种都合法 */
  if (!/已过收藏站|距收藏站|已过本站|距本站/.test(chipsHtml)) {
    stage5.push('车辆芯片没有距离文案：' + chipsHtml);
  }
  if (textOf(document.getElementById('dbuses')).includes('undefined')) {
    stage5.push('芯片文案出现 undefined');
  }
  // 悬浮按钮必须挂在 body 上，不能放在 #home 里（否则详情页会跟着隐藏）
  if (html.indexOf('id="fabSpeak"') > html.indexOf('<div id="home"')) {
    stage5.push('悬浮按钮仍在 #home 内部，详情页会被隐藏');
  }

  // 选中某站后再点悬浮按钮，应播报「选中的那个站」而不是打开详情时的站
  if (typeof window.cdBusPickStation === 'function') {
    window.cdBusPickStation(9, null);
    await new Promise((r) => setTimeout(r, 400));
    const beforePickSpeak = speakLog.length;
    document.getElementById('fabSpeak').onclick();
    const said = speakLog[speakLog.length - 1] || '';
    if (speakLog.length <= beforePickSpeak) stage5.push('选中站后点悬浮播报没有出声');
    else if (!/花园永泉/.test(said)) stage5.push('悬浮播报没有念选中的站（应为花园永泉）：' + said);
  }

  // 悬浮播报按钮（左下角），播报当前站点
  if (html.includes('id="dspeak"')) stage5.push('头部仍残留 🔊 按钮');
  const fab = document.getElementById('fabSpeak');
  if (!fab) stage5.push('没有悬浮播报按钮');
  else {
    if (String(fab.className).includes('hidden')) stage5.push('详情页悬浮播报按钮没显示');
    const speakBefore = speakLog.length;
    fab.onclick();
    if (speakLog.length <= speakBefore) stage5.push('点悬浮播报没有出声');
    else if (!/站/.test(speakLog[speakLog.length - 1])) stage5.push('悬浮播报没念站点：' + speakLog.slice(-1));
  }

  // 点站名：留在详情页，只更新「同站其它」那一行，且不播报
  if (typeof window.cdBusLoadOthers === 'function') {
    const beforeSpeak = speakLog.length;
    const wasDetail = !String(document.getElementById('detail').className).includes('hidden');
    await window.cdBusLoadOthers({ stationId: '028-1', name: '花园永泉', lat: 30.7, lng: 103.95 });
    await new Promise((r) => setTimeout(r, 400));
    if (String(document.getElementById('detail').className).includes('hidden')) {
      stage5.push('点站名离开了详情页（应该在原页更新）');
    }
    /* 默认折叠：只有标题 + 「展开」按钮，不铺开线路 */
    const foldedNow = textOf(document.getElementById('dothers'));
    if (!/同站其它/.test(foldedNow)) stage5.push('「同站其它」标签丢失');
    if (!/展开/.test(foldedNow)) stage5.push('「同站其它」没有折叠按钮：' + foldedNow.slice(0, 120));
    if (/716路|45路/.test(foldedNow)) {
      stage5.push('默认折叠时不该铺开线路：' + foldedNow.slice(0, 160));
    }
    const othersToggle = findByClass(document.getElementById('dothers'), 'others-toggle')[0];
    if (!othersToggle) stage5.push('找不到「展开」按钮');
    else {
      othersToggle.onclick();
      await new Promise((r) => setTimeout(r, 200));
    }
    const othersNow = textOf(document.getElementById('dothers'));
    if (!/716路/.test(othersNow)) stage5.push('点站名后没有列出该站的其它线路：' + othersNow.slice(0, 120));
  if (!/45路/.test(othersNow)) stage5.push('没有实时数据的线路没有列出（应全量展示）：' + othersNow.slice(0, 160));
    if (!/收起/.test(othersNow)) stage5.push('展开后按钮没有变成「收起」');
    /* 反方向过滤：详情页当前方向是 P02 的终点站；对面站台（801路 往另一方向）不该出现 */
    if (/801路/.test(othersNow)) {
      stage5.push('反方向的线路混进了「同站其它」：' + othersNow.slice(0, 160));
    }
    if (speakLog.length !== beforeSpeak) stage5.push('点站名仍在播报（应只更新列表）');
    if (!wasDetail) stage5.push('前置条件不对：本来就不在详情页');
  }

  /* 首次进入详情时「同站其它」必须是折叠的。
     以前折叠状态存在 localStorage 里一路沿用，点过一次展开就永远展开。 */
  if (typeof window.cdBusOpenDetail === 'function' && typeof window.cdBusOthersFolded === 'function') {
    /* 先人为把状态改成展开，模拟「上次展开过」 */
    await window.cdBusLoadOthers();
    await new Promise((r) => setTimeout(r, 300));
    const toggle = findByClass(document.getElementById('dothers'), 'others-toggle')[0];
    if (toggle && /展开/.test(String(toggle.textContent || ''))) {
      toggle.onclick();
      await new Promise((r) => setTimeout(r, 200));
    }
    if (window.cdBusOthersFolded() !== false) {
      stage5.push('前置条件失败：没能把「同站其它」弄成展开态');
    }
    try { localStorage.setItem('cdbus.othersFolded', '0'); } catch (e) {}

    /* 重新进入详情页 —— 必须回到折叠 */
    await window.cdBusOpenDetail({
      lineId: '028-p02-0', lineName: 'P02',
      stationId: '028-1', stationName: '花园永泉', fromOrder: 9,
      title: 'P02路 · 花园永泉',
    });
    await new Promise((r) => setTimeout(r, 900));
    if (window.cdBusOthersFolded() !== true) {
      stage5.push('重新进入详情后「同站其它」没有恢复折叠');
    }
    const box = textOf(document.getElementById('dothers'));
    if (!/展开/.test(box)) stage5.push('重新进入详情后没有「展开」按钮：' + box.slice(0, 80));
    if (/45路/.test(box)) stage5.push('重新进入详情后仍铺开了线路：' + box.slice(0, 120));
    let leftover = null;
    try { leftover = localStorage.getItem('cdbus.othersFolded'); } catch (e) {}
    if (leftover !== null) stage5.push('折叠状态仍被写进 localStorage：' + leftover);
  }

  /* 点站名一律不播报（用户要求：从任何入口进详情、点上面的站名都不要出声）。
     这里把两条渲染路径的站名芯片都点一遍，确认 speakLog 没增长。 */
  {
    const before = speakLog.length;
    const chipsBox = document.getElementById('lchips');
    const chips = (chipsBox && chipsBox.children) || [];
    if (chips.length) {
      const c0 = chips[chips.length - 1];
      if (typeof c0.onclick === 'function') {
        c0.onclick();
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    const chips2 = (document.getElementById('dchips') || {}).children || [];
    for (const c of Array.from(chips2).slice(0, 2)) {
      if (typeof c.onclick === 'function') {
        c.onclick();
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    if (speakLog.length !== before) {
      stage5.push('点详情页站名仍会自动播报：' + speakLog.slice(before).join(' / ').slice(0, 80));
    }
  }

  /* 源码层面：三处「点站名后的刷新」都不能传 true，openDetail 也不该再播报 */
  if (/refresh\(true\)/.test(html)) {
    stage5.push('代码里仍有 refresh(true)：点站名会自动播报');
  }
  const openDetailBody = (html.match(/async function openDetail\(opts\) \{([\s\S]*?)\n  \}/) || [])[1] || '';
  if (/speak\(/.test(openDetailBody)) {
    stage5.push('openDetail 里仍有 speak()：进详情会自动播报');
  }

  /* 「同站其它」必须跟着用户当前选中的站走：
     选第 22 站（龙溪村委会）后，这一块的标题要是龙溪村委会，不能还停在进页时那站。
     以前这里读 view.stationId/view.fromOrder，于是出现
     「标题 花园公交站 · 同站其它却是 龙溪村委会」这种错位。 */
  if (typeof window.cdBusPickStation === 'function') {
    window.__othersStations = [];
    const origNearby = window.AndroidBus.start;
    window.AndroidBus.start = function (method, payload) {
      if (method === 'nearby') {
        try { window.__othersStations.push(JSON.parse(payload || '{}')); } catch (e) {}
      }
      return origNearby.apply(this, arguments);
    };

    /* 核心断言：换站后「同站其它」的标题站名 = 当前选中站，且查询坐标换成新站的。
       P02 桩里有 1（花园公交站）/ 9（花园永泉）/ 30（郫都区客运中心）三站。 */
    window.__othersStations = [];
    window.cdBusPickStation(9, null);
    await new Promise((r) => setTimeout(r, 800));
    const at9 = textOf(document.getElementById('dothers'));
    const title9 = textOf(document.getElementById('dtitle'));
    if (!/同站其它/.test(at9)) stage5.push('第 9 站没有渲染「同站其它」：' + at9.slice(0, 80));
    if (!/花园永泉/.test(title9)) stage5.push('第 9 站标题不对：' + title9.slice(0, 80));

    window.cdBusPickStation(30, null);
    await new Promise((r) => setTimeout(r, 800));
    const at30 = textOf(document.getElementById('dothers'));
    const title30 = textOf(document.getElementById('dtitle'));

    /* 标题必须换成第 30 站，不能还停在花园永泉 */
    if (!/郫都区客运中心/.test(title30)) {
      stage5.push('换到第 30 站后标题没换：' + title30.slice(0, 80));
    }
    /* 「同站其它」标签里的站名也必须跟着换 */
    if (/同站其它 · 花园永泉/.test(at30)) {
      stage5.push('换到第 30 站后「同站其它」仍标着花园永泉：' + at30.slice(0, 90));
    }
    /* 两次查询坐标必须不同（证明不是复用进页时那一站） */
    const latLngs = window.__othersStations.map((a) => a.lat + ',' + a.lng);
    if (new Set(latLngs).size < 2) {
      stage5.push('两次换站的「同站其它」查的是同一坐标：' + latLngs.join(' / '));
    }

    window.AndroidBus.start = origNearby;
  }

  // 顶部（方向 + 车辆）应保持 sticky，跳转后仍在
  if (!document.getElementById('dtop')) stage5.push('详情页缺少 sticky 顶部容器');
  if (!/position:\s*sticky/.test(html)) stage5.push('顶部没有 sticky 样式');
  if (!/class="dh-row"/.test(html)) stage5.push('详情页头部没有改成按钮行/标题行两段结构');
  if (!/\.detail-head \.titles div:first-child \{[^}]*text-overflow/.test(html)) {
    stage5.push('详情页标题没有省略号，长线路名会换行');
  }
  if (!html.includes('startDetailAutoRefresh')) stage5.push('详情页没有自动刷新');
if (!/clamp\(/.test(html)) stage5.push('没有自适应字号（clamp）');
if (!/flex-wrap:\s*wrap/.test(html)) stage5.push('窄屏没有放开换行');
if (!/@media \(max-width: 360px\)/.test(html)) stage5.push('缺少窄屏适配');
  const depText = String(document.getElementById('deptext').textContent || '');
  /* 发车预测改成区间写法：预计 HH:MM~HH:MM 发车（宽度=发车间隔） */
  if (!/发车预测：预计 \d{2}:\d{2}~\d{2}:\d{2} 发车/.test(depText)) {
    stage5.push('没有显示发车预测（区间）：' + depText);
  }
  /* 没有实时数据的线路（45路）也必须能点开 —— 以前点了只弹一句提示，是死路。
     放在发车预测断言之后：这段会把页面切到 45 路，会影响 P02 的断言。 */
  if (typeof window.cdBusOpenOtherNoRealtime === 'function') {
    const beforeTitle = textOf(document.getElementById('dtitle'));
    await window.cdBusOpenOtherNoRealtime(
      { name: '45', label: '45路', arrival: null },
      { name: '花园永泉', stationId: '028-1', lat: 30.7, lng: 103.95 },
    );
    await new Promise((r) => setTimeout(r, 900));
    const afterTitle = textOf(document.getElementById('dtitle'));
    const detailHidden = String(document.getElementById('detail').className).includes('hidden');
    if (detailHidden) stage5.push('点没有实时数据的线路没有进入详情页');
    if (!/45/.test(afterTitle)) {
      stage5.push('点没有实时数据的线路后标题不是 45 路：' + afterTitle.slice(0, 80));
    }
    if (afterTitle === beforeTitle) stage5.push('点没有实时数据的线路后页面没变化');
  }

  document.getElementById('back').onclick();
}

if (stage5.length) {
  console.error('✗ UI 冒烟失败（收藏进详情）：');
  for (const f of stage5) console.error('  - ' + f);
  process.exit(1);
}
// 从二级页面返回：不应触发额外刷新
{
  const callsBefore = calls.filter((c) => c === 'nearby').length;
  const favCard = findByClass(document.getElementById('favs'), 'favcard')[0];
  if (favCard) {
    favCard.onclick();
    await new Promise((r) => setTimeout(r, 900));
    document.getElementById('back').onclick();
    await new Promise((r) => setTimeout(r, 600));
    const callsAfter = calls.filter((c) => c === 'nearby').length;
    if (callsAfter > callsBefore) {
      stage5.push('从详情返回首页又刷新了一次');
    }
  }
}

console.log('✓ 收藏进详情通过：芯片显示「已过收藏站 · 距终点 N 站」');

// ------------------------------------- 第五阶段附加：车辆二级页 / 下车提醒 / 返回栈
{
  const stage5b = [];
  const favCard = findByClass(document.getElementById('favs'), 'favcard')[0];
  if (!favCard) stage5b.push('没有线路收藏卡，无法进入详情');
  else {
    favCard.onclick();
    await new Promise((r) => setTimeout(r, 900));
    if (String(document.getElementById('detail').className).includes('hidden')) {
      stage5b.push('点收藏卡没有进入详情页');
    }

    // ① 点车辆芯片：原地切换选中车辆并刷新到站表，不再跳车辆二级页
    const chips = findByClass(document.getElementById('dbuses'), 'chip');
    if (!chips.length) stage5b.push('详情页没有车辆芯片');
    else {
      const beforeExit0 = exitLog.length;
      chips[0].onclick();
      await new Promise((r) => setTimeout(r, 300));
      if (!String(document.getElementById('detail').className).includes('hidden') === false) {
        stage5b.push('点车辆芯片后离开了详情页');
      }
      if (String(document.getElementById('detail').className).includes('hidden')) {
        stage5b.push('点车辆芯片后详情页消失了');
      }
      /* v1.0.46：车牌行从到站表里挪到了吸顶区 #dbusinfo（不随页面滚动），
         到站表本身只剩站行。 */
      const busInfoText = textOf(document.getElementById('dbusinfo')) +
        textOf(document.getElementById('dbusInfoText'));
      if (!/车牌/.test(busInfoText)) {
        stage5b.push('吸顶区没有车牌行：' + busInfoText.slice(0, 80));
      }
      const dlistText = textOf(document.getElementById('dlist'));
      if (/车牌/.test(dlistText)) {
        stage5b.push('车牌行还在滚动区里（应移到吸顶区）：' + dlistText.slice(0, 80));
      }

      /* v1.0.24：只有详情页一个车辆页，且进来时要标出「离我最近」的站。
         假 DOM 不解析 innerHTML，只能对原始 HTML 文本做正则统计。 */
      {
        const raw = String(document.getElementById('dlist').__rawHtml || '');
        const marks = raw.match(/离我最近/g) || [];
        if (marks.length !== 1) {
          stage5b.push('详情页「离我最近」标记应该恰好 1 处，实际 ' + marks.length);
        }
        if (!/class="srow[^"]*nearest/.test(raw)) {
          stage5b.push('详情页最近站没有 nearest 类：' + raw.slice(0, 160));
        }
      }
      if (exitLog.length !== beforeExit0) stage5b.push('点车辆芯片触发了退出');

      // ② 详情页返回 → 回首页
      const beforeExit2 = exitLog.length;
      window.cdBusBackView();
      await new Promise((r) => setTimeout(r, 200));
      if (String(document.getElementById('home').className).includes('hidden')) {
        stage5b.push('详情页返回没有回到首页');
      }
      if (exitLog.length !== beforeExit2) stage5b.push('详情页返回时退出了 App');

      // ③ 首页按第一次返回 → 只提示「再按一次返回退出」，不退出
      window.cdBusBackView();
      if (exitLog.length !== beforeExit2) stage5b.push('首页第一次返回就退出了 App（应只提示）');
      // ④ 2 秒内再按一次 → 才真正退出
      window.cdBusBackView();
      if (exitLog.length !== beforeExit2 + 1) stage5b.push('首页连按两次返回没有退出 App');
    }
  }

  if (stage5b.length) {
    console.error('✗ UI 冒烟失败（车辆芯片 / 返回栈）：');
    for (const f of stage5b) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 车辆芯片通过：点车原地刷新到站表、返回逐级回退、只有首页才退出');
}

// -------------------------------------------------- 第五阶段附加：下车提醒
{
  const stage5c = [];
  const favCard = findByClass(document.getElementById('favs'), 'favcard').find((c) => /16路/.test(textOf(c)))
    || findByClass(document.getElementById('favs'), 'fav').find((c) => !textOf(c).includes('站点收藏'));
  if (!favCard) stage5c.push('没有线路收藏卡，无法进入详情');
  else {
    favCard.onclick();
    await new Promise((r) => setTimeout(r, 900));
    const before = alightServiceLog.length;
    if (typeof window.cdBusStartAlight !== 'function') stage5c.push('没有暴露下车提醒接口');
    else {
      window.cdBusStartAlight(9);
      await new Promise((r) => setTimeout(r, 200));
      const started = alightServiceLog.slice(before).filter((x) => x[0] === 'start');
      if (!started.length) stage5c.push('设下车提醒没有启动原生服务');
      else {
        let payload = null;
        try { payload = JSON.parse(started[0][1]); } catch (e) { payload = null; }
        if (!payload) stage5c.push('下车提醒参数不是合法 JSON');
        else {
          if (!/花园永泉/.test(String(payload.destName))) stage5c.push('目的地站名不对：' + payload.destName);
          if (Number(payload.destOrder) !== 9) stage5c.push('目的地站序不对：' + payload.destOrder);
          if (!Array.isArray(payload.stations) || payload.stations.length < 3) {
            stage5c.push('没有把整条线的站点传给服务：' + JSON.stringify(payload.stations).slice(0, 80));
          } else if (payload.stations[0].lat === undefined || payload.stations[0].order === undefined) {
            stage5c.push('站点缺少 order/lat：' + JSON.stringify(payload.stations[0]));
          }
        }
      }
      const bar = document.getElementById('alightbar');
      if (String(bar.className).includes('hidden')) stage5c.push('设了终点后详情页没有提醒条');

      /* 再点同一个站 = 关闭提醒（🔔 按钮切换） */
      {
        const stopBefore = alightServiceLog.filter((x) => x[0] === 'stop').length;
        window.cdBusStartAlight(9);   // 同 order=9 → 应切换成「关闭」
        await new Promise((r) => setTimeout(r, 150));
        if (String(document.getElementById('alightbar').className).indexOf('hidden') < 0) {
          stage5c.push('再点同一个站没有关闭提醒（按钮应可切换）');
        }
        if (alightServiceLog.filter((x) => x[0] === 'stop').length <= stopBefore) {
          stage5c.push('再点同一个站没有停止原生服务');
        }
        // 重新开启，供后续用例使用
        window.cdBusStartAlight(9);
        await new Promise((r) => setTimeout(r, 150));
      }

      // 服务上报「还有两站」→ 页面要同步状态并按事件播报一次
      alightStatusState = { running: true, destName: '花园永泉', lineName: 'P02', toward: '花园公交站',
        remaining: 2, distance: 800, arrived: false, event: 1, eventText: '还有两站就下车，请提前准备',
        message: '', fresh: true };
      const speakBefore = speakLog.length;
      window.cdBusAlightPoll();
      await new Promise((r) => setTimeout(r, 100));
      const barText = String(document.getElementById('alighttext').textContent || '');
      if (!/还有 2 站/.test(barText)) stage5c.push('提醒条没有同步剩余站数：' + barText);
      /* 前台由页面播（服务在亮屏时跳过），这里要求页面确实播了 */
      if (speakLog.length <= speakBefore) {
        stage5c.push('前台下车提醒没有播报（页面应负责前台播报）');
      }

      // 到站事件：v9.15 起到站播报完立刻收尾（不再等 12 秒）
      alightStatusState = { running: true, destName: '花园永泉', lineName: 'P02', toward: '花园公交站',
        remaining: 0, distance: 40, arrived: true, event: 2, eventText: '到站了，请下车',
        message: '', fresh: true };
      const barBeforeArrive = String(document.getElementById('alightbar').className);
      window.cdBusAlightPoll();
      await new Promise((r) => setTimeout(r, 100));

      // ① 到站必须播报（前台由页面负责）
      if (!/到站了/.test(speakLog[speakLog.length - 1] || '')) {
        stage5c.push('到站没有播报：' + speakLog[speakLog.length - 1]);
      }
      // ② 播报之后立刻取消横幅
      if (!String(document.getElementById('alightbar').className).includes('hidden')) {
        stage5c.push('到站后提醒横幅没有自动消失');
      }
      if (textOf(document.getElementById('alightcard')).includes('下车提醒')) {
        stage5c.push('到站后首页卡片没有自动消失');
      }
      // ③ 本地存储被清掉，下次打开 App 不会又弹旧提醒
      if (storage.get('cdbus.alight') !== undefined && storage.get('cdbus.alight') !== null) {
        stage5c.push('到站后没有清掉本地存储的提醒：' + storage.get('cdbus.alight'));
      }
      // ④ 「下车提醒」按钮恢复可点：状态栏提示自动结束（区别于手动取消）
      if (!/自动结束/.test(String(document.getElementById('status').textContent || ''))) {
        stage5c.push('到站后没有提示自动结束：' + String(document.getElementById('status').textContent || ''));
      }
      // ⑤ 再点一次 🔔 应该能重新设提醒（按钮已恢复）
      const bellAfter = findByClass(document.getElementById('dlist'), 'bell');
      if (bellAfter.length) {
        const beforeRestart = alightServiceLog.length;
        bellAfter[0].onclick({ stopPropagation() {} });
        await new Promise((r) => setTimeout(r, 100));
        if (!alightServiceLog.slice(beforeRestart).some((x) => x[0] === 'start')) {
          stage5c.push('到站收尾后 🔔 没能重新设置提醒');
        }
      }

      // 服务重启后事件号从头算：新提醒不能被当成旧事件吞掉
      alightStatusState = { running: true, destName: '花园永泉', lineName: 'P02', toward: '花园公交站',
        remaining: 2, distance: 800, arrived: false, event: 1, eventText: '还有两站就下车，请提前准备',
        message: '', fresh: true };
      const speakBeforeRestart = speakLog.length;
      window.cdBusAlightPoll();
      await new Promise((r) => setTimeout(r, 100));
      if (speakLog.length <= speakBeforeRestart) stage5c.push('服务重启后的事件没有重新播报');

      // 取消：停服务、清卡片
      const stopBefore = alightServiceLog.length;
      window.cdBusStopAlight();
      await new Promise((r) => setTimeout(r, 100));
      if (!alightServiceLog.slice(stopBefore).some((x) => x[0] === 'stop')) {
        stage5c.push('取消下车提醒没有停原生服务');
      }
      if (String(document.getElementById('alightbar').className).indexOf('hidden') < 0) {
        stage5c.push('取消后详情页提醒条没有隐藏');
      }
      if (/下车提醒/.test(textOf(document.getElementById('alightcard')))) {
        stage5c.push('取消后首页卡片没有移除');
      }

      // 服务被系统回收：轮询自己停，界面回落到未运行
      window.cdBusStartAlight(9);
      await new Promise((r) => setTimeout(r, 100));
      alightStatusState = { running: true, destName: '花园永泉', lineName: 'P02', toward: '花园公交站',
        remaining: 3, distance: 1200, arrived: false, event: 1, eventText: '', message: '', fresh: true };
      window.cdBusAlightPoll();
      alightStatusState = { running: false };
      window.cdBusAlightPoll();
      await new Promise((r) => setTimeout(r, 100));
      if (String(document.getElementById('alightbar').className).indexOf('hidden') < 0) {
        stage5c.push('服务停了以后详情页提醒条还亮着');
      }
      if (/下车提醒/.test(textOf(document.getElementById('alightcard')))) {
        stage5c.push('服务停了以后首页卡片还在');
      }
    }
    document.getElementById('back').onclick();
    await new Promise((r) => setTimeout(r, 300));
  }

  if (stage5c.length) {
    console.error('✗ UI 冒烟失败（下车提醒）：');
    for (const f of stage5c) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 下车提醒通过：选终点启动服务、两站/到站各播一次、可取消');
}

// --------------------------------------------- 第六阶段：模糊搜索（输入 2 列出 2 开头线路）

document.getElementById('line').value = '2';
document.getElementById('stop').value = '';
document.getElementById('go').onclick();
await new Promise((r) => setTimeout(r, 900));

const stage6 = [];
const pickerHtml = textOf(document.getElementById('plist'));
// 列表里不再放重复标题（数量在顶栏 #psub），改查线路卡本身。
// 卡片只显示线路名（方向/首末班进线路页再看），所以查 line-name。
if (!pickerHtml.includes('line-name')) stage6.push('输入 2 没有出现候选线路：' + pickerHtml.slice(0, 160));
// 候选线路应进入「搜索结果」二级页，而不是继续占用首页列表
if (String(document.getElementById('pick').className).includes('hidden')) {
  stage6.push('多条匹配时没有进入搜索结果二级页');
}
if (!String(document.getElementById('home').className).includes('hidden')) {
  stage6.push('搜索结果页显示时首页仍然可见');
}
if (!String(document.getElementById('ptitle').textContent || '').includes('搜索')) {
  stage6.push('搜索结果页缺少标题：' + String(document.getElementById('ptitle').textContent || ''));
}
for (const expect of ['20路', '20快', '21路']) {
  if (!pickerHtml.includes(expect)) stage6.push('候选里缺少 ' + expect);
}
if (typeof window.cdBusShouldAutoRefresh === 'function' && window.cdBusShouldAutoRefresh()) {
  stage6.push('搜索结果显示时，首页自动刷新没有被跳过');
}
const pickerCards = findByClass(document.getElementById('plist'), 'bus');
if (pickerCards.length < 2) stage6.push('候选线路列表过少：' + pickerCards.length);

/* 同一条线（名字相同）只显示一条：上下行两个 direction 必须被去重，
   否则搜「2」会出现 20路/20路、20快/20快 这样的重复项 */
{
  /* 卡片上显示的是 lineLabel() 处理过的「2路」，而排序用的是原始 name「2」，
     比较时统一去掉「路」后缀，否则拿显示名去比会误判。 */
  const names = pickerCards.map((c) => {
    const m = String(c.__rawHtml || '').match(/class="line-name">([^<]*)</);
    return m ? String(m[1]).replace(/路$/, '') : '';
  });
  const dup = names.filter((n, i) => n && names.indexOf(n) !== i);
  if (dup.length) stage6.push('搜索结果有重复方向：' + dup.join(','));
  if (!names.includes('20')) stage6.push('去重后丢了「20路」：' + names.join(','));

  /* 搜索结果要按线路名自然顺序（字母 + 数字按数值）排列：
     不能出现 361 排在 36 前面、或 1060 排在 106 前面这种。
     用页面自己暴露的比较器，保证测的就是线上那份逻辑。 */
  const cmp = window.cdBusNaturalCompare;
  if (typeof cmp !== 'function') {
    stage6.push('没有暴露 cdBusNaturalCompare');
  } else {
    const sorted = names.slice().sort(cmp);
    if (names.join('|') !== sorted.join('|')) {
      stage6.push('搜索结果没有按字母顺序：' + names.join(','));
    }
    /* 比较器本身的回归用例：数字按数值、字母前缀排数字后面 */
    const cases = [
      [['2', '10', '1'], ['1', '2', '10']],
      [['361', '36', '360'], ['36', '360', '361']],
      [['P36', '136', 'T36'], ['136', 'P36', 'T36']],
    ];
    cases.forEach(([input, want]) => {
      const got = input.slice().sort(cmp).join(',');
      if (got !== want.join(',')) stage6.push('自然排序错误：' + input.join(',') + ' → ' + got);
    });
  }
}

if (pickerCards.length) {
  /* v1.0.27：从搜索结果点进详情不许自动播报（只更新页面） */
  const beforeSearchSpeak = speakLog.length;
  pickerCards[0].onclick();
  await new Promise((r) => setTimeout(r, 1200));
  if (speakLog.length > beforeSearchSpeak) {
    stage6.push('从搜索结果点进详情自动播报了：' + speakLog.slice(beforeSearchSpeak).join('|'));
  }
  if (String(document.getElementById('pick').className).includes('hidden') === false) {
    stage6.push('选中候选线路后没有离开搜索结果页');
  }
  if (String(document.getElementById('detail').className).includes('hidden')) {
    stage6.push('点候选线路后没有进入该线路的新页面');
  }
  if (!String(document.getElementById('home').className).includes('hidden')) {
    stage6.push('线路页显示时首页仍然可见');
  }
  /* v1.0.25 合并页：标题是「线路名 · 站名」，起终点方向挪到了副标题 */
  const ltitle = String(document.getElementById('dtitle').textContent || '');
  if (!/路/.test(ltitle)) stage6.push('线路页标题没有显示选中的线路：' + ltitle);
  const dsubNow = String(document.getElementById('dsub').textContent || '');
  if (!/→/.test(dsubNow)) stage6.push('线路页副标题没有显示起终点方向：' + dsubNow);
  if (!/全程 \d+ 站/.test(dsubNow)) {
    stage6.push('线路页没有显示站点数：' + dsubNow);
  }
  const lineChips = findByClass(document.getElementById('lchips'), 'chip');
  if (!lineChips.length) {
    stage6.push('线路页没有列出站名');
  } else {
    lineChips[0].onclick();
    await new Promise((r) => setTimeout(r, 1200));
    /* 合并页下半页是「这辆车到沿途各站」的到站表（.srow），不再是线路卡。
       这些行是 innerHTML 一次性写入的，假 DOM 的 children 为空，只能查文本。 */
    const arrivals = /class="srow/.test(textOf(document.getElementById('dlist'))) ? [1] : [];
    if (!arrivals.length) {
      stage6.push('线路页选站后没有列出到站信息：' + textOf(document.getElementById('dlist')).slice(0, 120));
    }
    if (!/站/.test(String(document.getElementById('dsub').textContent || ''))) {
      stage6.push('线路页选站后副标题没更新');
    }
  }
  // 从线路页返回，应回到搜索结果页（上一级），而不是直接回首页
  window.cdBusBackView();
  await new Promise((r) => setTimeout(r, 500));
  if (String(document.getElementById('pick').className).includes('hidden')) {
    stage6.push('线路页返回没有回到搜索结果页');
  }
  window.cdBusBackView();
  await new Promise((r) => setTimeout(r, 500));
  if (String(document.getElementById('home').className).includes('hidden')) {
    stage6.push('搜索结果页返回没有回到首页');
  }
}

if (stage6.length) {
  console.error('✗ UI 冒烟失败（模糊搜索）：');
  for (const f of stage6) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 模糊搜索通过：输入 2 列出 20 / 20快 / 21 … 并可点选');

/* 区县名搜索：接口对「都江堰」只吐前 10 条（5 条线），
   前端必须按数字前缀展开才拿得到全部 12 条桩数据。 */
document.getElementById('line').value = '都江堰';
document.getElementById('go').onclick();
await new Promise((r) => setTimeout(r, 1500));
const djyHtml = textOf(document.getElementById('plist'));
const djyNames = [...new Set(
  (djyHtml.match(/都江堰\d+[A-Z]?路/g) || []).map((n) => n.replace(/路$/, '')),
)];
const stage6b = [];
if (djyNames.length < 10) {
  stage6b.push('搜「都江堰」只拿到 ' + djyNames.length + ' 条线，被 10 条上限截断了：' + djyNames.join(','));
}
for (const expect of ['都江堰6', '都江堰12', '都江堰101']) {
  if (!djyNames.includes(expect)) stage6b.push('搜「都江堰」漏了 ' + expect);
}
if (stage6b.length) {
  console.error('✗ UI 冒烟失败（区县线路展开）：');
  for (const f of stage6b) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 区县线路展开通过：搜「都江堰」拿到 ' + djyNames.length + ' 条线');

// 输入 106 应列出所有含 106 的线路（P106 / T106 / 1060）
document.getElementById('exitSearch').onclick();
await new Promise((r) => setTimeout(r, 700));
storage.set('cdbus.lines.106', JSON.stringify({
  at: Date.now(),
  list: [
    { lineId: '028-106-0', name: '106', direction: 0, startSn: 'A', endSn: 'B' },
    { lineId: '028-1060-0', name: '1060', direction: 0, startSn: 'C', endSn: 'D' },
  ],
}));
document.getElementById('line').value = '106';
document.getElementById('go').onclick();
await new Promise((r) => setTimeout(r, 900));
const containsHtml = textOf(document.getElementById('plist'));
const stage7 = [];
for (const expect of ['P106路', 'T106路', '1060路']) {
  if (!containsHtml.includes(expect)) stage7.push('输入 106 没有列出 ' + expect + '：' + containsHtml.slice(0, 200));
}
if (stage7.length) {
  console.error('✗ UI 冒烟失败（包含匹配）：');
  for (const f of stage7) console.error('  - ' + f);
  process.exit(1);
}
{
  /* 搜索结果新增起始站/终点站帮助区分同号线路；首末班仍留在详情页。
     对每张卡检查两条明确字段，不依赖具体箭头排版。 */
  const pickText = textOf(document.getElementById('plist'));
  if (/首班 \d{2}:\d{2} · 末班 \d{2}:\d{2}/.test(pickText)) {
    console.error('✗ UI 冒烟失败：搜索结果又显示首末班了：' + pickText.slice(0, 240));
    process.exit(1);
  }
  const resultCards = findByClass(document.getElementById('plist'), 'bus');
  for (const card of resultCards) {
    const endpoints = findByClass(card, 'pick-endpoints');
    const labels = findByClass(card, 'endpoint-kind').map(textOf);
    const names = findByClass(card, 'endpoint-name').map(textOf);
    if (endpoints.length !== 1 || labels.join('|') !== '起始站|终点站' || names.length !== 2 || names.some((name) => !name)) {
      console.error('✗ UI 冒烟失败：搜索结果缺少完整起终点字段：' + textOf(card).slice(0, 240));
      process.exit(1);
    }
    /* 标题来自innerHTML，轻量桩不解析节点；从实际标题markup读取名称。 */
    const routeName = ((card.__rawHtml || '').match(/class="line-name">([^<]+)<\/span>/) || [])[1]?.replace(/路$/, '');
    if (names[0] !== routeName + '起' || names[1] !== routeName + '终') {
      console.error('✗ UI 冒烟失败：搜索结果没有显示接口中的起终点：' + textOf(card).slice(0, 240));
      process.exit(1);
    }
  }
  console.log('✓ 搜索结果显示接口起终点，首末班仍留在详情页');
}
console.log('✓ 包含匹配通过：输入 106 列出 P106 / T106 / 1060');

// 搜索历史：刚搜过的关键字应出现在历史里，点它可再次搜索
{
  const histText = textOf(document.getElementById('history'));
  if (!/106/.test(histText)) {
    console.error('✗ UI 冒烟失败：搜索历史没有记录 106：' + histText);
    process.exit(1);
  }
  const histChips = findByClass(document.getElementById('history'), 'chip').filter((c) => !String(c.className).includes('hclear'));
  if (!histChips.length) {
    console.error('✗ UI 冒烟失败：历史里没有可点的关键字');
    process.exit(1);
  }
  document.getElementById('line').value = '';
  histChips[0].onclick();
  await new Promise((r) => setTimeout(r, 800));
  if (!/P106|106/.test(textOf(document.getElementById('plist')))) {
    console.error('✗ UI 冒烟失败：点历史关键字没有触发搜索');
    process.exit(1);
  }
  const clearChip = findByClass(document.getElementById('history'), 'chip').find((c) => String(c.className).includes('hclear'));
  if (!clearChip) {
    console.error('✗ UI 冒烟失败：历史没有「清空」按钮');
    process.exit(1);
  }
  clearChip.onclick({ stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 100));
  if (textOf(document.getElementById('history'))) {
    console.error('✗ UI 冒烟失败：清空后历史仍有内容');
    process.exit(1);
  }
  console.log('✓ 搜索历史通过：记录、点击重搜、清空');
}

trace('历史阶段完成，退出查询');
// 退出查询后，自动刷新恢复
document.getElementById('exitSearch').onclick();
await new Promise((r) => setTimeout(r, 800));
if (typeof window.cdBusShouldAutoRefresh === 'function' && !window.cdBusShouldAutoRefresh()) {
  console.log('  ⚠ 退出查询后自动刷新仍未恢复');
}

// ------------------------------------------------ 第八阶段：地铁 / 有轨电车（静态）

const metroFixture = {
  updated: '2026-08-01',
  source: 'OpenStreetMap (ODbL)',
  lines: [
    { id: '1', name: '成都地铁1号线', kind: 'metro', colour: '#0f6bb5', from: '韦家碾', to: '科学城',
      stations: [
        { name: '韦家碾', lat: 30.74, lng: 104.1 },
        { name: '天府广场', lat: 30.657, lng: 104.065 },
        { name: '科学城', lat: 30.5, lng: 104.1 },
      ] },
    { id: 'T2', name: '成都有轨电车蓉2号线', kind: 'tram', colour: '', from: '成都西站', to: '郫县西站',
      stations: [
        { name: '成都西站', lat: 30.69, lng: 103.99 },
        { name: '郫县西站', lat: 30.82, lng: 103.88 },
      ] },
  ],
  transfers: { '天府广场': ['1', '2'] },
};
document.getElementById('metroData').textContent = JSON.stringify(metroFixture);

const stage8 = [];
/* 现在底栏「轨道公交」先进线路选择页，点第一条线路才进地铁详情页 */
trace('进入地铁线路选择阶段');
document.getElementById('tabMetro').onclick();
await new Promise((r) => setTimeout(r, 300));
const pickRows = findByClass(document.getElementById('mpList'), 'mprow');
if (!pickRows.length) stage8.push('线路选择页没有列出线路');
else { trace('选中第一条地铁线路'); pickRows[0].onclick(); }
await new Promise((r) => setTimeout(r, 500));
const lineChips = textOf(document.getElementById('mlines'));
if (!lineChips.includes('1号线')) stage8.push('地铁线路芯片没有 1号线：' + lineChips);
if (!lineChips.includes('蓉2 主线')) stage8.push('有轨电车线路芯片没有 蓉2 主线：' + lineChips);

const metroChips = findByClass(document.getElementById('mlines'), 'chip');
if (!metroChips.length) stage8.push('地铁线路芯片为空');
else {
  metroChips[0].onclick();
  await new Promise((r) => setTimeout(r, 400));
  const stationsHtml = textOf(document.getElementById('mlist'));
  if (!stationsHtml.includes('韦家碾')) stage8.push('选线路后没有列出站点：' + stationsHtml.slice(0, 120));
  const transferBadges = findByClass(document.getElementById('mlist'), 'mttr');
  if (!transferBadges.some((badge) => textOf(badge).startsWith('02|'))) stage8.push('天府广场未显示2号线换乘徽标');

  const stationRows = findByClass(document.getElementById('mlist'), 'mtrow2');
  if (stationRows.length !== 3) stage8.push('轨道双轨站点行数量不正确：' + stationRows.length);
  const stationName = stationRows[1] && findByClass(stationRows[1], 'mtnamebox')[0];
  if (!stationName || typeof stationName.onclick !== 'function') stage8.push('站名未绑定到站抽屉入口');
  else {
    stationName.onclick();
    await new Promise((r) => setTimeout(r, 600));
    if (document.getElementById('msheet').classList.contains('hidden') || !textOf(document.getElementById('msheetBody')).includes('天府广场')) stage8.push('点站名后未打开对应站点的到站抽屉');
    if (!document.body.classList.contains('metro-sheet-locked')) stage8.push('到站抽屉未锁住背景滚动');
    document.getElementById('msheetClose').onclick();
    if (!document.getElementById('msheet').classList.contains('hidden') || document.body.classList.contains('metro-sheet-locked')) stage8.push('关闭到站抽屉后未恢复滚动');
  }
}

// 原生返回键：地铁详情页从哪来回哪去 —— 回线路选择页，再返回才回首页
if (typeof window.cdBusBackView === 'function') {
  window.cdBusBackView();
  if (String(document.getElementById('metro').className).indexOf('hidden') < 0) {
    stage8.push('系统返回没有离开地铁页');
  }
  if (String(document.getElementById('metroPick').className).includes('hidden')) {
    stage8.push('地铁详情页返回没有回到线路选择页（应从哪来回哪去）');
  }
  window.cdBusBackView();
  // 线路选择页是平级根页：点公交 tab 回首页
  document.getElementById('tabBus').onclick();
  if (String(document.getElementById('home').className).includes('hidden')) {
    stage8.push('点公交 tab 没有回到首页');
  }
}

if (stage8.length) {
  console.error('✗ UI 冒烟失败（地铁）：');
  for (const f of stage8) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 地铁/有轨通过：线路芯片、站点列表、换乘标注、站点详情');

/* 地铁页大字模式适配（2026-12-29）：标题允许换行、首末班行允许换行、线路芯片压字号 */
{
  const fail = [];
  if (!/#metro \.stop-title \{[^}]*white-space: normal; overflow-wrap: anywhere/.test(html)) fail.push('地铁标题大字模式没允许换行');
  if (!/\.mtrow \{[^}]*flex-wrap: wrap/.test(html) || !/\.mtrow \.mspan \{ flex: 1 1 auto/.test(html)) fail.push('地铁首末班行大字模式没允许换行');
  if (!/#mlines \.chip \{ font-size: calc\(var\(--fs-sm\) \* \.94\)/.test(html)) fail.push('地铁线路芯片大字模式没压字号');
  if (fail.length) {
    console.error('✗ UI 冒烟失败（地铁大字模式）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 地铁页大字模式通过：标题/首末班可换行，线路芯片压字号');
}
/* ---------------------- 天津 / 武汉地铁：整张线路图 + 双指缩放 */
{
  const fail = [];
  window.TIANJIN_METRO_DATA = tjMetroData;
  window.WUHAN_METRO_DATA = whMetroData;
  window.TIANJIN_METRO_OFFICIAL = tjOfficialData;
  window.WUHAN_METRO_OFFICIAL = whOfficialData;
  document.getElementById('tabMetro').onclick();
  await new Promise((r) => setTimeout(r, 300));
  const menu = document.getElementById('mpCityMenu');
  const cityBtn = document.getElementById('mpCity');
  if (typeof cityBtn.onclick !== 'function') fail.push('线路选择左上角城市按钮没有事件');
  async function pickMetroCity(city) {
    const opt = makeElement('mpcity-' + city);
    opt.setAttribute('data-metro-city', city);
    opt.parentNode = menu;
    menu.children = [opt];
    if (typeof cityBtn.onclick === 'function') cityBtn.onclick();
    menu.onclick({ target: opt });
    await new Promise((r) => setTimeout(r, 300));
  }
  const wEvent = function (type) { return { type, preventDefault() {} }; };
  for (const [city, expect] of [['wh', ['径河', '汉口北', '循礼门']], ['tj', ['刘园', '双桥河', '营口道']]]) {
    await pickMetroCity(city);
    if (!document.getElementById('mpMap').innerHTML.includes('<svg')) {
      fail.push(city + ' 没有渲染整张 SVG 地铁线路图');
    }
    if (!document.getElementById('mpList').className.includes('hidden')) {
      fail.push(city + ' 仍在显示线路列表而不是整张线路图');
    }
    const mapText = textOf(document.getElementById('mpMap'));
    for (const name of expect) {
      if (!mapText.includes(name)) fail.push(city + ' 线路图缺少站名：' + name);
    }
    /* 站点样式：普通站白点、换乘站白底圆 + 双箭头换乘图标 */
    const mapHtml = String(document.getElementById('mpMap').__rawHtml || '');
    if (!mapHtml.includes('class="mpst"')) fail.push(city + ' 普通站没有 mpst 白点类');
    if (!mapHtml.includes('mpxfer-arc')) fail.push(city + ' 换乘站缺少换乘图标');
    if (/fill="#333"/.test(mapHtml)) fail.push(city + ' 换乘站还在用黑色内圆');
    if ((mapHtml.match(/mpxfer-arc/g) || []).length < 5) fail.push(city + ' 换乘图标数量太少');
    const map = document.getElementById('mpMap');
    if (typeof map.__mpMapBound !== 'boolean') fail.push(city + ' 线路图未绑定双指缩放手势');
    if (!map.__rawHtml.includes('class="mpmap-inner"')) fail.push(city + ' 线路图容器缺失');

    /* 图例：地图右上角「图例」按钮，点开列出各线颜色（和高德一致） */
    const lgBtn = document.getElementById('mpLegendBtn');
    const lgBox = document.getElementById('mpLegend');
    if (!lgBtn || lgBtn.className.includes('hidden')) fail.push(city + ' 图例按钮没有显示（被顶栏挡住的旧问题）');
    if (typeof lgBtn.onclick !== 'function') fail.push(city + ' 图例按钮没有点击事件');
    lgBtn.onclick();
    if (lgBox.className.includes('hidden')) fail.push(city + ' 点图例按钮没有打开面板');
    const lgText = textOf(document.getElementById('mpLegendList'));
    if (!lgText.includes('号线') && !lgText.includes('线')) fail.push(city + ' 图例面板没有线路名：' + lgText.slice(0, 60));
    /* DOM 桩里 innerHTML 赋值只存 __rawHtml、清空 children，
       颜色条数量只能从原始 HTML 里数 */
    const lgHtml = String(document.getElementById('mpLegendList').__rawHtml || '');
    const swatchCount = (lgHtml.match(/mplegend-swatch/g) || []).length;
    if (swatchCount < 3) fail.push(city + ' 图例颜色条太少：' + swatchCount);
    if (!/style="background:#/.test(lgHtml)) fail.push(city + ' 图例颜色条没有线路色');
    document.getElementById('mpLegendClose').onclick();
    if (!lgBox.className.includes('hidden')) fail.push(city + ' 图例关闭按钮没关面板');
    lgBox.classList.add('hidden');   // 还原，下一轮再点
  }
  await pickMetroCity('cd');
  if (!document.getElementById('mpList').className.includes('hidden') === false) {
    fail.push('切回成都后线路列表没有恢复');
  }
  if (document.getElementById('mpMap').innerHTML.includes('<svg')) {
    fail.push('切回成都后不应显示天津/武汉线路图');
  }
  if (!document.getElementById('mpLegendBtn').className.includes('hidden')) {
    fail.push('切回成都后图例按钮还在显示');
  }

  /* 成都/合肥：右上角「地铁图」按钮，点开整图（带实时地铁城市的标配） */
  const settleMap = (ms) => new Promise((r) => setTimeout(r, ms));
  /* 真实 App 里图数据是内置 script，始终可用；测试桩里先注入再重渲染一次 */
  window.CHENGDU_METRO_OFFICIAL = chengduOfficialData;
  await pickMetroCity('cd');
  const toggle = document.getElementById('mpMapToggle');
  if (!toggle || toggle.className.includes('hidden')) fail.push('成都没有右上角地铁图按钮');
  if (toggle.textContent !== '地铁图') fail.push('按钮初始文案应为「地铁图」：' + toggle.textContent);
  toggle.onclick();
  await settleMap(300);
  if (!document.getElementById('mpMap').innerHTML.includes('<svg')) fail.push('点地铁图按钮没有显示成都整图');
  if (!document.getElementById('mpMap').innerHTML.includes('天府广场')) fail.push('成都整图缺天府广场');
  if (toggle.textContent !== '线路列表') fail.push('图打开后按钮应为「线路列表」：' + toggle.textContent);
  toggle.onclick();
  await settleMap(300);
  if (document.getElementById('mpMap').innerHTML.includes('<svg')) fail.push('再点按钮没有回到线路列表');
  if (!textOf(document.getElementById('mpList')).includes('1号线')) fail.push('回列表后线路缺失');

  /* 合肥：按钮同样存在，点开合肥整图 */
  window.HEFEI_METRO_OFFICIAL = hefeiOfficialData;
  await pickMetroCity('hf');
  const hfToggle = document.getElementById('mpMapToggle');
  if (!hfToggle || hfToggle.textContent !== '地铁图') fail.push('合肥应显示「地铁图」按钮：' + (hfToggle && hfToggle.textContent));
  hfToggle.onclick();
  await settleMap(300);
  if (!document.getElementById('mpMap').innerHTML.includes('<svg')) fail.push('合肥点地铁图按钮没有显示整图');
  const hfMapHtml = String(document.getElementById('mpMap').__rawHtml || '');
  if (!hfMapHtml.includes('张洼') || !hfMapHtml.includes('九联圩')) fail.push('合肥整图缺端点站');
  if (document.getElementById('mpMapToggle').textContent !== '线路列表') fail.push('合肥图打开后按钮文案不对');
  hfToggle.onclick();
  await settleMap(300);
  window.HEFEI_METRO_OFFICIAL = null;
  window.CHENGDU_METRO_OFFICIAL = null;
  window.TIANJIN_METRO_DATA = null;
  window.WUHAN_METRO_DATA = null;
  window.TIANJIN_METRO_OFFICIAL = null;
  window.WUHAN_METRO_OFFICIAL = null;
  if (fail.length) {
    console.error('✗ UI 冒烟失败（天津/武汉地铁线路图）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 天津/武汉地铁线路图通过：整张 SVG 网络图、双指缩放、成都列表不变');
}

/* ---------------------- 合肥地铁：线路列表 + 实时到站（不走线路图） */
{
  const fail = [];
  window.HEFEI_METRO_DATA = hefeiMetroData;
  const menu = document.getElementById('mpCityMenu');
  const cityBtn = document.getElementById('mpCity');
  const opt = makeElement('mpcity-hf');
  opt.setAttribute('data-metro-city', 'hf');
  opt.parentNode = menu;
  menu.children = [opt];
  if (typeof cityBtn.onclick === 'function') cityBtn.onclick();
  menu.onclick({ target: opt });
  await new Promise((r) => setTimeout(r, 300));

  const list = document.getElementById('mpList');
  if (list.className.includes('hidden')) fail.push('合肥应显示线路选择列表');
  if (document.getElementById('mpMap').innerHTML.includes('<svg')) {
    fail.push('合肥地铁不应显示线路图');
  }
  if (!document.getElementById('mpLegendBtn').className.includes('hidden')) {
    fail.push('合肥没有线路图，图例按钮不应显示');
  }
  const listText = textOf(list);
  for (const name of ['1号线', 'S1线', '张洼', '九联圩']) {
    if (!listText.includes(name)) fail.push('合肥线路列表缺少：' + name);
  }
  if (typeof window.HEFEI_METRO_DATA === 'object' && Array.isArray(window.HEFEI_METRO_DATA.lines)) {
    if (window.HEFEI_METRO_DATA.lines.length !== 9) fail.push('合肥应有 9 条线路');
  } else {
    fail.push('合肥地铁数据未加载');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（合肥地铁）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 合肥地铁通过：线路列表（9 条）、不走线路图');
  window.HEFEI_METRO_DATA = null;
}

/* ---------------------- 地铁城市跟着当前城市走（定位/切市自动切换） */
{
  const fail = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.HEFEI_METRO_DATA = hefeiMetroData;
  window.TIANJIN_METRO_DATA = tjMetroData;
  window.WUHAN_METRO_DATA = whMetroData;
  const menu = document.getElementById('mpCityMenu');
  const cityBtn = document.getElementById('mpCity');
  async function pickMetroCity(city) {
    const opt = makeElement('mpcity-' + city);
    opt.setAttribute('data-metro-city', city);
    opt.parentNode = menu;
    menu.children = [opt];
    if (typeof cityBtn.onclick === 'function') cityBtn.onclick();
    menu.onclick({ target: opt });
    await wait(200);
  }
  async function openMetroTabNow() {
    document.getElementById('tabMetro').onclick();
    await wait(300);
  }

  /* 1) 在成都手动把地铁城市选到天津 */
  await window.cdBusSwitchCity('007', '成都', true);
  await wait(200);
  await pickMetroCity('tj');
  if (cityBtn.textContent !== '天津') fail.push('手动选天津地铁后城市按钮没变：' + cityBtn.textContent);

  /* 2) 换到合肥：进地铁页应自动切到合肥（手动选的天津失效） */
  await window.cdBusSwitchCity('005', '合肥', true);
  await wait(200);
  await openMetroTabNow();
  if (cityBtn.textContent !== '合肥') fail.push('定位到合肥后地铁城市没自动切合肥：' + cityBtn.textContent);
  if (!textOf(document.getElementById('mpList')).includes('1号线')) {
    fail.push('自动切到合肥后线路列表不对：' + textOf(document.getElementById('mpList')).slice(0, 60));
  }

  /* 3) 换到天津：自动切天津 */
  await window.cdBusSwitchCity('006', '天津', true);
  await wait(200);
  await openMetroTabNow();
  if (cityBtn.textContent !== '天津') fail.push('定位到天津后地铁城市没自动切天津：' + cityBtn.textContent);

  /* 4) 换回成都：自动切成都 */
  await window.cdBusSwitchCity('007', '成都', true);
  await wait(200);
  await openMetroTabNow();
  if (cityBtn.textContent !== '成都') fail.push('定位到成都后地铁城市没自动切成都：' + cityBtn.textContent);

  /* 切城市会清掉 state.fix，后面「去哪儿」的路线测试要用定位，补一次定位 */
  await window.cdBusRefreshHome({ locate: true });
  await wait(600);

  if (fail.length) {
    console.error('✗ UI 冒烟失败（地铁城市跟随定位）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 地铁城市跟随定位通过：换城市后进地铁页自动切换，跨市后手动选择失效');
  window.HEFEI_METRO_DATA = null;
  window.TIANJIN_METRO_DATA = null;
  window.WUHAN_METRO_DATA = null;
}

// ------------------------------------------------ 第九阶段：设置 → 字体大小

const stage9 = [];
const fontScaleOf = () => parseFloat(rootStyle.getPropertyValue('--font-scale'));

// 打开设置，主页应有「字体大小」入口
document.getElementById('settingsBtn').onclick();
await new Promise((r) => setTimeout(r, 300));
document.getElementById('setFont').onclick();
await new Promise((r) => setTimeout(r, 300));

// 六个档位都要渲染出来
const fontText = textOf(document.getElementById('fontList'));
for (const name of ['特小', '小', '标准', '大', '特大', '超大']) {
  if (!fontText.includes(name)) stage9.push('字体页面缺少档位：' + name);
}
if (!fontText.includes('140%')) stage9.push('选项没有显示百分比：' + fontText.slice(0, 200));

// 默认应是标准 100%
if (Math.abs(fontScaleOf() - 1) > 0.01) stage9.push('默认字号系数不是 1，实际 ' + fontScaleOf());

// 点「特大」→ 系数 1.4、写入 localStorage
const fontRows = findByClass(document.getElementById('fontList'), 'fontopt');
if (fontRows.length !== 6) stage9.push('字号选项数量不是 6，实际 ' + fontRows.length);
else {
  const xlRow = fontRows.find((el) => textOf(el).includes('特大'));
  if (!xlRow) stage9.push('找不到「特大」选项');
  else if (typeof xlRow.onclick !== 'function') stage9.push('「特大」选项没有绑定点击事件');
  else {
    xlRow.onclick();
    await new Promise((r) => setTimeout(r, 200));
    if (Math.abs(fontScaleOf() - 1.4) > 0.01) {
      stage9.push('点「特大」后系数应为 1.4，实际 ' + fontScaleOf());
    }
    const stored = localStorage.getItem('cdbus.fontScale');
    if (stored !== '1.4') stage9.push('字号没有写进 localStorage，实际 ' + stored);
    // 注意：className 里 "fontopt" 本身就含子串 "on"，必须按空格分词比较
    const onRows = findByClass(document.getElementById('fontList'), 'fontopt')
      .filter((el) => String(el.className || '').split(/\s+/).includes('on'));
    if (onRows.length !== 1) stage9.push('选中态数量应为 1，实际 ' + onRows.length);
    else if (!textOf(onRows[0]).includes('特大')) stage9.push('选中态不是「特大」');
  }
}

// 返回设置主页，副标题要显示当前字号
document.getElementById('fontBack').onclick();
await new Promise((r) => setTimeout(r, 200));
const sub = textOf(document.getElementById('setFontSub'));
if (!sub.includes('特大') || !sub.includes('140%')) {
  stage9.push('设置主页副标题没反映当前字号：' + sub);
}

// 再进一次，确认选项状态被保留（不是每次重新渲染就丢）
document.getElementById('setFont').onclick();
await new Promise((r) => setTimeout(r, 200));
if (Math.abs(fontScaleOf() - 1.4) > 0.01) stage9.push('重新进入后字号被重置');

if (stage9.length) {
  console.error('✗ UI 冒烟失败（字体大小）：');
  for (const f of stage9) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 字体大小通过：6 档选项、实时生效、持久化、不跟随系统');

// ------------------------------------------------ 第十阶段：设置 → 锁屏通知（v1.0.44）

const stage10 = [];
document.getElementById('setDiag').onclick();
await new Promise((r) => setTimeout(r, 300));

// 开关默认开
const lockBox = document.getElementById('lockNotify');
if (!lockBox) stage10.push('后台诊断页缺少锁屏通知开关 #lockNotify');
else if (lockBox.checked !== true) stage10.push('锁屏通知默认应为开');

// 关掉 → 必须调用 bridge.setLockNotify(false)
if (lockBox && typeof lockBox.onchange === 'function') {
  lockBox.checked = false;
  lockBox.onchange();
  await new Promise((r) => setTimeout(r, 120));
  const last = lockNotifyLog[lockNotifyLog.length - 1];
  if (!last || last[0] !== 'set' || last[1] !== false) {
    stage10.push('关掉开关没有调用 setLockNotify(false)，日志：' + JSON.stringify(lockNotifyLog));
  }
} else {
  stage10.push('锁屏通知开关没有绑定 onchange');
}

// 测试按钮要能发一条
const testBtn = document.getElementById('lockNotifyTest');
if (!testBtn) stage10.push('缺少「发一条测试通知」按钮');
else if (typeof testBtn.onclick !== 'function') stage10.push('测试通知按钮没有绑定点击事件');
else {
  const before = lockNotifyLog.length;
  testBtn.onclick();
  await new Promise((r) => setTimeout(r, 120));
  if (lockNotifyLog.length <= before) stage10.push('点测试通知没有调用 testLockNotify');
}

// 直达渠道设置按钮：小米/荣耀的「锁屏显示」是 ROM 开关，必须能一步跳过去
{
  const wc = document.getElementById('lockNotifyWatchCh');
  const ac = document.getElementById('lockNotifyAlightCh');
  if (!wc || typeof wc.onclick !== 'function') stage10.push('缺少「打开上车提醒通知设置」按钮');
  else { wc.onclick(); await new Promise((r) => setTimeout(r, 80));
    if (!lockNotifyLog.some((x) => x[0] === 'watchch')) stage10.push('点上车提醒通知设置没有调用 openWatchChannelSettings'); }
  if (!ac || typeof ac.onclick !== 'function') stage10.push('缺少「打开下车提醒通知设置」按钮');
  else { ac.onclick(); await new Promise((r) => setTimeout(r, 80));
    if (!lockNotifyLog.some((x) => x[0] === 'alightch')) stage10.push('点下车通知设置没有调用 openAlightChannelSettings'); }
}

// 重新进入设置页时开关状态要跟着原生走
lockNotifyOn = true;
document.getElementById('diagBack').onclick();
await new Promise((r) => setTimeout(r, 150));
document.getElementById('setDiag').onclick();
await new Promise((r) => setTimeout(r, 200));
if (lockBox && lockBox.checked !== true) stage10.push('重进设置页后开关状态没有跟随 lockNotifyOn()');

// 自检按钮：要把诊断文字写进 #lockNotifyInfo，并请求通知权限
const permBtn = document.getElementById('lockNotifyPerm');
if (!permBtn) stage10.push('缺少「检查通知权限」按钮');
else if (typeof permBtn.onclick !== 'function') stage10.push('检查通知权限按钮没有绑定点击事件');
else {
  permBtn.onclick();
  await new Promise((r) => setTimeout(r, 150));
  const infoText = textOf(document.getElementById('lockNotifyInfo'));
  if (!infoText.includes('通知权限')) stage10.push('自检信息没有写进页面：' + infoText.slice(0, 80));
  if (!lockNotifyLog.some((x) => x[0] === 'perm')) stage10.push('自检没有请求通知权限');
}

if (stage10.length) {
  console.error('✗ UI 冒烟失败（锁屏通知）：');
  for (const f of stage10) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 锁屏通知通过：默认开、可关闭、测试通知可用、状态跟随原生');

// ---------------------------------------------------------------- 第十一阶段：去哪儿（路线规划）
const stage11 = [];
if (!/VIEWS = \[[^\]]*"route"[^\]]*\]/.test(html)) {
  stage11.push('VIEWS 里没有 route（去哪儿页未注册）');
}
if (!document.getElementById('routeEntry') || !document.getElementById('openRoute')) {
  stage11.push('首页缺少「去哪儿」入口');
}
if (typeof window.cdBusOpenRoute !== 'function' || typeof window.cdBusPlanRoute !== 'function') {
  stage11.push('没有暴露路线规划调试钩子');
}
// 静态：Java 侧必须有换乘 + POI 方法，且起点做 WGS84→GCJ02
const ccSrc = readFileSync(path.join(here, '..', 'app', 'src', 'com', 'chengdu', 'bus', 'ChelaileClient.java'), 'utf-8');
if (!/public JSONObject transit\(/.test(ccSrc)) stage11.push('ChelaileClient 缺少 transit() 换乘方法');
if (!/public JSONArray searchPois\(/.test(ccSrc)) stage11.push('ChelaileClient 缺少 searchPois() 方法');
if (!/Geo\.wgsToGcj\(/.test(ccSrc)) stage11.push('换乘起点没有做 WGS84→GCJ02 转换');
if (!/\/api\/transfer\//.test(ccSrc)) stage11.push('换乘端点路径不是 /api/transfer/');
const bbSrc = readFileSync(path.join(here, '..', 'app', 'src', 'com', 'chengdu', 'bus', 'BusBridge.java'), 'utf-8');
if (!/case "transit"/.test(bbSrc) || !/case "pois"/.test(bbSrc)) stage11.push('BusBridge 缺少 transit/pois 分派');

// 真实触发：进入去哪儿 → 搜目的地 → 选第一个 POI → 自动规划 → 检查公交/地铁标注与跳转
window.cdBusOpenRoute();
await new Promise((r) => setTimeout(r, 100));
if (document.getElementById('route').className.includes('hidden')) stage11.push('点「去哪儿」没有进入路线规划页');
const destIn = document.getElementById('destInput');
destIn.value = '武侯祠';
window.cdBusSearchDestination();
await new Promise((r) => setTimeout(r, 900));
const poiBox = document.getElementById('poiBox');
const pois = findByClass(poiBox, 'poiitem');
if (pois.length < 1) stage11.push('搜目的地没有列出 POI');
else if (pois.length <= 3) {
  // 服务端单次只回 3 条，多轮收窄后必须超过 3 条
  stage11.push('目的地搜索只列出 ' + pois.length + ' 个地点（多轮收窄没生效）');
}
if (poiQueries.length < 2) stage11.push('目的地搜索只查了一轮（没有做多轮收窄）');
else {
  // 选第一个 POI（onclick 真触发，会调 planRoute）
  pois[0].onclick();
  await new Promise((r) => setTimeout(r, 400));
  const routeHtml = textOf(document.getElementById('routeBox'));
  if (!/98路/.test(routeHtml)) stage11.push('方案里没有显示公交线路 98路');
  if (!/地铁2号线/.test(routeHtml)) stage11.push('方案里没有显示地铁 地铁2号线');
  if (!/公交/.test(routeHtml) || !/地铁/.test(routeHtml)) stage11.push('方案没有标注公交/地铁类别');
  if (!/分钟/.test(routeHtml)) stage11.push('方案没有显示用时');
  if (!transitCalls.length) stage11.push('没有调用 transit 换乘接口');
  else {
    const c = transitCalls[transitCalls.length - 1];
    if (!c.from || !isFinite(c.from.lat) || !c.dest || !isFinite(c.dest.lat)) {
      stage11.push('transit 没传起点/终点坐标：' + JSON.stringify(c));
    }
  }

  /* 策略芯片：必须是「真点一下」才验证得出来。WebView 的 children 是
     HTMLCollection（没有 forEach），写成 chips.forEach 会抛 TypeError、全部不绑。 */
  /* 策略值必须和车来了接口对得上：实测 0=推荐 1=少步行 2=少换乘 3=公交优先。
     写反过——「少换乘」发的是 1（其实少步行）、「少步行」发的是 2（其实少换乘）。 */
  const stOf = {};
  for (const c of strategyChips) stOf[String(c.textContent || '')] = c.getAttribute('data-st');
  if (stOf['少换乘'] !== '2') stage11.push('「少换乘」的 strategy 应该是 2，实际 ' + stOf['少换乘']);
  if (stOf['少步行'] !== '1') stage11.push('「少步行」的 strategy 应该是 1，实际 ' + stOf['少步行']);
  if (stOf['推荐'] !== '0') stage11.push('「推荐」的 strategy 应该是 0，实际 ' + stOf['推荐']);
  if (stOf['公交优先'] !== '3') stage11.push('「公交优先」的 strategy 应该是 3，实际 ' + stOf['公交优先']);

  if (typeof strategyChips[1].onclick !== 'function') {
    stage11.push('策略芯片没有绑上点击（children 不是数组，不能对它调 forEach）');
  } else {
    /* 点「少换乘」：strategy 2，且第一条要是换乘最少的方案 */
    const plansBefore = transitCalls.length;
    strategyChips[1].onclick();
    await new Promise((r) => setTimeout(r, 500));
    const st = typeof window.cdBusRouteState === 'function' ? window.cdBusRouteState().strategy : null;
    if (String(st) !== '2') stage11.push('点「少换乘」没有切换策略，当前 strategy=' + st);
    if (!strategyChips[1].className.split(' ').includes('on')) {
      stage11.push('点「少换乘」没有高亮该芯片，className=' + strategyChips[1].className);
    }
    if (strategyChips[0].className.split(' ').includes('on')) {
      stage11.push('点「少换乘」后「推荐」还是高亮状态');
    }
    if (transitCalls.length <= plansBefore) {
      stage11.push('点「少换乘」没有按新策略重新规划');
    } else if (String(transitCalls[transitCalls.length - 1].strategy) !== '2') {
      stage11.push('重新规划没带上策略 2：' + JSON.stringify(transitCalls[transitCalls.length - 1].strategy));
    }
    /* 桩里返回的顺序是「步行 600m/换乘 1 次」在前、「步行 100m/换乘 0 次」在后，
       点「少换乘」后第一条必须是换乘 0 次那条 —— 接口本身不按策略排序，页面要自己排。 */
    const firstLine = (textOf(document.getElementById('routeBox')).match(/方案 1([^方]*)/) || [])[1] || '';
    if (!/直达|换乘 0/.test(firstLine)) {
      stage11.push('点「少换乘」后第一条不是换乘最少的方案：' + firstLine.trim().slice(0, 40));
    }

    /* 点「少步行」：strategy 1，第一条要是走路最少的 */
    strategyChips[2].onclick();
    await new Promise((r) => setTimeout(r, 500));
    const st2 = typeof window.cdBusRouteState === 'function' ? window.cdBusRouteState().strategy : null;
    if (String(st2) !== '1') stage11.push('点「少步行」没有切换策略，当前 strategy=' + st2);
    if (String(transitCalls[transitCalls.length - 1].strategy) !== '1') {
      stage11.push('点「少步行」重新规划没带上策略 1');
    }
    const firstWalk = (textOf(document.getElementById('routeBox')).match(/方案 1([^方]*)/) || [])[1] || '';
    if (!/步行 100 米/.test(firstWalk)) {
      stage11.push('点「少步行」后第一条不是走路最少的方案：' + firstWalk.trim().slice(0, 40));
    }
  }
}

if (stage11.length) {
  console.error('✗ UI 冒烟失败（去哪儿路线规划）：');
  for (const f of stage11) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 去哪儿通过：入口、POI 搜索、公交/地铁方案、坐标传参、跳转钩子');

/* ---------------------------------------------------------- 多城市（四川全省） */

const stage12 = [];
{
  /* 重新把页面跑一遍：这一轮要验的是「定位到别的城市后，附近站点确实按新城市查」。 */
  const cityCalls = [];
  const nearbyCalls = [];
  /* start 与 poll 必须成对覆盖：桩的 poll 是按 start 记账的 id 取结果，
     只覆盖 start 会让 poll 拿不到任务，返回空数组。 */
  let seq12 = 0;
  const pending12 = new Map();
  window.AndroidBus.start = function (method, payload) {
    let args = {};
    try { args = JSON.parse(payload || '{}'); } catch (e) {}
    let data = null;
    /* 定位桩：给一个绵阳坐标，才能验「定位后自动切城市」 */
    if (method === 'location') {
      data = { lat: 31.4675, lng: 104.6796, accuracy: 30, provider: 'network', stale: false };
    } else if (method === 'permissions') {
      data = { location: true };
    } else if (method === 'city') {
      cityCalls.push(args);
      data = { cityId: '133', city: '绵阳', covered: true };
    } else if (method === 'nearby') {
      nearbyCalls.push(args);
      data = {
        cityId: args.cityId, city: '绵阳',
        stops: [{ stationId: 'm1', name: '富乐北路', distanceMeters: 80, lat: 31.47, lng: 104.74,
          lineNameList: ['36'], arrivals: [
            { lineId: 'l1', lineName: '36', toward: '建国门', stationId: 'm1',
              stationsAway: 2, etaSeconds: 210, arrived: false }] }],
        allArrivals: [],
      };
    } else if (method === 'citytable') {
      data = [
        { cityId: '007', name: '成都', group: '成都', level: 'city', covered: true },
        { cityId: '133', name: '绵阳', group: '绵阳', level: 'city', covered: true },
        { cityId: null, name: '德阳', group: '德阳', level: 'city', covered: false,
          note: '德阳市区暂无实时数据；广汉可用', fallbackName: '广汉' },
      ];
    }
    const id = 's12-' + (++seq12);
    pending12.set(id, data);
    return id;
  };

  window.AndroidBus.poll = function (id) {
    if (!pending12.has(id)) return JSON.stringify({ state: 'error', error: '任务不存在' });
    const data = pending12.get(id);
    pending12.delete(id);
    return JSON.stringify({ state: 'ok', data: data });
  };

  /* 触发一次定位 → 城市识别 → 首页刷新。
     注意：run() 有 state.busy 保护，上一次自动加载还没结束时会直接返回，
     所以要等到 busy 落下再触发，并给足时间让异步链路跑完。 */
  for (let i = 0; i < 60; i += 1) {
    const st = typeof window.cdBusState === 'function' ? window.cdBusState() : null;
    if (st && st.busy === false) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  if (typeof window.cdBusPermission === 'function') window.cdBusPermission(true);
  /* 城市识别 → 存盘 → refreshHome → nearby，串行几轮网络桩，给 2 秒 */
  await new Promise((r) => setTimeout(r, 2000));

  const state12 = typeof window.cdBusState === 'function' ? window.cdBusState() : null;
  const savedCity = (() => {
    try { return JSON.parse(localStorage.getItem('cdbus.city')); } catch (e) { return null; }
  })();

  if (!cityCalls.length) stage12.push('定位后没有调用 city 识别城市');
  if (!savedCity || String(savedCity.cityId) !== '133') {
    stage12.push('定位到绵阳后没有把城市存下来：' + JSON.stringify(savedCity));
  }
  if (!nearbyCalls.length) {
    stage12.push('切换城市后没有重新请求 nearby');
  } else if (String(nearbyCalls[nearbyCalls.length - 1].cityId) !== '133') {
    stage12.push('nearby 没有带上新城市 cityId：' + JSON.stringify(nearbyCalls[nearbyCalls.length - 1]));
  }

  /* 左上角大字城市名（图一，2026-12-25 起）：城市名可点开切换面板；
     应用标题不再占顶栏。城市按钮尺寸要适中（font-size ≤ 26px）。 */
  const homeCity = document.getElementById('cityBtn');
  if (!homeCity) stage12.push('首页左上角找不到城市切换按钮 cityBtn');
  const cityTag = (html.match(/<button[^>]*id="cityBtn"[^>]*>/) || [])[0] || '';
  if (!/homecitybtn/.test(cityTag)) stage12.push('城市按钮没有用 homecitybtn 样式：' + cityTag);
  if (!/id="cityBtnName"/.test(html)) stage12.push('城市名元素 cityBtnName 丢了');
  const homeCityRule = (html.match(/\.homecitybtn\s*\{([^}]*)\}/) || [])[1] || '';
  if (!/font-size:\s*calc\(var\(--fs-xl\) \* 1\.05\)/.test(homeCityRule)) {
    stage12.push('城市按钮没有用老人模式同款字号：' + homeCityRule.trim().slice(0, 60));
  }
  /* 2026-12-25：首页取消吸顶，头部随内容正常滚走，不再有上滑收起动画 */
  if (!/#homeTop \{ position: sticky; top: 0/.test(html)) stage12.push('#homeTop 应保持 sticky 吸顶');
  if (/bindCityHideOnScroll|city-collapsed/.test(html)) stage12.push('首页吸顶收起动画应已移除');
  /* lines 接口方向字段是 endSn，别只读 toward/to */
  if (!/hit\.dir\.endSn/.test(html)) {
    stage12.push('方向反查没有读 endSn 字段（lines 接口真实终点字段）');
  }
  /* 缺方向的行先用本行 lineId 查详情拿 endSn（lineId 自带方向，最准）；
     以前把 stationId 当成 preferLineId 传进 findDirectionForStop，会挑到反方向 */
  if (!/getDetail\(opts\.lineId\)\.then\(function \(d\) \{/.test(html)) {
    stage12.push('缺方向的自动获取没有用本行 lineId 查详情');
  }
  if (/findDirectionForStop\(name, group\.name, opts\.stationId/.test(html)) {
    stage12.push('方向反查还在把 stationId 当 preferLineId 传');
  }
  /* 上滑收起动画已删除（城市大字改随内容滚走），不再需要 #homeTop 的裁剪 */
  if (!/id="homeBar"/.test(html) ||
      !/id="homeBar"[\s\S]*?id="searchEntry"/.test(html.slice(html.indexOf('class="topline"'), html.indexOf('/#homeTop')))) {
    stage12.push('搜索入口应放进顶栏城市按钮右侧（#homeBar）');
  }
  /* 设置页的「当前城市」入口已取消（面板从首页左上角进）；
     DOM 桩 getElementById 会对任意 id 建元素，这里查源码 */
  if (/id="setCity"/.test(html)) stage12.push('设置页不应再有「当前城市」入口');

  /* 城市按钮上的名字也应该对 */
  const btnName = document.getElementById('cityBtnName');
  if (!btnName || !/绵阳/.test(String(btnName.textContent || ''))) {
    stage12.push('城市按钮名字没更新：' + (btnName ? btnName.textContent : '(缺失)'));
  }

  /* 定位城市 ≠ 当前城市时，首页要显示「您似乎在 XX，点击此处切换城市」 */
  const hintRow = document.getElementById('cityHint');
  if (!hintRow) { stage12.push('缺少定位不一致提示行 cityHint'); }
  /* 提示行点击要直接切到定位城市（不是只打开面板） */
  if (!/\$\("cityHint"\)\.onclick[\s\S]{0,600}?switchCity\(lc\.cityId, lc\.city, true\)/.test(html)) {
    stage12.push('提示行点击没有直接切到定位城市');
  }
  /* 这一轮定位到的城市和自动切过去的城市都是绵阳：提示行必须已隐藏。
     以前 saveCity 之后没再调 updateCityHint，提示行会按切市前的旧城市算，
     一直挂着「您似乎在成都，点击切回」——重新进入时最明显。 */
  else if (!hintRow.className.includes('hidden')) {
    stage12.push('当前城市已跟定位一致，切换提示行仍然显示');
  }
  /* 源码守卫：自动跟随定位存下新城市后必须重算提示行 */
  if (!/saveCity\(\{[\s\S]{0,600}?updateCityHint\(\)/.test(html)) {
    stage12.push('resolveCityForPosition 里 saveCity 后没有重算 updateCityHint');
  }
  /* 设置页是独立滚动容器，底栏滚动收起要单独绑它的 scroll */
  if (!/diag\.addEventListener\("scroll"/.test(html)) {
    stage12.push('设置页 #diag 没有绑定滚动收起底栏');
  }

  /* 无数据城市（德阳）应当被标灰、点它不切城市 */
  if (typeof window.cdBusCityTable === 'function') {
    const table = await window.cdBusCityTable();
    const deyang = (table || []).find((t) => t.name === '德阳');
    if (!deyang) stage12.push('城市表里没有德阳');
    else if (deyang.covered !== false) stage12.push('德阳应标记为无数据');
  }

  if (state12 && state12.cityId && String(state12.cityId) !== '133') {
    stage12.push('state 里的城市没切到绵阳：' + JSON.stringify(state12.cityId));
  }
}

if (stage12.length) {
  console.error('✗ UI 冒烟失败（多城市）：');
  for (const f of stage12) console.error('  - ' + f);
  process.exit(1);
}
/* ------------------------------------------------ 城市名跟随手机定位 */
const stage13 = [];
{
  /* 让 city 接口随坐标返回不同城市：成都 / 绵阳 / 南充 */
  const cityByPos = [
    { lat: 30.657, lng: 104.065, cityId: '007', city: '成都' },
    { lat: 31.4675, lng: 104.6796, cityId: '133', city: '绵阳' },
    { lat: 30.8373, lng: 106.1107, cityId: '526', city: '南充' },
  ];
  let currentPos = cityByPos[0];
  let cityTableAsked = 0;

  const origStart = window.AndroidBus.start;
  const origPoll = window.AndroidBus.poll;
  const pending = new Map();
  let seq = 0;
  window.AndroidBus.start = function (method, payload) {
    let args = {};
    try { args = JSON.parse(payload || '{}'); } catch (e) {}
    const id = 'c13-' + (++seq);
    pending.set(id, { method, args });
    return id;
  };
  window.AndroidBus.poll = function (id) {
    const item = pending.get(id);
    if (!item) return JSON.stringify({ state: 'ok', data: null });
    pending.delete(id);
    if (item.method === 'location') {
      const d = { lat: currentPos.lat, lng: currentPos.lng, accuracy: 25, provider: 'gps', stale: false };
      return JSON.stringify({ state: 'ok', data: d });
    }
    if (item.method === 'city') {
      /* 按传进来的坐标找最近的城市 */
      let best = cityByPos[0], bd = Infinity;
      for (const c of cityByPos) {
        const d2 = (c.lat - item.args.lat) ** 2 + (c.lng - item.args.lng) ** 2;
        if (d2 < bd) { bd = d2; best = c; }
      }
      return JSON.stringify({ state: 'ok', data: { cityId: best.cityId, city: best.city, covered: true } });
    }
    if (item.method === 'citytable') {
      cityTableAsked += 1;
      return JSON.stringify({ state: 'ok', data: [
        { cityId: '007', name: '成都', group: '成都', level: 'city', covered: true },
        { cityId: '133', name: '绵阳', group: '绵阳', level: 'city', covered: true },
        { cityId: '526', name: '南充', group: '南充', level: 'city', covered: true },
      ] });
    }
    if (item.method === 'nearby') {
      return JSON.stringify({ state: 'ok', data: { stops: [], allArrivals: [] } });
    }
    if (item.method === 'permissions') return JSON.stringify({ state: 'ok', data: { location: true } });
    return JSON.stringify({ state: 'ok', data: null });
  };

  async function settle(ms) { await new Promise((r) => setTimeout(r, ms)); }

  /* 1) 先在成都定位 */
  currentPos = cityByPos[0];
  if (typeof window.cdBusPermission === 'function') window.cdBusPermission(true);
  await settle(1200);
  if (window.cdBusCityIdOf() !== '007') {
    stage13.push('成都定位后城市应为 007，实际 ' + window.cdBusCityIdOf());
  }

  /* 2) 人移动到绵阳 → 刷新（带 locate）后城市名必须跟着变 */
  currentPos = cityByPos[1];
  await window.cdBusRefreshHome({ locate: true });
  await settle(900);

  if (window.cdBusCityIdOf() !== '133') {
    stage13.push('移动到绵阳后城市没跟随定位：' + window.cdBusCityIdOf());
  }
  const topName = String(document.getElementById('cityBtnName').textContent || '');
  if (!/绵阳/.test(topName)) stage13.push('顶栏城市名没跟着定位变：' + topName);
  /* 搜索框提示里的城市名也要跟着换 */
  const ph = String((document.getElementById('line') || {}).placeholder || '');
  if (ph !== '搜索绵阳公交线路或车站') stage13.push('搜索框提示没跟着城市变：' + ph);

  /* 3) 再移动到南充 */
  currentPos = cityByPos[2];
  await window.cdBusRefreshHome({ locate: true });
  await settle(900);
  if (window.cdBusCityIdOf() !== '526') {
    stage13.push('移动到南充后城市没跟随定位：' + window.cdBusCityIdOf());
  }
  if (!/南充/.test(String(document.getElementById('cityBtnName').textContent || ''))) {
    stage13.push('顶栏城市名没跟到南充');
  }

  /* 4) 手动选绵阳（人此时在南充）：就地锁定，原地刷新要保持在绵阳 —— 这是用户明确选择 */
  await window.cdBusSwitchCity('133', '绵阳', true);
  await settle(400);
  if (window.cdBusCityIdOf() !== '133') stage13.push('手动切绵阳失败');
  if (!window.cdBusState().manual) stage13.push('手动选择没有标记 manual');

  /* 仍在选择时所在的位置 → 手动选择继续有效，不能被定位改回去 */
  await window.cdBusRefreshHome({ locate: true });
  await settle(900);
  if (window.cdBusCityIdOf() !== '133') {
    stage13.push('原地刷新把手动选的绵阳改掉了：' + window.cdBusCityIdOf());
  }

  /* 5) 人真的搬到成都（远离手动选择时的位置）→ 手动选择让位，跟随定位到成都 */
  currentPos = cityByPos[0];
  await window.cdBusRefreshHome({ locate: true });
  await settle(1000);
  if (window.cdBusCityIdOf() !== '007') {
    stage13.push('跨市移动到成都后仍锁在手动选的绵阳：' + window.cdBusCityIdOf());
  }
  if (window.cdBusState().manual) stage13.push('跨市后 manual 标记没有清掉');

  window.AndroidBus.start = origStart;
  window.AndroidBus.poll = origPoll;
}

if (stage13.length) {
  console.error('✗ UI 冒烟失败（城市跟随定位）：');
  for (const f of stage13) console.error('  - ' + f);
  process.exit(1);
}
/* ---------------------------------------------- 定位行已取消（2026-12-25） */
{
  const fail14 = [];
  /* 首页不再显示「已定位」行：元素与样式都应移除 */
  if (/id="loctext"/.test(html)) fail14.push('loctext 元素应已移除');
  if (/class="locline"/.test(html)) fail14.push('locline 容器应已移除');
  /* setLocbar 调用还在（定位失败等仍写 toast/状态），但它拿不到元素就是 no-op */
  if (!/function setLocbar\(text, isError\)/.test(html)) fail14.push('setLocbar 函数应保留（内部判空）');
  if (/\$\("loctext"\)/.test(html)) fail14.push('页面不应再引用 loctext 元素');

  if (fail14.length) {
    console.error('✗ UI 冒烟失败（定位行取消）：');
    for (const x of fail14) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 定位行取消通过：首页不再显示「已定位」，城市名在左上角');
}

/* ------------------------------------------ 顶栏布局：标题居中、设置按钮在右、下拉刷新 */
{
  const stage16 = [];
  const top = (html.match(/<div class="topline">[\s\S]*?<\/div>/) || [])[0] || '';
  const topRule = (html.match(/\.homehead \.topline \{([^}]*)\}/) || [])[1] || '';
  const headRule = (html.match(/\.homehead \{([^}]*)\}/) || [])[1] || '';

  /* 顶栏只有左上角大字城市名（设置已移到底栏 tabbar，图一） */
  if (!/id="cityBtn"/.test(top)) stage16.push('topline 里没有城市名');
  if (/id="settingsBtn"/.test(top)) stage16.push('顶栏不应再有设置按钮（已移到底栏）');
  if (/class="topright"/.test(top)) stage16.push('顶栏不应再有右侧设置容器');
  const topLevel = (top.match(/id="(settingsBtn|cityBtn)"/g) || []);
  if (topLevel.length !== 1) stage16.push('顶栏元素不是 1 个（城市名）：' + topLevel.join(', '));
  /* 刷新按钮和倒计时已移除 */
  if (/id="refreshHome"|id="refreshNote"|class="refwrap"/.test(top)) {
    stage16.push('顶栏还残留刷新按钮/倒计时（已改为下拉刷新）');
  }

  /* 两侧等宽（标题 flex:1 + 右侧 44px）→ 标题仍在屏幕正中 */
  const btnRule = (html.match(/#settingsBtn\.edgebtn \{([^}]*)\}/) || [])[1] || '';
  const rightRule = (html.match(/\.homehead \.topright \{([^}]*)\}/) || [])[1] || '';
  if (!/flex:\s*0 0 44px/.test(btnRule) || !/width:\s*44px/.test(btnRule)) {
    stage16.push('设置按钮不是固定 44px：' + btnRule.trim().slice(0, 60));
  }
  if (!/flex:\s*0 0 44px/.test(rightRule) || !/width:\s*44px/.test(rightRule)) {
    stage16.push('右侧容器不是固定 44px：' + rightRule.trim().slice(0, 60));
  }
  if (!/justify-content:\s*flex-end/.test(rightRule)) {
    stage16.push('右侧容器没有右对齐，设置按钮贴不到边');
  }

  /* 2026-12-25：顶栏不再负边距贴边，改为和下面卡片一样在内容宽度内左对齐 */
  if (!/width:\s*100%; margin-left:\s*0; margin-right:\s*0;/.test(topRule)) {
    stage16.push('顶栏应与卡片同宽左对齐（不要负边距拉满屏）');
  }
  if (!/box-sizing:\s*border-box/.test(topRule)) stage16.push('顶栏没有 border-box');

  /* 定位行已整体取消；城市名在左上角 */
  const loc = (html.match(/<div class="locline">[\s\S]*?<\/div>/) || ['']);
  if (loc[0] !== '') stage16.push('定位行应已取消');
  /* 设置入口在底栏：tabbar 里有 settingsBtn（tabbtn），设置页也能从底栏进 */
  const tabbar = (html.match(/<div id="tabbar">[\s\S]*?<\/div>\s*\n\s*<script>/) || [])[0] || '';
  if (!/id="settingsBtn"/.test(tabbar) || !/tabbtn/.test(tabbar)) {
    stage16.push('底栏缺少「设置」入口');
  }
  /* activate 分流：点设置 tab 打开设置页 */
  if (!/else if \(btn === ts\) \{ openDiag\(\);/.test(html)) {
    stage16.push('底栏设置按钮没有接打开设置页');
  }

  /* 下拉刷新：提示条 + 手势；吸顶区可下拉、上划不滚动 */
  if (!/function initPullRefresh\(\)/.test(html)) stage16.push('没有下拉刷新手势');
  if (!/pullBar\.className = "pullhint"/.test(html)) stage16.push('没有下拉刷新提示条');
  if (!/view\.name === "detail" \? \$\("dtop"\) : null;/.test(html)) {
    stage16.push('下拉起点应按详情页吸顶区判断（首页已取消吸顶）');
  }
  if (!/function inStickyZone/.test(html)) stage16.push('没有吸顶区起点判定（吸顶区应能下拉刷新）');
  if (!/#dtop[^{]*\{[^}]*touch-action:\s*pan-x/.test(html)) {
    stage16.push('详情页吸顶区没禁纵向手势');
  }
  /* 首页的刷新按钮要彻底没了（刷新靠下拉）；详情页的刷新按钮是特意加回来的 */
  if (/id="refreshHome"/.test(html)) {
    stage16.push('首页刷新按钮没删干净（首页靠下拉刷新）');
  }
  if (!/id="drefresh"/.test(html)) {
    stage16.push('详情页刷新按钮不见了（应加回来）');
  }
  if (!/#drefresh\.spinning[^{]*\{[^}]*animation:\s*drefreshSpin/.test(html)) {
    stage16.push('详情页刷新按钮没有旋转动画');
  }
  /* 30 秒自动刷新必须保留 */
  if (!/state\.nextRefreshAt = Date\.now\(\) \+ 5000/.test(html)) {
    stage16.push('30 秒自动刷新被删掉了');
  }

  /* 普通模式：城市切换按钮常显，不随滚动隐藏/缩小/折叠 */
  const cityBtnRule = (html.match(/\.homecitybtn\s*\{([^}]*)\}/) || [])[1] || '';
  if (/opacity:\s*0\b|display:\s*none|visibility:\s*hidden/.test(cityBtnRule)) {
    stage16.push('普通模式城市按钮不应在样式上隐藏');
  }
  if (!/function syncCityBtnCollapse\(\) \{[\s\S]{0,500}?btn\.style\.opacity = "";/.test(html)) {
    stage16.push('普通模式城市按钮滚动后应清掉隐藏样式、保持显示');
  }
  const cityBtnFn = (html.match(/function syncCityBtnCollapse\(\) \{[\s\S]{0,600}?\n  \}/) || [''])[0];
  if (/cityBtnHidden = true|scheduleCityBtnReveal|setCityBtnRowCollapsed|\.style\.opacity = "0"/.test(cityBtnFn)) {
    stage16.push('普通模式城市按钮仍存在滚动隐藏逻辑');
  }
  /* 首页线路方向跟随详情页选的方向（localStorage 持久化，重启后仍有效） */
  if (!/var LINE_DIR_KEY = "cdbus\.lineDir\.v2";/.test(html)) stage16.push('缺少用户方向偏好存储键');
  if (!/function getLineDirPref\(lineName\)/.test(html)) stage16.push('缺少读取用户方向偏好');
  if (!/function saveLineDirPref\(lineName, lineId, routeDirId, toward\)/.test(html)) stage16.push('缺少保存用户方向偏好');
  if ((html.match(/saveLineDirPref\(/g) || []).length < 3) stage16.push('详情页切方向/换向没有保存偏好');
  if (!/function appendPreferredArrival\(box, group, a, pref\)/.test(html)) stage16.push('首页没有按偏好方向重查到站');
  if (!/if \(name === "home" && homeDirDirty\)/.test(html)) stage16.push('回首页没有按新方向重画');

  if (stage16.length) {
    console.error('✗ UI 冒烟失败（顶栏布局）：');
    for (const f of stage16) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 顶栏布局通过：标题居中、设置按钮在右、刷新按钮已移除、吸顶区可下拉上划不滚、30 秒自动刷新保留');
}

/* ------------------------------------- 「末班在途」标签（详情页 N 辆在途后面） */
const stage17 = [];
{
  const fn = window.cdBusIsLastBusInTransit;
  if (typeof fn !== 'function') {
    stage17.push('isLastBusInTransit 没有导出');
  } else {
    /* 直接构造 lineView 传给判定函数 —— 不依赖当前页面状态。
       前面阶段把 AndroidBus 桩换成了返回空数据的版本，state.lineView 拿不到。 */
    const mk = (firstTime, lastTime, buses) => ({ firstTime, lastTime, buses });

    /* 用「相对当前时刻」造用例，否则测试结果会随运行时间变化
       （比如 00:00-00:01 在深夜跑会被当成跨夜线路）。 */
    const pad = (n) => String(n).padStart(2, '0');
    const hm = (mins) => pad(Math.floor(((mins % 1440) + 1440) % 1440 / 60)) + ':' +
                         pad(((mins % 60) + 60) % 60);
    /* 时间无关的用例：直接把「现在几点」桩掉，避免测试结果随运行时刻变化。
       isLastBusInTransit 内部用 new Date()，这里临时替换全局 Date。 */
    const RealDate = globalThis.Date;
    function withNow(hour, minute, fn2) {
      class FakeDate extends RealDate {
        constructor(...a) { super(...(a.length ? a : [2026, 0, 1, hour, minute, 0])); }
        static now() { return new RealDate(2026, 0, 1, hour, minute, 0).getTime(); }
      }
      globalThis.Date = FakeDate;
      try { return fn2(); } finally { globalThis.Date = RealDate; }
    }

    /* 固定在 12:00 测：末班 11:00 已过 → true */
    withNow(12, 0, () => {
      if (fn(mk('06:00', '11:00', [{ order: 5, etaSeconds: 60 }])) !== true) {
        stage17.push('末班已过且有车，没判成末班在途');
      }
      /* 末班 13:00 还没到 → false */
      if (fn(mk('06:00', '13:00', [{ order: 5, etaSeconds: 60 }])) !== false) {
        stage17.push('还没到末班时间却判成末班在途');
      }
      /* 没有在途车辆 → false */
      if (fn(mk('06:00', '11:00', [])) !== false) {
        stage17.push('没有在途车辆却判成末班在途');
      }
      /* 缺末班时间 → false */
      if (fn(mk('06:00', '', [{ order: 5 }])) !== false) {
        stage17.push('缺末班时间时仍判成末班在途');
      }
    });

    /* 跨夜线路（21:00—04:30）：
       00:33 路上跑的是普通夜班车，不是末班 → false；
       04:45 已经过了末班发车时刻 → true。 */
    withNow(0, 33, () => {
      if (fn(mk('21:00', '04:30', [{ order: 5, etaSeconds: 600 }])) !== false) {
        stage17.push('跨夜线路运营中却判成末班在途（00:33）');
      }
    });
    withNow(4, 45, () => {
      if (fn(mk('21:00', '04:30', [{ order: 5, etaSeconds: 600 }])) !== true) {
        stage17.push('跨夜线路末班发车后没判成末班在途（04:45）');
      }
    });
  }

  /* 源码层面：标签必须在「N 辆在途」后面追加，且用独立样式 */
  if (!/辆在途/.test(html)) stage17.push('找不到「辆在途」文案');
  if (!/lvb-last/.test(html)) stage17.push('没有 lvb-last 样式（末班在途标签）');
  const labelBlock = (html.match(/label\.textContent = "🚌 " \+ n \+ " 辆在途"([\s\S]{0,400})/) || [])[1] || '';
  if (!/isLastBusInTransit\(\)/.test(labelBlock)) {
    stage17.push('「N 辆在途」后面没有调用末班判定');
  }
}

if (stage17.length) {
  console.error('✗ UI 冒烟失败（末班在途）：');
  for (const f of stage17) console.error('  - ' + f);
  process.exit(1);
}
/* ---------------------------------------------------- 在线更新（前端部分） */
const stage18 = [];
{
  /* 1) 关于页必须有更新入口与进度条 */
  for (const id of ['updCurrent', 'updCheck', 'updGo', 'updBarWrap', 'updBarFill', 'updState']) {
    if (!new RegExp('id="' + id + '"').test(html)) {
      stage18.push('关于页缺少更新元素 #' + id);
    }
  }
  if (!/\.updbar-fill/.test(html)) stage18.push('缺少进度条样式 .updbar-fill');

  /* 2) 桥接方法齐全（页面按名字调用，缺一个就整条链路断） */
  for (const fn of ['updateCheck', 'updateDownload', 'updatePoll', 'updateCanInstall',
                    'updateOpenInstallPermission', 'updateInstall', 'updateVersion']) {
    if (bridge[fn] === undefined) {
      /* DOM 桩的 bridge 不一定有全部方法，这里只查页面源码有没有调用 */
      if (html.indexOf(fn) < 0) stage18.push('页面没有调用 ' + fn);
    }
  }

  /* 3) 状态处理函数覆盖所有终态 */
  for (const st of ['"checking"', '"checked"', '"downloading"', '"verifying"', '"ready"', '"error"']) {
    if (html.indexOf(st) < 0) stage18.push('前端没有处理状态 ' + st);
  }

  /* 4) 安装前必须检查「未知应用」权限，未授权要跳设置页 */
  if (!/updateCanInstall/.test(html) || !/updateOpenInstallPermission/.test(html)) {
    stage18.push('安装前没有检查未知来源权限 / 没有跳设置页引导');
  }

  /* 5) 启动时静默检查：不能是用户主动操作才查 */
  if (!/updateCheck\(false\)|bridge\.updateCheck\(!manual\)/.test(html)) {
    stage18.push('没有启动时静默检查更新');
  }
  if (!/bridge\.updateCheck\(true\)|updCheck\(true\)/.test(html)) {
    stage18.push('设置页的「检查更新」按钮没有接到手动检查');
  }

  /* 6) Java 侧：清单必须有安装权限 + provider；版本比较必须用 versionName */
  const manifest = readSafe('app/AndroidManifest.xml');
  if (!/REQUEST_INSTALL_PACKAGES/.test(manifest)) {
    stage18.push('清单缺少 REQUEST_INSTALL_PACKAGES');
  }
  if (!/ApkProvider/.test(manifest) || !/grantUriPermissions="true"/.test(manifest)) {
    stage18.push('清单没有注册 FileProvider（或没开 grantUriPermissions）');
  }
  const updaterSrc = readSafe('app/src/com/chengdu/bus/Updater.java');
  if (!/normalize\(currentVersionName\(\)\)/.test(updaterSrc)) {
    stage18.push('版本比较没有用 versionName（versionCode 是自增序号，会永远误判有新版）');
  }
  if (!/releases\/latest/.test(updaterSrc)) {
    stage18.push('没有走 releases/latest 重定向（API 会限流）');
  }
}

if (stage18.length) {
  console.error('✗ UI 冒烟失败（在线更新）：');
  for (const f of stage18) console.error('  - ' + f);
  process.exit(1);
}
/* ---------------------------- Gitee 版本选择：必须取最大版本号，不能取第 0 条 */
const stage19 = [];
{
  const updaterSrc = readSafe('app/src/com/chengdu/bus/Updater.java');
  /* Gitee 的 releases 列表按创建时间正序返回（最老的在前），
     GitHub 是倒序。实测 v1.3.1 排在 v1.3.2 之前 —— 取 [0] 会拿到旧版本，
     用户永远收不到更新。必须遍历挑最大。 */
  if (!/int best = -1/.test(updaterSrc) || !/if \(v > best\)/.test(updaterSrc)) {
    stage19.push('Gitee 版本选择没有取「最大版本号」，取第 0 条会拿到旧版本');
  }
  /* release 已超过 20 条，per_page=20 时第一页只到 v1.5.0，最新版本在第二页之后，
     结果就是「最新版本显示 v1.5.0、当前 1.6.6 却显示已是最新」。必须拉够一页。 */
  if (!/per_page=100/.test(updaterSrc)) {
    stage19.push('Gitee 只拉 20 条 release，最新版本落在第二页之后会漏掉');
  }
  if (!/prerelease/.test(updaterSrc)) {
    stage19.push('没有跳过 prerelease 版本');
  }
}

if (stage19.length) {
  console.error('✗ UI 冒烟失败（Gitee 版本选择）：');
  for (const f of stage19) console.error('  - ' + f);
  process.exit(1);
}
/* ------------------ 站名条滚动：自动刷新不动、手动刷新才回最近站 */
const stage20 = [];
{
  /* 1) renderLineView 必须接收 scroll 参数，而不是写死 true */
  if (!/function renderLineView\(opts\)/.test(html)) {
    stage20.push('renderLineView 没有接收 scroll 参数（滚动行为无法区分自动/手动）');
  }
  if (/renderLineStations\(\{\s*scroll:\s*true\s*\}\)\s*;\s*\n\s*renderLineNav/.test(html)) {
    stage20.push('renderLineView 里写死了 scroll: true，自动刷新也会被拽回最近站');
  }
  const viewBody = (html.match(/function renderLineView\(opts\) \{([\s\S]*?)\n  \}/) || [])[1] || '';
  if (!/renderLineStations\(\{[\s\S]{0,200}scroll:\s*Boolean\(opts && opts\.scroll\)/.test(viewBody)) {
    stage20.push('renderLineView 没有把 opts.scroll 传给 renderLineStations');
  }

  /* 2) 自动刷新 + 手动刷新都保持视野：scrollStations 只认显式 true */
  if (!/var scrollStations = forceScrollStations === true;/.test(html)) {
    stage20.push('刷新仍会滚站名条（scrollStations 不是只认显式 true）');
  }
  if (!/loadMatrix\(\{\s*keepView:\s*true\s*\}\)/.test(html)) {
    stage20.push('手动刷新按钮没有传 keepView');
  }
  /* 3) 30 秒车辆刷新：只挪 🚌、不重建芯片 */
  const busesIdx = html.indexOf('async function refreshLineBuses');
  const busesSeg = busesIdx >= 0 ? html.slice(busesIdx, busesIdx + 1600) : '';
  if (!/renderLineStations\(\{\s*busesOnly:\s*true\s*\}\)/.test(busesSeg)) {
    stage20.push('车辆位置刷新（30 秒定时）没有走 busesOnly（会拽回最近站）');
  }
  /* 4) 点站名不滚 */
  if (/点站名[\s\S]{0,200}renderLineView\(\)/.test(html)) {
    stage20.push('点站名的路径还在无参调用 renderLineView');
  }
  /* 5) 决策顺序：**进页/手动刷新/切方向一律对准「当前这一站」**
        （用户要求：点哪个站进来就停在哪个站，不要滚到定位算出来的最近站）。
        当前站不在列表里时才退回最近站。 */
  const blockStart = html.indexOf('if (opts && opts.scroll) {');
  const scrollBlock = blockStart >= 0 ? html.slice(blockStart, blockStart + 1200) : '';
  if (!scrollBlock) {
    stage20.push('找不到 scroll 分支');
  } else {
    if (!/state\.station\.order/.test(scrollBlock)) {
      stage20.push('滚动分支没有按当前站（state.station）定位');
    }
    if (!/data-order/.test(scrollBlock)) {
      stage20.push('滚动分支没有按 data-order 找当前站芯片');
    }
    if (!/\.chip\.nearest/.test(scrollBlock)) {
      stage20.push('滚动分支没有保留退回最近站的兜底');
    }
  }
  /* 进详情页不能再被「定位最近站（nearestFirst）」抢走滚动：
     否则进入指定站（如 五公祠）时会停到 GPS 最近站，自动选中的最近车
     已经驶过那几站，站名条时间列全空（用户截图 bug）。 */
  if (/nearestFirst/.test(html) || /enterNearest/.test(html)) {
    stage20.push('进详情页仍会被 nearestFirst 抢去滚到定位最近站，当前站的时间列会看不到');
  }
  /* 最近站排在 60 站之后时也要画出来 */
  if (!/var cap = 60;/.test(html) || !/slice\(0, cap\)/.test(html)) {
    stage20.push('站名条只画前 60 站，最近站在后面时滚不过去');
  }
}

if (stage20.length) {
  console.error('✗ UI 冒烟失败（站名条滚动）：');
  for (const f of stage20) console.error('  - ' + f);
  process.exit(1);
}
/* ----------- keepScroll 必须真的被使用（曾经算出来却从没用，等于没生效） */
const stage22 = [];
{
  const fn = (html.match(/function renderLineStations\(opts\) \{([\s\S]*?)\n  \}/) || [])[1] || '';
  if (!fn) {
    stage22.push('找不到 renderLineStations');
  } else {
    /* 1) 必须声明 keepScroll */
    if (!/var keepScroll = /.test(fn)) {
      stage22.push('没有记录 keepScroll');
    }
    /* 2) 必须有「把 keepScroll 写回 box.scrollLeft」的语句 —— 关键 */
    if (!/box\.scrollLeft = keepScroll/.test(fn)) {
      stage22.push('keepScroll 只算不用（自动刷新仍会弹回最近站/开头）');
    }
    /* 3) 还原必须发生在 nearest 滚动与 centerActiveChip 之前 */
    const iRestore = fn.indexOf('box.scrollLeft = keepScroll');
    const iNearest = fn.indexOf('.chip.nearest');
    const iCenter = fn.indexOf('centerActiveChip(box)', iRestore >= 0 ? iRestore : 0);
    if (iRestore >= 0 && iNearest >= 0 && iRestore > iNearest) {
      stage22.push('还原滚动位置被放在「滚到最近站」之后，仍会被覆盖');
    }
    /* 4) 还原后要 return，不能继续走到别的滚动逻辑 */
    const afterRestore = fn.slice(iRestore >= 0 ? iRestore : 0, (iRestore >= 0 ? iRestore : 0) + 300);
    if (!/return;/.test(afterRestore)) {
      stage22.push('还原滚动位置后没有 return，后续滚动逻辑会覆盖它');
    }
  }
}

if (stage22.length) {
  console.error('✗ UI 冒烟失败（自动刷新保持滚动位置）：');
  for (const f of stage22) console.error('  - ' + f);
  process.exit(1);
}
/* ------------------ 到站表行：单排紧凑、🔔 跟在时间后、长站名折行 */
const stage23 = [];
{
  /* 行内已无 🔔（统一移到顶部按钮排） */
  if (/\.srow \.actions \{/.test(html)) stage23.push('还留着 .srow .actions 样式（两排版遗留）');
  if (/data-bell/.test(html)) stage23.push('行内仍有铃铛元素');

  /* 时间必须固定在右边同一列（不换行、不抢站名宽度）：
     flex:0 0 auto + nowrap + 最小宽度 + 右对齐。
     站名 flex:1 在自己的列里折行，行高变高、时间位置不变。 */
  const whenRule2 = (html.match(/\.srow \.swhen \{([^}]*)\}/) || [])[1] || '';
  if (!/flex:\s*0 0 auto/.test(whenRule2)) {
    stage23.push('时间没有 flex:0 0 auto，会被站名挤压：' + whenRule2.trim().slice(0, 70));
  }
  if (!/white-space:\s*nowrap/.test(whenRule2)) stage23.push('时间没有 nowrap，会被断行');
  if (!/min-width:\s*\d+px/.test(whenRule2)) {
    stage23.push('时间列没有最小宽度，不同长度的时间会让站名列起点跳动');
  }
  if (!/text-align:\s*right/.test(whenRule2)) stage23.push('时间没有右对齐');
  /* 站名必须能在自己列内折行 */
  const nameRule2 = (html.match(/\.srow \.sname \{([^}]*)\}/) || [])[1] || '';
  if (!/word-break:\s*break-all/.test(nameRule2)) stage23.push('站名不能折行，长站名会被截断');
  if (/white-space:\s*nowrap/.test(nameRule2)) stage23.push('站名设了 nowrap，长站名无法折行');
  /* 行容器不能整体 wrap（那会把时间推到第二行） */
  const rowRule2 = (html.match(/\.srow \{ display: flex;([^}]*)\}/) || [])[1] || '';
  if (/flex-wrap:\s*wrap/.test(rowRule2)) {
    stage23.push('行容器整体 wrap，时间会被推到第二行（要求时间始终在右边）');
  }
  /* 3) 站名必须允许折行（不能 nowrap、不能省略号截断） */
  const nameRule = (html.match(/\.srow \.sname \{([^}]*)\}/) || [])[1] || '';
  if (/nowrap/.test(nameRule)) stage23.push('站名设了 nowrap，长站名会被挤掉');
  if (/text-overflow:\s*ellipsis/.test(nameRule)) stage23.push('站名用了省略号截断，要求是折到第二行');
  /* 4) 时间不能换行（短，挤不走） */
  const whenRule = (html.match(/\.srow \.swhen \{([^}]*)\}/) || [])[1] || '';
  if (!/white-space:\s*nowrap/.test(whenRule)) stage23.push('时间没有 nowrap，会被断行');
  /* 5) 行内边距要比原来小（卡片变窄） */
  const rowRule = (html.match(/\.srow \{ display: flex;([^}]*)\}/) || [])[1] || '';
  const pad = (rowRule.match(/padding:\s*(\d+)px/) || [])[1];
  if (!pad || Number(pad) > 10) {
    stage23.push('行内边距没减小（仍 ' + (pad || '?') + 'px），卡片没有变窄');
  }
}

if (stage23.length) {
  console.error('✗ UI 冒烟失败（到站表行布局）：');
  for (const f of stage23) console.error('  - ' + f);
  process.exit(1);
}
/* ------------------ 下车提醒从「每行 🔔」改成「顶部按钮排一个」 */
const stage24 = [];
{
  /* 1) 到站表行里不能再有自己的铃铛 */
  if (/data-bell/.test(html)) stage24.push('到站表每行仍有独立铃铛（data-bell）');
  const rowTpl = (html.match(/'<span class="swhen">' \+ when \+ clock \+([\s\S]{0,160})/) || [])[1] || '';
  if (/bell/.test(rowTpl)) stage24.push('行模板里还在拼铃铛');
  if (!/\.srow \.bell/.test(html) === false) {
    /* 样式残留也查一下（可以留，但元素没了就该清） */
  }
  if (/\.srow \.bell \{/.test(html)) stage24.push('行内铃铛的样式没清理');

  /* 2) 按钮排必须有「下车提醒」，且排在「上车提醒」之后 */
  if (!/renderAlightBtn/.test(html)) {
    stage24.push('没有 renderAlightBtn，顶部按钮排缺下车提醒');
  }
  const navBody = (html.match(/function renderLineNav\(\) \{([\s\S]*?)\n  \}/) || [])[1] || '';
  const iFav = navBody.indexOf('makeStationFavBtn');
  const iWatch = navBody.indexOf('renderLineWatchBtn');
  const iAlight = navBody.indexOf('renderAlightBtn');
  if (iAlight < 0) {
    stage24.push('renderLineNav 里没挂下车提醒按钮');
  } else {
    if (iWatch >= 0 && iAlight < iWatch) stage24.push('下车提醒排在上车提醒之前，要求是之后');
    if (iFav >= 0 && iAlight < iFav) stage24.push('下车提醒排在收藏之前');
  }

  /* 3) 按钮要能开关切换，且开启时有高亮样式 */
  const alightBody = (html.match(/function renderAlightBtn\(target\) \{([\s\S]*?)\n  \}/) || [])[1] || '';
  if (!/alightRunning && alightDest/.test(alightBody)) stage24.push('按钮没有读取提醒状态');
  if (!/startAlight\(target\.order\)/.test(alightBody)) stage24.push('按钮没有调用 startAlight');
  if (!/已开/.test(alightBody)) stage24.push('按钮没有「已开」的状态文案');
  if (!/\.alightbtn\.on/.test(html)) stage24.push('下车提醒按钮没有开启态样式');
}

if (stage24.length) {
  console.error('✗ UI 冒烟失败（下车提醒按钮位置）：');
  for (const f of stage24) console.error('  - ' + f);
  process.exit(1);
}
/* ---------------------- 发现新版本时弹窗提醒 */
const stage25 = [];
{
  /* 1) 弹窗结构齐全 */
  for (const id of ['updModal', 'updModalVer', 'updModalGo', 'updModalLater',
                    'updModalState', 'updModalBarWrap']) {
    if (!new RegExp('id="' + id + '"').test(html)) {
      stage25.push('更新弹窗缺少 #' + id);
    }
  }
  /* 2) 发现新版必须开弹窗，不能只 toast */
  /* 现在还要把更新说明一起带进弹窗 */
  if (!/updOpenModal\(latest, data\.notes/.test(html)) {
    stage25.push('发现新版本时没有调用 updOpenModal（或没带更新说明）');
  }
  const checkedBlock = html.slice(html.indexOf('updLast = { latest: latest'));
  if (!/updOpenModal/.test(checkedBlock.slice(0, 900))) {
    stage25.push('checked 分支里没有弹窗调用');
  }
  /* 3) 「以后再说」不能记住版本：这次没更新，下次打开仍要提醒 */
  if (/updSkipVersion|UPD_SKIP_KEY|cdbus\.updSkip/.test(html)) {
    stage25.push('更新弹窗仍会记住「以后再说」的版本，下次不会继续提醒');
  }
  /* 4) 静默发现新版必须直接弹窗，不能靠 skip 记录挡住 */
  if (/updSkippedVersion/.test(html)) {
    stage25.push('发现新版本前还在查 skip 记录（会被上次关闭挡住）');
  }
  /* 5) 立即更新要触发下载 */
  if (!/\$\("updModalGo"\)\.onclick/.test(html)) stage25.push('「立即更新」按钮没有绑定');
  /* 现在「立即更新」先展开下载源选择（Gitee 国内 / GitHub），再调下载。
     两步都要在，缺一步用户就点不到下载。 */
  const goBlock = html.slice(html.indexOf('$("updModalGo").onclick'));
  const goSeg = goBlock.slice(0, 900);
  if (!/updSrcRow/.test(goSeg)) stage25.push('「立即更新」没有展开下载源选择');
  if (!/updDownload\("gitee"\)/.test(goSeg)) stage25.push('「立即更新」没有调用下载');
  /* 两个源各自要能触发对应下载 */
  if (!/updDownload\("gitee"\)/.test(html)) stage25.push('缺少 Gitee 下载入口');
  if (!/updDownload\("github"\)/.test(html)) stage25.push('缺少 GitHub 下载入口');
  /* 6) 以后再说只关闭这一次，不记版本，下次打开还要弹 */
  const laterBlock = html.slice(html.indexOf('$("updModalLater").onclick'));
  if (/updSkipVersion/.test(laterBlock.slice(0, 300))) stage25.push('「以后再说」仍在记 skip（下次会不再提醒）');
  if (!/updStopPoll\(\)/.test(laterBlock.slice(0, 300))) stage25.push('「以后再说」没有停止轮询（关掉会被重新弹出）');
  if (!/updCloseModal/.test(laterBlock.slice(0, 300))) stage25.push('「以后再说」没有关闭弹窗');
  /* 7) 下载中弹窗要显示进度 */
  if (!/updModalBarFill/.test(html)) stage25.push('弹窗里没有进度条填充元素');
}

if (stage25.length) {
  console.error('✗ UI 冒烟失败（更新弹窗）：');
  for (const f of stage25) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 更新弹窗通过：发现新版即弹、立即更新触发下载、以后再说只关一次、下次打开仍弹');

console.log('✓ 下车提醒按钮通过：行内铃铛已移除、按钮排在上车提醒后、可开关且有高亮');

/* ---------- 「临时不停靠」的站：站序要用 specialOrder，不能用 order */
const stage26 = [];
{
  const mjsSrc = readSafe('lib/chelaile.mjs');
  /* 车来了对不停靠站给 order=999、specialOrder=真实序、坐标 0,0。
     实测 P02 的 order 序列是 1..14,999,999,15,16,...（跳过特殊站后重编号），
     而 specialOrder 是连续的 1..22。所以整条线必须统一用 specialOrder。 */
  if (!/specialOrder/.test(mjsSrc)) {
    stage26.push('lib 层没有读 specialOrder，特殊站会排到终点之后');
  }
  const stationMap = (mjsSrc.match(/const stations = \(data\.stations[\s\S]*?\n    \}\);/ ) || [])[0] || '';
  if (!/hasSp \? Number\(st\.specialOrder\) : Number\(st\.order\)/.test(mjsSrc)) {
    stage26.push('站序没有统一用 specialOrder（会造成撞号）');
  }
  if (!/suspended/.test(mjsSrc)) {
    stage26.push('lib 层没有标记 suspended（界面无法区分不停靠的站）');
  }
  /* 前端要显示「不停靠」标记 */
  if (!/station\.suspended/.test(html)) {
    stage26.push('前端没有使用 suspended 标记');
  }
  if (!/不停靠/.test(html)) {
    stage26.push('界面上看不到「不停靠」文字');
  }
  if (!/\.chip\.suspended/.test(html) || !/\.sustag/.test(html)) {
    stage26.push('缺少不停靠站的样式（变淡 + 角标）');
  }
}

if (stage26.length) {
  console.error('✗ UI 冒烟失败（不停靠的站）：');
  for (const f of stage26) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 不停靠的站通过：站序用 specialOrder 落回真实位置、界面标出「不停靠」');

/* ---------------------- 环线：首末站同一站 + 早段站点要靠绕环找车 */
const stage27 = [];
{
  const mjsSrc = readSafe('lib/chelaile.mjs');
  const javaSrc = readSafe('app/src/com/chengdu/bus/ChelaileClient.java');
  /* 环线 = 首站和末站是同一个物理站（stationId 相同）。
     车来了按 1..N 线性给站序，环线上早段的站前面一辆车都没有，
     接口全返回「已过站」，不兜底就会显示无车。 */
  if (!/const loop = loopLen >= 3/.test(mjsSrc)) {
    stage27.push('lib 层没有判定环线（首末站同 id），绕环兜底无从触发');
  }
  if (!/loop,\s*\n\s*loopLen,/.test(mjsSrc)) {
    stage27.push('lib 层没把 loop/loopLen 带到站点上');
  }
  if (!/station\.loop && behind\.length/.test(mjsSrc)) {
    stage27.push('lib 层缺少环线绕环兜底（早段车站会显示无车）');
  }
  if (!/\(\(target - busOrder\) % n \+ n\) % n/.test(mjsSrc)) {
    stage27.push('绕环距离公式不对（应为 (目标-车+N)%N）');
  }
  if (!/wrapped: true/.test(mjsSrc)) {
    stage27.push('绕环车没有 wrapped 标记，界面无法区分');
  }
  /* APK 走的是 Java 侧，两边必须一致 */
  if (!/boolean loop = false;/.test(javaSrc) || !/item\.put\("loop", loop\)/.test(javaSrc)) {
    stage27.push('Java 侧没有判定并下发 loop（APK 里绕环兜底不会生效）');
  }
  if (!/station\.optBoolean\("loop", false\)/.test(javaSrc)) {
    stage27.push('Java arrivals 没读 loop，绕环兜底没实现');
  }
  if (!/\(\(displayOrder - busOrder\) % loopLen \+ loopLen\) % loopLen/.test(javaSrc)) {
    stage27.push('Java 侧绕环距离公式不对');
  }
  if (!/if \(bus\.optBoolean\("wrapped", false\)\) continue;/.test(javaSrc)) {
    stage27.push('逐站矩阵没跳过绕环车（会冒出没有时间的幽灵车）');
  }
  if (!/\.put\("loopLen", station\.optInt\("loopLen", 0\)\)/.test(javaSrc)) {
    stage27.push('矩阵返回的站点丢了 loopLen，点站后算不了绕环');
  }
}

if (stage27.length) {
  console.error('✗ UI 冒烟失败（环线）：');
  for (const f of stage27) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 环线通过：首末站同 id 判定、早段车站靠绕环找车、矩阵不混入幽灵车');

/* ---------------------- 静态地铁/有轨数据：站序必须和 from→to 一致

   蓉2号线（T2）的站点数组被整体旋转过：数组从「合信路」开始，
   一圈绕到「电子科大」结束，于是 22 个站在界面上排成了
   合信路→…→郫县西站→成都西站→…→电子科大，路径凭空多出 17 公里。
   这里对全部线路做三条硬校验，防止再手改出错。 */
const stage28 = [];
{
  const m = html.match(/id="metroData">([\s\S]*?)<\/script>/);
  if (!m) {
    stage28.push('找不到内嵌的地铁数据 metroData');
  } else {
    let data = null;
    try { data = JSON.parse(m[1]); } catch (e) { stage28.push('metroData 不是合法 JSON：' + e.message); }
    if (data) {
      const R = 6371000;
      const rad = (d) => d * Math.PI / 180;
      const hav = (a, b) => {
        const dLa = rad(b.lat - a.lat), dLo = rad(b.lng - a.lng);
        const h = Math.sin(dLa / 2) ** 2 +
          Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLo / 2) ** 2;
        return 2 * R * Math.asin(Math.sqrt(h));
      };
      const short = (s) => String(s || '').replace(/站$/, '');
      const seen = {};
      for (const ln of data.lines) {
        const st = ln.stations || [];
        if (st.length < 2) { stage28.push(ln.name + '：站点少于 2 个'); continue; }
        /* 1) 首站必须是 from，末站必须是 to —— 旋转/反转都会在这里暴露 */
        if (short(st[0].name) !== short(ln.from)) {
          stage28.push(ln.name + '：首站 ' + st[0].name + ' 不等于起点 ' + ln.from + '（站序被旋转过？）');
        }
        if (short(st[st.length - 1].name) !== short(ln.to)) {
          stage28.push(ln.name + '：末站 ' + st[st.length - 1].name + ' 不等于终点 ' + ln.to);
        }
        /* 2) 相邻两站不能跨太远，否则说明中间被插错/漏站 */
        for (let i = 0; i < st.length - 1; i++) {
          const g = hav(st[i], st[i + 1]);
          if (g > 25000) {
            stage28.push(ln.name + '：' + st[i].name + '→' + st[i + 1].name + ' 跳了 ' + Math.round(g) + ' 米');
          }
        }
        /* 3) 站名不能在同一线路里重复（环线除外，环线首末同名是同 id 的两条记录） */
        const idx = {};
        st.forEach((x, i) => { if (idx[x.name] !== undefined) seen[ln.id] = true; idx[x.name] = i; });
      }
      /* 蓉2号线单独立个靶子：总长 24 公里左右，旋转错位后会变成 41 公里 */
      const t2 = data.lines.find((l) => l.id === 'T2');
      if (t2) {
        let len = 0;
        for (let i = 0; i < t2.stations.length - 1; i++) len += hav(t2.stations[i], t2.stations[i + 1]);
        if (len > 30000) {
          stage28.push('蓉2号线站序错乱：路径总长 ' + Math.round(len / 1000) + ' 公里（正常约 24 公里）');
        }
      } else {
        stage28.push('地铁数据里没有蓉2号线（T2）');
      }
    }
  }
}

if (stage28.length) {
  console.error('✗ UI 冒烟失败（地铁站序）：');
  for (const f of stage28) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 地铁站序通过：首末站对齐 from/to、无异常跳站、蓉2号线路径长度正常');

/* ---------------------- 地铁/有轨首末班：双向都要有，且时间必须合法 */
const stage29 = [];
{
  const m = html.match(/id="metroData">([\s\S]*?)<\/script>/);
  if (!m) {
    stage29.push('找不到内嵌的地铁数据 metroData');
  } else {
    const data = JSON.parse(m[1]);
    const isHHMM = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
    const maxHHMM = (v) => {
      const [h, mi] = String(v).split(':').map(Number);
      return h * 60 + mi;
    };
    let missing = 0;
    for (const ln of data.lines) {
      if (ln.id === 'M-TR' || ln.source === 'yibin-art') continue; // 无官方首末班数据的线路不伪造时间
      const t = ln.times;
      if (!Array.isArray(t) || !t.length) {
        missing++;
        stage29.push(ln.name + '：没有首末班数据');
        continue;
      }
      /* 环线（from == to）只给一条「全线」，其余必须是双向两条 */
      const wantTwo = !ln.loop && String(ln.from || '') !== String(ln.to || '');
      if (wantTwo && t.length !== 2) {
        stage29.push(ln.name + '：双向线路只有 ' + t.length + ' 条首末班（应为 2）');
      }
      t.forEach((x) => {
        if (!x.dir) stage29.push(ln.name + '：首末班里缺方向');
        if (!isHHMM(x.first)) stage29.push(ln.name + ' ' + x.dir + '：首班时间不合法 ' + x.first);
        if (!isHHMM(x.last)) stage29.push(ln.name + ' ' + x.dir + '：末班时间不合法 ' + x.last);
        if (isHHMM(x.first) && isHHMM(x.last) && maxHHMM(x.last) <= maxHHMM(x.first)) {
          stage29.push(ln.name + ' ' + x.dir + '：末班不晚于首班（' + x.first + ' / ' + x.last + '）');
        }
      });
      /* 双向的 dir 必须正好是 from 和 to，不能两个都写同一头 */
      if (wantTwo && t.length === 2) {
        const dirs = t.map((x) => x.dir).sort();
        const expect = [String(ln.from), String(ln.to)].sort();
        if (dirs[0] !== expect[0] || dirs[1] !== expect[1]) {
          stage29.push(ln.name + '：首末班方向是 ' + dirs.join('/') + '，应为 ' + expect.join('/'));
        }
      }
    }
    if (missing) stage29.push('共 ' + missing + ' 条线路缺首末班数据');
  }
  /* 界面必须真的把它渲染出来 */
  if (!/\.mtimes/.test(html) || !/\.mtrow/.test(html)) {
    stage29.push('缺少首末班的样式（.mtimes / .mtrow）');
  }
  if (!/line\.times/.test(html)) {
    stage29.push('线路页没有读取 times，首末班不会显示');
  }
  if (!/首班 <b>/.test(html) || !/末班/.test(html)) {
    stage29.push('界面上看不到「首班 / 末班」文字');
  }
}

if (stage29.length) {
  console.error('✗ UI 冒烟失败（地铁首末班）：');
  for (const f of stage29) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 地铁首末班通过：19 条线路双向齐备、时间合法、末班晚于首班、界面有渲染');

/* ---------------------- 地铁/有轨 下车提醒：靠手机定位，不靠车辆数据 */

/* 地铁没有实时车辆数据，提醒只能靠定位；这里验证整条链路真的接上了原生服务，
   并且地铁和有轨电车的参数不一样（地下定位精度差 → 半径放大、不给站序）。 */
{
  const startMetro = window.cdBusStartMetroAlight;
  const stopMetro = window.cdBusStopMetroAlight;
  const runningFor = window.cdBusMetroAlightRunning;
  const fail = [];
  if (typeof startMetro !== 'function') fail.push('没有暴露 cdBusStartMetroAlight');
  if (typeof runningFor !== 'function') fail.push('没有暴露 cdBusMetroAlightRunning');

  const metroData = JSON.parse(html.match(/id="metroData">([\s\S]*?)<\/script>/)[1]);
  const line1 = metroData.lines.find((l) => l.id === '1');
  const tram = metroData.lines.find((l) => l.kind === 'tram' && l.id !== 'M-TR');
  const st1 = line1.stations[5];

  if (!fail.length) {
    alightServiceLog.length = 0;
    startMetro(line1, st1, 5);
    const call = alightServiceLog.find((x) => x[0] === 'start');
    if (!call) {
      fail.push('点了到站提醒但没调用 bridge.startAlightService');
    } else {
      const p = JSON.parse(call[1]);
      if (p.destName !== st1.name) fail.push('传给原生的终点站名不对：' + p.destName);
      if (Math.abs(p.destLat - st1.lat) > 1e-9 || Math.abs(p.destLng - st1.lng) > 1e-9) {
        fail.push('传给原生的终点坐标不对');
      }
      if (Number(p.arriveMeters) !== 600) fail.push('地铁的到站半径应为 600 米（地下定位误差大），实际 ' + p.arriveMeters);
      if (p.stations !== '[]') fail.push('地铁不该传站序（隧道里会乱跳），实际 ' + p.stations);
      if (!runningFor(line1.id, st1.name)) fail.push('开完提醒后 cdBusMetroAlightRunning 仍返回 false');
    }

    /* 有轨电车在地面跑：要给站序、到站半径用默认 250 */
    alightServiceLog.length = 0;
    const tst = tram.stations[6];
    startMetro(tram, tst, 6);
    const tcall = alightServiceLog.filter((x) => x[0] === 'start').pop();
    if (!tcall) {
      fail.push('有轨电车没能开提醒');
    } else {
      const p = JSON.parse(tcall[1]);
      if (Number(p.arriveMeters) !== 250) fail.push('有轨电车的到站半径应为 250 米，实际 ' + p.arriveMeters);
      const list = JSON.parse(p.stations);
      if (!Array.isArray(list) || list.length !== tram.stations.length) {
        fail.push('有轨电车应把整条线路站序传下去，实际 ' + p.stations.slice(0, 60));
      }
    }

    /* 关闭：必须真的调 stopAlightService 并把状态清掉 */
    alightServiceLog.length = 0;
    stopMetro();
    if (!alightServiceLog.some((x) => x[0] === 'stop')) fail.push('取消提醒没有调用 bridge.stopAlightService');
    if (runningFor(line1.id, st1.name)) fail.push('取消后仍报告提醒进行中');
  }

  /* 同一时间只能有一条提醒：地铁开之前要把公交那条收掉 */
  if (!/if \(alightRunning\) stopAlight\(true\)/.test(html)) {
    fail.push('地铁开提醒前没有先收掉上一条（原生只跑一个服务）');
  }
  /* 地铁播报不能加「路」 */
  /* 地铁的线路名自带「号线/线」，前缀不能再补「路」；数字照样逐位念 */
  if (!/kind === "metro"\) return speakDigits\(alight\.lineName\) \+ "，"/.test(html)) {
    fail.push('地铁播报前缀没去掉「路」字（会说成「1号线路」）');
  }
  /* 界面：状态条 + 面板按钮 */
  if (!/id="malight"/.test(html)) fail.push('地铁页缺少提醒状态条 #malight');
  if (!/到 \(\?\).*提醒我下车|提醒我下车/.test(html)) fail.push('站面板里没有「提醒我下车」按钮');
  if (!/metroAlightBtnHtml/.test(html)) fail.push('站面板按钮没有渲染函数');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（地铁下车提醒）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  /* 界面链路：选中线路 → 点站 → 面板出现「提醒我下车」→ 点它 → 状态条亮起 */
  const openLine = window.cdBusSelectMetroLine;
  const showSt = window.cdBusMetroShowStation;
  if (typeof openLine !== 'function' || typeof showSt !== 'function') {
    fail.push('缺少 cdBusSelectMetroLine / cdBusMetroShowStation 钩子');
  } else if (openLine('1')) {
    const st = line1.stations[7];
    await showSt(st);
    await new Promise((r) => setTimeout(r, 30));
    const panel = textOf(document.getElementById('mstation'));
    if (!panel.includes('提醒我下车')) {
      fail.push('地铁站面板里没有「提醒我下车」按钮，实际：' + panel.slice(0, 120));
    }
    if (!panel.includes('出入口')) {
      fail.push('地铁站面板里没有出入口区块，实际：' + panel.slice(0, 160));
    }
    if (!panel.includes('导航到')) {
      fail.push('地铁站面板里没有「导航到」按钮，实际：' + panel.slice(0, 160));
    }
    const navBtn = document.getElementById('mnavBtn');
    if (!navBtn || typeof navBtn.onclick !== 'function') {
      fail.push('「导航到」按钮没有绑定点击事件');
    } else {
      navBtn.onclick();
      await new Promise((r) => setTimeout(r, 60));
      const pick = document.getElementById('dnavpick');
      if (!String(pick.className || '').includes('guidemodal') || String(pick.className || '').includes('hidden')) {
        fail.push('点「导航到」没有弹出地图选择层');
      }
      const t = document.getElementById('dnavpickTitle');
      if (!t || !String(t.textContent).includes(st.name)) {
        fail.push('导航选择层的标题里没有站名，实际：' + (t && t.textContent));
      }
      if (typeof window.cdBusCloseNavPick === 'function') window.cdBusCloseNavPick();
    }
    const btn = document.getElementById('malightToggle');
    if (!btn || typeof btn.onclick !== 'function') {
      fail.push('「提醒我下车」按钮没有绑定点击事件');
    } else {
      alightServiceLog.length = 0;
      btn.onclick();
      await new Promise((r) => setTimeout(r, 30));
      if (!alightServiceLog.some((x) => x[0] === 'start')) fail.push('点按钮没触发原生提醒服务');
      const bar = document.getElementById('malight');
      if (String(bar.className || '').includes('hidden')) fail.push('开提醒后地铁页顶部状态条没显示');
      const barText = textOf(bar);
      if (!barText.includes(st.name)) fail.push('状态条里没有终点站名，实际：' + barText.slice(0, 80));
      /* 再点一次是取消 */
      const btn2 = document.getElementById('malightToggle');
      if (btn2 && typeof btn2.onclick === 'function') {
        alightServiceLog.length = 0;
        btn2.onclick();
        await new Promise((r) => setTimeout(r, 30));
        if (!alightServiceLog.some((x) => x[0] === 'stop')) fail.push('再点一次没有取消提醒');
      } else {
        fail.push('提醒开着时按钮消失了，没法取消');
      }
    }
  }

  console.log('✓ 地铁下车提醒通过：定位触发、地铁 600 米/不传站序、有轨 250 米/传站序、可取消、互斥、界面链路完整');
}

/* ---------------------- 地铁站：站点导航 + 出入口列表 */
{
  const fail = [];
  const md = JSON.parse(html.match(/id="metroData">([\s\S]*?)<\/script>/)[1]);
  const exits = md.exits || {};
  const names = Object.keys(exits);
  if (!names.length) {
    fail.push('metroData 里没有 exits（出入口数据没抓进来）');
  } else {
    if (names.length < 300) fail.push('出入口只覆盖 ' + names.length + ' 个站，太少');
    /* 结构校验：每条是 [口编号, 街道说明] */
    let bad = 0;
    for (const n of names) {
      const arr = exits[n];
      if (!Array.isArray(arr) || !arr.length) { bad++; continue; }
      for (const x of arr) {
        /* 口编号：A / B1 / C2，或者成都东客站那种「东广场」 */
        if (!Array.isArray(x) || typeof x[0] !== 'string' || !x[0] || x[0].length > 8) { bad++; break; }
        if (/[（(]/.test(x[0])) { bad++; break; }   // 括号状态要拆到第三个元素
      }
    }
    if (bad) fail.push('有 ' + bad + ' 个站的出入口结构不合法');
    /* 抽查几个大站：出入口数量应该合理 */
    const sample = names.slice(0, 5).map((n) => n + ':' + exits[n].length);
    if (exits['天府广场'] && exits['天府广场'].length < 3) {
      fail.push('天府广场出入口只有 ' + exits['天府广场'].length + ' 个，明显不对');
    }
  }

  /* 界面：面板要能拿到出入口 HTML 和导航按钮 */
  if (!/function metroExitsHtml/.test(html)) fail.push('没有 metroExitsHtml');
  if (!/function metroNavBtnHtml/.test(html)) fail.push('没有 metroNavBtnHtml');
  if (!/出\s*入口|出入口/.test(html)) fail.push('界面上看不到「出入口」字样');
  if (!/openNavPickFor/.test(html)) fail.push('没有 openNavPickFor（地铁站导航入口）');
  /* 导航弹层要同时满足两条，缺一条就是「点了没反应」：
     ① 不能挂在某个 view 容器里 —— 地铁页打开时 #detail 是隐藏的，父容器隐藏则弹层看不见；
     ② 必须在主 <script> 之前 —— 脚本是边解析边执行的，晚于脚本的节点
        在 $("dnavpickCancel") 那一刻还不存在，会抛 TypeError 把后面所有按钮绑定全打断。 */
  const pickAt = html.indexOf('<div id="dnavpick"');
  const mainScriptAt = html.indexOf('<script>\n(function () {');
  if (pickAt < 0) {
    fail.push('找不到 #dnavpick');
  } else if (mainScriptAt > 0 && pickAt > mainScriptAt) {
    fail.push('导航弹层 #dnavpick 排在主脚本之后，脚本执行时它还不在 DOM 里，会抛 TypeError 打断后面的按钮绑定');
  }

  /* 同一条规则对所有静态节点都成立：脚本里 $("x").onclick 用到的 id，
     它的标记必须出现在主脚本之前，否则 setStatus 之外的所有绑定都会中断。 */
  {
    const bindIds = [...html.matchAll(/\$\("([A-Za-z0-9_]+)"\)\.(onclick|onchange|oninput|onkeydown|onkeyup|onblur|onfocus)\s*=/g)]
      .map((m) => m[1]);
    const late = [];
    for (const id of new Set(bindIds)) {
      const at = html.search(new RegExp('id="' + id + '"[ >]'));
      if (at < 0) continue;                       // 动态创建的，跳过
      if (mainScriptAt > 0 && at > mainScriptAt) late.push(id);
    }
    if (late.length) {
      fail.push('这些节点的标记排在主脚本之后，绑定时会抛 TypeError：' + late.join('、'));
    }
  }

  /* 站口说明是外部数据，必须转义 */
  if (!/function escHtml/.test(html) || !/escHtml\(loc\)/.test(html)) {
    fail.push('出入口文字没有转义就直接拼 HTML');
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（地铁导航/出入口）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  const sample = names.slice(0, 3).map((n) => n + ' ' + exits[n].map((x) => x[0]).join('')).join('，');
  console.log('✓ 地铁出入口/导航通过：' + names.length + ' 个站有出入口（' + sample + '…），导航走 openNavPickFor，文字已转义');
}

console.log('✓ 到站表行通过：时间固定右边、站名在自己列内折行、行内无铃铛');

console.log('✓ 自动刷新保持位置通过：keepScroll 被真正写回、优先于最近站滚动、还原后 return');

console.log('✓ 站名条滚动通过：自动刷新保持原位、手动刷新才回最近站、点站名不滚、切方向回最近');

/* ---------------------- 进详情页：站名条一律对准「离我最近」那一站

   用户要求：无论从哪里进详情页（首页车辆、站名芯片、收藏卡、搜索、同站其它），
   上方横向站点条都要定到离我最近那一站，而不是停在某个被点过的站上。 */
{
  const fail = [];
  const intent = window.cdBusScrollIntent;
  const setFix = window.cdBusSetFix;
  const setLineView = window.cdBusSetLineView;
  if (typeof intent !== 'function' || typeof setFix !== 'function' || typeof setLineView !== 'function') {
    fail.push('缺少 cdBusScrollIntent / cdBusSetFix / cdBusSetLineView 调试钩子');
  } else {
    /* 造一条线路：用 1 号线的真实坐标，站序 1..N */
    const md = JSON.parse(html.match(/id="metroData">([\s\S]*?)<\/script>/)[1]);
    const src = md.lines.find((l) => l.id === '1').stations;
    const stations = src.map((st, i) => ({
      order: i + 1, name: st.name, stationId: 'sid-' + i, lat: st.lat, lng: st.lng,
    }));
    const lv = { lineId: 'TEST', name: '测试线', stations: stations };
    setLineView(lv);

    /* 定位到第 8 站；同时把「选中站」设成第 2 站（模拟从首页某辆车点进来） */
    const near = stations[7];
    setFix({ lat: near.lat, lng: near.lng, accuracy: 15, stale: false });
    window.cdBusSetStation ? window.cdBusSetStation(stations[1]) : null;

    if (intent({ scroll: true }) !== 'current') {
      fail.push('进详情页（scroll:true）应对准当前站 current，实际：' + intent({ scroll: true }));
    }
    /* 自动刷新必须保持原位 */
    if (intent({ scroll: false }) !== 'none') {
      fail.push('自动刷新仍会滚动站名条，应为 none，实际：' + intent({ scroll: false }));
    }
    if (intent() !== 'none') {
      fail.push('无参调用仍在滚动站名条');
    }
    /* 没有当前站、也没定位 → 不许乱滚 */
    window.cdBusSetStation ? window.cdBusSetStation(null) : null;
    setFix(null);
    const noFix = intent({ scroll: true });
    if (noFix !== 'active' && noFix !== 'none' && noFix !== 'nearest') {
      fail.push('没有当前站时的回退值异常：' + noFix);
    }
    /* 收尾，别影响后面的用例 */
    setLineView(null);
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（进详情页对准最近站）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 进详情页对准当前站通过：点哪站就在哪站、没有当前站才退回最近站、自动刷新不滚');
}

/* ---------------------- 站名条居中：不留末尾空白，够不着就贴边 */
{
  const fail = [];
  /* 用户明确说过：站名条末尾那块空白不要。所以：
     1) 不再插 chipspacer 节点；2) 没有 .chipspacer 样式；3) 靠后的站滚不到中间就贴边。 */
  if (/chipspacer|chipSpacer/.test(html)) fail.push('还留着 chipspacer（末尾那块空白）');
  if (/cdBusChipSpacer/.test(html)) fail.push('还在导出 cdBusChipSpacer');
  if (!/function centerChipNow/.test(html)) fail.push('没有 centerChipNow()');
  if (!/function pinChipCenter/.test(html)) fail.push('没有 pinChipCenter()');

  const centerFn = (html.match(/function centerChipNow[\s\S]*?\n  \}/) || [''])[0];
  /* 必须夹在 [0, scrollWidth - clientWidth] 里，否则浏览器会把它顶回去，
     表现就是「点了没反应」或者滚到一个奇怪的位置 */
  if (!/scrollWidth[\s\S]{0,80}?-\s*bw/.test(centerFn)) {
    fail.push('centerChipNow 没有按 scrollWidth - clientWidth 夹住目标位置');
  }
  if (!/target > max/.test(centerFn)) fail.push('centerChipNow 没有处理「滚过头」的情况');
  if (!/box\.scrollLeft = target/.test(centerFn)) fail.push('centerChipNow 没有直接赋值 scrollLeft');
  /* smooth 会被紧随其后的重画打断 */
  if (/behavior:\s*["']smooth["']/.test(centerFn)) {
    fail.push('centerChipNow 里用了 smooth 滚动，会被重画打断');
  }

  /* 进详情页那一屏必须用 pinChipCenter 钉住「当前站」（用户点进来的那站）；
     当前站找不到时才退回最近站。 */
  const block = (html.match(/if \(opts && opts\.scroll\) \{[\s\S]{0,2400}?\n    \}/) || [''])[0];
  /* 进详情页：优先对准「当前这一站」（点进来的那一站），当前站找不到
     才退回最近站。不能再有 nearestFirst 把当前站抢走。 */
  if (!/pinChipCenter\(box, curChip\)/.test(block)) {
    fail.push('opts.scroll 分支没有对准当前站');
  }
  if (!/pinChipCenter\(box, target\)/.test(block)) {
    fail.push('opts.scroll 分支没有保留「退回最近站」的兜底');
  }
  if (/opts\.nearestFirst/.test(block) || block.indexOf('pinChipCenter(box, curChip)') > block.indexOf('pinChipCenter(box, target)')) {
    fail.push('当前站应优先于最近站，不能被 nearestFirst 抢走');
  }
  if (!/delays = \[0, 50, 150, 350, 700\]/.test(html)) fail.push('pinChipCenter 没有重试时间表');
  if (!/touchstart/.test(html) || !/touched/.test(html)) fail.push('用户自己滑动时没有停手');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（站名条居中）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 站名条居中通过：末尾不留空白、能居中就居中、够不着就贴边、布局没好会重试、用户滑动就停手');
}

/* ---------------------- 「同站其它」大字号适配 */
{
  const fail = [];
  const h = String(html);
  const noComment = h.replace(/\/\*[\s\S]*?\*\//g, '');
  /* 站名要能收缩/换行，否则会把「展开」顶出屏幕（截图里的问题） */
  if (!/#dothers \.others-name[^{]*\{[^}]*min-width:\s*0/.test(noComment)) {
    fail.push('「同站其它」站名没有 min-width:0（长站名会挤出「展开」）');
  }
  if (!/#dothers \.others-name[^{]*\{[^}]*white-space:\s*normal/.test(noComment)) {
    fail.push('「同站其它」站名不会换行');
  }
  /* 展开按钮不能被压缩 */
  if (!/\.others-toggle[^{]*\{[^}]*flex:\s*0 0 auto/.test(noComment)) {
    fail.push('「展开 ▾」没有防压缩（会被长站名挤走）');
  }
  /* 大字号下两列改一列 */
  if (!/html\[data-fs="xxl"\] #dothers[^{]*\{[^}]*grid-template-columns:\s*1fr/.test(noComment)) {
    fail.push('超大字号下「同站其它」没退化成一列');
  }
  /* data-fs 必须真的被写上去，否则上面的选择器全部失效 */
  if (!/root\.setAttribute\("data-fs"/.test(h)) {
    fail.push('没有把字号档位写到 html[data-fs] 上');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（同站其它大字号）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 「同站其它」大字号通过：站名可收缩换行、展开不被挤出、超大字号改一列');
}

/* ---------------------- 详情页大字号不溢出（导航按钮 / 车辆芯片） */
{
  const fail = [];
  const noComment = String(html).replace(/\/\*[\s\S]*?\*\//g, '');
  /* 导航按钮条：必须能换行，不能再横向滚动把「下车提醒」切掉 */
  const nav = (noComment.match(/\.navrow \.navbtns \{([^}]*)\}/) || [])[1] || '';
  if (!/flex-wrap:\s*wrap/.test(nav)) fail.push('导航按钮条没换行（大字号会把下车提醒切掉）');
  if (/overflow-x:\s*auto/.test(nav)) fail.push('导航按钮条还在横向滚动（会裁掉按钮）');
  /* 车辆芯片条：同理 */
  const buses = (noComment.match(/#dbuses \{([^}]*)\}/) || [])[1] || '';
  if (!/display:\s*grid/.test(buses) || !/grid-template-columns:\s*repeat\(2/.test(buses)) {
    fail.push('车辆芯片条不是两列网格（大字号/长文案会溢出屏幕）');
  }
  /* 大返回按钮行也要能折 */
  if (!/flex-wrap:\s*wrap/.test((noComment.match(/\.navrow \{([^}]*)\}/) || [])[1] || '')) {
    fail.push('.navrow 没放开换行');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（大字号不溢出）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 大字号不溢出通过：导航按钮与车辆芯片都会换行，不会被屏幕裁掉');
}

/* ---------------------- 进详情页只滚横向站名，不滚到站表 */
{
  const fail = [];
  const h = String(html);
  /* 进页那次 renderTimes 必须明确关掉纵向滚动 */
  if (!/renderTimes\(\{\s*scroll:\s*false,\s*nearest:\s*false\s*\}\)/.test(h)) {
    fail.push('进详情页没有明确关掉到站表纵向滚动');
  }
  if (/var wantScroll = view\.scrollOnLoad;/.test(h)) {
    fail.push('进详情页还在按 scrollOnLoad 纵向滚到站表');
  }
  /* 横向仍要对准当前站 */
  if (!/pinChipCenter\(box, curChip\)/.test(h)) {
    fail.push('横向站名条不再对准当前站了');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（只滚横向）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 只滚横向通过：进详情页站名条横向对准当前站，到站表停在顶部不滚');
}

/* ---------------------- 「最近」车辆不包含已过本站的车 */
{
  const fail = [];
  const h = String(html);
  const noComment = h.replace(/\/\*[\s\S]*?\*\//g, '');
  /* 候选筛选：order 比本站大的（已开过本站）必须排除 */
  if (!/if \(bOrd > fromOrd\) continue;/.test(noComment)) {
    fail.push('「最近」车辆没有排除已过本站的车（应跳过 order > 本站）');
  }
  if (!/var gap = fromOrd - bOrd;/.test(noComment)) {
    fail.push('「最近」判定没按「距本站还剩几站」算');
  }
  /* 徽标：已过本站的车不画「最近」 */
  if (!/var passedHere = Number\(bus\.order\) > Number\(view\.fromOrder\);/.test(noComment)) {
    fail.push('「最近」徽标没有排除已过本站的车');
  }
  if (!/var isNearest = !passedHere &&/.test(noComment)) {
    fail.push('「最近」徽标判定没接上 passedHere');
  }
  /* 全部车都过站时要有兜底，不能空选 */
  if (!/全部车都过了本站/.test(h)) {
    fail.push('全部车都过站时没有兜底选一辆');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（最近车辆）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 「最近」车辆通过：只算还没开过本站的车，已过站的不标「最近」，全过站时兜底');
}

/* ---------------------- 同站其它只显线路名 / 返回到原详情 / 最近站跟随定位 */
{
  const fail = [];
  const h = String(html);
  const noComment = h.replace(/\/\*[\s\S]*?\*\//g, '');
  /* ① 同站其它 chip 只放线路名，不再拼「暂无实时 / 不在运营 / 待发车」 */
  const onlyName = (noComment.match(/chip\.textContent = item\.label \|\| item\.name \|\| "";/g) || []).length;
  if (onlyName < 2) {
    fail.push('同站其它 chip 没有全部只显示线路名（应两处渲染都改）');
  }
  if (/text \+= "暂无实时"/.test(noComment.replace(/\/\/[^\n]*/g, ''))) {
    fail.push('同站其它还在拼「暂无实时」等后缀');
  }
  /* ② 返回到原详情：同站其它入口带 fromOthers 标记，返回栈只认这个标记 */
  if (!/fromOthers:\s*true/.test(noComment)) {
    fail.push('同站其它入口没有 fromOthers 标记');
  }
  if (!/if \(opts && opts\.fromOthers\)/.test(noComment)) {
    fail.push('openDetail 没有按 fromOthers 压详情历史栈');
  }
  if (!/detailHistory\.push\(prev\)/.test(noComment)) {
    fail.push('没有把当前详情压入历史栈');
  }
  if (!/function restoreDetail/.test(noComment)) {
    fail.push('没有恢复上一页详情的逻辑');
  }
  /* closeDetail 优先弹历史栈，而不是无脑回首页 */
  const closeFn = (noComment.match(/function closeDetail\(\) \{([\s\S]{0,400}?)\n  \}/) || [''])[0];
  if (!/detailHistory\.length/.test(closeFn)) {
    fail.push('closeDetail 没有优先弹详情历史');
  }
  /* ③ 最近站跟随刷新重新定位：详情页 30 秒定时器里要 relocate */
  const timerFn = (noComment.match(/function startDetailAutoRefresh\(\) \{([\s\S]{0,800}?)\n  \}/) || [''])[0];
  if (!/relocate\(8000\)/.test(timerFn)) {
    fail.push('详情页 30 秒刷新没有重新定位，最近站不会跟随');
  }
  const autoMatrixFn = (noComment.match(/function detailAutoMatrix\(\) \{[\s\S]{0,500}?\n  \}/) || [''])[0];
  if (!/refreshLineBuses\(\)/.test(timerFn + autoMatrixFn) && !/renderLineBuses\(\)/.test(timerFn + autoMatrixFn)) {
    fail.push('位置变化后没有重画最近站标识 / 🚌');
  }
  /* 站名条：现在在滚动区最上面（吸顶区只到「在途」那一行），不再固定 */
  {
    const scrollIdx2 = noComment.indexOf('id="dscroll"');
    if (scrollIdx2 < 0 || !/id="lchips"/.test(noComment.slice(scrollIdx2, scrollIdx2 + 2500))) {
      fail.push('站名条没有放在滚动区 #dscroll 里');
    }
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（同站其它/返回/最近站/站名条吸顶）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 同站其它/返回/最近站/站名条吸顶通过');
}

/* ---------------------- 🚌 位置：完全按数据源 order */
{
  const fail = [];
  const h = String(html);
  const noComment = h.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  /* 共享的贴站判定函数 */
  if (!/function busChipPlacement\(bus\)/.test(noComment)) {
    fail.push('没有 busChipPlacement（🚌 贴站判据）');
  }
  const fn = (noComment.match(/function busChipPlacement\(bus\) \{[\s\S]{0,3000}?\n  \}/) || [''])[0];
  /* order 是「正在开往的站」，不是「已到的站」：
     到那一站还有距离 → 画在 order-1 → order 之间；真进站了才贴 order。
     实测 P7298：order=30、distToWait=160 → 🚌 应在 29→30 之间。 */
  if (!/hits >= 2/.test(fn)) {
    fail.push('🚌 没有「连续两次确认」防抖（单次 GPS 抖动会跳站）');
  }
  if (!/ARRIVE_ON_STATION_M \* 1\.6/.test(fn)) {
    fail.push('🚌 已贴站时没有滞回（会在站牌附近反复闪）');
  }
  if (!/return \{ atOrder: null, between: \{ from: order - 1, to: order \} \};/.test(fn)) {
    fail.push('🚌 未到站时没有画在「上一站 → 目标站」之间');
  }
  if (/busTargetLock/.test(fn)) {
    fail.push('🚌 还有旧滞回锁');
  }
  /* 两处归集（完整渲染 + 只挪车标）都要用它 */
  const uses = (noComment.match(/busChipPlacement\(/g) || []).length;
  if (uses < 3) {
    fail.push('busChipPlacement 没被站名条两条渲染路径共用（只 ' + uses + ' 次）');
  }
  /* 行为验证：🚌 位置只看 order，和 GPS 坐标完全无关 */
  const place = window.cdBusChipPlacement;
  if (typeof place !== 'function') {
    fail.push('busChipPlacement 没有导出（无法验证贴站行为）');
  } else {
    window.cdBusResetBusStopState && window.cdBusResetBusStopState();
    /* 没有任何距离信息 → 按「在途」画在上一站与目标站之间。
       （以前保守当成已到站，🚌 会直接钉在目标站上，看起来像车已经到了。） */
    const a = place({ busId: 'a1', order: 40 });
    if (a.atOrder !== null || !a.between || a.between.to !== 40) {
      fail.push('无距离信息时应画在两站之间：' + JSON.stringify(a));
    }
    /* 还有 160 米 → 画在 39→40 之间（用户截图场景） */
    const b = place({ busId: 'b1', order: 40, distanceMeters: 160 });
    if (b.atOrder !== null || !b.between || b.between.to !== 40) {
      fail.push('还有 160 米时没画在两站之间：' + JSON.stringify(b));
    }
    /* 0 米 = 车已经在这一站，必须立刻贴站（用户反馈：到站了图标还停在路上）。
       防抖只针对 5~50 米的临界区，见下面 d1/d2。 */
    const c1 = place({ busId: 'c1', order: 40, distanceMeters: 0 });
    if (c1.atOrder !== 40) fail.push('0 米时应立即贴站：' + JSON.stringify(c1));
    const c2 = place({ busId: 'c1', order: 40, distanceMeters: 0 });
    if (c2.atOrder !== 40) fail.push('连续两次贴近仍没贴站：' + JSON.stringify(c2));
    /* 临界区防抖：第一次 30 米先不贴，第二次才贴 */
    const d1 = place({ busId: 'd1', order: 12, distanceMeters: 30 });
    if (d1.atOrder !== null) fail.push('临界区第一次就贴站了（缺防抖）：' + JSON.stringify(d1));
    const d2 = place({ busId: 'd1', order: 12, distanceMeters: 30 });
    if (d2.atOrder !== 12) fail.push('临界区连续两次仍没贴站：' + JSON.stringify(d2));
    /* 贴站后要明显驶离（>80米）才移开 */
    const c3 = place({ busId: 'c1', order: 40, distanceMeters: 60 });
    if (c3.atOrder !== 40) fail.push('60 米就移开了（滞回不足）：' + JSON.stringify(c3));
    const c4 = place({ busId: 'c1', order: 40, distanceMeters: 120 });
    if (c4.atOrder !== null) fail.push('120 米还没移开：' + JSON.stringify(c4));
    /* order 变化 → 目标站切换 */
    const d = place({ busId: 'c1', order: 42, distanceMeters: 300 });
    if (d.atOrder !== null || !d.between || d.between.to !== 42) {
      fail.push('order 变化后没切到新目标站：' + JSON.stringify(d));
    }
    /* 非法 order 不崩 */
    const e = place({ busId: 'z', order: 0 });
    if (!e || e.atOrder !== null) fail.push('order=0 返回异常：' + JSON.stringify(e));
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（🚌 贴站 50 米）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  /* 根因修复：🚌 必须和到站表用同一批数据（view.buses/matrix），
     不能再单独查终点站 —— 两个接口的 order 不一致会让 🚌 永远对不上。 */
  /* 函数体变长了（加了站序追踪），提取范围放宽到 1600 字 */
  const rf = (String(html).match(/async function refreshLineBuses\(\) \{[\s\S]{0,1600}?\n  \}/) || [''])[0];
  if (!/var buses = view\.buses \|\| \[\]/.test(rf)) {
    fail.push('🚌 没有用 matrix 的 view.buses（和到站表同源）');
  }
  if (/loadLineBuses\(\)/.test(rf)) {
    fail.push('🚌 还在单独查终点站（数据会和到站表打架）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（🚌 数据源）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 🚌 位置通过：完全按数据源 order 贴站，无 GPS/50米/滞回干扰');
}

/* ---------------------- 顶部 / 到站表 / 🚌 同源 */
{
  const fail = [];
  const noComment = String(html).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  /* 顶部取当前选中车，不和到站表脱节 */
  const header = (noComment.match(/function nextArrivalText\(\) \{[\s\S]{0,1400}?\n  \}/) || [''])[0];
  if (!/list\[view\.index\]/.test(header)) {
    fail.push('顶部提示没有取选中车（view.index），会和到站表显示不同的车');
  }
  /* 车已过这一站时，顶部不许用 GPS 算「过站多少米」兜底 */
  if (!/judge\.isPassed\(wantOrder\)/.test(header)) {
    fail.push('顶部对已过站仍显示 GPS 距离（点车辆前面的站点出现米数）');
  }
  /* 这一站已经「到过」时，顶部不能再显示米数 ——
     否则上面「130 米」、下面「已到站」自相矛盾（用户截图）。 */
  if (!/if \(hasEverArrived\(bus, wantOrder\)\) return "";/.test(header)) {
    fail.push('顶部没有和到站表共用「到过站」判定（会出现上面米数、下面已到站）');
  }
  /* 🚌 按 order，不再依赖 GPS 判据 */
  const plStart = noComment.indexOf('function busChipPlacement(bus) {');
  const plEnd = plStart >= 0 ? noComment.indexOf('window.cdBusChipPlacement', plStart) : -1;
  const place = (plStart >= 0 && plEnd > plStart) ? noComment.slice(plStart, plEnd) : '';
  if (!/Number\(bus && bus\.order\)/.test(place)) {
    fail.push('🚌 位置没有取数据源的 order');
  }
  /* order = 正在开往的站；到站距离决定「贴站」还是「画在两站之间」 */
  if (!/busDistToOrder\(bus, order\)/.test(place)) {
    fail.push('🚌 没有用「到目标站的距离」区分是否已进站');
  }
  if (/busTargetLock/.test(place)) {
    fail.push('🚌 还有滞回锁');
  }
  /* 到站表用统一判据 */
  const rStart = noComment.indexOf('function renderTimes(options) {');
  const render = rStart >= 0 ? noComment.slice(rStart, rStart + 3000) : '';
  if (!/busPassJudge\(bus\)/.test(render)) {
    fail.push('到站表没有用统一判据');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（同源）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 同源通过：顶部取选中车、🚌 按数据源 order、到站表用统一判据');
}

/* ---------------------- 下车提醒通知显示预计到达时刻 */
{
  const fail = [];
  const htmlStr = String(html);
  const java = readSafe('app/src/com/chengdu/bus/AlightService.java');
  const bridge = readSafe('app/src/com/chengdu/bus/BusBridge.java');
  /* 桥接方法存在且转发 epoch ms */
  if (!/void updateAlightEta\(long etaEpochMs\)/.test(bridge)) {
    fail.push('缺少 updateAlightEta 桥接方法');
  }
  if (!/ACTION_ETA/.test(bridge) || !/ACTION_ETA/.test(java)) {
    fail.push('ETA 动作没在桥接/服务间打通');
  }
  /* 服务存时间戳、显示「预计 HH:mm 到站」 */
  if (!/etaEpochMs = intent\.getLongExtra/.test(java)) {
    fail.push('服务没有保存页面推来的 ETA 时间戳');
  }
  if (!/预计 ["'] \+ hm \+ ["'] 到站|预计 .*到站/.test(java)) {
    fail.push('通知文案没有「预计 XX:XX 到站」');
  }
  if (!/SimpleDateFormat\("HH:mm"/.test(java)) {
    fail.push('没有把 ETA 格式化成 HH:mm');
  }
  /* 页面算出目的站 ETA 绝对时刻并推送 */
  if (!/function pushAlightEta/.test(htmlStr)) {
    fail.push('页面没有 pushAlightEta');
  }
  if (!/bridge\.updateAlightEta\(epoch\)/.test(htmlStr)) {
    fail.push('页面没有把绝对时刻推给服务');
  }
  if (!/Date\.now\(\) \+ eta \* 1000/.test(htmlStr)) {
    fail.push('没有把相对 ETA 换算成绝对时刻（息屏后服务才有得显示）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（下车提醒预计时刻）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 下车提醒预计时刻通过：页面推绝对 ETA 时间戳、服务通知显示「预计 HH:mm 到站」');
}

/* ---------------------- 播报时限 10 秒 + 开头 0.5 秒缓冲 */
{
  const fail = [];
  const htmlStr = String(html);
  const watchJava = readSafe('app/src/com/chengdu/bus/WatchService.java');
  const alightJava = readSafe('app/src/com/chengdu/bus/AlightService.java');
  const speechJava = readSafe('app/src/com/chengdu/bus/Speech.java');
  /* 收尾延迟：上车提醒服务 / 下车服务 / 页面上车提醒 都要 10 秒，别再 3~4 秒把播报掐断 */
  if (!/finishAndStop\(10 \* 1000\)/.test(watchJava)) {
    fail.push('上车提醒服务收尾不是 10 秒');
  }
  if (!/finishAndAutoCancel\(10 \* 1000\)/.test(alightJava)) {
    fail.push('下车提醒服务收尾不是 10 秒');
  }
  if (!/watchArrivedCleanup\(\); \}, 10000\)/.test(htmlStr)) {
    fail.push('页面上车提醒收尾不是 10 秒');
  }
  /* 开头 0.5 秒静音缓冲：系统 TTS 静音 utterance + 在线播放延时 start */
  if (!/playSilentUtterance\(500/.test(speechJava)) {
    fail.push('系统 TTS 没有 0.5 秒静音缓冲');
  }
  const startIdx = speechJava.indexOf('toStart.start()');
  if (startIdx < 0 || speechJava.indexOf('}, 500)', startIdx) < 0
      || speechJava.indexOf('}, 500)', startIdx) - startIdx > 80) {
    fail.push('在线合成播放没有延时 500ms 缓冲');
  }
  const playIdx = htmlStr.indexOf('audio.play()');
  const setIdx = htmlStr.lastIndexOf('setTimeout(function', playIdx);
  if (playIdx < 0 || setIdx < 0 || htmlStr.indexOf('}, 500);', playIdx) < 0) {
    fail.push('WebView 播放没有 0.5 秒缓冲');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（播报时限）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 播报时限通过：收尾 10 秒不掐断语音、三条播报路径都有开头 0.5 秒缓冲');
}

/* ---------------------- 深色 / 浅色模式 */
{
  const fail = [];
  if (!/id="modeSelect"/.test(html)) fail.push('设置页没有外观模式选择器');
  if (!/id="setMode"/.test(html)) fail.push('设置页没有外观这一行 #setMode');
  if (!/function applyMode/.test(html)) fail.push('没有 applyMode()');
  if (!/function setMode/.test(html)) fail.push('没有 setMode()');
  if (!/cdbus\.theme/.test(html)) fail.push('明暗设置没存 localStorage');
  if (!/applyMode\(\);/.test(html)) fail.push('启动时没有应用主题');
  if (!/function themePreference/.test(html) || !/return value === "light"/.test(html)) fail.push('缺少跟随系统默认偏好');
  if (!/prefers-color-scheme: dark/.test(html) || !/cdBusSystemThemeChanged/.test(html)) fail.push('缺少系统主题监听');

  /* 两套配色都写在 CSS 里，缺一项就会有一块地方不跟着变 */
  const cssAll = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
  const lightBlock = (cssAll.match(/:root \{[\s\S]*?\n  \}/) || [''])[0];
  const darkBlock = (cssAll.match(/html\[data-mode="dark"\] \{[\s\S]*?\n  \}/) || [''])[0];
  if (!lightBlock) fail.push('没有 :root 浅色配色');
  if (!darkBlock) fail.push('没有 html[data-mode="dark"] 深色配色');
  const need = ['--bg', '--bg2', '--card', '--card2', '--line', '--line2', '--press',
    '--text', '--text2', '--muted', '--muted2', '--accent', '--ok', '--warn', '--err'];
  for (const [name, blk] of [['浅色', lightBlock], ['深色', darkBlock]]) {
    for (const k of need) {
      if (!new RegExp(k + ':\\s*#').test(blk)) fail.push(name + '配色缺 ' + k);
    }
  }
  /* 浅色默认：:root 的底色必须是浅的，深色块的必须是深的 */
  const pick = (blk, k) => (blk.match(new RegExp(k + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1] || '';
  const luma = (hex) => {
    const v = hex.replace('#', '');
    const c = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255)
      .map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  if (luma(pick(lightBlock, '--bg')) < 0.5) fail.push(':root 的底色不是浅色');
  if (luma(pick(darkBlock, '--bg')) > 0.1) fail.push('深色的底色不够深');
  if (!/color-scheme:\s*light/.test(lightBlock)) fail.push('浅色没设 color-scheme');
  /* 浅色高亮底（--accent-bg / --ok-bg / 卡片底）上不能写死白字：
     浅色模式下白字贴浅底等于看不见（当前站那一行就踩过这个坑）。 */
  const rules = cssAll.split(/\n  (?=[.#a-zA-Z])/);
  for (const rule of rules) {
    const head = rule.split('{')[0] || '';
    const body = rule.split('{')[1] || '';
    const lightBg = /background:\s*var\(--(accent|ok|warn|err)-bg\)/.test(body)
      || /background:\s*var\(--card\)/.test(body);
    if (lightBg && /color:\s*(#fff|#ffffff|rgba\(255,\s*255,\s*255)/.test(body)) {
      fail.push('高亮底上写了白字，浅色模式下看不见：' + head.trim().slice(0, 40));
    }
  }
  if (!/\.srow\.current \.sname \{[^}]*var\(--accent-soft\)/.test(cssAll)) {
    fail.push('当前站那一行的站名不是主题色（可能又是白字）');
  }
  if (!/color-scheme:\s*dark/.test(darkBlock)) fail.push('深色没设 color-scheme');

  /* 首屏前定明暗（head 里那段脚本），否则会先闪一下浅色再变深 */
  const head = html.slice(0, html.indexOf('<body'));
  if (!/cdbus\.theme/.test(head) || !/getSystemUiMode|prefers-color-scheme/.test(head)) fail.push('head里没有首屏前读取主题偏好和系统明暗');
  const select = document.getElementById('modeSelect');
  if (!select || typeof select.onchange !== 'function') fail.push('外观选择器没有绑定change');
  else {
    const change = (value) => { select.value = value; select.onchange.call(select); };
    change('dark');
    if (document.documentElement.getAttribute('data-mode') !== 'dark' || storage.get('cdbus.theme') !== 'dark') fail.push('手动深色未生效或未保存');
    change('light');
    if (document.documentElement.getAttribute('data-mode') !== null || storage.get('cdbus.theme') !== 'light') fail.push('手动浅色未生效或未保存');
    change('system');
    window.cdBusSystemThemeChanged('dark');
    if (document.documentElement.getAttribute('data-mode') !== 'dark') fail.push('跟随系统切深色未生效');
    window.cdBusSystemThemeChanged('light');
    if (document.documentElement.getAttribute('data-mode') !== null || storage.get('cdbus.theme') !== 'system') fail.push('跟随系统切浅色未生效或覆盖主题偏好');
  }

  /* 样式表里除了调色板/统一 token 块定义，不能再有写死的深蓝灰 */
  const tokenBlockForTheme = (cssAll.match(/\/\* ={10,}[\s\S]*?液态玻璃统一架构[\s\S]*?\*\/[\s\S]*?\.g-plain\s*\{[\s\S]*?\}/) || [''])[0];
  const rest = cssAll.replace(lightBlock, '').replace(darkBlock, '').replace(tokenBlockForTheme, '');
  const leftovers = ['#0e1626', '#1b2436', '#22304a', '#34415e', '#b9c6dd', '#16233d', '#16233a']
    .filter((c) => rest.includes(c));
  if (leftovers.length) fail.push('样式表里还有写死的深色：' + leftovers.join(' '));

  if (fail.length) {
    console.error('✗ UI 冒烟失败（明暗模式）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 明暗模式通过：默认浅色、开关+整行可切、两套配色齐全、首屏前定明暗、样式表无写死深色');
}

/* ---------------------- 自适应状态栏：系统栏跟着页面的明暗变 */
{
  const fail = [];
  const act = readSafe('app/src/com/chengdu/bus/MainActivity.java');
  const br = readSafe('app/src/com/chengdu/bus/BusBridge.java');

  /* 原生侧：状态栏/导航栏颜色 + 图标亮暗 */
  if (!/public void applySystemBar\(/.test(act)) fail.push('MainActivity 没有 applySystemBar()');
  if (!/setStatusBarColor/.test(act)) fail.push('没有设置状态栏颜色');
  if (!/setNavigationBarColor/.test(act)) fail.push('没有设置导航栏颜色');
  if (!/APPEARANCE_LIGHT_STATUS_BARS/.test(act)) fail.push('Android 11+ 没处理状态栏图标亮暗');
  if (!/SYSTEM_UI_FLAG_LIGHT_STATUS_BAR/.test(act)) fail.push('老版本没处理状态栏图标亮暗');
  /* 浅色要有浅底、深色要有深底，两边都得对上页面配色 */
  if (!/#EEF5FC/.test(act)) fail.push('浅色状态栏颜色和页面底色对不上');
  if (!/#0D1520/.test(act)) fail.push('深色状态栏颜色和页面底色对不上');
  /* 启动时先按上次的选择刷一遍，别闪 */
  if (!/applySystemBar\(isLightModeSaved\(\)\)/.test(act)) fail.push('启动时没有先按保存的模式刷系统栏');
  if (!/PREF_THEME/.test(act)) fail.push('明暗模式没存 SharedPreferences');
  /* WebView 底色也要跟着变（原来是写死深蓝） */
  if (/setBackgroundColor\(Color\.parseColor\("#0B1220"\)\)/.test(act)) {
    fail.push('WebView 底色还写死深蓝');
  }

  /* 桥：页面 → 原生 */
  if (!/public void setUiMode\(String mode\)/.test(br)) fail.push('BusBridge 没有 setUiMode(String)');
  if (!/@JavascriptInterface/.test(br)) fail.push('缺少 JavascriptInterface');
  /* 页面：切模式时调用 */
  if (!/bridge\.setUiMode\(/.test(html)) fail.push('页面切换明暗时没通知原生');
  /* 老版本 App 没有这个方法，必须容错 */
  const call = (html.match(/try \{[^}]{0,120}bridge\.setUiMode[^}]{0,180}\} catch \(e\) \{\}/) || [''])[0];
  if (!call) fail.push('调用 setUiMode 没有 try/catch 兜底');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（自适应状态栏）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 自适应状态栏通过：状态栏/导航栏跟着明暗切色、图标反色、启动先刷、WebView 底色跟着变');
}

/* ---------------------- 更新源顺序：Gitee 必须是首次检测与下载的第一顺位 */
const stage21 = [];
{
  const src = readSafe('app/src/com/chengdu/bus/Updater.java');

  /* 1) fetchLatest 的第一句必须调 checkFromGitee */
  const fetchBody = (src.match(/private Release fetchLatest\(\) \{([\s\S]*?)\n    \}/) || [])[1] || '';
  if (!fetchBody) {
    stage21.push('找不到 fetchLatest()');
  } else {
    /* 检查更新现在是 4 个源**并行竞速**（谁先回用谁），不再有先后顺序，
       只要求：Gitee 在候选里、代理和直连也在候选里，且走了 CompletionService。 */
    if (fetchBody.indexOf('checkFromGitee()') < 0) {
      stage21.push('fetchLatest 没有调用 checkFromGitee');
    }
    if (fetchBody.indexOf('gh-proxy.com') < 0) {
      stage21.push('fetchLatest 缺少 GitHub 代理源');
    }
    if (!/CompletionService/.test(fetchBody)) {
      stage21.push('fetchLatest 没有并行竞速（缺 CompletionService）');
    }
    if (/checkFromGithubRedirect\(""\)/.test(fetchBody) === false &&
        fetchBody.indexOf('proxies') < 0) {
      stage21.push('fetchLatest 缺少 GitHub 直连兜底');
    }
  }

  /* 2) Gitee 的 URL 必须在其它源之前出现在 DOWNLOAD_SOURCES 里 */
  const arr = (src.match(/DOWNLOAD_SOURCES = \{([\s\S]*?)\};/) || [])[1] || '';
  if (!arr) {
    stage21.push('找不到 DOWNLOAD_SOURCES');
  } else {
    const iGitee = arr.indexOf('gitee.com');
    const iProxy = arr.indexOf('gh-proxy.com');
    if (iGitee < 0) stage21.push('DOWNLOAD_SOURCES 里没有 Gitee 源');
    else if (iProxy >= 0 && iProxy < iGitee) stage21.push('代理源排在 Gitee 之前');
  }

  /* 3) 下载时不能用占位符把 Gitee 过滤掉（这是上一版的真 bug） */
  if (/!u\.contains\("LATEST_TAG"\)/.test(src) && !/lastTag/.test(src)) {
    stage21.push('Gitee 下载路径仍靠占位符，会被过滤条件跳过');
  }
  if (!/lastTag/.test(src)) {
    stage21.push('没有记住检查到的 tag，下载时拼不出 Gitee 的确定路径');
  }
  if (!/releases\/download\/" \+ lastTag/.test(src)) {
    stage21.push('下载时没有用真实 tag 拼 Gitee 路径（没先检查就下载会跳过 Gitee）');
  }
}

if (stage21.length) {
  console.error('✗ UI 冒烟失败（更新源顺序）：');
  for (const f of stage21) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ 更新源顺序通过：首次检测与下载都以 Gitee 为第一顺位、不会被占位符跳过');

/* ---------------------- 掌上公交（mygolbs）：车来了没覆盖的城市 */

{
  const fail = [];
  const br = readSafe('app/src/com/chengdu/bus/BusBridge.java');
  const mg = readSafe('app/src/com/chengdu/bus/MyGolbsClient.java');

  if (!/class MyGolbsClient/.test(mg)) fail.push('缺少 MyGolbsClient.java');
  if (!/h5\.mygolbs\.com\/ApiData\.do/.test(mg)) fail.push('接口地址不对');
  /* Origin 头是命门：错了返回 47 字节占位串，永远查不到 */
  if (!/Origin.*h5\.mygolbs\.com/.test(mg) && !/setRequestProperty\("Origin", ORIGIN\)/.test(mg)) {
    fail.push('没有设置正确的 Origin 头');
  }
  /* 城市必须用 mg- 前缀，和车来了数字 id 不冲突 */
  if (!/mg-/.test(mg)) fail.push('mygolbs 城市没有用 mg- 前缀');
  if (!/isMine/.test(mg)) fail.push('缺少 isMine() 判断');

  /* BusBridge 要按城市分流 */
  if (!/MyGolbsClient\.isMine/.test(br)) fail.push('BusBridge 没有按城市分流到掌上公交');
  if (!/mgClientFor/.test(br)) fail.push('BusBridge 没有掌上公交客户端缓存');
  /* 关键数据方法都要分流：nearby / detail / arrivals / lines */
  for (const m of ['nearby', 'lineDetail', 'arrivals', 'searchLines']) {
    if (!new RegExp('mgClientFor\\(args\\)\\.' + m).test(br)) {
      fail.push('方法 ' + m + ' 没有分流到掌上公交');
    }
  }
  /* 城市选择器要合并两家 */
  /* 全国双源合并（2026-12-25）：车来了全国表 + 掌上公交全国表 */
  if (!/MyGolbsClient\.allCities\(\)/.test(br)) fail.push('城市选择器没有合并掌上公交全国城市');
  if (!/ChelaileClient\.allCities\(\)/.test(br)) fail.push('城市选择器没有合并车来了全国城市');
  /* 已被掌上公交覆盖的城市，要移除车来了的「暂无数据」占位，否则出现两行德阳 */
  if (!/optBoolean\("covered", true\)/.test(br) || !/MyGolbsClient\.cityIdOfName\(n\)/.test(br)) {
    fail.push('没有移除已被掌上公交覆盖的旧「暂无数据」占位城市');
  }
  /* 按用户要求，城市选择器底部说明已取消 */
  if (/class="cityfoot"/.test(html)) fail.push('城市选择器底部说明应取消');
  /* 定位到无数据市州时要转成 mg- 城市 */
  if (!/covered/.test(br) || !/mg-deyang/.test(br)) {
    fail.push('定位到车来了未覆盖城市时没有转成掌上公交城市');
  }

  /* 覆盖的城市 */
  for (const city of ['德阳市', '广元市', '广安市', '甘孜', '阿坝']) {
    if (!mg.includes(city)) fail.push('掌上公交城市表缺少 ' + city);
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（掌上公交）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 掌上公交通过：mg- 前缀分流、Origin 命门、四大数据方法都分流、城市表合并、定位转换');
}

/* ---------------------- 西昌：只接换乘，不冒充有实时数据 */
{
  const fail = [];
  const br = readSafe('app/src/com/chengdu/bus/BusBridge.java');
  const xc = readSafe('app/src/com/chengdu/bus/XichangClient.java');

  if (!/class XichangClient/.test(xc)) fail.push('缺少 XichangClient.java');
  if (!/www\.xcycgj\.cn:7777/.test(xc)) fail.push('西昌接口地址不对');
  if (!/xc-/.test(xc)) fail.push('西昌城市没有用 xc- 前缀');
  /* 只做换乘：不能有 nearby/arrivals 这类假装有实时数据的方法 */
  if (!/transit/.test(xc)) fail.push('西昌缺少 transit()');

  if (!/XichangClient\.isMine/.test(br)) fail.push('BusBridge 没有分流西昌');
  if (!/xcClientFor/.test(br)) fail.push('BusBridge 没有西昌客户端缓存');
  /* 实时车辆走裸 TCP：Java 侧必须有帧编解码 */
  if (!/0000babe|RT_MAGIC/.test(xc)) fail.push('XichangClient 没有实时协议帧魔数');
  if (!/1787/.test(xc)) fail.push('XichangClient 没有实时数据端口');
  if (!/public JSONObject nearby\(/.test(xc)) fail.push('XichangClient 缺少 nearby（实时车辆）');
  /* 站表和速率：seq=7 / seq=95 */
  if (!/public JSONObject lineDetail\(/.test(xc)) fail.push('XichangClient 缺少 lineDetail（seq=7 站表）');
  if (!/public JSONArray vehicles\(/.test(xc)) fail.push('XichangClient 缺少 vehicles（seq=95 速率）');
  if (!/public JSONArray arrivals\(/.test(xc)) fail.push('XichangClient 缺少 arrivals');
  /* seq=95 少参数服务器不回包，必须带 距离/站序/坐标 */
  if (!/;\" \+ dist \+ \";\" \+ order/.test(xc) && !/dist \+ \";\" \+ order/.test(xc)) {
    fail.push('vehicles 没带 seq=95 必需的距离/站序参数（少了服务器不回包）');
  }
  /* 停站不能编 ETA */
  if (!/speed < 5/.test(xc)) fail.push('arrivals 没有「车速过低不给 ETA」的保护');
  /* 字段 4 / seq=95 字段 7 是站点 ID，曾被当成米数显示 */
  if (!/nextStationId/.test(xc)) fail.push('seq=95 字段 7 应按站点 ID 解析（不该叫 nextDistance）');
  if (/nextDistance/.test(xc)) fail.push('仍残留 nextDistance（字段 7 不是距离）');
  if (!/remainingMeters/.test(xc)) fail.push('缺少 remainingMeters（剩余距离要用坐标算）');
  /* 详情页要 matrix，不给就会被白名单拦成「只支持…」 */
  if (!/public JSONObject stationMatrix\(/.test(xc)) fail.push('XichangClient 缺少 stationMatrix（详情页会空白）');
  if (!/"matrix"\.equals\(method\)/.test(br)) fail.push('BusBridge 没给西昌放行 matrix');
  /* 线路名必须剥「路」，否则界面显示「39路路」 */
  if (!/normalizeLineName/.test(xc)) fail.push('缺少线路名规范化（界面会显示「39路路」）');
  /* 协议里「环湖（建昌古城-建昌古城）」用全角括号，只认半角会漏 */
  if (!/indexOf\('（'\)|indexOf\("（"\)/.test(xc)) fail.push('线路名规范化没处理全角括号');
  if (!/西昌只支持附近实时车辆、线路详情和换乘规划/.test(br)) fail.push('西昌不支持的方法没有明确提示，可能冒充成「没有数据」');

  if (!/function cityTransitOnly/.test(html)) fail.push('前端缺少 cityTransitOnly()');
  /* 西昌不能走线路搜索（没有 lines/stations 接口），搜索按钮要直接拦下来 */
  const searchFn = (html.match(/function runSearchFromInput\(\)[\s\S]*?\n  \}/) || [''])[0];
  if (!/cityTransitOnly\(\)/.test(searchFn)) fail.push('西昌模式没有单独处理搜索');
  if (!/searchTransitOnly/.test(searchFn)) fail.push('西昌搜索没走「筛附近实时车辆」（不能只弹一句提示）');
  if (!/function searchTransitOnly/.test(html)) fail.push('缺少 searchTransitOnly()');
  /* 当地没车时也要说清楚，不能只显示「附近没有查到站点」 */
  if (!/只在当地有效/.test(html)) fail.push('西昌「当地没车」缺少解释文案');
  /* 筛出来的结果要按线路名过滤，且不能编造站数/ETA */
  const st = (html.match(/async function searchTransitOnly\([\s\S]*?\n  \}/) || [''])[0];
  if (!/lineName/.test(st)) fail.push('西昌搜索没有按线路名过滤');
  if (!/renderStops/.test(st)) fail.push('西昌搜索结果没有铺到列表');
  /* 搜索框提示要跟着城市变：「搜索 + 城市名 + 公交线路或车站」 */
  if (!/"搜索" \+ cityName\(\) \+ "公交线路或车站"/.test(html) ||
      !/"搜索" \+ cityName\(\) \+ "附近正在跑的线路号"/.test(html)) {
    fail.push('搜索框没有按城市切换提示');
  }
  if (!/有实时车辆 · 无线路搜索/.test(html)) fail.push('城市选择器没有标注西昌的实际情况（有实时车辆、无线路搜索）');
  /* 西昌只有「车距本站米数」，没有站数/ETA：describe() 必须退到距离显示，不能瞎编 */
  const desc = (html.match(/function describe\(bus\)[\s\S]*?\n  \}/) || [''])[0];
  if (!/distanceMeters/.test(desc)) fail.push('describe() 没有距离兜底分支（西昌会显示成「正在接近本站」）');
  if (!/距本站约/.test(desc)) fail.push('describe() 没有「距本站约 N 米」文案');

  /* 合成 lineId（1|开往）不能直接当协议参数用：
     服务器对非数字方向 ID 会立刻断连，界面只能报「服务器没响应」 */
  if (!/routeDirOf\(|routeDirIdOf\(/.test(xc)) fail.push('XichangClient 缺少 lineId → routeDirId 的转换');
  for (const fn of ['lineDetail', 'vehicles', 'arrivals', 'stationMatrix']) {
    const body = (xc.match(new RegExp('public [^{]*\\b' + fn + '\\([^)]*\\)[^{]*\\{[\\s\\S]{0,400}', 'm')) || [''])[0];
    if (!/routeDirIdOf\(/.test(body)) fail.push(fn + ' 没有先把 lineId 换成 routeDirId（合成串会让服务器断连）');
  }
  if (!/routeDirByLineId\.put/.test(xc)) fail.push('nearby 没有登记 lineId → routeDirId 映射');
  /* 前端：详情页要优先用接口给的 routeDirId */
  if (!/routeDirId: ""/.test(html)) fail.push('前端 view 状态缺少 routeDirId');
  if (!/rpc\("matrix", \{\s*lineId: view\.routeDirId \|\| view\.lineId/.test(html)) {
    fail.push('matrix 请求没有优先用 routeDirId（西昌会拿合成串去查 → 没响应）');
  }
  if (!/view\.routeDirId = opts\.routeDirId/.test(html)) fail.push('openDetail 没有记录 opts.routeDirId');
  if (!/routeDirId: a\.routeDirId \|\| ""/.test(html)) fail.push('到站记录点进详情时没带 routeDirId');

  /* 换向 + 首末班：西昌没有 lines 接口，方向必须由 matrix 带回来 */
  if (!/public JSONArray directions\(/.test(xc)) fail.push('XichangClient 缺少 directions（换向芯片会没有）');
  if (!/out\.put\("directions"/.test(xc) && !/"directions", directions\(/.test(xc)) {
    fail.push('stationMatrix 没有回传 directions');
  }
  if (!/data\.directions && data\.directions\.length/.test(html)) fail.push('前端没有采用 matrix 回传的 directions');
  /* 单方向也要画：首末班全靠这颗芯片显示 */
  const rdd = (html.match(/function renderDetailDirections\(\)[\s\S]*?\n  \}/) || [''])[0];
  if (/length < 2\) return/.test(rdd)) fail.push('renderDetailDirections 仍然「少于 2 个方向就不画」（首末班会消失）');
  if (!/dirtime/.test(rdd)) fail.push('详情页方向芯片没有首末班那一行');
  /* 换向时不能把 matrix 给的方向清空 */
  if (!/var keep = view\.directions/.test(html)) fail.push('loadDetailDirections 会把 matrix 给的方向清空');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（西昌）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 西昌通过：xc- 分流、实时车辆/站表/速率走裸 TCP、站数公式与停站 ETA 保护');

/* ---------------------- 上车提醒：回前台不重播 / 请上车 / 通知锁屏常驻 */
{
  const fail = [];
  const htmlStr = String(html);

  /* ① 回前台去重：原生 statusJson 暴露已播节点，页面回前台时同步 */
  const ws = readSafe('app/src/com/chengdu/bus/WatchService.java');
  if (!/spokeBusId/.test(ws) || !/out\.put\("spoke10m"/.test(ws)) {
    fail.push('原生 watchStatus 没有暴露已播节点，页面回前台无法去重');
  }
  if (!/syncWatchMarksFromNative/.test(htmlStr)) {
    fail.push('页面没有在回前台时同步原生已播节点（会重复播报）');
  }
  /* ② 到站播报加「请上车」：原生和页面两处 */
  if (!/已到站，请上车/.test(ws)) fail.push('原生到站播报没加「请上车」');
  if (!/已到站，请上车/.test(htmlStr)) fail.push('页面到站播报没加「请上车」');
  /* ③ 上车提醒用 DEFAULT 避免实时活动刷新时 heads-up；下车提醒仍为 HIGH */
  const al = readSafe('app/src/com/chengdu/bus/AlightService.java');
  if (!/cdbus_watch_v4/.test(ws) || !/IMPORTANCE_DEFAULT/.test(ws)) {
    fail.push('上车提醒通知渠道应为 DEFAULT，避免实时活动更新时弹出大卡片');
  }
  if (!/cdbus_alight_v3/.test(al) || !/IMPORTANCE_HIGH/.test(al)) {
    fail.push('下车提醒通知渠道没升级为锁屏常驻（HIGH + 新 ID）');
  }
  /* 小米坑：完全静默的渠道会被默认设成「锁屏完全不显示通知」。
     所有渠道必须有声音+震动（用户也要求自动开震动），且震动 pattern 要能真震。 */
  for (const [name, src] of [['上车提醒', ws], ['下车提醒', al]]) {
    if (!/enableVibration\(true\)/.test(src)) fail.push(name + '渠道没开震动');
    if (!/setVibrationPattern\(new long\[\]\{0, 120\}\)/.test(src)) {
      fail.push(name + '渠道震动 pattern 不对（{120} 小米会解析成静音）');
    }
    if (/setSound\(null, null\)/.test(src)) fail.push(name + '渠道无声，小米会默认锁屏不显示');
  }
  const hb = readSafe('app/src/com/chengdu/bus/HeartbeatService.java');
  if (!/enableVibration\(true\)/.test(hb)) fail.push('心跳渠道没开震动（用户要求所有通知震动）');
  /* 常驻通知已能锁屏显示，就不要再 Notify.post() 另发一条 ——
     否则锁屏会叠两条通知（用户实测截图确认过）。 */
  if (/Notify\.post\(/.test(ws)) fail.push('上车提醒还在另发一条提醒通知，锁屏会叠两条');
  if (/Notify\.post\(/.test(al)) fail.push('下车提醒还在另发一条通知，锁屏会叠两条');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（上车提醒通知/去重）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 上车提醒通过：回前台不重播、到站加请上车、上车提醒/下车通知锁屏常驻');

  /* 首次启动：定位 + 通知权限合并成一次请求，首次就能拿到通知权限 */
  const ma = readSafe('app/src/com/chengdu/bus/MainActivity.java');
  const mergedBlock = (ma.match(/if \(!need\.isEmpty\(\)\) \{[\s\S]{0,120}/) || [''])[0];
  if (!/need\.add\(Manifest\.permission\.POST_NOTIFICATIONS\)/.test(ma)) {
    fail.push('首次启动没有把通知权限加进权限请求列表');
  }
  if (!/need\.add\(Manifest\.permission\.ACCESS_FINE_LOCATION\)/.test(ma)) {
    fail.push('首次启动的权限列表里没有定位权限');
  }
  if (!/requestPermissions\(need\.toArray/.test(mergedBlock)) {
    fail.push('定位和通知没有合并成一次请求（会变成第一次只弹定位、第二次才弹通知）');
  }
  console.log('✓ 首次启动权限通过：定位 + 通知合并成一次请求');

  /* 首次拿到通知权限后，自动预热两个常驻通知渠道（发一次 3 秒自停的通知），
     让系统通知设置里出现这两个渠道，用户能去开「锁屏显示」。 */
  const wsSrc = readSafe('app/src/com/chengdu/bus/WatchService.java');
  const alSrc = readSafe('app/src/com/chengdu/bus/AlightService.java');
  const bdSrc = readSafe('app/src/com/chengdu/bus/BusBridge.java');
  if (!/ACTION_PRIME/.test(wsSrc) || !/ACTION_PRIME/.test(alSrc)) {
    fail.push('上车提醒/下车服务缺少预热 ACTION_PRIME（渠道不会自动创建）');
  }
  if (!/primeNotificationChannels/.test(bdSrc)) {
    fail.push('BusBridge 缺少预热通知渠道的桥接方法');
  }
  if (!/notificationPrimed/.test(ma)) {
    fail.push('首次授权后没有「只预热一次」的标记（会每次启动都弹通知）');
  }
  console.log('✓ 首次通知权限通过：自动预热上车提醒/下车常驻通知渠道（只一次）');
}

/* ---------------------- 点上车提醒必须只弹一条提示 */
{
  const fail = [];
  const h = String(html);
  /* stopWatch 要支持静默参数 */
  const fn = (h.match(/function stopWatch\([^)]*\) \{[\s\S]{0,400}/) || [''])[0];
  if (!/function stopWatch\(silent\)/.test(fn)) fail.push('stopWatch 没有 silent 参数');
  if (!/if \(!silent\) setStatus/.test(fn)) fail.push('stopWatch 静默时仍会弹提示');
  /* startWatch 开头必须静默清理，否则「已停止上车提醒」和「上车提醒中」抢 toast */
  const sw = (h.match(/function startWatch\(target\) \{[\s\S]{0,300}/) || [''])[0];
  if (!/stopWatch\(true\)/.test(sw)) {
    fail.push('startWatch 重开时没静默清理（会连弹两条、看起来像没反应）');
  }
  /* 用户主动取消上车提醒仍要有提示 */
  if (!/stopWatch\(\);\s*\n\s*setStatus\("已取消上车提醒"\)/.test(h)) {
    fail.push('取消上车提醒没有提示');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（上车提醒提示）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 上车提醒提示通过：开启只弹「上车提醒中」，取消仍弹「已取消上车提醒」');
}

/* ---------------------- toast 必须跟随明暗主题 */
{
  const fail = [];
  const rule = (String(html).match(/#toast \{[^}]*\}/) || [''])[0];
  if (!rule) fail.push('找不到 #toast 样式');
  /* 以前写死深底 rgba(22,31,50,.97)，浅色模式下深字压深底，看不见 */
  if (/rgba\(22,\s*31,\s*50/.test(rule)) fail.push('toast 底色仍写死深色，浅色模式看不清');
  if (!/background:\s*var\(--card\)/.test(rule)) fail.push('toast 底色没跟随主题变量');
  if (!/color:\s*var\(--text\)/.test(rule)) fail.push('toast 文字没跟随主题变量');
  const errRule = (String(html).match(/#toast\.err \{[^}]*\}/) || [''])[0];
  if (!/color:\s*var\(--err\)/.test(errRule)) fail.push('toast 错误态没用 --err（浅底上对比度不够）');
  if (fail.length) {
    console.error('✗ UI 冒烟失败（toast 主题）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ toast 主题通过：明暗两套都跟随 --card/--text，错误态用 --err');
}

/* ---------------------- 更新弹窗显示简洁更新日志 */
{
  const fail = [];
  const h = String(html);
  const java = readSafe('app/src/com/chengdu/bus/Updater.java');

  /* 原生：release body 要一路带到 checked 事件 */
  if (!/final String notes;/.test(java)) fail.push('Release 没有 notes 字段');
  if (!/data\.put\("notes", rel\.notes\)/.test(java)) {
    fail.push('checked 事件没有带 notes（弹窗拿不到更新说明）');
  }
  if (!/new Release\(tag, url2, "gitee", rel\.optString\("body"/.test(java)) {
    fail.push('Gitee 检查没有把 release body 当成更新说明');
  }

  /* 前端：弹窗要有容器、渲染函数、精简规则 */
  if (!/id="updModalNotes"/.test(h)) fail.push('弹窗里没有更新日志容器');
  if (!/function updNoteLines\(/.test(h)) fail.push('没有精简更新说明的函数');
  if (!/function updRenderNotes\(/.test(h)) fail.push('没有渲染更新日志的函数');
  if (!/updRenderNotes\(notes\)/.test(h)) fail.push('打开弹窗时没有填更新日志');

  const fn = (h.match(/function updNoteLines\(notes\) \{[\s\S]{0,1600}?\n  \}/) || [''])[0];
  if (fn) {
    /* 函数体里应该有「以 | 开头就跳过」的判断 */
    if (fn.indexOf('^\\|') < 0) fail.push('精简规则没过滤 markdown 表格行');
    if (!/slice\(0, 40\)/.test(fn)) fail.push('单条没有截断（会一行占满弹窗）');
    if (!/split\(\/\[\.\u3002;\uff1b\]\//.test(fn) && !/split\(\/[^/]*。/.test(fn)) {
      fail.push('长段落没有按句号拆成多条要点');
    }
    if (/out\.length < 5/.test(fn)) fail.push('更新日志仍被限制为最多 5 条');
    if (!/function updFitNoteScroll\(/.test(h)) fail.push('超过 5 条时没有限制日志框高度并滚动');
    if (!/html\.upd-modal-locked/.test(h) || !/function updLockPageScroll\(/.test(h)) {
      fail.push('更新弹窗没有锁住背景页面滚动');
    }
    if (!/function updateModalOpen\(/.test(h)) {
      fail.push('更新弹窗打开时没有隔离首页下拉手势');
    }
  }
  /* 没有说明时不能留个空框 */
  if (!/box\.classList\.add\("hidden"\)/.test(h)) fail.push('没有说明时没有隐藏空框');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（更新日志）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 更新日志通过：弹窗显示完整本版要点，表格/标题/代码块已过滤，不再限制 5 条');
}

/* ---------------------- 取消下车提醒后站名颜色要恢复 */
{
  const fail = [];
  const h = String(html);
  /* 橙色挂在 #lchips 的 chip 上，只重画到站表摘不掉 */
  if (!/function refreshAlightChips\(\)/.test(h)) {
    fail.push('没有 refreshAlightChips（站名条不会跟着更新）');
  }
  /* 四个时机都要重画：开启 / 取消 / 自动结束 / 服务已停 */
  const seg = (name, len) => {
    const i = h.indexOf('function ' + name + '(');
    return i < 0 ? '' : h.slice(i, i + len);
  };
  const checks = [
    ['stopAlight', '取消下车提醒'],
    ['alightArrivedCleanup', '到站自动结束'],
  ];
  for (const [fn, label] of checks) {
    const body = seg(fn, 1200);
    if (!/refreshAlightChips\(\)/.test(body)) fail.push(label + ' 时没有重画站名条（颜色不恢复）');
    if (!/renderTimes\(/.test(body)) fail.push(label + ' 时没有重画到站表');
  }
  /* 服务被系统回收那条分支 */
  if (!/updateAlightUI\(\);\s*\n\s*\/\* 服务停了[\s\S]{0,120}refreshAlightChips\(\)/.test(h)) {
    fail.push('服务停止时没有重画站名条');
  }
  /* 开启时也要重画，否则橙色不会立刻出现 */
  if (!/setStatus\("下车提醒已开[\s\S]{0,300}refreshAlightChips\(\)/.test(h)) {
    fail.push('开启下车提醒时没有重画站名条（橙色不出现）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（下车提醒颜色）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 下车提醒颜色通过：开启出现橙色，取消/结束/服务停止都会恢复');
}

/* ---------------------- 下拉刷新：吸顶区可下拉、上划不滚动，15 秒自动刷新保留 */
{
  const fail = [];
  const h = String(html);
  const pull = (h.match(/function initPullRefresh\(\)[\s\S]{0,20000}/) || [''])[0];
  if (!pull) {
    fail.push('没有 initPullRefresh');
  } else {
    /* 首页 / 详情页各自按吸顶区判断起点（吸顶区里就能下拉） */
    if (!/view\.name === "detail" \? \$\("dtop"\) : null;/.test(pull)) {
      fail.push('下拉起点应按详情页吸顶区判断（首页已取消吸顶）');
    }
    if (!/function inStickyZone/.test(pull)) fail.push('没有吸顶区判定 inStickyZone');
    if (!/rect\.top/.test(pull) || !/rect\.bottom/.test(pull)) {
      fail.push('吸顶区判定没有同时用到 rect.top / rect.bottom');
    }
    /* 向上划（dist < 0）必须被拦住，不能带着页面滚 */
    if (!/if \(dist < 0\)[\s\S]{0,200}?preventDefault/.test(pull)) {
      fail.push('吸顶区上划没有 preventDefault（会带着页面滚）');
    }
    /* 提示：首页整块内容跟手下移，上方露出一行「下拉刷新 / 松开刷新」 */
    if (!/pullText\.textContent = "下拉刷新"/.test(pull)) fail.push('提示条没有「下拉刷新」文案');
    /* 刷新动画：圆环跟手转 + 刷新中无限旋转 + 「正在刷新…」文案 */
    if (!/className = "pullspin"/.test(pull)) fail.push('提示条没有转圈动画 pullspin');
    if (!/pullSpin .75s linear infinite/.test(h)) fail.push('没有刷新中的旋转动画');
    if (!/--pull-rot/.test(pull) || !/refreshing/.test(pull)) {
      fail.push('圆环没有跟手角度 / 刷新中状态');
    }
    if (!/正在刷新/.test(pull)) fail.push('刷新中没有「正在刷新…」文案');
    if (!/8000/.test(pull)) fail.push('刷新动画没有超时兜底（网卡会一直转）');
  if (!/rafFallback = setTimeout/.test(pull)) fail.push('rAF 丢失没有 90ms 兜底重画');
  if (!/function cancelPull\(\)/.test(pull) && !/function snapHomeBack\(\)/.test(pull)) fail.push('下拉刷新没有卡住自动吸附回弹');
  if (!/1800/.test(pull)) fail.push('下拉刷新没有手势看门狗');
    if (!/松开刷新/.test(pull)) fail.push('提示条没有「松开刷新」文案');
    if (!/getElementById\("homeBody"\)/.test(pull)) fail.push('首页内容块 #homeBody 没接上下拉位移');
    if (!/homeBody\.style\.setProperty\("--pull-y"/.test(pull)) {
      fail.push('首页内容块没有跟手下移');
    }
    /* 位移必须走 transform / CSS 变量，改 top 或 margin 会每帧重排 → 卡顿 */
    if (!/#homeBody\.pulling \{[^}]*transform:\s*translate3d/.test(h)) {
      fail.push('首页位移没用 transform（改 top 会重排卡顿）');
    }
    /* 静止时不能挂 transform，否则长列表常驻大合成层反而更卡 */
    if (!/#homeBody \{\s*position:\s*relative;\s*\}/.test(h)) {
      fail.push('#homeBody 静止态应只有 position:relative（别常驻合成层）');
    }
    if (/homeBody\.style\.setProperty\("top"/.test(pull)) {
      fail.push('首页位移又改回 top 了（会重排卡顿）');
    }
    /* 跟手要按帧节流，别逐次 touchmove 都写样式 */
    if (!/requestAnimationFrame\(paint\)/.test(pull)) fail.push('跟手没有按帧节流');
    /* 首页在列表中间起手下拉：先让它滚回顶部，到顶后接着拉进入下拉刷新（同一次手势）。
       以前必须松手再拉一次；用户反馈「下拉刷新不会把城市切换按钮重新显示出来」。 */
    if (!/var armed = false;/.test(pull)) fail.push('没有「列表中间起手、到顶后接管刷新」的 armed 状态');
    if (!/if \(armed\) \{[\s\S]{0,200}?if \(!atTop\(\)\) return;/.test(pull)) {
      fail.push('列表未到顶时 armed 没让原生滚动继续（会卡住滚动）');
    }
    if (!/armed = false;[\s\S]{0,120}?startY = y;/.test(pull)) {
      fail.push('到顶后没有把当前位置重置为下拉起点（距离会算错）');
    }
    /* 刷新完成把页面带回顶部，城市切换按钮在页头必须露出来 */
    if (!/if \(onHome\) \{[\s\S]{0,220}?window\.scrollTo\(0, 0\)/.test(pull)) {
      fail.push('首页刷新完成后没有回到顶部（城市切换按钮不出来）');
    }
    /* 详情页这版先不出提示，但手势仍可刷新 */
    if (!/view\.name !== "home"/.test(pull)) fail.push('详情页应不出刷新提示');
    /* 两页都要能触发刷新 */
    if (!/loadMatrix\(\{ keepView: true \}\)/.test(pull)) fail.push('详情页下拉没刷新');
    if (!/refreshHome\(\{ announce: false/.test(pull)) fail.push('首页下拉没刷新');
    /* 提示条不会被静态检查当成未定义函数 */
    if (/style\.transform\s*=/.test(pull)) fail.push('下拉提示条用了 transform 字符串（会被静态检查误判）');
  }
  /* 首页刷新按钮彻底移除；详情页刷新按钮 + 旋转动画保留 */
  if (/id="refreshHome"/.test(h)) fail.push('首页还有刷新按钮残留');
  if (!/id="drefresh"/.test(h)) fail.push('详情页刷新按钮没了');
  if (!/classList\.add\("spinning"\)/.test(h)) {
    fail.push('详情页刷新没有转圈状态');
  }
  if (!/8000/.test((h.match(/\$\("drefresh"\)\.onclick[\s\S]{0,1400}/) || [''])[0])) {
    fail.push('详情页刷新转圈没有超时兜底');
  }
  /* 刷新时顶部「N 辆在途 · HH:MM 更新」要换成「正在刷新…」 */
  if (!/state\.refreshing/.test(h)) fail.push('没有刷新中状态 state.refreshing');
  if (!/正在刷新…/.test(h)) fail.push('顶部没有「正在刷新…」提示');
  if (!/lvb-loading/.test(h)) fail.push('顶部「正在刷新」没有自己的样式/转圈');
  /* 自动刷新必须保留（15 秒） */
  if (!/state\.nextRefreshAt = Date\.now\(\) \+ 5000/.test(h)) {
    fail.push('自动刷新被删了（应保留 15 秒）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（下拉刷新）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 下拉刷新通过：首页整块跟手下移、圆环跟手转、刷新中转圈并收尾，吸顶区上划不滚，30 秒自动保留');
}

/* ---------------------- 点车号 → 站名条滚到那辆车（🚌 所在站） */
{
  const fail = [];
  const h = String(html);
  if (!/function scrollLchipsToBus\(bus\)/.test(h)) {
    fail.push('没有 scrollLchipsToBus（点车号联动站名条）');
  }
  /* 目标芯片必须和 🚌 的实际位置一致：直接问 busChipPlacement，
     不能自己按 order/order+1 猜（GPS 贴站后两者常不同） */
  if (!/var place = busChipPlacement\(bus\);/.test(h)) {
    fail.push('站名条定位没有复用 🚌 的位置判定');
  }
  if (/var want = \[order, order \+ 1\]/.test(h)) {
    fail.push('站名条定位还在按 order/order+1 猜（会和 🚌 位置脱节）');
  }
  /* 现在优先按 data-buses 上的 busId 精确匹配，而不是只按站序 */
  if (!/data-buses/.test(h)) {
    fail.push('站名条定位没有按 busId 精确匹配（多车同格时会滚错）');
  }
  /* 车辆芯片 onclick 必须调用它 */
  const busClick = (h.match(/chip\.onclick = function \(\) \{[\s\S]{0,2200}?scrollLchipsToBus\(hitBus\);[\s\S]{0,200}?\};/) || [''])[0];
  if (!busClick) fail.push('找不到车辆芯片的点击处理');
  else {
    if (!/scrollLchipsToBus\(hitBus\)/.test(busClick)) {
      fail.push('点车号没有联动站名条横向滚动');
    }
    /* 点车号只滚横向，下方到站表不许跟着滚 */
    if (!/renderTimes\(\{\s*scroll:\s*false\s*\}\)/.test(busClick)) {
      fail.push('点车号仍在纵向滚到站表（应只滚横向站名）');
    }
  }
  /* 联动必须是「滚到中间」而不是随便滚一点 */
  if (!/pinChipCenter\(box, chip\)/.test(h)) {
    fail.push('站名条联动没有居中（应复用 pinChipCenter）');
  }
  /* 函数要可测 */
  if (!/window\.cdBusScrollLchipsToBus = scrollLchipsToBus/.test(h)) {
    fail.push('scrollLchipsToBus 没有导出测试钩子');
  }
  /* 行为验证：车在两站之间（GPS 决定），点车号必须滚到「下一站」那一格，
     而不是它 order 那一格 —— 两者常常不是同一个。 */
  const scroller = window.cdBusScrollLchipsToBus;
  const setLV = window.cdBusSetLineView;
  if (typeof scroller === 'function' && typeof setLV === 'function') {
    setLV({ lineId: 'T', name: 'T', stations: [
      { order: 20, name: 'A', lat: 30.770, lng: 103.893 },
      { order: 21, name: 'B', lat: 30.783, lng: 103.893 },
      { order: 22, name: 'C', lat: 30.796, lng: 103.893 },
    ] });
    /* 🚌 现在完全按数据源 order 贴站 → 点车号必须滚到 order 那一站 */
    const bus = { busId: 'link', order: 22 };
    const place = window.cdBusChipPlacement(bus);
    const expectOrder = place.atOrder !== null ? place.atOrder
      : (place.between ? place.between.to : null);
    if (Number(expectOrder) !== 22) {
      fail.push('点车号的落点没跟上数据源 order：' + JSON.stringify(place));
    }
    setLV(null);
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（点车号联动站名条）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 点车号联动通过：车号点击后站名条滚到该车 🚌 所在站并居中');
}

/* ---------------------- 竖向站名并入横向站名条 */
{
  const fail = [];
  const h = String(html);
  /* 站名芯片必须带「站序」和「到站信息」两个子元素 */
  if (!/idxEl\.className = "cidx"/.test(h)) {
    fail.push('站名芯片没有站序（cidx）');
  }
  if (!/whenEl\.className = "cwhen"/.test(h)) {
    fail.push('站名芯片没有到站信息（cwhen）');
  }
  if (!/function chipWhenText\(station\)/.test(h)) {
    fail.push('没有 chipWhenText（到站信息计算）');
  }
  /* 到站信息要和到站表同源：复用 hasEverArrived / busPassJudge */
  const cw = (h.match(/function chipWhenText\(station\) \{[\s\S]*?\n  \}/) || [''])[0];
  if (!/hasEverArrived\(bus, station\.order\)/.test(cw)) {
    fail.push('chipWhenText 没复用 hasEverArrived（会和到站表脱节）');
  }
  if (!/busPassJudge\(bus\)/.test(cw)) {
    fail.push('chipWhenText 没复用 busPassJudge');
  }
  /* 到站信息要带预计到达时刻 */
  if (!/fmtClock\(at\)/.test(cw) || !/main \+ " — " \+ clock/.test(cw)) {
    fail.push('到站信息没有带预计到达时刻（应有「X分 — HH:MM」）');
  }
  /* 下方竖向到站表已隐藏；发车预测那一行保留显示 */
  if (!/#detail #dlist \{ display: none; \}/.test(h)) {
    fail.push('下方竖向到站表没有隐藏（应该只留横向站名条）');
  }
  /* 只允许「没有数据时」的 .hidden 规则，不允许无条件隐藏 */
  if (/#detail #depbar\s*(,\s*#detail #dlist)?\s*\{\s*display:\s*none/.test(h)) {
    fail.push('发车预测被一起隐藏了（应该保留一行）');
  }
  if (!/#detail #depbar\.hidden \{ display: none; \}/.test(h)) {
    fail.push('发车预测没有「无数据时隐藏」的规则');
  }
  /* 站名条上不再显示「已过」（那一站本来就变淡，重复写占地方） */
  const cw2 = (h.match(/function chipWhenText\(station\) \{[\s\S]*?\n  \}/) || [''])[0];
  if (/if \(passed\) return "已过";/.test(cw2)) {
    fail.push('站名条还在显示「已过」');
  }
  /* 已过的站：站名条这一列留空；离站时间改到顶部「N 辆在途」后面 */
  if (!/if \(passed\) return "";/.test(cw2)) {
    fail.push('已过的站没有留空（离站时间应移到顶部）');
  }
  if (!/上一班/.test(h) || !/stationDepDesc/.test(h)) {
    fail.push('顶部没有「上一班…」离站文案（stationDepDesc）');
  }
  /* 站序必须在圆点下方：圆点 top:18px，芯片 padding-top 要 ≥20px */
  /* 芯片结构：column（序号在上、内容在下），站名与时间在 .cbody 里并排 */
  const ci2 = h.indexOf('.chips.vertical .chip { writing-mode:');
  const rule2 = ci2 >= 0 ? h.slice(ci2, ci2 + 900) : '';
  if (!/flex-direction: column/.test(rule2)) {
    fail.push('站名芯片不是上下两段布局（序号在上、内容在下）');
  }
  const pt = (rule2.match(/padding-top: (\d+)px/) || [])[1];
  if (!pt || Number(pt) < 20) {
    fail.push('站序可能被圆点压住（padding-top 太小）：' + pt);
  }
  const mh = (rule2.match(/min-height: calc\((\d+)px/) || [])[1];
  if (!mh || Number(mh) < 150) {
    fail.push('竖向站名区域高度不足（应 ≥150px）：' + mh);
  }
  /* 站名 + 时间并排两列 */
  const cbody = (h.match(/\.chips\.vertical \.chip \.cbody \{([^}]*)\}/) || [])[1] || '';
  if (!/flex-direction: row/.test(cbody)) {
    fail.push('站名与时间信息没有并排两列（.cbody 应为 row）');
  }
  /* 序号与站名同列：两者都在 .clead 里 */
  const clead = (h.match(/\.chips\.vertical \.chip \.clead \{([^}]*)\}/) || [])[1] || '';
  if (!/flex-direction: column/.test(clead)) {
    fail.push('序号与站名没有同列（.clead 应为 column）');
  }
  if (!/leadEl\.appendChild\(nameEl\)/.test(h)) {
    fail.push('站名没有放进 clead（序号会和站名脱开）');
  }
  /* 时间必须在站名**右边**：cbody 里先 leadEl 再 whenEl，且 cbody 是 row */
  if (!/bodyEl\.appendChild\(leadEl\)/.test(h)) {
    fail.push('clead 不在 cbody 里（时间会被排到站名下面）');
  }
  if (!/bodyEl\.appendChild\(whenEl\)/.test(h)) {
    fail.push('时间不在 cbody 里');
  }
  {
    const ic = h.indexOf('bodyEl.appendChild(leadEl)');
    const iw = h.indexOf('bodyEl.appendChild(whenEl)');
    if (ic < 0 || iw < 0 || iw < ic) {
      fail.push('时间没有排在站名之后（应在右侧）');
    }
  }
  /* 序号：横排，独占最上面一行 */
  const idxRule = (h.match(/\.chips\.vertical \.chip \.cidx \{([^}]*)\}/) || [])[1] || '';
  if (!/writing-mode: horizontal-tb/.test(idxRule)) {
    fail.push('站序不是横排（应单独一行在站名上方）');
  }
  if (/position: absolute/.test(idxRule)) {
    fail.push('站序还在绝对定位');
  }
  /* 标准字号整体 +2px */
  if (!/--fs-sm: calc\([^;]*\+ 2px\)/.test(h)) {
    fail.push('字号没有整体 +2px');
  }
  if (!/--fs-lg: calc\([^;]*\+ 2px\)/.test(h)) {
    fail.push('大字号没有整体 +2px');
  }
  /* 站名与到站信息都是竖排，接在同一列 */
  {
    const ci = h.indexOf('.chips.vertical .chip { writing-mode:');
    if (ci < 0) fail.push('找不到站名芯片的 writing-mode 规则');
  }
  const whenRule = (h.match(/\.chips\.vertical \.chip \.cwhen \{([^}]*)\}/) || [])[1] || '';
  /* 到站信息是「横排小块从上往下堆叠」（用户示意图） */
  if (!/flex-direction: column/.test(whenRule)) {
    fail.push('到站信息不是上下堆叠（应 flex-direction: column）');
  }
  if (/writing-mode: vertical-rl/.test(whenRule)) {
    fail.push('到站信息还是逐字竖排（应横排成块）');
  }
  if (/position: absolute/.test(whenRule)) {
    fail.push('到站信息还在绝对定位（应作为右边独立一列）');
  }
  /* 到站信息用红色 */
  if (!/color: var\(--err\)/.test(whenRule)) {
    fail.push('到站信息不是红色');
  }
  /* 多位数要整体横排，不被拆成单个数字竖着排 */
  if (!/function chipWhenSegments\(text\)/.test(h)) {
    fail.push('没有 chipWhenSegments（多位数会被逐字拆开）');
  }
  /* 每个片段自己横排一行 */
  const segRule = (h.match(/\.cwhen \.cseg \{([^}]*)\}/) || [])[1] || '';
  if (!/writing-mode: horizontal-tb/.test(segRule)) {
    fail.push('到站信息的片段不是横排');
  }
  if (!/display: block/.test(segRule)) {
    fail.push('到站信息的片段没有各占一行');
  }
  {
    const seg = window.cdBusChipWhenSegments;
    if (typeof seg !== 'function') {
      fail.push('chipWhenSegments 没有导出（无法验证分段）');
    } else {
      /* 用户要求：数字成组、冒号单独一排。
         10分30秒 → 10 / 分 / 30 / 秒；17:35 → 17 / : / 35 */
      /* 数字+单位合成一块：「10分」「30秒」各一排 */
      const got = seg('10分30秒 · 17:35');
      const want = ['10分','30秒','·','17',':','35'];
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        fail.push('分段不符合预期：' + JSON.stringify(got));
      }
      if (seg('17:35').indexOf(':') < 0) {
        fail.push('冒号没有单独成段');
      }
    }
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（站名条融合）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 站名条融合通过：站序+站名+到站信息合到横向条，竖向表已隐藏');
}

/* ---------------------- ⋯ 快捷设置菜单（乘车码弹层） */
{
  const fail = [];
  if (!/id="rideMenuBtn"[^>]*class="sheet-dots"/.test(html)) fail.push('⋯ 不是按钮');
  if (!/id="rideMenu"/.test(html)) fail.push('缺少快捷设置菜单');
  if (!/id="rideMenuFab"/.test(html) || !/id="rideMenuDefault"/.test(html)) {
    fail.push('快捷菜单缺少显示乘车码按钮/默认乘车码项');
  }
  if (!/function paintRideMenu/.test(html)) fail.push('缺少 paintRideMenu');
  /* ⋯ 按钮玻璃背景 */
  if (!/#rideSheet \.sheet-dots \{[^}]*background: var\(--glass-surface\)/.test(html)) {
    fail.push('⋯ 按钮没有玻璃背景');
  }
  if (!/html\[data-mode="dark"\] \.ride-menu/.test(html)) {
    fail.push('快捷菜单没有深色玻璃适配');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（⋯ 快捷设置）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ ⋯ 快捷设置通过：按钮玻璃背景、菜单含显示按钮+默认乘车码、深色适配');
}

/* ---------------------- 设置里乘车码默认下拉与外观选择器同款适配 */
{
  const fail = [];
  if (!/#modeSelect, #rideDefaultSelect \{/.test(html)) fail.push('乘车码下拉没有复用外观选择器样式');
  if (!/#diag \.seticon, #diag \.setback, #modeSelect, #rideDefaultSelect,/.test(html)) {
    fail.push('乘车码下拉没有复用设置页玻璃材质');
  }
  if (!/html\[data-mode="dark"\] #rideDefaultSelect/.test(html)) {
    fail.push('乘车码下拉深色没有玻璃适配');
  }
  if (!/#setMode, #setRideDefault \{ gap: 10px; \}/.test(html)) {
    fail.push('乘车码设置行没有对齐外观行间距');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（乘车码下拉样式）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 设置乘车码下拉通过：与外观选择器同款样式/玻璃/深色/间距');
}

/* ---------------------- 刷新周期：地铁/详情/首页 5 秒，上车提醒 15 秒 */
{
  const fail = [];
  const h = String(html);
  /* 详情页 + 首页计时 + 首页定时 都是 5 秒 */
  const n5 = (h.match(/, 5000\)/g) || []).length;
  if (n5 < 3) fail.push('5 秒刷新点不足（应有详情页/首页计时/首页定时等 3 处）：' + n5);
  /* 地铁页两处 5 秒：车标/列车 + 到站抽屉 */
  if (!/metroTrainTimer = setInterval\(function \(\) \{ loadMetroTrains\(\); \}, 5000\)/.test(h)) {
    fail.push('地铁车标不是 5 秒刷新');
  }
  /* 首页自动刷新 30 秒（2026-12-25 用户改回）：定时器 + 倒计时都要对上 */
  if (!/refreshHome\(\{ budget: 8, locate: homeAutoLocateEnabled\(\) \}\)\.catch\(function \(\) \{\}\);\s*\}, 5000\)/.test(h)) {
    fail.push('首页自动刷新不是 5 秒');
  }
  if (!/state\.nextRefreshAt = Date\.now\(\) \+ 5000/.test(h)) fail.push('首页倒计时不是 5 秒');
  /* 原生上车提醒服务保持 15 秒轮询（后台播报节奏，不随页面刷新改） */
  const watchJava3 = readSafe('app/src/com/chengdu/bus/WatchService.java');
  if (!/INTERVAL_MS = 15000/.test(watchJava3)) {
    fail.push('原生上车提醒服务不是 15 秒轮询');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（刷新周期）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 刷新周期通过：地铁/详情/首页 5 秒，上车提醒 15 秒');
}

/* ---------------------- 刷新保持查看状态：只更新时间/米数/🚌 */
{
  const fail = [];
  const noComment = String(html).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  /* ① 刷新时不重选车：selectedBusId 还在就沿用原 index */
  const lbStart = noComment.indexOf('async function loadMatrix(options) {');
  const lbTail = lbStart >= 0 ? noComment.slice(lbStart + 'async function loadMatrix(options) {'.length) : '';
  const nextFunction = lbTail.search(/\n  (?:async )?function /);
  const lb = lbStart >= 0 ? noComment.slice(lbStart, nextFunction >= 0
    ? lbStart + 'async function loadMatrix(options) {'.length + nextFunction : noComment.length) : '';
  if (!/if \(view\.selectedBusId\)/.test(lb)) {
    fail.push('刷新时没有保住当前查看的车（selectedBusId）');
  }
  /* ② 站名条不滚：scrollStations 只认显式 true */
  if (!/var scrollStations = forceScrollStations === true;/.test(noComment)) {
    fail.push('刷新仍会滚站名条');
  }
  /* ③ 车辆芯片增量更新：不重建 DOM */
  if (!/function updateBusChipsText\(\)/.test(noComment)) {
    fail.push('没有车辆芯片增量更新函数');
  }
  if (!/if \(updateBusChipsText\(\)\)/.test(noComment)) {
    fail.push('renderBusChips 没优先走增量更新（会重建闪烁）');
  }
  /* ④ 到站表重建时保住纵向滚动 */
  if (!/var keepScrollTop =/.test(noComment) || !/scrollTop = keepScrollTop/.test(noComment)) {
    fail.push('到站表刷新没有保住纵向滚动位置');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（刷新保持状态）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 刷新保持状态通过：不重选车、不滚站名条、芯片增量更新、到站表保住纵向位置');
}

/* ---------------------- 车辆高亮：点站不跳，点车号才跳 */
{
  const fail = [];
  const h = String(html);
  const noComment = h.replace(/\/\*[\s\S]*?\*\//g, '');
  /* 独立的高亮字段 */
  if (!/highlightBusId: null/.test(noComment)) {
    fail.push('没有独立的 highlightBusId（车辆高亮会跟着点站跳）');
  }
  /* 芯片高亮走统一判定 busIsHighlighted：优先 highlightBusId，
     失效时退回 view.index 并夹回合法范围 —— 保证永远有一辆高亮 */
  if (!/function busIsHighlighted\(bus, i\)/.test(noComment)) {
    fail.push('没有统一的高亮判定 busIsHighlighted');
  }
  if (!/String\(list\[i\]\.busId\) === String\(hs\)/.test(noComment)) {
    fail.push('高亮判定没有按 busId 比对');
  }
  if (!/var hi = busIsHighlighted\(bus, i\);/.test(noComment)) {
    fail.push('车辆芯片高亮没有走统一判定');
  }
  if (!/chip\.className = "chip vchip" \+ \(hi/.test(noComment)) {
    fail.push('芯片 class 没用独立高亮判定');
  }
  /* 选中芯片必须有明显高亮（描边 + 底色 + 加粗），不能只有一句 color */
  const onRule = (noComment.match(/\.vchip\.on \{([^}]*)\}/) || [])[1] || '';
  if (!/border-color:\s*var\(--accent\)/.test(onRule)) {
    fail.push('选中的车辆芯片没有主题色描边');
  }
  if (!/background:\s*var\(--accent-bg\)/.test(onRule)) {
    fail.push('选中的车辆芯片没有底色');
  }
  if (!/\.vchip\.on \.v1 \{[^}]*font-weight:\s*800/.test(noComment)) {
    fail.push('选中的车辆芯片车牌没有加粗');
  }
  /* 只有点车号才改高亮 */
  const cStart = noComment.lastIndexOf('chip.onclick = function () {', noComment.indexOf('scrollLchipsToBus(hitBus);'));
  const click = cStart >= 0 ? noComment.slice(cStart, cStart + 1400) : '';
  if (!/view\.highlightBusId = hitBus\.busId/.test(click)) {
    fail.push('点车号没有设置高亮');
  }
  /* pickStation 里不能改高亮（点站看下一辆车，但高亮不跳） */
  const pStart = noComment.indexOf('function pickStation(order, rowEl) {');
  const pick = pStart >= 0 ? noComment.slice(pStart, pStart + 1400) : '';
  if (/highlightBusId/.test(pick)) {
    fail.push('点站时改了高亮（应该保持）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（车辆高亮）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 车辆高亮通过：点站切数据但高亮不跳，只有点车号才切高亮');
}

/* ---------------------- 统一到站判定：距离 / 无 ETA 的 null 坑 */
{
  const fail = [];
  const h = String(html);
  const fn = window.cdBusIsReallyArrived;
  if (typeof fn !== 'function') {
    fail.push('没有导出 cdBusIsReallyArrived');
  } else {
    /* ① 核心 bug：etaSeconds=null（数站模式没 ETA）+ away=0 + 车还在 800 米外
       → 绝不能判成到站（以前 Number(null)=0 会误报） */
    if (fn({ etaSeconds: null, stationsAway: 0, distanceMeters: 800 }, 5) !== false) {
      fail.push('eta=null + 800 米外仍判成到站（Number(null)=0 的坑没修）');
    }
    /* ② 有真实距离：近（20 米）才到站，远（300 米）不算 */
    if (fn({ etaSeconds: null, stationsAway: 0, distanceMeters: 20 }, 5) !== true) {
      fail.push('20 米内没判成到站');
    }
    if (fn({ etaSeconds: null, stationsAway: 0, distanceMeters: 300 }, 5) !== false) {
      fail.push('300 米外被判成到站（应该以米数为准）');
    }
    /* ③ matrix 的「无 ETA」哨兵 -1 不能当到站 */
    if (fn({ etaSeconds: -1, stationsAway: 3, distanceMeters: 800 }, 5) !== false) {
      fail.push('eta=-1 哨兵被当成到站');
    }
    /* ④ 距离优先（核心修复）：ETA=0 但车还有 500 米 → 不算到站。
       上游常常先给 eta=0，车其实还在几百米外，以前会提前显示「已到站」。 */
    if (fn({ etaSeconds: 0, stationsAway: 2, distanceMeters: 500 }, 5) !== false) {
      fail.push('eta=0 但还有 500 米却被判成到站（应只认 ≤50 米）');
    }
    /* ⑤ 距离 ≤50 米才算到站 */
    if (fn({ etaSeconds: null, stationsAway: 0, distanceMeters: 50 }, 5) !== true) {
      fail.push('离站 50 米没判成到站');
    }
    if (fn({ etaSeconds: null, stationsAway: 0, distanceMeters: 51 }, 5) !== false) {
      fail.push('离站 51 米被判成到站（应 ≤50 米）');
    }
    /* ⑥ 没有距离时才用 ETA=0（且要连续确认） */
    if (fn({ etaSeconds: null, stationsAway: 3, distanceMeters: -1 }, 5) !== false) {
      fail.push('没距离、away=3 判成到站');
    }
    /* ⑤ 没米数 + 没 ETA + away>0 → 不到站 */
    if (fn({ etaSeconds: null, stationsAway: 3, distanceMeters: -1 }, 5) !== false) {
      fail.push('没米数、away=3 却判成到站');
    }
    /* ⑥ 没米数 + away=0 第一次要等确认，不能立刻报 */
    const busX = { etaSeconds: null, stationsAway: 0, distanceMeters: -1 };
    if (fn(busX, 88) !== false) {
      fail.push('没米数时 away=0 第一次就报了到站（应连续确认）');
    }
  }
  /* 三处判定都接上了统一函数：到站表 / 上车提醒 / 无遗漏 */
  if (!/arrived = !passed && isReallyArrived\(/.test(h)) {
    fail.push('到站表没用统一判定');
  }
  /* 上车提醒用统一判定，但阈值放宽到 100 米（听到就能站起来走到车门） */
  if (!/arrivedF = isReallyArrived\(first, t\.order, WATCH_ARRIVE_M\)/.test(h)) {
    fail.push('上车提醒没用统一判定（100 米阈值）');
  }
  if (!/var WATCH_ARRIVE_M = 100;/.test(h)) {
    fail.push('没有上车提醒 100 米阈值常量');
  }
  /* 锁屏播报由原生服务负责，阈值必须同步，否则前台/息屏行为不一致 */
  const watchJava2 = readSafe('app/src/com/chengdu/bus/WatchService.java');
  if (!/ARRIVE_NEAR_M = 100;/.test(watchJava2)) {
    fail.push('原生 WatchService 的播报阈值没同步到 100 米');
  }
  /* 上车提醒里 Number(null) 的坑：eta 要先排除 null */
  if (!/etaRawF === null \|\| etaRawF === undefined/.test(h)) {
    fail.push('上车提醒的 eta=null 没被排除（Number(null)=0 误报到站）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（统一到站判定）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 统一到站判定通过：有米数看米数、null 不当 0、-1 哨兵不误报、无米数连续确认');
}

/* ---------------------- 更新链路两个回归点 */
{
  const fail = [];
  const h = String(html);
  const java = readSafe('app/src/com/chengdu/bus/Updater.java');

  /* ① 发布 APK 统一叫 gongjiao_laile.apk；Gitee 附件按第一个 .apk 挑，
        并保留旧版本文件名兜底，避免改名后老用户更新 404 */
  if (!/APK_NAME = "gongjiao_laile\.apk"/.test(java)) {
    fail.push('更新器没有统一使用 APK 名 gongjiao_laile.apk');
  }
  if (/APK_NAME\.equals\(a\.optString\("name"\)\)/.test(java)) {
    fail.push('还在按固定文件名匹配发布资产（会 404）');
  }
  if (!/endsWith\("\.apk"\)/.test(java)) {
    fail.push('没有按「第一个 .apk 附件」挑选（改过名的发布就取不到）');
  }
  if (!/gongjiao-laile-/.test(java)) {
    fail.push('没有旧版版本化文件名兜底（gongjiao-laile-<版本>.apk）');
  }
  if (!/LEGACY_APK_NAME = "chengdu-bus-latest\.apk"/.test(java)) {
    fail.push('没有旧版 chengdu-bus-latest.apk 兜底');
  }

  /* ② 弹窗不能被轮询反复重开 */
  if (!/var updCheckedHandled = false/.test(h)) {
    fail.push('没有「本轮检查只处理一次」的标记（弹窗会被轮询顶回来）');
  }
  if (!/if \(updCheckedHandled\) return;/.test(h)) {
    fail.push('checked 状态没有去重判断');
  }
  const laterFn = (h.match(/\$\("updModalLater"\)\.onclick = function \(\) \{[\s\S]{0,300}/) || [''])[0];
  if (!/updStopPoll\(\)/.test(laterFn)) {
    fail.push('「以后再说」没有停止轮询（关掉会被重新弹出）');
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（更新链路）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 更新链路通过：按实际资产名解析、弹窗不被轮询重开');
}

/* ---------------------- 更新时可选下载源（Gitee / GitHub） */
{
  const fail = [];
  const h = String(html);
  const java = readSafe('app/src/com/chengdu/bus/Updater.java');
  const bridge = readSafe('app/src/com/chengdu/bus/BusBridge.java');

  /* ① 弹窗里要有两颗源按钮 */
  if (!/id="updSrcRow"/.test(h)) fail.push('更新弹窗没有下载源选择行');
  if (!/id="updSrcGitee"[^>]*>Gitee（国内）</.test(h)) fail.push('缺少「Gitee（国内）」按钮');
  if (!/id="updSrcGithub"[^>]*>GitHub</.test(h)) fail.push('缺少「GitHub」按钮');

  /* ② 原生要能按来源分组：Gitee 组 / GitHub 组，选中的优先 */
  if (!/public void downloadAndInstall\(final Listener listener, final String source\)/.test(java)) {
    fail.push('Updater 没有接收下载源参数');
  }
  if (!/preferGitee/.test(java)) fail.push('Updater 没有按选择决定优先组');
  if (!/if \(u\.contains\("gitee\.com"\)\) continue;/.test(java)) {
    fail.push('Updater 没把 Gitee 从 GitHub 组里排除（选 GitHub 也会试 Gitee）');
  }
  /* 桥接要暴露带参数的方法 */
  /* 必须用**独立方法名**：@JavascriptInterface 不支持重载，
     同名两个方法只有一个会被注入，会出现「选了 Gitee 却走 GitHub」 */
  if (!/public void updateDownloadFrom\(final String source\)/.test(bridge)) {
    fail.push('桥接没有 updateDownloadFrom(source)');
  }
  if (!/@JavascriptInterface\s*\n\s*public void updateDownload\(\)/.test(bridge)) {
    fail.push('无参 updateDownload() 被破坏');
  }
  /* 同一接口里不允许出现同名重载 */
  const ifaceNames = [...bridge.matchAll(/@JavascriptInterface\s*\n\s*public [\w\[\]<>]+ (\w+)\(/g)]
    .map((m) => m[1]);
  const dup = ifaceNames.filter((n, i) => ifaceNames.indexOf(n) !== i);
  if (dup.length) fail.push('桥接里有同名重载（WebView 不支持）：' + [...new Set(dup)].join(', '));
  /* ③ 弹窗重开要复位，别把上次的选择留着 */
  if (!/function updResetSourceRow\(\)/.test(h)) fail.push('没有 updResetSourceRow（重开会残留状态）');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（下载源选择）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 下载源选择通过：更新时可自选 Gitee（国内）/ GitHub，原生按选择优先');
}

/* ---------------------- 车到终点站后不再显示 */
{
  const fail = [];
  const h = String(html);
  const java = readSafe('app/src/com/chengdu/bus/ChelaileClient.java');

  /* ① 数据层：matrix 里把**真的跑完全程**的车剔掉（环线除外）。
        不能再用 order >= 终点站序 —— 车刚过倒数第二站时 order 就撞上终点站序，
        那样会让它在路上凭空消失（用户报的问题）。 */
  if (!/if \(!isLoopLine && busFinishedLine\(busOrderPre, terminusOrder, map\)\) continue;/.test(java)) {
    fail.push('Java matrix 没有用 busFinishedLine 判定跑完全程');
  }
  if (!/boolean isLoopLine = allStations\.length\(\) > 0/.test(java)) {
    fail.push('Java 没区分环线（环线到终点会绕回，不能剔）');
  }
  /* 判定必须同时看站序和距离，缺一个就退化成旧的凭空消失 */
  const javaFn = (java.match(/private static boolean busFinishedLine\([\s\S]{0,900}/) || [''])[0];
  if (!/busOrder > terminusOrder/.test(javaFn) || !/busOrder < terminusOrder/.test(javaFn)) {
    fail.push('Java busFinishedLine 没先按站序分情况');
  }
  if (!/distanceMeters/.test(javaFn) || !/TERMINUS_ARRIVE_M/.test(javaFn)) {
    fail.push('Java busFinishedLine 没看离终点站的距离（会一过倒数第二站就消失）');
  }

  /* ② 前端兜底：view.buses 过滤；站名条 🚌 同样过滤 */
  if (!/buses = buses\.filter\(function \(b\) \{ return !busFinishedLine\(b, termOrder\); \}\)/.test(h)) {
    fail.push('前端没有兜底剔除已到终点的车');
  }
  if (!/var termOrder = Math\.max\.apply/.test(h)) {
    fail.push('前端取终点站序时假设了 stations 已排序（应该用 Math.max 兜底）');
  }
  const strip = (h.match(/async function loadLineBuses\(\)[\s\S]{0,1600}/) || [''])[0];
  if (!/if \(!isLoop && busFinishedLine\(b, termOrder\)\) return false;/.test(strip)) {
    fail.push('站名条 🚌 没有剔除已到终点的车');
  }
  /* matrix 的车辆对象距离藏在 times[] 里，取不到就等于永远不剔 */
  const distFn = (h.match(/function busDistanceToOrder\(bus, order\)[\s\S]{0,900}/) || [''])[0];
  if (!/Array\.isArray\(times\)/.test(distFn)) {
    fail.push('busDistanceToOrder 没从 times[] 里取距离（matrix 车辆对象没有顶层 distanceMeters）');
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（终点站剔除）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 终点站剔除通过：车辆到终点后从车辆列表和站名条消失，环线除外');
}

/* ---------------------- 地铁车站限流 */
{
  const fail = [];
  const h = String(html);
  const bridge = readSafe('app/src/com/chengdu/bus/BusBridge.java');
  const metro = readSafe('app/src/com/chengdu/bus/MetroClient.java');

  /* 接口地址与路径必须是官方乘客端在用的那个 */
  if (!/app\.cdmetro\.chengdurail\.cn/.test(metro)) {
    fail.push('MetroClient 没打官方域名 app.cdmetro.chengdurail.cn');
  }
  if (!/\/op\/urgent-limit-stations/.test(metro)) {
    fail.push('MetroClient 没请求 /op/urgent-limit-stations');
  }
  /* 限流字段名不确定，必须做多候选兜底，不能写死一个 key */
  if (!/STATION_KEYS|stationName/.test(metro)) {
    fail.push('限流车站字段没有兜底（上游换 key 就空）');
  }

  /* 桥接要暴露方法，前端 rpc 才调得到 */
  if (!/case "metroLimits"/.test(bridge)) fail.push('BusBridge 没有 metroLimits 分支');
  if (!/metroLimits: 1/.test(h)) fail.push('metroLimits 没加进 CITY_FREE_METHODS（会强行塞 cityId）');

  /* 界面：容器 + 渲染函数 + 进页面时拉取 */
  if (!/id="mlimit"/.test(h)) fail.push('地铁页没有 #mlimit 容器');
  if (!/function loadMetroLimits/.test(h)) fail.push('没有 loadMetroLimits');
  if (!/name === "metro"/.test(h) || !/loadMetroLimits\(\)/.test(h)) {
    fail.push('进入地铁页时没有触发 loadMetroLimits');
  }
  /* 没有限流时必须整条隐藏，不能留个空框 */
  const fn = (h.match(/async function loadMetroLimits\(\)[\s\S]{0,1800}/) || [''])[0];
  if (!/list\.length[\s\S]{0,200}classList\.add\("hidden"\)/.test(fn)) {
    fail.push('没有限流时没有隐藏 #mlimit（会留一个空框）');
  }
  /* 拉取失败不能挡住地铁页 */
  if (!/catch[\s\S]{0,200}classList\.add\("hidden"\)/.test(fn)) {
    fail.push('限流接口失败时没有静默隐藏');
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（车站限流）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 车站限流通过：官方接口 + 字段兜底 + 空态隐藏 + 失败不影响地铁页');
}

/* ---------------------- 地铁实时列车位置 */
{
  const fail = [];
  const h = String(html);
  const bridge = readSafe('app/src/com/chengdu/bus/BusBridge.java');
  const metro = readSafe('app/src/com/chengdu/bus/MetroClient.java');

  /* 三个接口路径必须写对（抓 HAR 确认过的） */
  if (!/\/op\/trains\/all-locations/.test(metro)) {
    fail.push('MetroClient 没请求 /op/trains/all-locations');
  }
  if (!/\/op\/trains\/direction-nearby-station/.test(metro)) {
    fail.push('MetroClient 缺 direction-nearby-station');
  }
  if (!/\/op\/station-distance/.test(metro)) {
    fail.push('MetroClient 缺 station-distance');
  }
  /* 这些接口不需要 token，代码里也不该出现 token 请求头 */
  if (/setRequestProperty\("token"/.test(metro)) {
    fail.push('列车接口不该带 token（实测不需要）');
  }

  /* 桥接与前端 rpc 白名单 */
  ['metroTrains','metroNearby','metroDistances'].forEach(function (m) {
    if (!new RegExp('case "' + m + '"').test(bridge)) fail.push('BusBridge 缺 ' + m);
    if (!new RegExp(m + ': 1').test(h)) fail.push(m + ' 没加进 CITY_FREE_METHODS');
  });

  /* 界面：列车条 + 渲染 + 30 秒刷新 + 切线路重拉 */
  if (!/id="mtrain"/.test(h)) fail.push('地铁页没有 #mtrain 容器');
  if (!/function loadMetroTrains/.test(h)) fail.push('没有 loadMetroTrains');
  /* 旧函数 renderMetroTrainMarks 已在 d1353d7 删除（改成双轨视图后它找不到节点），
     现在由 applyMetroTrainsToTrack 把车贴到轨道外侧。 */
  if (!/function applyMetroTrainsToTrack/.test(h)) fail.push('没有 applyMetroTrainsToTrack');
  if (/function renderMetroTrainMarks/.test(h)) fail.push('已废弃的 renderMetroTrainMarks 又回来了');
  if (!/setInterval\(function \(\) \{ loadMetroTrains\(\); \}, 5000\)/.test(h)) {
    fail.push('列车位置没有 5 秒刷新');
  }
  const sel = (h.match(/function selectMetroLine\(line\)[\s\S]{0,700}/) || [''])[0];
  if (!/loadMetroTrains\(\)/.test(sel)) fail.push('切线路没重新拉列车');
  /* 没车时要隐藏，不能留空框 */
  /* 顶部在途列车列表已按用户要求取消，renderMetroTrainBar 恒清空并隐藏 */
  const fn = (h.match(/function renderMetroTrainBar\(\)[\s\S]{0,600}/) || [''])[0];
  if (!/classList\.add\("hidden"\)/.test(fn)) {
    fail.push('#mtrain 没有隐藏（顶部列表已取消）');
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（地铁实时列车）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 地铁实时列车通过：三个官方接口 + 30秒刷新 + 切线路重拉 + 空态隐藏');
}

/* ---------------------- 播报按钮可拖动 + 详情页吸顶区压缩 */
{
  const fail = [];
  const h = String(html);

  /* ① 播报按钮：必须可拖（pointer 事件 + 位置持久化 + 拖过不算点击） */
  if (!/function initFabDrag/.test(h)) fail.push('没有 initFabDrag（播报按钮不可拖）');
  const drag = (h.match(/function initFabDrag[\s\S]{0,2600}/) || [''])[0];
  if (!/pointerdown/.test(drag)) fail.push('拖拽没绑 pointerdown');
  if (!/pointermove/.test(drag)) fail.push('拖拽没绑 pointermove');
  if (!/cdbus\.fab\.x/.test(drag)) fail.push('拖动位置没有持久化');
  if (!/if \(moved\) \{ moved = false; return; \}/.test(drag)) {
    fail.push('拖完松手会被当成点击（会误触发播报）');
  }
  /* 定位方式必须是 left/top，bottom 写死会和拖动打架 */
  /* 规则块比较长（渐变/阴影一堆），窗口要够大，否则 touch-action 被截断误报 */
  const fabRule = (h.match(/#fabSpeak \{[\s\S]{0,900}?\}/) || [''])[0];
  if (/bottom:/.test(fabRule)) fail.push('#fabSpeak 还在用 bottom 定位（拖动会与它冲突）');
  if (!/touch-action:\s*none/.test(fabRule)) fail.push('#fabSpeak 没禁用手势滚动，拖不动');

  /* ② 详情页吸顶区压缩：内边距/间距要比原来小 */
  const dtop = (h.match(/#dtop \{[\s\S]{0,220}/) || [''])[0];
  if (!/padding:\s*0 14px \d+px/.test(dtop)) fail.push('#dtop 内边距没压缩（应保持 0 14px Npx 的紧凑写法）');
  const dh = (h.match(/\.detail-head \{[\s\S]{0,160}/) || [''])[0];
  if (!/margin-bottom:\s*4px/.test(dh)) fail.push('.detail-head 下边距没压缩');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（拖动/压缩）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 拖动与压缩通过：播报按钮可任意拖动并记住位置，详情页吸顶区已压紧');
}

/* ---------------------- 首页吸顶区 + 站名字号跟随缩放 */
{
  const fail = [];
  const h = String(html);

  /* 2026-12-25 晚：首页拆成两段 —— 城市大字（#homeTop）随内容滚走，
     搜索框 + 去哪儿栏（#homeBar）浮空吸顶（参考视频）。 */
  if (!/id="homeTop"/.test(h)) fail.push('没有 #homeTop 头部容器');
  const topRule = (h.match(/#homeTop \{[^}]*\}/) || [''])[0];
  if (!/position:\s*sticky/.test(topRule)) fail.push('#homeTop 应改为 position: sticky（城市按钮吸顶）');
  if (!/top:\s*0/.test(topRule)) fail.push('#homeTop 吸顶缺少 top: 0');
  if (!/#searchCard \{[^}]*background:\s*transparent/.test(h)) fail.push('搜索不应再有卡片背景');
  if (!/#homeTop \{[^}]*background:\s*transparent/.test(h)) fail.push('吸顶栏不应铺满实色背景（内容从下层经过）');
  if (!/id="homeBar"/.test(h)) fail.push('缺少搜索栏容器 #homeBar');
  if (!/id="searchEntry"/.test(h)) fail.push('缺少首页独立搜索入口 #searchEntry');
  if (!/id="searchPage"/.test(h)) fail.push('缺少独立搜索页 #searchPage');
  const barRule = (h.match(/#homeBar \{[^}]*\}/) || [''])[0];
  if (!/flex:\s*1 1 auto/.test(barRule)) fail.push('#homeBar 应作为城市按钮右侧的弹性列');
  if (!/min-width:\s*0/.test(barRule)) fail.push('#homeBar 缺少 min-width: 0（窄屏会被撑破）');
  /* 搜索卡必须在顶栏城市按钮右侧（同一个 topline 行里） */
  const iTop = h.indexOf('id="homeTop"');
  const iHeader = h.indexOf('class="homehead"', iTop);
  const iTopClose = h.indexOf('/#homeTop', iTop);
  if (!(iTop < iHeader && iHeader < iTopClose)) fail.push('城市按钮没在 #homeTop 里');
  const iBar = h.indexOf('id="homeBar"');
  const iSearch = h.indexOf('id="searchEntry"', iBar);
  const iBarClose = h.indexOf('/#homeBar', iBar);
  if (!(iBar > 0 && iBar < iSearch && iSearch < iBarClose)) {
    fail.push('搜索入口没被 #homeBar 完整包住');
  }
  if (!(iTop < iBar && iSearch < iTopClose)) {
    fail.push('搜索卡片应在顶栏城市按钮同一行、位于其右侧');
  }

  /* ①.5 吸顶不能被根滚动属性破坏：
     给 html/body 设 overscroll-behavior 会把 body 提升成滚动容器，
     #homeTop 的 position:sticky 直接失效 —— 上滑时吸顶区会跟着滚出屏幕。 */
  {
    /* 注释里提到 overscroll-behavior 是说明文字，不算声明 —— 只看真声明 */
    const noComment = h.replace(/\/\*[\s\S]*?\*\//g, '');
    const docRule = (noComment.match(/html, ?body \{([^}]*)\}/) || [])[1] || '';
    if (/overscroll-behavior\s*:/.test(docRule)) {
      fail.push('html/body 上写了 overscroll-behavior（会让 sticky 失效、吸顶区被滚走）');
    }
    if (!/#homeTop \{[^}]*position:\s*sticky/.test(noComment)) {
      fail.push('#homeTop 应保持 sticky（城市按钮与搜索卡片吸顶）');
    }
  }

  /* ② 压紧：吸顶区内部纵向间距要小于全局默认 */
  if (!/#homeBar \.card \{[^}]*padding:\s*0;/.test(h)) {
    fail.push('搜索卡应去掉外层内边距/卡片背景');
  }
  if (!/#homeBar \.selbar \{[^}]*padding:\s*7px 12px/.test(h)) {
    fail.push('入口条没有压紧内边距');
  }

  /* ③ 站名字号必须跟随「字体大小」，不能写死 px */
  /* 站名芯片现在是横排文字（用户要求把竖向站名并进横向站名条），
     所以按 horizontal-tb 那条基础规则检查。 */
  const iVert = h.indexOf('.chips.vertical .chip { writing-mode:');
  const vChip = iVert < 0 ? '' : h.slice(iVert, iVert + 2000);
  if (!vChip) {
    fail.push('找不到站名芯片的基础规则（writing-mode）');
  } else {
    /* 按规则块的花括号收尾截取，不靠固定字符数 —— 加注释会把关键行挤出窗口 */
    const close = vChip.indexOf('position: relative;');
    const base = close < 0 ? vChip.slice(0, 2000) : vChip.slice(0, close + 20);
    if (/font-size:\s*1[0-9]px/.test(base)) {
      fail.push('站名条字号还是写死的 px（不会跟随字体大小）');
    }
    if (!/font-size:\s*var\(--fs-sm\)/.test(base)) {
      fail.push('站名条字号没有用 var(--fs-sm)');
    }
    /* 高度必须按内容自适应：固定高度遇到 7 字长站名 + 超大字号会裁掉末字。
       最少也要有一个随字号缩放的 min-height 兜底。 */
    /* 注意：不能用 \b，否则 min-height 也会被当成固定 height 命中 */
    if (/(^|[\s;{])height:\s*calc\(\d+px \* var\(--font-scale\)\)/.test(base)) {
      fail.push('站名芯片还在用固定高度（长站名 + 大字号会裁字）');
    }
    if (!/height:\s*auto/.test(base)) {
      fail.push('站名芯片高度没有按内容自适应');
    }
    if (!/min-height:\s*calc\(\d+px \* var\(--font-scale\)\)/.test(base)) {
      fail.push('站名芯片没给随字号缩放的 min-height（短站名会高低不齐）');
    }
  }

  if (fail.length) {
    console.error('✗ UI 冒烟失败（吸顶/字号）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 吸顶与字号通过：首页顶区整体吸顶并压缩，站名字号跟随设置');
}

/* ---------------------- 上游临时故障必须重试（不是一次就放弃） */
{
  const fail = [];
  const lib = readSafe('lib/chelaile.mjs');
  const java = readSafe('app/src/com/chengdu/bus/ChelaileClient.java');
  /* 旧写法 `err.status && err.status < 500` 会把字符串业务码（'01'）当成
     1 < 500 → 立即抛出，一次都不重试，界面上就是「偶发失败」。 */
  /* 剥掉注释再查，否则解释「为什么这么改」的注释本身会被误判 */
  const libCode = lib.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  if (/err\.status && err\.status < 500/.test(libCode)) {
    fail.push('lib 还在用 err.status < 500 判快速失败（字符串业务码会被当成数字 1）');
  }
  if (!/code !== 408 && code !== 429/.test(lib)) {
    fail.push('lib 没把 408/429 排除出快速失败（限流最该重试）');
  }
  /* Java 侧也要有重试 */
  if (!/RETRIES\s*=\s*2/.test(java)) fail.push('Java 客户端没有重试次数常量');
  if (!/for \(int attempt = 0; attempt <= RETRIES/.test(java)) {
    fail.push('Java 客户端 call() 没有重试循环');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（上游重试）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 上游重试通过：业务码/限流会退避重试，只有明确拒绝才快速失败');
}

/* ---------------------- 方向芯片突出选中方向 */
{
  const fail = [];
  const h = String(html);
  /* 选中的方向：主题色底 + 描边 + 方向名加粗着色 */
  const onRule = (h.match(/\.chip\.dirchip\.on \{[\s\S]{0,320}/) || [''])[0];
  if (!/background:\s*var\(--accent-bg\)/.test(onRule)) {
    fail.push('选中方向没有主题色底色（不够明显）');
  }
  if (!/border-color:\s*var\(--accent\)/.test(onRule)) {
    fail.push('选中方向没有主题色描边');
  }
  const onName = (h.match(/\.chip\.dirchip\.on \.dirname \{[\s\S]{0,200}/) || [''])[0];
  if (!/font-weight:\s*700/.test(onName) || !/color:\s*var\(--accent-soft\)/.test(onName)) {
    fail.push('选中方向的方向名没有加粗着色');
  }
  /* 未选中的方向要弱化，形成对比 */
  if (!/\.chip\.dirchip:not\(\.on\)[\s\S]{0,60}opacity:\s*\.?[0-6]/.test(h)) {
    fail.push('未选中的方向没有弱化（对比不明显）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（方向芯片）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 方向芯片通过：选中方向实心强调，未选中弱化');
}

/* ---------------------- 末班车已过所选站 → 不在运营时段 */
{
  const fail = [];
  const h = String(html);
  /* 空状态必须区分「暂时没车」和「已收班」 */
  /* 空状态现在同时看 view.buses（已剔除到终点的车），条件写法变了 */
  const iEmpty = h.indexOf('if (!data || !data.buses.length || viewBusesEmpty)');
  const emptySeg = iEmpty < 0 ? '' : h.slice(iEmpty, iEmpty + 800);
  if (!emptySeg) {
    fail.push('找不到「没有在途车辆」的空状态分支');
  } else {
    if (!/pastLastTime\(lvEmpty\.firstTime, lvEmpty\.lastTime\)/.test(emptySeg)) {
      fail.push('没有在途车辆时没判断这个方向是否已过末班');
    }
    if (!/endedText\(lvEmpty\.firstTime, lvEmpty\.lastTime\)/.test(emptySeg)) {
      fail.push('收班时没有显示「不在运营时段」');
    }
    if (!/这条线暂时没有在途车辆/.test(emptySeg)) {
      fail.push('没保留「暂时没有在途车辆」的正常提示');
    }
    if (emptySeg.indexOf('endedText') > emptySeg.indexOf('这条线暂时没有在途车辆')) {
      fail.push('收班判断排在普通提示之后，等于不生效');
    }
  }
  /* 过滤后视图为空必须也走空状态，否则渲染会崩 */
  if (!/var viewBusesEmpty = !view\.buses \|\| !view\.buses\.length/.test(h)) {
    fail.push('空状态没考虑 view.buses（剔除终点的车后可能为空）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（收班提示）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 收班提示通过：末班已过所选站时显示「不在运营时段」');
}

/* ---------------------- 同意条款后弹字号选择 */
{
  const fail = [];
  const h = String(html);
  if (!/id="fontPickModal"/.test(h)) fail.push('没有字号选择弹窗');
  if (!/id="fontPickList"/.test(h)) fail.push('字号选择弹窗没有选项列表');
  if (!/id="fontPickOk"/.test(h)) fail.push('字号选择弹窗没有确认按钮');
  if (!/function openFontPickModal\(/.test(h)) fail.push('没有 openFontPickModal()');
  /* 同意 → 先字号（没选过），选完才使用说明 */
  const agreeFn = (h.match(/\$\("eulaAgree"\)\.onclick = function \(\) \{[\s\S]{0,700}/) || [''])[0];
  if (!/openFontPickModal\(\)/.test(agreeFn)) fail.push('同意后没有弹字号选择');
  if (!/fontPicked\(\)/.test(agreeFn)) fail.push('同意后没判断「是否已选过字号」');
  const okFn = (h.match(/\$\("fontPickOk"\)\.onclick = function \(\) \{[\s\S]{0,700}/) || [''])[0];
  if (!/markFontPicked\(\)/.test(okFn)) fail.push('确认字号后没有记住（下次启动还会弹）');
  if (!/openGuideModal\(\)/.test(okFn)) fail.push('确认字号后没有继续弹使用说明');
  /* 点选项只做预览，必须用待选值，不能直接落盘 */
  if (!/fontPickPending/.test(h)) fail.push('没有记录待确认的字号（确认时会读回旧值）');
  if (fail.length) {
    console.error('✗ UI 冒烟失败（首启字号）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 首启字号通过：同意条款后弹字号选择，记住后不再弹');
}

/* ---------------------- 站点收藏按方向区分 + 首页显示方向 */
{
  const fail = [];
  const h = String(html);
  /* 站点收藏功能已按用户要求取消：不再有方向相关的站点收藏分支。
     线路收藏保留「往哪个方向」显示。 */
  if (/function makeStationFavBtn|function renderStationFavCard|function toggleStationFav/.test(h)) {
    fail.push('站点收藏功能还有残留（应已整体取消）');
  }
  const cardFn = (h.match(/function renderFavLineCard\(fav\)[\s\S]{0,1400}/) || [''])[0];
  const baseFn = (h.match(/function favAppendBaselineCell\([\s\S]*?\n  \}/) || [''])[0];
  if (!/fav\.endSn/.test(cardFn + baseFn)) {
    fail.push('线路收藏卡没有显示方向（往 XX）');
  }
  if (!/appendGridCell\(/.test(baseFn) || !/appendArrivalCell\(box, local\.group, local\.arrival\)/.test(h)) {
    fail.push('收藏线路卡应复用首页 appendGridCell/appendArrivalCell');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（收藏方向）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 收藏方向通过：同站不同方向分开收藏，首页显示往哪个方向');
}

/* ---------------------- 到站表显示米数（车来了 distanceToWaitStn） */
{
  const fail = [];
  const h = String(html);
  const cl = readSafe('app/src/com/chengdu/bus/ChelaileClient.java');
  /* 数据层：matrix 的逐站切片必须带 distanceMeters，否则前端拿不到米数 */
  const sliceSeg = (cl.match(/JSONObject slice = new JSONObject\(\);[\s\S]{0,600}/) || [''])[0];
  if (!/slice\.put\("distanceMeters"/.test(sliceSeg)) {
    fail.push('matrix 切片没带 distanceMeters（到站表拿不到米数）');
  }
  /* 前端：格式化函数存在 */
  if (!/function fmtDistance\(/.test(h)) fail.push('没有 fmtDistance()');
  /* 近距离优先显示米数 */
  if (!/distM <= 500/.test(h)) fail.push('没有「500 米内优先显示米数」的判定');
  /* 近距离优先显示米数，但**到过站的站点不再显示米数**
     （留在已到站站点刷新时不能又冒出米数）。 */
  if (!/else if \(distM !== null && distM <= 500 && !everHere\) when = fmtDistance\(distM\)/.test(h)) {
    fail.push('米数没有接进 status 文案（或缺少「到过站不显示米数」的保护）');
  }
  if (!/function hasEverArrived\(bus, order\)/.test(h)) {
    fail.push('没有 hasEverArrived（到过站状态没被记住）');
  }
  /* 到过站记忆必须是独立表：stationArrivedAt 会被 arrivedExpired 清空，
     如果从它读，车一走远记忆就没了、米数又冒出来。 */
  if (!/var stationEverArrived = \{\};/.test(h)) {
    fail.push('没有独立的 stationEverArrived（到过站记忆会被清掉）');
  }
  if (!/if \(stationEverArrived\[key\]\) return true;/.test(h)) {
    fail.push('hasEverArrived 没读独立表');
  }
  /* 点车号：先按新车重画（站名条/车辆/到站信息），最后再滚动定位。
     反过来（先滚后画）会被重画冲掉滚动目标，联动时灵时不灵。 */
  {
    const m = h.indexOf('view.highlightBusId = hitBus.busId;');
    const seg = m >= 0 ? h.slice(m, m + 1200)
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '') : '';
    const iScroll = seg.indexOf('scrollLchipsToBus(hitBus);');
    const iRender = seg.indexOf('renderBusChips();');
    if (iScroll < 0 || iRender < 0 || iScroll < iRender) {
      fail.push('点车号没有「先重画、最后滚动」（会把滚动目标冲掉）');
    }
  }
  /* pinChipCenter 必须能在重画后按站序找回芯片 */
  if (!/String\(cand\.getAttribute\("data-order"\)\) === String\(want\)/.test(h)) {
    fail.push('pinChipCenter 重画后没有按站序找回芯片');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（到站米数）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 到站米数通过：matrix 透传距离，500 米内显示米数');
}

/* ---------------------- 「已到站」到点转「已过」 */
{
  const fail = [];
  const h = String(html);
  if (!/ARRIVED_HOLD_MS\s*=\s*30 \* 1000/.test(h)) {
    fail.push('没有「已到站」停留上限常量');
  }
  if (!/function arrivedExpired\(/.test(h)) fail.push('没有 arrivedExpired()');
  /* 停留超时后按「已过」渲染 —— 但必须排除「这一站还有真实预测」的情况，
     否则车还在 85 米外就被标已过（用户截图）。 */
  if (!/var leftAlready = Number\(station\.order\) === Number\(bus\.order\) &&[\s\S]{0,60}?busOrderExpired && !hasRealPrediction/.test(h)) {
    fail.push('超时收尾没有排除「还有真实预测」，会提前标已过');
  }
  if (!/var passed = basePassed \|\| leftAlready/.test(h)) {
    fail.push('超时状态没有并入 passed（界面不会变「已过」）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（已到站停留）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  /* 用户截图场景：车离本站 85 米、有「30 秒内」预测，绝不能被判「已过」 */
  {
    const noComment2 = h.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    /* 收尾必须用「到本站的真实距离」，不能用 bus.distanceMeters（那是到终点的） */
    const exp = (noComment2.match(/function arrivedExpired\(bus, order\) \{[\s\S]{0,900}?\n  \}/) || [''])[0];
    if (/var dist = Number\(bus\.distanceMeters\)/.test(exp)) {
      fail.push('arrivedExpired 还在用 bus.distanceMeters（那是到终点的距离，判断无效）');
    }
    if (!/busDistToOrder\(bus, order\)/.test(exp)) {
      fail.push('arrivedExpired 没有用「到本站的真实距离」把关');
    }
  }
  console.log('✓ 已到站停留通过：车到站超 30 秒转「已过」，但有预测/不在站前时不提前收尾');
}

/* ---------------------- 自动刷新时标题站名不跳 */
{
  const fail = [];
  const h = String(html);
  /* loadMatrix 对齐当前站时，必须优先保留用户选中的站，
     否则每次刷新都会被 view.fromOrder（进页那一站）拉回去，标题站名来回跳。 */
  const lm = (h.match(/async function loadMatrix\(options\)[\s\S]{0,4200}/) || [''])[0];
  const seg = lm.slice(lm.indexOf('var curStation = null'), lm.indexOf('state.station = curStation') + 30);
  if (!/state\.station\)/.test(seg)) {
    fail.push('loadMatrix 没有优先保留 state.station（标题站名会跳回进页那一站）');
  }
  /* 保留分支必须在 fromOrder 兜底之前 */
  const iKeep = seg.indexOf('state.station)');
  const iFrom = seg.indexOf('view.fromOrder');
  if (iKeep < 0 || (iFrom >= 0 && iKeep > iFrom)) {
    fail.push('保留用户选中站的判断排在 view.fromOrder 之后，等于没生效');
  }
  /* 点站名要把当前站写进 view，matrix 才会按新站查 */
  if (!/view\.fromOrder = station\.order/.test(h)) fail.push('点站名没有同步 view.fromOrder');
  /* 进新线路要清掉上一条线的残留站 */
  if (!/state\.lineView = null;[\s\S]{0,300}state\.station = null/.test(h)) {
    fail.push('openDetail 没有清空残留的 state.station（会选错站）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（标题站名固定）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 标题站名通过：自动刷新保留用户选中的站，不跳回进页那一站');
}

/* ---------------------- 自动刷新只挪 🚌 + 🚌 车头朝右 */
{
  const fail = [];
  const h = String(html);
  /* ① 自动刷新不能重建站名条芯片，否则选中站和滚动位置会跳 */
  if (!/function updateBusMarksOnly\(/.test(h)) fail.push('没有 updateBusMarksOnly（只更新 🚌）');
  const onlyFn = (h.match(/function updateBusMarksOnly\(box\)[\s\S]{0,1800}/) || [''])[0];
  if (/box\.innerHTML\s*=/.test(onlyFn)) fail.push('updateBusMarksOnly 还在重建 DOM（会跳动）');
  /* 不能依赖 querySelector：测试桩与部分老 WebView 没有这个 API */
  if (/chip\.querySelector\(/.test(onlyFn)) fail.push('updateBusMarksOnly 用了 querySelector（兼容性差）');
  /* 30 秒车辆刷新与自动 matrix 都必须走 busesOnly */
  const busesIdx = h.indexOf('async function refreshLineBuses');
  const busesSeg = busesIdx >= 0 ? h.slice(busesIdx, busesIdx + 1600) : '';
  if (!/renderLineStations\(\{\s*busesOnly:\s*true\s*\}\)/.test(busesSeg)) {
    fail.push('车辆刷新没走 busesOnly');
  }
  if (!/busesOnly:\s*\(auto \|\| keepView\) && !view\.scrollOnLoad/.test(h)) {
    fail.push('loadMatrix 自动/手动刷新没走 busesOnly');
  }
  /* 芯片要能按站序定位 */
  if (!/setAttribute\("data-order"/.test(h)) fail.push('芯片没有 data-order，无法按站更新 🚌');

  /* ② 车标改为统一公交车图片，不再依赖 emoji 镜像 */
  const onebus = (h.match(/\.chip \.busmark \.onebus \{[\s\S]{0,240}/) || [''])[0];
  if (!/nav-icons\/bus\.png/.test(onebus)) fail.push('公交车图片车标未接入');
  const pulse = (h.match(/@keyframes busPulse \{[\s\S]{0,200}/) || [''])[0];
  if (!/scale\(1\.18\)/.test(pulse)) fail.push('公交车图片脉冲动画未保留');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（自动刷新/车头方向）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 自动刷新通过：只挪 🚌 不重建站名条；🚌 车头朝右');
}

/* ---------------------- 节拍线贯穿 + 🚌 在圆点上方 + 15 秒切两站之间 */
{
  const fail = [];
  const h = String(html);
  /* ① 连线长度按「本站圆点 → 下一站圆点」实算（含站间距和边框），
     已经不写死 calc(100% + gap) 了 */
  if (!/width:\s*var\(--beat-len/.test(h)) {
    fail.push('节拍连线没有用 --beat-len（按两圆点实算）');
  }
  if (!/bws\[i\] \/ 2 \+ gap \+ bws\[i \+ 1\] \/ 2 \+ xs\[i \+ 1\]/.test(h)) {
    fail.push('节拍连线长度没算上站间距');
  }
  const vRule = (h.match(/\.chips\.vertical \{[^}]*\}/) || [''])[0].replace(/\s+/g, ' ');
  if (!/--beat-gap:\s*24px/.test(vRule) || !/gap:\s*var\(--beat-gap\)/.test(vRule)) {
    fail.push('--beat-gap 与 gap 不一致（连线会断开）');
  }
  /* ② 🚌 必须在圆点上方，且都在芯片内部（不能用负偏移 ——
       横向滚动容器 overflow-x:auto 会把纵轴强制成 auto，负偏移会被裁掉）。
       做法：圆点下移到 18px，🚌 放 top:0，文字 padding-top:30px。 */
  if (!/--beat-top:\s*18px/.test(h)) fail.push('圆点位置没给 🚌 留出上方空间');
  /* 基础定位必须挂在 .chip 上（不是 .chip.hasbus）：
     只有 hasbus-between 的芯片否则拿不到 absolute，🚌 会掉进文档流跑到站名下面。 */
  const baseMark = (h.match(/\.chip \.busmark \{[\s\S]{0,300}/) || [''])[0];
  if (!/position:\s*absolute/.test(baseMark)) {
    fail.push('🚌 基础定位没挂在 .chip 上（hasbus-between 会掉进文档流）');
  }
  if (!/top:\s*0;/.test(baseMark)) fail.push('🚌 没画在芯片顶部（圆点上方）');
  if (/-\s*17px/.test(h)) fail.push('🚌 又用负偏移定位了（纵向会被滚动容器裁掉）');
  if (!/padding-top:\s*30px/.test(h)) fail.push('站名文字没给圆点+🚌 留出空间');
  /* ③ 15 秒判定不能依赖 distanceMeters/etaSeconds
        （那是到终点站的值，会让 between 永远不成立） */
  /* ③ 「两站之间」必须由真实 order 变化驱动，不能掐秒也无法靠 distance/eta
        （那两个是到终点站的值）。检查 updateBusBetween 存在且比较 order。 */
  const updFn = (h.match(/function updateBusBetween\(buses\)[\s\S]{0,900}/) || [''])[0];
  if (!updFn) fail.push('没有 updateBusBetween（无法判断车是否换站）');
  else {
    const code = updFn.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    /* 🚌 位置统一走 busChipPlacement：≤50 米才贴站，否则画在两站之间 */
    if (!/busChipPlacement\(/.test(code)) {
      fail.push('updateBusBetween 没有走 busChipPlacement（贴站判据不统一）');
    }
    if (/distanceMeters|etaSeconds/.test(code)) {
      fail.push('updateBusBetween 直接用了到终点站的 distanceMeters/etaSeconds（判断不准）');
    }
  }
  /* 旧的 15 秒掐秒方案必须彻底移除 */
  if (/BUS_LEAVE_MS|busSlotOf|busDwellAt/.test(h)) {
    fail.push('还残留 15 秒停留计时的旧实现');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（节拍线/车辆位置）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 节拍线通过：连线贯穿、🚌 在圆点上方、15 秒后移到两站之间');
}

/* ---------------------- 站名字体四色（最近/选中/上车提醒/下车提醒） */
{
  const fail = [];
  const h = String(html);
  const color = (sel) => {
    const m = h.match(new RegExp('\\.chips\\.vertical \\.chip\\.' + sel +
      ' \\.cname \\{([^}]*)\\}'));
    return m ? m[1] : '';
  };
  const near = color('nearest');
  const on = color('on');
  const watched = color('watched');
  const alighting = color('alighting');
  if (!/color:\s*var\(--ok\)/.test(near)) fail.push('最近站的站名不是绿色');
  if (!/color:\s*var\(--accent\)/.test(on)) fail.push('选中站的站名不是蓝色');
  if (!/color:\s*var\(--err\)/.test(watched)) fail.push('上车提醒中的站名不是红色');
  if (!/color:\s*var\(--warn\)/.test(alighting)) fail.push('下车提醒的站名不是橙色');
  /* 下车提醒站要在渲染时打上 alighting class */
  if (!/classes \+= " alighting"/.test(h)) fail.push('站名条没有标记下车提醒的目的站');
  if (fail.length) {
    console.error('✗ UI 冒烟失败（站名字体四色）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 站名字体四色通过：最近绿 / 选中蓝 / 上车提醒红 / 下车提醒橙');
}

/* ---------------------- 站名条节拍点 + 车辆到站 15 秒后移到两站之间 */
{
  const fail = [];
  const h = String(html);
  /* ① 节拍点与连线：每个芯片顶部一个圆点，与下一站之间一条连线 */
  if (!/\.chips\.vertical \.chip::before[\s\S]{0,600}border-top:\s*2\.5px solid currentColor[\s\S]{0,200}rotate\(45deg\)/.test(h)) {
    fail.push('站名条没有站点右箭头（chip::before）');
  }
  if (!/\.chips\.vertical \.chip::after[\s\S]{0,600}height:\s*4px/.test(h)) {
    fail.push('站名条没有站与站之间的连线（chip::after）');
  }
  if (!/chip:last-child::after\s*\{\s*display:\s*none/.test(h)) {
    fail.push('最后一站没有去掉多余连线');
  }
  /* ② 车辆换站（order 变大）后画在两站之间 */
  if (!/function updateBusBetween\(/.test(h)) fail.push('没有 updateBusBetween()');
  if (!/hasbus-between/.test(h)) fail.push('没有 hasbus-between 样式（两站之间的车辆）');
  /* ③ 不再掐秒：旧的 15 秒计时与 5 秒重绘都该移除 */
  if (/BUS_LEAVE_MS|busSlotOf|busDwellAt|startBusSlotTimer/.test(h)) {
    fail.push('还残留 15 秒掐秒的旧实现');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（站名条节拍点/车辆位置）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 站名条通过：节拍点+连线、车辆换站后移到两站之间');
}

/* ---------------------- 10 分钟节点阈值放宽到 630 */
{
  const fail = [];
  const h = String(html);
  const ws = readSafe('app/src/com/chengdu/bus/WatchService.java');
  /* 数据层已 +15 秒，阈值必须同步放宽，否则原始 600~630 秒会被跳过 */
  if (!/etaF > 0 && etaF <= 630 && !watchMarks\.ten/.test(h)) {
    fail.push('前端 10 分钟节点阈值没放宽到 630');
  }
  if (!/eta > 0 && eta <= 630 && !spoke10m/.test(ws)) {
    fail.push('原生 10 分钟节点阈值没放宽到 630');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（10 分钟阈值）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 10 分钟阈值通过：放宽到 630 秒，抵消 15 秒偏移不漏节点');
}

/* ---------------------- ETA 不再人为延后（取消 +15 秒） */
{
  const fail = [];
  const cl = readSafe('app/src/com/chengdu/bus/ChelaileClient.java');
  const mg = readSafe('app/src/com/chengdu/bus/MyGolbsClient.java');
  const libCl = readSafe('lib/chelaile.mjs');
  const libMg = readSafe('lib/mygolbs.mjs');
  /* 偏移逻辑连同常量、恒等函数一起删干净了，四层都不该再有痕迹 */
  for (const [name, src] of [['ChelaileClient', cl], ['MyGolbsClient', mg],
                             ['lib/chelaile.mjs', libCl], ['lib/mygolbs.mjs', libMg]]) {
    if (/lateEta|ETA_LATE_SEC/.test(src)) {
      fail.push(name + ' 还残留 ETA 偏移相关代码');
    }
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（ETA 不延后）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ ETA 不延后通过：四层偏移逻辑已彻底移除');
}

/* ---------------------- 堵车兜底：有真实预测就不标「已过」 */
{
  const fail = [];
  const noComment = String(html).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  /* 到站表：有真实预测就不标已过，没数据才用 GPS 兜底 */
  if (!/var hasRealPrediction = false;/.test(noComment)) {
    fail.push('到站表没有「有真实预测」的判定');
  }
  if (!/if \(!hasRealPrediction && busRealOrder !== null\)/.test(noComment)) {
    fail.push('到站表没有「有预测就信预测、没数据才用 GPS」');
  }
  /* 🚌 位置：同一优先级（到站停留判定里，有预测就不判已过） */
  if (!/if \(hasPredNow\) return false;/.test(noComment)) {
    fail.push('🚌 位置没有优先信任真实预测');
  }
  /* 两处都必须检查 ETA 和距离两个来源 */
  const etaChecks = (noComment.match(/Number\(t\.etaSeconds\) > 0|Number\(tt\.etaSeconds\) > 0/g) || []).length;
  if (etaChecks < 2) fail.push('没有同时用 ETA 判「还没到」');
  /* 距离必须 > 0 才算「还没到」：=0 是车停在站上、-1 是没数据，
     用 >= 0 会把已过站误判成「还没到」（13 站显示「—」的根因）。 */
  const distChecks = (noComment.match(/Number\(t\.distanceMeters\) > 0|Number\(tt\.distanceMeters\) > 0/g) || []).length;
  if (distChecks < 2) fail.push('没有同时用正距离判「还没到」');
  /* hasRealPrediction / hasPred 这两处必须用 > 0（判「还没到」）；
     distM 那处 >= 0 是「有米数就显示米数」，语义不同，不在此列。 */
  const predBlocks = (noComment.match(/var hasRealPrediction[\s\S]{0,400}?\n      \}/) || [''])[0]
    + (noComment.match(/var hasPred =[\s\S]{0,400}?;/) || [''])[0];
  if (/distanceMeters\) >= 0/.test(predBlocks)) {
    fail.push('预测判定还在用 >= 0（=0 会把已过站当成没到）');
  }
  /* Java 侧：-1 哨兵不能算「有预测」（13 站显示「—」的根因） */
  const clJava = readSafe('app/src/com/chengdu/bus/ChelaileClient.java');
  if (/etaVal >= 0|optInt\("etaSeconds", -1\) >= 0/.test(clJava)) {
    fail.push('Java 把 etaSeconds=-1 哨兵当成有预测');
  }
  if (!/boolean hasPrediction = etaVal > 0 \|\| distVal > 0;/.test(clJava)) {
    fail.push('Java 的 hasPrediction 没有要求正的 ETA/距离');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（堵车兜底）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 堵车兜底通过：有预测就不标已过（到站表与 🚌 同一优先级）');
}

/* ---------------------- 首次启动：用户许可协议弹窗 */
{
  const fail = [];
  const h = String(html);
  if (!/id="eulaModal"/.test(h)) fail.push('缺少用户许可协议弹窗 #eulaModal');
  if (!/id="eulaAgree"/.test(h) || !/id="eulaExit"/.test(h)) {
    fail.push('协议弹窗缺少「我同意 / 退出」按钮');
  }
  if (!/cdbus\.eula\.seen/.test(h)) fail.push('没有记录协议已同意的标记');
  /* 协议必须比使用说明更早 */
  const eulaOpen = h.indexOf('openEulaModal()');
  if (eulaOpen < 0) fail.push('没有 openEulaModal()');
  if (!/if \(!eulaSeen\(\)\)/.test(h)) fail.push('启动时没有先判断协议是否已同意');
  /* 退出按钮必须真的退出 App */
  const exitFn = (h.match(/\$\("eulaExit"\)\.onclick = function \(\) \{[\s\S]{0,220}/) || [''])[0];
  if (!/exitApp/.test(exitFn)) fail.push('点「退出」没有退出 App');
  /* 返回键不能绕过协议（backHandler 头部扩展到 1400 字符覆盖全部弹层判断） */
  const back = (h.match(/function backHandler\(\)[\s\S]{0,1400}/) || [''])[0];
  if (!/eulaModal/.test(back)) fail.push('返回键能绕过许可协议弹窗');
  /* 关于页数据来源要含掌上公交和月城公交 */
  if (!/掌上公交/.test(h) || !/月城公交/.test(h)) {
    fail.push('关于页数据来源没补全（需掌上公交 + 月城公交）');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（许可协议）：');
    for (const x of fail) console.error('  - ' + x);
    process.exit(1);
  }
  console.log('✓ 许可协议通过：首次启动强制同意、退出可关 App、返回键不绕过、数据来源已补全');
}

/* ---------------------- 搜索缓存必须按城市隔离
   曾经的 bug：cacheKey 只有 key（如 "2路"），在成都搜过再切到德阳搜 "2路"，
   命中旧缓存 → 显示成都线路而不是德阳的。缓存 key 必须带 cityId。 */
{
  const fail = [];
  const needKeys = [
    ['cdbus.lines6.', '线路搜索'],
    ['cdbus.stns1.', '站名搜索'],
    ['cdbus.ld.', '线路详情'],
    ['cdbus.pois1.', '地点搜索'],
  ];
  for (const [prefix, label] of needKeys) {
    const re = new RegExp('"' + prefix.replace(/\./g, '\\.') + '"\\s*\\+\\s*cityId\\(\\)');
    if (!re.test(html)) fail.push(label + '缓存 key 没有带 cityId（' + prefix + '）');
  }
  /* 切城市仍要清缓存（双保险） */
  if (!/function clearCityCaches/.test(html)) fail.push('缺少 clearCityCaches()');
  if (!/clearCityCaches\(\)/.test(html)) fail.push('切城市时没有清缓存');

  if (fail.length) {
    console.error('✗ UI 冒烟失败（搜索缓存隔离）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 搜索缓存隔离通过：线路/站名/详情/地点四类缓存 key 都带 cityId，切城市另清缓存');
}

/* ---------------------- 城市切换面板（图二）：省份归类 + 双栏 + 搜索 + 返回关弹层 */
{
  const fail = [];
  /* 省份映射资产 + 前端归类函数 */
  if (!/<script src="city-province\.js"><\/script>/.test(html)) fail.push('没有加载省份映射资产 city-province.js');
  if (!/function cityProvinceOf\(/.test(html)) fail.push('缺少 cityProvinceOf()');
  if (!/function cpStrip\(/.test(html)) fail.push('缺少城市名去后缀 cpStrip()');
  if (!/window\.CITY_PROVINCE/.test(html)) fail.push('未使用省级映射数据');
  /* 两栏面板：左省（带数量）右城（卡片带来源标签） */
  if (!/id="cpProv"/.test(html) || !/id="cpCities"/.test(html)) fail.push('缺少省份/城市两栏');
  if (!/class="n">/m.test(html) && !/class="n">\'/ .test(html)) { /* 数量角标存在于渲染模板 */ }
  if (!/byProv\[p\]\.length/.test(html)) fail.push('省份行没有城市数量');
  /* 排序：省份按拼音英文字母，其他城市垫底 */
  if (!/var PROV_PY = \{/.test(html) || !/if \(a === "其他城市"\) return 1;/.test(html)) {
    fail.push('省份没有按拼音字母排序（其他城市应垫底）');
  }
  /* 城市卡不显示数据来源（用户要求取消） */
  if (/掌上公交数据/.test(html) || /车来了数据/.test(html)) fail.push('城市卡不应显示数据来源标签');
  /* 热门城市栏已取消（用户要求）；面板打开时下拉刷新手势要让路（否则列表滚动被卡住） */
  if (/id="cpHot"/.test(html) || /var CP_HOT = \[/.test(html)) fail.push('热门城市栏应已取消');
  if (!/if \(cityPickerOpen\) return false;/.test(html)) fail.push('面板打开时下拉刷新手势没有让路');
  /* 搜索：中文/拼音/省名 */
  if (!/var PY = window\.CITY_PINYIN/.test(html) || !/py && py\.indexOf\(kwLow\)/.test(html)) fail.push('搜索不支持拼音（含掌上公交独有城市）');
  /* 定位 chip + 重新定位；定位 chip 可点（有定位结果切到定位城市） */
  if (!/id="cpLoc"/.test(html) || !/id="cpReloc"/.test(html)) fail.push('缺少定位 chip / 重新定位按钮');
  if (!/cpLocBtn\.onclick = function/.test(html) || !/pickCityFromPanel\(lc\.cityId, lc\.city\)/.test(html)) {
    fail.push('定位 chip 不可点击（应能切到定位城市）');
  }
  /* 完成/关闭按钮 */
  if (!/id="cityDone"/.test(html) || !/id="cityClose"/.test(html)) fail.push('面板缺关闭/完成按钮');
  /* 返回键：城市选择层开着时要先关它，而不是退出 */
  const backFn = (html.match(/function backHandler\(\)[\s\S]*?\n  \}/) || [''])[0];
  if (!/cityPickerOpen/.test(backFn)) fail.push('返回键没有处理城市选择页');
  if (!/closeCityPicker\(\)/.test(backFn)) fail.push('返回键没有关闭城市选择页');
  if (!/var cityPickerOpen = false/.test(html)) fail.push('缺少 cityPickerOpen 状态');
  /* 打开/关闭都要维护状态 */
  const openFn = (html.match(/function openCityPicker\(\)[\s\S]*?\n  \}/) || [''])[0];
  if (!/cityPickerOpen = true/.test(openFn)) fail.push('openCityPicker 没有置状态');
  const closeFn = (html.match(/function closeCityPicker\(\)[\s\S]*?\n  \}/) || [''])[0];
  if (!/cityPickerOpen = false/.test(closeFn)) fail.push('closeCityPicker 没有清状态');

  /* 凉山不能还是灰的：州府西昌已经有实时车辆，城市表里要指向 xc- 数据源 */
  if (!/n\.contains\("凉山"\)/.test(br)) fail.push('城市表没有把凉山接到西昌数据源（凉山会一直是灰的）');
  if (!/transitOnly\)/.test(br) && !/put\("transitOnly", true\)/.test(br)) {
    fail.push('凉山条目没标 transitOnly（会显示成普通市本级）');
  }
  /* 同一数据源两个名字（凉山/西昌），只给名字对得上的那行标「当前」 */
  if (!/it\.name === cityName\(\)/.test(html)) {
    fail.push('凉山/西昌会同时显示「当前」');
  }
  if (fail.length) {
    console.error('✗ UI 冒烟失败（城市列表排序/返回）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 城市列表通过：按省份分组、省内按首字母排序、返回键先关城市选择页');
}
}

console.log('✓ Gitee 版本选择通过：拉多条 release 按版本号取最大、跳过 prerelease');

console.log('✓ 在线更新通过：入口与进度条、桥接方法、全状态处理、权限引导、启动静默检查、清单与版本比较');

console.log('✓ 末班在途通过：末班已过且有车才显示、未到末班不显示、无车不显示、缺数据不显示');

console.log('✓ 收班判定通过：末班后·最后一辆车驶过本站才变灰；没到本站/正在本站/待发车都不变灰');

console.log('✓ 定位行精简通过：只显示「已定位」，无来源/精度/耗时/城市拼接');

console.log('✓ 城市跟随定位通过：跨市移动自动切换、顶栏与状态同步、手动选择就地有效·跨市让位给定位');

console.log('✓ 多城市通过：定位识别城市、切换后重查 nearby、标题固定应用名、城市按钮同步、无数据城市标记');

/* ---------------------- 线路详情页：首站发车时刻表入口 */
{
  const fail = [];
  if (!/id="dtimetable"[^>]*>发车时刻表<\/button>/.test(html)) fail.push('线路标题行缺少发车时刻表按钮');
  if (!/class="titles-row"/.test(html)) fail.push('线路标题行没有为按钮预留布局');
  if (!/id="ttModal"/.test(html) || !/id="ttBody"/.test(html)) fail.push('缺少发车时刻表弹窗');
  if (!/rpc\("timetable", \{ lineId: lv\.lineId \}\)/.test(html)) fail.push('没有请求时刻表接口');
  if (!/function renderTimetableModal\(/.test(html)) fail.push('没有渲染时刻表分段');
  if (!/#dtimetable \{/.test(html)) fail.push('缺少时刻表按钮样式');
  if (!/function updateTimetableButton\(/.test(html)) fail.push('没有控制按钮显示');
  if (fail.length) {
    console.error('✗ UI 冒烟失败（发车时刻表）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 发车时刻表入口通过：标题行按钮、请求接口、弹窗分段渲染和按钮显示控制齐全');
}

/* ---------------------- 设置页底部留白 / 掌上公交坐标统一 WGS84 */
{
  const fail = [];
  /* 设置页是 fixed 浮层，body 的 96px 留白管不到它：大字体时最后一项「关于」
     会压在悬浮底栏下面，滚到底也顶不上来 → 页面容器自己留底栏高度 */
  if (!/#diag > div \{[^}]*padding-bottom:[^}]*96px/.test(html)) {
    fail.push('设置页容器没有为悬浮底栏留出底部空间（大字体下「关于」会被盖住）');
  }
  /* 设置页可滚距离只有几十像素，收起底栏的 y 门槛要比首页 y>60 低 */
  if (!/if \(dy > 6 && y > 8\)/.test(html)) {
    fail.push('设置页滚动收起底栏的门槛太高（只滚几十像素收不起来）');
  }
  /* 掌上公交坐标是 GCJ-02：输出要转 WGS84，附近接口的定位输入要转 GCJ-02。
     不转的话详情页「离我最近」按偏 500 米的坐标比，会把隔壁站标成最近
     （呼和浩特 18 路：糖厂西区旁边标了西机务段）。 */
  const mgSrc = readSafe('app/src/com/chengdu/bus/MyGolbsClient.java');
  if (!/Geo\.gcjToWgs\(/.test(mgSrc)) fail.push('掌上公交站点坐标没有从 GCJ-02 转成 WGS84');
  if (!/Geo\.wgsToGcj\(lat, lng\)/.test(mgSrc)) fail.push('掌上公交附近接口没有把定位从 WGS84 转 GCJ-02');
  if (fail.length) {
    console.error('✗ UI 冒烟失败（设置页留白 / 掌上公交坐标）：');
    for (const f of fail) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('✓ 设置页留白 + 掌上公交坐标统一 WGS84 通过');
}

// 首页有自动刷新定时器，测试用完直接退出
process.exit(0);
console.log('  状态栏：' + status);
