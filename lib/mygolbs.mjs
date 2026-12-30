/**
 * 掌上公交（mygolbs）数据源 —— 车来了没覆盖的四川城市（德阳/广元/广安/甘孜/阿坝）。
 *
 * 与 app/src/com/chengdu/bus/MyGolbsClient.java 一一对应，用来做真实接口的冒烟测试。
 *
 * 接口：POST https://h5.mygolbs.com/ApiData.do（application/x-www-form-urlencoded）
 * 无签名、无 token、无加密，直接返回 JSON。
 * 命门：Origin 必须是 https://h5.mygolbs.com（末尾无斜杠）。
 */

const API = 'https://h5.mygolbs.com/ApiData.do';
const UA = 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36';

/** 到站时间整体延后 15 秒（与 lib/chelaile.mjs 一致；只给正数加）。 */

export const MG_CITIES = [
  { cityId: 'mg-deyang', name: '德阳市' },
  { cityId: 'mg-guangyuan', name: '广元市' },
  { cityId: 'mg-guangan', name: '广安市' },
  { cityId: 'mg-ganzi', name: '甘孜藏族自治州' },
  { cityId: 'mg-aba', name: '阿坝藏族羌族自治州' },
];

export function isMine(cityId) {
  return typeof cityId === 'string' && cityId.startsWith('mg-');
}

export function cityNameOfId(cityId) {
  return MG_CITIES.find((c) => c.cityId === cityId)?.name || '';
}

export function cityIdOfName(name) {
  if (!name) return '';
  const key = String(name).trim();
  return MG_CITIES.find((c) => c.name === key || c.name.replace('市', '') === key)?.cityId || '';
}

function parseAway(text) {
  if (!text) return 0;
  const m = String(text).match(/(\d+)\s*站/);
  return m ? parseInt(m[1], 10) : 0;
}

function parseEta(text) {
  if (!text) return -1;
  if (text.includes('即将到站')) return 0;
  const m = String(text).match(/(\d+)\s*分钟/);
  return m ? parseInt(m[1], 10) * 60 : -1;
}

/** CMD=103 的首末班：优先 beginTime/endTime，空就退 firstLast[0]。 */
function firstLastOf(data) {
  const fl = Array.isArray(data && data.firstLast) ? data.firstLast[0] : null;
  const first = String((data && data.beginTime) || (fl && fl.first) || '').trim();
  const last = String((data && data.endTime) || (fl && fl.last) || '').trim();
  return { first, last };
}

/* 掌上公交坐标是 GCJ-02；与 Java 端 Geo.gcjToWgs 保持同一套反解。 */
function gcjToWgs(lat, lng) {
  if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) return [lat, lng];
  const PI = Math.PI, A = 6378245.0, EE = 0.00669342162296594323;
  function tLat(x, y) {
    let r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
    r += (20.0 * Math.sin(y * PI) + 40.0 * Math.sin(y / 3.0 * PI)) * 2.0 / 3.0;
    r += (160.0 * Math.sin(y / 12.0 * PI) + 320 * Math.sin(y * PI / 30.0)) * 2.0 / 3.0;
    return r;
  }
  function tLng(x, y) {
    let r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    r += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
    r += (20.0 * Math.sin(x * PI) + 40.0 * Math.sin(x / 3.0 * PI)) * 2.0 / 3.0;
    r += (150.0 * Math.sin(x / 12.0 * PI) + 300.0 * Math.sin(x / 30.0 * PI)) * 2.0 / 3.0;
    return r;
  }
  let a = lat, b = lng;
  for (let i = 0; i < 8; i++) {
    const dLat = tLat(b - 105.0, a - 35.0), dLng = tLng(b - 105.0, a - 35.0);
    const radLat = a / 180.0 * PI, magic = 1 - EE * Math.sin(radLat) * Math.sin(radLat);
    const sqrtMagic = Math.sqrt(magic);
    const shLat = (dLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * PI);
    const shLng = (dLng * 180.0) / (A / sqrtMagic * Math.cos(radLat) * PI);
    a -= shLat; b -= shLng;
  }
  return [a, b];
}

export class MyGolbsClient {
  constructor(cityId, cityName) {
    this.cityId = cityId;
    this.cityName = cityName || cityNameOfId(cityId) || cityId;
  }

  async cmd(params) {
    const res = await fetch(API, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Origin: 'https://h5.mygolbs.com',
        Referer: 'https://h5.mygolbs.com/',
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json, text/plain, */*',
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(18000),
    });
    const text = await res.text();
    const json = JSON.parse(text);
    if (String(json.status) === '1') return json;
    throw new Error(json.msg || '接口返回失败');
  }

  base(cmd) {
    return { CMD: cmd, CITYNAME: this.cityName };
  }

  /** 城市线路目录（CMD=119，缓存 10 分钟）。 */
  async directory() {
    if (this._dir && Date.now() - this._dirAt < 600000) return this._dir;
    const data = await this.cmd(this.base('119'));
    this._dir = data.buslines || [];
    this._dirAt = Date.now();
    return this._dir;
  }

  /** 线路搜索：城市线路目录里筛 lineName 含关键字的，按 lineName+方向去重。 */
  async searchLines(keyword, limit = 30) {
    const lines = await this.directory();
    const kw = (keyword || '').trim();
    const seen = new Set();
    const out = [];
    for (const line of lines) {
      const name = line.lineName || '';
      if (!name) continue;
      if (kw && !name.includes(kw)) continue;
      const dir = line.upperOrDown === '2' ? 1 : 0;
      const key = name + '|' + dir;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        lineId: name + '|' + dir,
        name,
        direction: dir,
        startSn: line.from || '',
        endSn: line.to || '',
        firstTime: line.beginTime || '',
        lastTime: line.endTime || '',
      });
      if (limit > 0 && out.length >= limit) break;
    }
    return out;
  }

  /** 这条线路有没有实时数据（hasReal / 实时车辆 / 到站预测任一非空）。 */
  async hasRealtime(lineId, detail) {
    let name = lineId;
    let dir = 0;
    const bar = lineId.indexOf('|');
    if (bar > 0) {
      name = lineId.slice(0, bar);
      dir = parseInt(lineId.slice(bar + 1), 10) || 0;
    }
    const sts = detail && detail.stations ? detail.stations : [];
    const order = sts.length ? sts[Math.floor(sts.length / 2)].order : 1;
    const data = await this.cmd({
      ...this.base('104'),
      LINENAME: name,
      DIRECTION: String(dir === 1 ? 2 : 1),
      STATIONORDER: String(order),
    });
    return Number(data.hasReal || 0) === 1
      || (data.list || []).length > 0
      || (data.routeOnStationRTimeInfoList || []).length > 0;
  }

  async searchStations(keyword) {
    const data = await this.cmd({ ...this.base('102'), KEYWORD: keyword || '' });
    const out = [];
    /* 天津等城市把站名搜索结果放在 busstations，旧字段 data 为空。 */
    for (const st of data.data || data.busstations || []) {
      const name = st.stationName || st.name || '';
      if (!name) continue;
      out.push({
        stationId: st.stationID || name,
        name,
        lat: st.lat ?? st.station_lat ?? 0,
        lng: st.lon ?? st.lng ?? st.station_lon ?? 0,
        distance: st.dis ?? st.distance ?? 0,
      });
    }
    return out;
  }

  /** 附近站点 + 每条线路最近一辆车。CMD=106 → CMD=105。 */
  async nearby(lat, lng, limit = 5) {
    const data = await this.cmd({ ...this.base('106'), LAT: String(lat), LNG: String(lng) });
    const near = data.data || [];
    const stops = [];
    const allArrivals = [];
    for (const st of near.slice(0, limit)) {
      const name = st.name || '';
      const stop = {
        stationId: name,
        name,
        distanceMeters: st.dis || 0,
        lat: st.lat || 0,
        lng: st.lon || 0,
        arrivals: [],
        lineNameList: [],
      };
      try {
        const lines = await this.cmd({
          ...this.base('105'), STATIONNAME: name, MYLAT: '', MYLNG: '',
        });
        const dedup = new Set();
        for (const line of lines.data || []) {
          const lineName = line.lineName || '';
          if (!lineName) continue;
          if (!dedup.has(lineName)) {
            dedup.add(lineName);
            stop.lineNameList.push(lineName);
          }
          const nearText = line.neartext || '';
          const away = Number.isFinite(line.busToStationCount) ? line.busToStationCount : parseAway(nearText);
          const d = line.upperOrDown === '2' ? 1 : 0;
          const arr = {
            stationId: name,
            stationName: name,
            stationOrder: line.stationOrder || 0,
            lineId: lineName + '|' + d,
            lineName,
            firstTime: line.beginTime || '',
            lastTime: line.endTime || '',
            toward: line.to || '',
            stationsAway: away,
            etaSeconds: parseEta(nearText) > 0 ? parseEta(nearText) : null,
            arrived: nearText.includes('即将到站') || away === 0,
          };
          stop.arrivals.push(arr);
          allArrivals.push(arr);
        }
      } catch (e) {
        // 单站失败不影响其它站点
      }
      stops.push(stop);
    }
    return { stops, allArrivals };
  }

  /** 线路详情：CMD=103。 */
  async lineDetail(lineId) {
    let name = lineId;
    let dir = 0;
    const bar = lineId.indexOf('|');
    if (bar > 0) {
      name = lineId.slice(0, bar);
      dir = parseInt(lineId.slice(bar + 1), 10) || 0;
    }
    const data = await this.cmd({ ...this.base('103'), LINENAME: name, DIRECTION: String(dir === 1 ? 2 : 1) });
    const sts = data.data || [];
    const loop = data.loopType === 1;
    const stations = sts.map((st, i) => ({
      stationId: st.stationName || String(st.stationOrder || i + 1),
      order: st.stationOrder || i + 1,
      rawOrder: st.stationOrder || i + 1,
      name: st.stationName || st.showName || '',
      lat: st.station_lat || 0,
      lng: st.station_lon || 0,
      suspended: false,
      specialLabel: '',
      specialNote: '',
      loop,
      loopLen: sts.length,
    }));
    return {
      lineId,
      name: data.routeName || name,
      routeId: data.routeId == null ? '' : String(data.routeId),
      direction: dir,
      startSn: stations[0]?.name || '',
      endSn: stations[stations.length - 1]?.name || '',
      /* 首末班在 firstLast[] 里（"beginTime"/"endTime" 恒为空，别再用它们）。
         广元 15路两个方向都回 [{"first":"06:30","last":"20:00"}]。 */
      firstTime: firstLastOf(data).first,
      lastTime: firstLastOf(data).last,
      price: data.commonts || '',
      depDesc: '',
      depIntervalM: -1,
      departLeft: 0,
      departRight: 0,
      intervalLeft: -1,
      intervalRight: -1,
      preArrivalTime: data.planTime || '',
      stations,
    };
  }

  /** 掌上公交路况：CMD=104 的 speedlist/dislist → 车来了 roads 格式。 */
  async roads(lineId) {
    const out = [];
    let name = String(lineId || '');
    let dir = 0;
    const bar = name.indexOf('|');
    if (bar > 0) {
      dir = parseInt(name.slice(bar + 1), 10) || 0;
      name = name.slice(0, bar);
    }
    let data;
    try {
      data = await this.cmd({
        ...this.base('104'),
        LINENAME: name,
        DIRECTION: String(dir === 1 ? 2 : 1),
        STATIONORDER: '1',
      });
    } catch (e) { return out; }
    const speeds = Array.isArray(data.speedlist) ? data.speedlist : [];
    const dists = Array.isArray(data.dislist) ? data.dislist : [];
    for (let i = 0; i < speeds.length; i++) {
      const co = String(speeds[i]?.co || '').toLowerCase();
      const tvl = co === 'red' ? 3 : co === 'orange' ? 2 : co === 'green' ? 1 : 0;
      const mile = dists[i]?.d != null ? Number(dists[i].d) / 1000 : 0;
      out.push([{ TPC: 1, TVL: tvl, mile, specialType: 0 }]);
    }
    return out;
  }

  /** CMD=207：首站发车时刻表。先通过 CMD=103 拿到 routeId。 */
  async timetable(lineId) {
    const detail = await this.lineDetail(lineId);
    const out = {
      lineId: detail.lineId || lineId,
      name: detail.name || '',
      startSn: detail.startSn || '',
      endSn: detail.endSn || '',
      direction: detail.direction ?? 0,
      mode: 'none',
      source: '',
      title: '',
      tip: '该线路暂不提供首站发车时刻表',
      segments: [],
    };
    if (!detail.routeId) return out;
    const dir = Number(detail.direction) === 1 ? 1 : 0;
    const data = await this.cmd({
      ...this.base('207'),
      DIRECTION: dir === 1 ? '2' : '1',
      ROUTEID: String(detail.routeId),
      CITYKEY: '',
    });
    const planned = String(data.special || '0') === '1';
    out.title = planned ? '计划发车时刻' : '历史推算班次';
    out.source = planned ? '计划时刻' : '历史推算';
    out.tip = planned
      ? '本时刻表为计划发车时间，可能临时调整，仅供参考'
      : '本时刻表数据根据历史数据计算得出，仅供参考';
    for (const g of data.list || []) {
      if (!g) continue;
      let from = String(g.group || '');
      let to = '';
      let sep = from.indexOf('~');
      if (sep < 0) sep = from.indexOf('～');
      if (sep >= 0) { to = from.slice(sep + 1); from = from.slice(0, sep); }
      const peak = Number(g.peak || 0);
      const label = peak === 1 ? '早高峰' : peak === 2 ? '晚高峰' : '';
      const times = [...new Set((g.times || [])
        .filter((t) => t && Number(t.isDelete || 0) !== 1)
        .map((t) => String(t.time || '').trim())
        .filter(Boolean))].sort();
      if (!times.length && !from.trim() && !label) continue;
      out.segments.push({ from: from.trim(), to: to.trim(), interval: label, times });
    }
    if (out.segments.length) out.mode = 'scheduled';
    else out.tip = '该线路暂不提供首站发车时刻表';
    return out;
  }

  /** 本地估时：站数 × 每站约 120 秒；只在官方预测不可用时兜底。 */
  estimateEtaSeconds(away) { return away > 0 ? away * 120 : 0; }

  /** CMD=104 不可用时的兜底：用附近车辆(103)的站序估算，标注 estimated。 */
  async estimateFromNearby(lineId, station, name, targetOrder) {
    const out = [];
    try {
      const near = await this.nearby(station.lat || 0, station.lng || 0, 50);
      for (const stop of near.stops || []) {
        if (stop.stationId && station.stationId && stop.stationId !== station.stationId) continue;
        for (const a of stop.arrivals || []) {
          if (a.lineName !== name) continue;
          const away = a.stationsAway ?? -1;
          if (away < 0) continue;
          out.push({ busId: a.plate || a.busId || '', plate: a.plate || a.busId || '',
            stationsAway: away, etaSeconds: this.estimateEtaSeconds(away),
            distanceMeters: -1, estimated: true });
        }
      }
    } catch (e) { /* 兜底失败就返回空，由上层提示 */ }
    return out;
  }

  /** 到站：CMD=104。 */
  async arrivals(lineId, station) {
    let name = lineId;
    let dir = 0;
    const bar = lineId.indexOf('|');
    if (bar > 0) {
      name = lineId.slice(0, bar);
      dir = parseInt(lineId.slice(bar + 1), 10) || 0;
    }
    let data;
    try {
      data = await this.cmd({
        ...this.base('104'),
        LINENAME: name,
        DIRECTION: String(dir === 1 ? 2 : 1),
        STATIONORDER: String(station.order || 1),
      });
    } catch (e) {
      /* 广元等城市的 CMD=104 服务端 500，退到附近车辆本地估时 */
      return this.estimateFromNearby(lineId, station, name, station.order || 1);
    }
    /* list[]：车当前位置，index = 车所在站序（与 CMD=103 的 stationOrder 同量纲） */
    const busOrder = new Map();
    const busPos = new Map();
    for (const b of data.list || []) {
      const plate = b.busNumber || '';
      if (!plate) continue;
      busOrder.set(plate, b.index || 0);
      if (b.bus_lat && b.bus_lng) busPos.set(plate, gcjToWgs(Number(b.bus_lat), Number(b.bus_lng)));
    }
    const targetOrder = station.order || 1;
    const out = [];
    for (const f of data.routeOnStationRTimeInfoList || []) {
      const plate = f.busNumber || '';
      if (!plate) continue;
      const etaMin = f.busToStationTime ?? -1;
      const curOrder = busOrder.has(plate) ? busOrder.get(plate) : Math.max(0, targetOrder - parseAway(f.busToStationTips || ''));
      const pos = busPos.get(plate);
      out.push({
        busId: plate,
        plate,
        order: curOrder,
        moveTo: curOrder + 1,
        ...(pos ? { lat: pos[0], lng: pos[1] } : {}),
        stationsAway: Math.max(0, targetOrder - curOrder),
        distanceMeters: f.busToStationDistance ?? -1,
        etaSeconds: etaMin > 0 ? (etaMin * 60) : this.estimateEtaSeconds(Math.max(0, targetOrder - curOrder)),
        estimated: !(etaMin > 0),
        arrivalAt: null,
      });
    }
    out.sort((a, b) => a.order - b.order);
    return out;
  }

  /** 单车逐站矩阵，结构与 ChelaileClient.stationMatrix 一致（含 line/stations）。 */
  async stationMatrix(lineId, fromOrder, window) {
    const detail = await this.lineDetail(lineId);
    const all = detail.stations;
    const targets = all.filter((st) => st.order >= fromOrder).slice(0, window);
    if (!targets.length) return { line: detail, stations: all, buses: [], queriedFrom: 0, queriedTo: 0 };

    const buses = new Map();
    for (const st of targets) {
      let arr;
      try { arr = await this.arrivals(lineId, st); } catch (e) { continue; }
      for (const bus of arr) {
        const key = bus.busId;
        if (!key) continue;
        if (!buses.has(key)) {
          const meta = { busId: key, plate: bus.plate, order: bus.order,
            moveTo: bus.moveTo ?? (Number(bus.order) + 1), times: new Map() };
          if (bus.lat != null && bus.lng != null) { meta.lat = bus.lat; meta.lng = bus.lng; }
          buses.set(key, meta);
        }
        buses.get(key).times.set(st.order, {
          order: st.order, name: st.name,
          etaSeconds: bus.etaSeconds ?? -1, arrivalAt: bus.arrivalAt,
        });
      }
    }
    const terminusOrder = all[all.length - 1]?.order || 0;
    const busList = [...buses.values()].sort((a, b) => b.order - a.order);
    const busesOut = busList.map((b) => {
      const slices = targets.map((st) => {
        const slice = b.times.get(st.order) || {
          order: st.order, name: st.name, etaSeconds: null, arrivalAt: null,
        };
        /* 同 ChelaileClient：有真实预测/距离就不算已过 */
        const hasPred = (slice.etaSeconds != null && Number(slice.etaSeconds) >= 0)
          || (slice.distanceMeters != null && Number(slice.distanceMeters) >= 0);
        return { ...slice, passed: st.order < b.order && !hasPred };
      });
      return {
        busId: b.busId, plate: b.plate, order: b.order, moveTo: b.moveTo, times: slices,
        ...(b.lat != null && b.lng != null ? { lat: b.lat, lng: b.lng } : {}),
        stationsAway: Math.max(0, fromOrder - b.order),
        stationsToEnd: Math.max(0, terminusOrder - b.order),
        passedSelected: b.order > fromOrder,
        terminusOrder,
      };
    });
    const line = {
      lineId: detail.lineId, name: detail.name, startSn: detail.startSn, endSn: detail.endSn,
      firstTime: detail.firstTime, lastTime: detail.lastTime, depDesc: detail.depDesc,
      depIntervalM: detail.depIntervalM, departLeft: detail.departLeft, departRight: detail.departRight,
      intervalLeft: detail.intervalLeft, intervalRight: detail.intervalRight,
      preArrivalTime: detail.preArrivalTime,
    };
    const stations = all.map((st) => ({
      order: st.order, name: st.name, stationId: st.stationId,
      lat: st.lat, lng: st.lng, suspended: st.suspended, loop: st.loop, loopLen: st.loopLen,
    }));
    const roads = await this.roads(lineId);
    return {
      line, stations, buses: busesOut, roads,
      queriedFrom: targets[0].order, queriedTo: targets[targets.length - 1].order,
    };
  }

}
