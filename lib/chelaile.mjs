/**
 * 车来了（Chelaile）微信小程序接口客户端 —— 四川全省多城市。
 *
 * 背景：网上流传的 PHP 版（gist Ancientwood/774898f4…）走的是老的 App 接口
 * api.chelaile.net.cn/bus/*，现在整站返回 12009「该版本已不提供服务」。
 * 现行可用的是小程序接口 web.chelaile.net.cn/api/bus/*：
 *   - 请求签名  cryptoSign = md5( `"k"="v"&…` + "qwihrnbtmj" )
 *   - 返回体    encryptResult = base64( AES-256-ECB( json ) )
 * 这些参数来自社区逆向实现（SuperL-2233/chelaile-API），会随官方版本变动。
 *
 * 多城市要点：同一套接口，只把 cityId / localCityId 换掉就能查别的城市。
 * 城市清单见 lib/cities.mjs —— 那里记录了四川哪些市州有数据、哪些没有。
 */

import crypto from 'node:crypto';
import {
  CHENGDU,
  CITY_NODES,
  UNCOVERED_CITIES,
  findByName,
  findByCityId,
  nearestNode,
  withinCity,
} from './cities.mjs';

const BASE = 'https://web.chelaile.net.cn/api/bus/';
const SIGN_SALT = 'qwihrnbtmj';
const AES_KEY = Buffer.from('FF32AE65FBFD19414EAAFF6291A54B42', 'utf8');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/132.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) ' +
  'NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) ' +
  'UnifiedPCWindowsWechat(0xf254160a) XWEB/18055';

const BASE_PARAMS = {
  s: 'h5',
  wxs: 'wx_app',
  sign: '1',
  h5RealData: '1',
  v: '3.11.28',
  src: 'weixinapp_cx',
  ctm_mp: 'mp_wx',
  vc: '2',
  favoriteGray: '1',
  gpstype: 'wgs',
  geo_type: 'wgs',
  scene: '1256',
};

/** 兼容旧导入：默认城市仍是成都。 */
export { CHENGDU, CITY_NODES, UNCOVERED_CITIES };

/** 支持的城市（cityId → 名称），从注册表来，不再是只有成都/都江堰。 */
export const SUPPORTED_CITIES = Object.freeze(
  Object.fromEntries(CITY_NODES.map((node) => [node.cityId, node.name])),
);



export class BusApiError extends Error {
  constructor(message, { endpoint, status, cityId } = {}) {
    super(message);
    this.name = 'BusApiError';
    this.endpoint = endpoint;
    this.status = status;
    this.cityId = cityId;
  }
}

function cryptoSign(params) {
  const raw = Object.entries(params).map(([k, v]) => `"${k}"="${v}"`).join('&') + SIGN_SALT;
  return crypto.createHash('md5').update(raw, 'utf8').digest('hex');
}

function decrypt(encryptResult) {
  const decipher = crypto.createDecipheriv('aes-256-ecb', AES_KEY, null);
  decipher.setAutoPadding(true);
  return Buffer.concat([
    decipher.update(Buffer.from(encryptResult, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** 响应外面裹了 **YGKJ…YGKJ## 广告前缀，取第一个完整 JSON 对象。 */
function extractEnvelope(raw) {
  const start = raw.indexOf('{');
  if (start < 0) throw new BusApiError(`响应不是 JSON：${raw.slice(0, 120)}`);
  let depth = 0;
  for (let i = start; i < raw.length; i += 1) {
    if (raw[i] === '{') depth += 1;
    else if (raw[i] === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
    }
  }
  throw new BusApiError(`响应 JSON 被截断：${raw.slice(0, 120)}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 线路「站序 → sId」缓存（6 小时）：核对 nearby 的线路归属，见 #lineStationSids。 */
const LINE_STATIONS = new Map();

/**
 * 把一个城市名/cityId/坐标解析成注册表里的节点。
 *
 * 解析优先级：cityId > name > 坐标。
 * 坐标解析会先用最近中心点粗判，再交给调用方用真实站点距离复核（见 probeCity）。
 *
 * @returns {{node, reason, candidates}}
 */
export function resolveCity({ cityId, name, lat, lng } = {}) {
  if (cityId != null && String(cityId).trim() !== '') {
    const node = findByCityId(cityId);
    if (!node) {
      throw new BusApiError(`未知城市 cityId=${cityId}。用 \`cd-bus cities\` 查看可用城市。`);
    }
    if (node.covered === false) {
      throw new BusApiError(
        `${node.name}暂无实时公交数据${node.note ? `（${node.note}）` : ''}。` +
          (node.fallback?.length
            ? `可改用：${node.fallback.map((id) => findByCityId(id)?.name ?? id).join('、')}。`
            : ''),
        { cityId: String(cityId) },
      );
    }
    return { node, reason: 'cityId', candidates: [] };
  }

  if (name != null && String(name).trim() !== '') {
    const node = findByName(name);
    if (!node) {
      throw new BusApiError(`没听过这个城市：${name}。用 \`cd-bus cities\` 查看可用城市。`);
    }
    if (node.covered === false) {
      throw new BusApiError(
        `${node.name}暂无实时公交数据${node.note ? `（${node.note}）` : ''}。` +
          (node.fallback?.length
            ? `可改用：${node.fallback.map((id) => findByCityId(id)?.name ?? id).join('、')}。`
            : ''),
        { cityId: String(node.adcode) },
      );
    }
    return { node, reason: 'name', candidates: [] };
  }

  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    const near = nearestNode(lat, lng);
    if (!near) throw new BusApiError('城市注册表为空。');
    const uncovered = nearestUncovered(lat, lng);
    // 无数据城市比有数据节点更近，且确实在它的市中心范围内 → 如实报「没有数据」
    if (uncovered && (!near.node || uncovered.distance < near.distance)) {
      return {
        node: { ...uncovered.node, covered: false },
        reason: 'geo-uncovered',
        candidates: near.node ? [near.node] : [],
        distance: uncovered.distance,
      };
    }
    return {
      node: near.node,
      reason: 'geo',
      candidates: near.alternatives.map((alt) => alt.node),
      distance: near.distance,
    };
  }

  return { node: findByCityId(CHENGDU.cityId), reason: 'default', candidates: [] };
}

function nearestUncovered(lat, lng) {
  const ranked = UNCOVERED_CITIES
    .filter((c) => Array.isArray(c.center))
    .map((c) => ({ node: c, distance: Math.round(haversineSafe(lat, lng, c.center)) }))
    .sort((a, b) => a.distance - b.distance);
  const best = ranked[0];
  if (!best) return null;
  // 只有落在该州市中心 60 公里内才认为「人在那儿」
  return best.distance <= 60000 ? best : null;
}

function haversineSafe(lat, lng, center) {
  const [clat, clng] = center;
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(clat - lat);
  const dLng = toRad(clng - lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat)) * Math.cos(toRad(clat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 通用站名（招呼站 / 临时上下客处等）：同一条线多个同名站坐标不同，不能按站名归类。 */
function isGenericStopName(name) {
  const n = String(name || '').trim();
  return n === '招呼站' || n === '临时上下客处' || n === '临时站' || n === '招呼';
}

/**
 * 按坐标拆分通用站名卡片：接口按站名 + 共享 sId 归成一张卡（namesakeStSize=27），
 * 但每条线的 targetStation.order 在自家站表里坐标不同。
 * 用线路站序坐标分组，同坐标一个站台、不同坐标拆成多张卡，并按用户坐标重算距离。
 */
function splitGenericStopsByCoord(stops, lat, lng) {
  const out = [];
  for (const stop of stops) {
    const arr = stop.arrivals || [];
    if (!isGenericStopName(stop.name) || arr.length < 2) {
      out.push(stop);
      continue;
    }
    const groups = new Map();
    const unknown = [];
    for (const a of arr) {
      const idx = LINE_STATIONS.get(a.lineId);
      const c = idx && idx.coords ? idx.coords.get(Number(a.stationOrder) || 0) : null;
      if (!c || (!c[0] && !c[1])) { unknown.push(a); continue; }
      const key = `${Math.round(c[0] * 100000)},${Math.round(c[1] * 100000)}`;
      if (!groups.has(key)) groups.set(key, { lat: c[0], lng: c[1], arrivals: [] });
      groups.get(key).arrivals.push(a);
    }
    if (!groups.size) { out.push(stop); continue; }
    const originalDist = Number(stop.distanceMeters) || -1;
    const limit = Math.max(1000, (originalDist > 0 ? originalDist : 0) + 300);
    const split = [];
    for (const g of groups.values()) {
      const dist = Math.round(haversineSafe(lat, lng, [g.lat, g.lng]));
      const names = [];
      const seen = new Set();
      for (const a of g.arrivals) {
        if (a.lineName && !seen.has(a.lineName)) { seen.add(a.lineName); names.push(a.lineName); }
      }
      if (dist > limit) continue;
      split.push({
        ...stop,
        distanceMeters: dist,
        namesakeStSize: 1,
        lat: g.lat,
        lng: g.lng,
        lineNameList: names,
        lines: names,
        arrivals: g.arrivals,
      });
    }
    if (!split.length) { out.push(stop); continue; }
    split.sort((a, b) => a.distanceMeters - b.distanceMeters);
    out.push(...split);
    if (unknown.length) {
      const names = [];
      const seen = new Set();
      for (const a of unknown) {
        if (a.lineName && !seen.has(a.lineName)) { seen.add(a.lineName); names.push(a.lineName); }
      }
      out.push({
        ...stop,
        namesakeStSize: 1,
        lineNameList: names,
        lines: names,
        arrivals: unknown,
      });
    }
  }
  return out;
}

export class BusClient {
  /**
   * @param {object} opts
   * @param {string} opts.cityId    城市节点 id（默认成都 007）
   * @param {string} opts.cityName  城市名（与 cityId 二选一，cityId 优先）
   */
  constructor({ cityId = CHENGDU.cityId, cityName, timeoutMs = 15000, retries = 2 } = {}) {
    const resolved = resolveCity(cityName !== undefined ? { name: cityName } : { cityId });
    this.city = resolved.node;
    this.cityId = resolved.node.cityId;
    this.cityName = resolved.node.name;
    this.timeoutMs = timeoutMs;
    this.retries = retries;
  }

  /** 换一个城市（返回新实例，原实例不变）。 */
  withCity(cityIdOrName) {
    const resolved = resolveCity(
      /^\d+$/.test(String(cityIdOrName)) ? { cityId: String(cityIdOrName) } : { name: cityIdOrName },
    );
    return new BusClient({
      cityId: resolved.node.cityId,
      timeoutMs: this.timeoutMs,
      retries: this.retries,
    });
  }

  async #call(endpoint, params = {}) {
    const query = { ...BASE_PARAMS, cityId: this.cityId, localCityId: this.cityId, ...params };
    query.cryptoSign = cryptoSign(query);
    const url = `${BASE}${endpoint}?${new URLSearchParams(query)}`;

    let lastError;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': UA,
            'xweb_xhr': '1',
            'Content-Type': 'text',
            'Accept': '*/*',
            'Referer': 'https://servicewechat.com/wx71d589ea01ce3321/814/page-frame.html',
            'Accept-Language': 'zh-CN,zh;q=0.9',
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!res.ok) throw new BusApiError(`HTTP ${res.status}`, { endpoint, status: res.status, cityId: this.cityId });

        const envelope = extractEnvelope(await res.text());
        const jsonr = envelope.jsonr ?? {};
        const status = jsonr.status;
        if (status && !['00', '0000', '0'].includes(status)) {
          const msg = jsonr.errmsg || `接口返回状态 ${status}`;
          throw new BusApiError(msg, { endpoint, status, cityId: this.cityId });
        }
        const data = jsonr.data ?? {};
        return data.encryptResult ? JSON.parse(decrypt(data.encryptResult)) : data;
      } catch (err) {
        lastError = err;
        /* 重试判定：只对「确定不会自愈」的错误立即放弃。
           以前写的是 `err.status && err.status < 500` —— 但 status 是**字符串**
           （'01'/'02' 这种业务码），Number('01') === 1 < 500 恒成立，
           于是所有接口业务错误都直接抛出、一次都不重试。
           而实测「查不存在的线路」返回的是 0 条而不是错误码，
           说明 '01' 是上游临时故障（常见于请求过密被限流），隔一会儿就恢复。
           现在只有 4xx 这类明确拒绝才快速失败，其余一律退避重试。 */
        const code = Number(err instanceof BusApiError ? err.status : NaN);
        /* 4xx 里只有这两类是「真的没救了」，其余 4xx（尤其是 429 限流、408 超时）
           都应该退避重试 —— 限流恰恰是最该重试的情况。 */
        const hopeless = isFinite(code) && code >= 400 && code < 500
          && code !== 408 && code !== 429;
        if (hopeless) throw err;
        /* 限流/服务端故障多退一点，避免越重试越挤 */
        const backoff = (code === 429 || code === 503)
          ? 1200 * (attempt + 1)
          : 400 * (attempt + 1);
        if (attempt < this.retries) await sleep(backoff);
      }
    }
    throw lastError;
  }

  /**
   * 用坐标判断「人在哪个城市」。
   *
   * 先用车来了官方 citylist 接口（无需签名）拿官方 cityId，再和注册表对账：
   *   - 官方说得出 cityId 且在注册表里 → 直接用它；
   *   - 官方给不出 cityId（车来了把该地归到没有实时数据的州市）→ 返回 covered:false，
   *     并附上最近的有数据节点当 fallback。
   *
   * required=true 时，没有实时数据会直接抛错。
   */
  async resolveCityByGeo({ lat, lng, required = false } = {}) {
    if (lat == null || lng == null) {
      if (required) throw new BusApiError('缺少坐标，无法确认所在城市。');
      return { node: this.city, cityId: this.cityId, name: this.cityName, covered: true, source: 'default' };
    }

    const url = new URL('https://web.chelaile.net.cn/cdatasource/citylist');
    url.searchParams.set('type', 'gpsRealtimeCity');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lng', String(lng));
    url.searchParams.set('gpstype', 'wgs');
    url.searchParams.set('s', 'android');
    url.searchParams.set('v', '3.80.0');
    url.searchParams.set('src', 'webapp_default');

    const res = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    const payload = await res.json().catch(() => ({}));
    const official = payload?.data?.gpsRealtimeCity ?? null;
    const officialId = official?.cityId != null ? String(official.cityId) : null;
    const officialName = official?.cityName ? String(official.cityName) : '';

    // 1) 官方给了 cityId，且注册表里有 → 最可信
    if (officialId) {
      const node = findByCityId(officialId);
      if (node && node.covered !== false) {
        return {
          node, cityId: node.cityId, name: node.name, covered: true,
          officialName, source: 'chelaile', level: node.level,
        };
      }
    }

    // 2) 官方只给了名字（如「德阳」「凉山彝族自治州」）→ 可能是无数据州市
    const bare = officialName.replace(/市$|地区$|自治州$|藏族羌族自治州$|彝族自治州$|藏族自治州$/, '');
    const uncovered = UNCOVERED_CITIES.find(
      (c) => c.name === bare || officialName.includes(c.name),
    );
    if (uncovered) {
      const fallbackNodes = (uncovered.fallback ?? [])
        .map((id) => findByCityId(id))
        .filter(Boolean);
      if (required) {
        throw new BusApiError(
          `当前位置属于「${uncovered.name}」，该地暂无实时公交数据` +
            (fallbackNodes.length ? `。可改用：${fallbackNodes.map((n) => n.name).join('、')}。` : '。'),
          { cityId: null },
        );
      }
      return {
        node: { ...uncovered, covered: false },
        cityId: null,
        name: uncovered.name,
        covered: false,
        officialName,
        source: 'chelaile',
        fallback: fallbackNodes.map((n) => ({ cityId: n.cityId, name: n.name })),
        note: uncovered.note,
      };
    }

    // 3) 官方什么都没给 → 用本地注册表按坐标挑最近的
    const near = nearestNode(lat, lng);
    if (!near) throw new BusApiError('城市定位服务不可用，无法确认当前位置。');
    const node = near.node;
    const out = {
      node, cityId: node.cityId, name: node.name, covered: true,
      officialName, source: 'geo-registry', level: node.level,
    };
    if (required && !withinCity(node, lat, lng, 80000)) {
      throw new BusApiError(
        `当前位置离「${node.name}」市区约 ${Math.round(near.distance / 1000)} 公里，可能不在服务范围内。`,
      );
    }
    return out;
  }

  /**
   * 给定坐标，判断本城市能不能查到真实数据。
   *
   * 车来了对「坐标不在运营范围内」的处理很安静：接口照常 200，只是返回的站点
   * distance 全是 -1。所以这里拿 nearby 的距离字段当探针，比猜中心点半径靠谱。
   */
  async probeCity({ lat, lng } = {}) {
    if (lat == null || lng == null) {
      // 没坐标就用城市中心点试一下
      const center = this.city.center;
      if (!Array.isArray(center)) return { covered: false, reason: 'no-center' };
      [lat, lng] = center;
    }
    const data = await this.#call('stop!homePageInfo.action', {
      type: '1', act: '2',
      lat: String(lat), lng: String(lng),
      geo_lat: String(lat), geo_lng: String(lng),
    });
    const stops = data.nearSts ?? [];
    if (!stops.length) return { covered: false, reason: 'no-stops' };
    const real = stops.filter((st) => Number(st.distance) >= 0);
    if (!real.length) return { covered: false, reason: 'out-of-range', sample: stops.slice(0, 3).map((s) => s.sn) };
    return {
      covered: true,
      stops: real.length,
      nearest: Number(real[0].distance),
      sample: real.slice(0, 3).map((s) => s.sn),
    };
  }

  /** 旧接口名保留：坐标在本城市范围内就返回城市信息，否则抛错。 */
  async assertCity({ lat, lng, required = false } = {}) {
    const info = await this.resolveCityByGeo({ lat, lng, required });
    if (info.covered === false) {
      throw new BusApiError(
        `当前位置属于「${info.name}」，该地暂无实时公交数据` +
          (info.fallback?.length ? `。可改用：${info.fallback.map((f) => f.name).join('、')}。` : '。'),
      );
    }
    return info;
  }

  /** 兼容旧名字（旧代码里 assertChengdu 表示「确认在支持范围内」）。 */
  async assertChengdu(opts = {}) {
    return this.assertCity(opts);
  }

  /** 线路搜索：按线路号/关键字，本城市范围内。 */
  async searchLines(keyword) {
    const data = await this.#call('query!nSearch.action', {
      key: keyword,
      supportPhyStn: 'true',
    });
    const lines = data?.result?.lines ?? [];
    return lines
      .filter((line) => {
        if (Number(line.subwayV2) === 1) return false;      // 地铁
        if (String(line.name ?? '').startsWith('地铁')) return false;
        return true;   // 区县线路是纯数字 lineId，不能按前缀过滤
      })
      .map((line) => ({
        lineId: line.lineId,
        name: line.name,
        direction: line.direction ?? 0,
        startSn: line.startSn ?? '',
        endSn: line.endSn ?? '',
        firstTime: line.firstTime ?? '',
        lastTime: line.lastTime ?? '',
        cityId: this.cityId,
        city: this.cityName,
        caption: `${line.name}（${line.startSn || '?'} → ${line.endSn || '?'}）`,
      }));
  }

  /** 站点搜索：query!nSearch 的 result.stations（服务端最多给 3 条）。 */
  async searchStations(keyword) {
    const data = await this.#call('query!nSearch.action', {
      key: keyword,
      supportPhyStn: 'true',
    });
    const stations = data?.result?.stations ?? [];
    return stations
      .filter((st) => st.sn && Number(st.subwayV2) !== 1)
      .map((st) => ({
        stationId: st.sId,
        name: st.sn,
        lat: st.lat ?? 0,
        lng: st.lng ?? 0,
        distance: st.distance ?? 0,
        cityId: this.cityId,
        city: this.cityName,
      }));
  }

  /** 线路详情：首末班、票价、全部站点（含 sId / order / 坐标）。 */
  async lineDetail(lineId) {
    const data = await this.#call('line!encryptedLineDetail.action', {
      lineId,
      lat: '',
      lng: '',
      geo_lat: '',
      geo_lng: '',
    });
    const line = data.line ?? {};
    /**
     * 站点解析。
     *
     * 车来了对「临时不停靠」的站会把 order 设成 999、坐标设成 0,0，
     * 但 specialOrder 里保留着**真实站序**。实测 P02 / P10 的
     * 「石羊村」「子云村」就是这样：
     *
     *   {"sn":"石羊村","order":999,"special":1,"specialType":2,
     *    "specialLabel":"该站不停靠","specialOrder":15,
     *    "fakeDesc":"该站点车辆暂不停靠，恢复时间未定","wgsLat":0,"wgsLng":0}
     *
     * 以前只读 order，999 会把这些站排到终点之后（截图里就是它们
     * 跑到最右边）。现在用 specialOrder 落回真实位置，并带上标记，
     * 由界面决定怎么显示（灰一点、加个「不停靠」标签）。
     */
    /* 环线判定：首站和末站是同一个物理站（stationId 相同）。
       环线按 1..N 线性给站序，末站就是首站；这条信息要带给 arrivals
       做「绕环」计算（见下面的兜底逻辑）。 */
    const rawList = data.stations ?? [];
    const loopLen = rawList.length;
    const firstId = rawList[0]?.sId ?? '';
    const lastId = rawList[rawList.length - 1]?.sId ?? '';
    const loop = loopLen >= 3 && firstId !== '' && firstId === lastId;

    const stations = rawList.map((st) => {
      const specialType = Number(st.specialType ?? 0);
      /* specialType=2 是「该站不停靠」 */
      const suspended = specialType === 2 || Number(st.order) >= 999;
      const tag = Array.isArray(st.stationTags) && st.stationTags.length
        ? String(st.stationTags[0].name ?? '')
        : '';

      /* 站序用 specialOrder，不是 order。
         实测 P02（028-702-0）的 22 个站：
           order  = 1..14, 999, 999, 15, 16, 17, 18, 19, 20   ← 跳过特殊站后重编号
           specialOrder = 1..22                                ← 完整连续的真实站序
         两个特殊站（石羊村 order=999、子云村 order=999）会把编号错开，
         后面的白鸽(15)、江安村(16) 就和它们撞号了。
         所以整条线统一用 specialOrder，它始终是连续的。 */
      const hasSp = Number.isFinite(Number(st.specialOrder));
      const realOrder = hasSp ? Number(st.specialOrder) : Number(st.order);

      return {
        stationId: st.sId,
        order: realOrder,
        name: st.sn,
        lat: st.wgsLat,
        lng: st.wgsLng,
        /* 以下三个字段只有特殊站才有值，普通站是 false / 空串 */
        suspended,
        specialLabel: suspended ? String(st.specialLabel || tag || '该站不停靠') : '',
        specialNote: suspended ? String(st.fakeDesc || '') : '',
        /* 环线信息：arrivals 靠它判断要不要绕一圈找车 */
        loop,
        loopLen,
      };
    });
    const roads = (Array.isArray(data.roads) ? data.roads : []).map((seg) => {
      const list = Array.isArray(seg) ? seg : (seg ? [seg] : []);
      return list.filter(Boolean).map((p) => ({
        TPC: Number.isFinite(Number(p.TPC)) && Number(p.TPC) > 0 ? Number(p.TPC) : 1,
        TVL: Math.max(0, Math.min(4, Number(p.TVL) || 0)),
        mile: Number.isFinite(Number(p.mile)) ? Math.max(0, Number(p.mile)) : 0,
        specialType: Number(p.specialType) || 0,
      }));
    });
    return {
      lineId: line.lineId ?? lineId,
      name: line.name ?? '',
      lineNo: line.lineNo ?? '',
      direction: line.direction ?? 0,
      startSn: line.startSn ?? '',
      endSn: line.endSn ?? '',
      firstTime: line.firstTime ?? '',
      lastTime: line.lastTime ?? '',
      price: line.price ?? '',
      state: line.state ?? 0,
      sfNotOpen: Boolean(line.sfNotOpen),
      traffic: Number(data.traffic) || 0,
      roads,
      cityId: this.cityId,
      city: this.cityName,
      jxPath: data.jxPath ?? '',
      realCityId: line.realCityId ?? '',
      stations,
    };
  }

  /**
   * 线路道路几何（车来了 ljx 路径接口，返回沿道路的 WGS84 点串）。
   * lineDetail 的 jxPath 会是 http://api.chelaile.net.cn/basesearch/client/ljx/...
   * 这里统一换 https 再取；没有几何时返回空数组，由前端退回站点连线/高德公交线。
   */
  async linePath(lineId) {
    const detail = await this.lineDetail(lineId);
    let url = String(detail.jxPath || '').trim();
    if (!url) return { lineId: detail.lineId || lineId, gpsType: '', points: [] };
    url = url.replace(/^http:\/\//, 'https://');
    let lastErr = null;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA, 'xweb_xhr': '1', 'Content-Type': 'text', 'Accept': '*/*' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!res.ok) throw new BusApiError(`HTTP ${res.status}`, { endpoint: 'linePath', status: res.status, cityId: this.cityId });
        const envelope = extractEnvelope(await res.text());
        const jsonr = envelope.jsonr ?? {};
        const status = jsonr.status;
        if (status && !['00', '0000', '0'].includes(String(status))) {
          throw new BusApiError(jsonr.errmsg || `接口返回状态 ${status}`,
            { endpoint: 'linePath', status, cityId: this.cityId });
        }
        const data = jsonr.data ?? {};
        const tra = String(data.tra || '');
        const points = tra.split(';').map((seg) => {
          const p = seg.split(',');
          const lng = Number(p[0]);
          const lat = Number(p[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
              Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
          return { lng, lat };
        }).filter(Boolean);
        return {
          lineId: detail.lineId || lineId,
          gpsType: String(data.gpsType || 'wgs'),
          points,
        };
      } catch (err) {
        lastErr = err;
        if (attempt < this.retries) await sleep(400 * (attempt + 1));
      }
    }
    throw lastErr || new BusApiError('线路道路几何获取失败', { endpoint: 'linePath', cityId: this.cityId });
  }

  /** 首站发车时刻表（车来了 preStartTimetableNew）。 */
  async timetable(lineId) {
    const detail = await this.lineDetail(lineId);
    const base = {
      lineId: detail.lineId || lineId,
      lineNo: detail.lineNo || '',
      direction: String(detail.direction ?? 0),
    };
    const data = await this.#call('line!preStartTimetableNew.action', { ...base, tabType: '0' });
    const current = normalizeChelaileTimetable(data, detail, lineId);
    if (current.segments.length) return current;
    /* tabType=0 只有当天预测；没有时刻表时再查历史班次，优先昨日实际 */
    try {
      const hist = await this.#call('line!preStartTimetableNew.action', { ...base, tabType: '1' });
      const out = normalizeChelaileTimetable(hist, detail, lineId, true);
      if (out.segments.length) return out;
    } catch (e) { /* 历史班次失败就保留当天结果 */ }
    return current;
  }

  /**
   * 指定线路 + 站点的实时到站。
   * @returns {{station, buses:[{order, stationsAway, distanceMeters, etaSeconds, arrivalAt, arrived}]}}
   */
  async arrivals(lineId, station) {
    const data = await this.#call('line!encryptedBusDetail.action', {
      cshow: 'busDetail',
      specail: '0',
      specialType: 'undefined',
      lineId,
      targetOrder: String(station.order),
      specialTargetOrder: String(station.order),
      stationId: station.stationId,
      lat: String(station.lat ?? ''),
      lng: String(station.lng ?? ''),
      geo_lat: String(station.lat ?? ''),
      geo_lng: String(station.lng ?? ''),
      userId: '',
      h5Id: '',
      unionId: '',
      accountId: '',
      secret: '',
    });

    /* 环线上「已过站」的车不算真的过去了：绕一圈还会回来。
       先把它们的站序记下来，全部车都"已过站"时用绕环距离兜底。 */
    const behind = [];
    const buses = (data.buses ?? [])
      .filter((bus) => {
        if (Number(bus.distanceToWaitStn) >= 0) return true;
        const passedOrder = Number(bus.order ?? 0);
        if (passedOrder > 0) behind.push(passedOrder);
        return false;
      })
      .map((bus) => {
        const travel = (bus.travels ?? [])[0] ?? {};
        /* 不截断成 0：负数表示「这辆车已经驶过本站」，正数是还没到。
           以前 Math.max(0, …) 把两者压成都 0，导致「已驶过」被当成「即将进站」，
           也让收班判定分不清车到底还在不在本站之后。 */
        const stationsAway = Math.round(Number(station.order) - Number(bus.order ?? 0));
        const etaSeconds = Number.isFinite(travel.travelTime) ? travel.travelTime : null;
        return {
          order: bus.order,
          stationsAway,
          distanceMeters: Number(bus.distanceToWaitStn),
          etaSeconds,
          arrivalAt: travel.arrivalTime ?? null, // epoch ms
          arrived: stationsAway === 0,   /* 恰好到站；<0 是已驶过 */
        };
      })
      .sort((a, b) => a.stationsAway - b.stationsAway);

    /* 环线兜底：这一站前面一辆车都没有（环线上早段的站是常态），
       按「绕一圈还要几站」找最近的一辆。
       例：K1 线 30 站，车在第 28 站，你在第 2 站 → (2-28+30)%30 = 4 站。
       接口不给这种车的 ETA，所以 etaSeconds 为 null，wrapped 标记供界面区分。 */
    if (!buses.length && station.loop && behind.length) {
      const n = Number(station.loopLen);
      const target = Number(station.order);
      if (n > 1 && target > 0) {
        let bestOrder = 0;
        let bestAway = Infinity;
        for (const busOrder of behind) {
          let away = ((target - busOrder) % n + n) % n;
          if (away === 0) away = n;         // 同一站 = 还要一整圈
          if (away < bestAway) { bestAway = away; bestOrder = busOrder; }
        }
        if (bestOrder > 0) {
          buses.push({
            order: bestOrder,
            stationsAway: bestAway,
            distanceMeters: -1,
            etaSeconds: null,
            arrivalAt: null,
            arrived: false,
            wrapped: true,
          });
        }
      }
    }

    return { station, buses };
  }

  /**
   * 附近站点：每个站点的线路 + 每条线最近一辆车的到站信息。
   *
   * 数据源对齐参考 App（Trackr）：stop!encryptedHomePage.action（type=5）。
   * nearSts[].lines[] 每条线路都带完整 line 对象（endSn=方向终点）和
   * stnStates[]（travelTime 秒、value=还有几站）——没实时车的线路也有方向。
   * 接口异常/无数据时退回旧的 homePageInfo（type=1）。
   */
  async nearby(lat, lng, { limit = 5 } = {}) {
    let stops = null;
    try {
      stops = await this.#nearbyFromHomePage(lat, lng, limit);
    } catch (e) {
      stops = null;
    }
    if (stops && stops.length) {
      return {
        cityId: this.cityId,
        city: this.cityName,
        stops,
        allArrivals: stops.flatMap((s2) => s2.arrivals),
      };
    }
    return this.#nearbyLegacy(lat, lng, limit);
  }

  async #nearbyFromHomePage(lat, lng, limit) {
    const data = await this.#call('stop!encryptedHomePage.action', {
      type: '5',
      act: '2',
      permission: '0',
      lat: String(lat),
      lng: String(lng),
      geo_lat: String(lat),
      geo_lng: String(lng),
    });
    const nearSts = data.nearSts ?? [];
    const stops = [];
    for (const st of nearSts) {
      if (!st) continue;
      if (Number(st.isSubway) === 1) continue;
      const names = [];
      const seen = new Set();
      const own = [];
      for (const entry of st.lines ?? []) {
        const line = entry?.line;
        if (!line || !line.name) continue;
        if (!seen.has(line.name)) {
          seen.add(line.name);
          names.push(line.name);
        }
        /* stnStates 按到站顺序最多 3 辆；挑最近一辆有效状态 */
        let away = -1;
        let eta = -1;
        for (const ss of entry.stnStates ?? []) {
          if (!ss) continue;
          const v = Number(ss.value);
          const t = Number(ss.travelTime);
          if ((Number.isFinite(v) && v >= 0) || (Number.isFinite(t) && t > 0)) {
            away = Number.isFinite(v) ? v : -1;
            eta = Number.isFinite(t) ? t : -1;
            break;
          }
        }
        own.push({
          stationId: st.sId,
          stationName: st.sn,
          stationOrder: entry.targetStation?.order ?? 0,
          lineId: line.lineId,
          lineName: line.name,
          toward: line.endSn ?? '',
          firstTime: line.firstTime ?? '',
          lastTime: line.lastTime ?? '',
          preStartTime: entry.preStartTime ?? '',
          preArrivalTime: entry.preArrivalTime ?? line.preArrivalTime ?? '',
          stationsAway: away >= 0 ? away : null,
          etaSeconds: eta > 0 ? eta : null,
          arrived: away === 0,
        });
      }
      stops.push({
        stationId: st.sId,
        name: st.sn,
        distanceMeters: st.distance,
        lines: names,
        lat: st.lat ?? 0,
        lng: st.lng ?? 0,
        lineNameList: names,
        arrivals: own,
      });
    }
    /* 串线校验：encryptedHomePage 的 nearSts[].lines[] 会把线路挂到名字相近的
       站上（都江堰201A 挂到「龙溪村委会」，实际停在「龙溪村村委会」）。
       用线路自己的站表按 targetStation.order 核对 sId，对不上就剔除；
       站表拿不到时保留原样（宁可多显示，也不能删真线路）。 */
    const ids = new Set();
    for (const s of stops) for (const a of s.arrivals) if (a.lineId) ids.add(a.lineId);
    await Promise.all([...ids].map((id) => this.#lineStationSids(id)));
    for (const s of stops) {
      const kept = [];
      const keptNames = [];
      const seenName = new Set();
      for (const a of s.arrivals) {
        const map = LINE_STATIONS.get(a.lineId)?.map;
        const realSid = map ? map.get(Number(a.stationOrder) || 0) : null;
        if (realSid && s.stationId && realSid !== s.stationId) continue;
        kept.push(a);
        if (a.lineName && !seenName.has(a.lineName)) {
          seenName.add(a.lineName);
          keptNames.push(a.lineName);
        }
      }
      s.arrivals = kept;
      s.lineNameList = keptNames;
      s.lines = keptNames;
    }
    return splitGenericStopsByCoord(stops, lat, lng);
  }

  /** 取一条线的「站序 → 站点 sId」表（6 小时缓存）；失败返回 null。 */
  async #lineStationSids(lineId) {
    const hit = LINE_STATIONS.get(lineId);
    if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return hit.map;
    try {
      const data = await this.#call('line!encryptedLineDetail.action', {
        lineId,
        lat: '',
        lng: '',
        geo_lat: '',
        geo_lng: '',
      });
      const map = new Map();
      for (const st of data.stations ?? []) {
        if (!st) continue;
        const sid = st.sId ?? '';
        if (!sid) continue;
        const raw = Number(st.order) || 0;
        const real = st.specialOrder != null ? Number(st.specialOrder) : raw;
        map.set(real, sid);
        if (raw !== real) map.set(raw, sid);
      }
      const coords = new Map();
      for (const st of data.stations ?? []) {
        if (!st) continue;
        const raw = Number(st.order) || 0;
        const real = st.specialOrder != null ? Number(st.specialOrder) : raw;
        const wlat = Number(st.wgsLat) || 0;
        const wlng = Number(st.wgsLng) || 0;
        if (wlat || wlng) {
          coords.set(real, [wlat, wlng]);
          if (raw !== real) coords.set(raw, [wlat, wlng]);
        }
      }
      if (!map.size) return null;
      LINE_STATIONS.set(lineId, { at: Date.now(), map, coords });
      return map;
    } catch (e) {
      return null;
    }
  }

  async #nearbyLegacy(lat, lng, limit) {
    const data = await this.#call('stop!homePageInfo.action', {
      type: '1',
      act: '2',
      lat: String(lat),
      lng: String(lng),
      geo_lat: String(lat),
      geo_lng: String(lng),
    });

    const arrivals = (data.lines ?? []).map((entry) => {
      const target = entry.targetStation ?? {};
      const state = entry.stnState ?? {};
      /* 保留负值：away < 0 表示这辆车已经开过本站（往终点去了）。
         收班判定要用它区分「最后一辆车还在本站之前」和「已经驶过本站」。 */
      const stationsAway =
        target.order != null && state.order != null ? Math.round(target.order - state.order) : null;
      return {
        lineId: entry.line?.lineId,
        lineName: entry.line?.name,
        toward: entry.line?.endSn,
        stationName: target.sn,
        stationId: target.sId,
        stationOrder: target.order != null ? Number(target.order) : 0,
        stationsAway,
        etaSeconds: Number.isFinite(state.travelTime) ? state.travelTime : null,
        arrivalAt: state.arrivalTime ?? null,
        arrived: stationsAway === 0,
      };
    });

    const stops = (data.nearSts ?? []).slice(0, limit).map((st) => ({
      stationId: st.sId,
      name: st.sn,
      distanceMeters: st.distance,
      lines: st.lineNameList ?? [],
      lat: st.lat ?? 0,
      lng: st.lng ?? 0,
      lineNameList: st.lineNameList ?? [],
      arrivals: arrivals.filter((a) => a.stationId === st.sId),
    }));

    const ids = new Set();
    for (const s of stops) for (const a of s.arrivals) if (a.lineId) ids.add(a.lineId);
    await Promise.all([...ids].map((id) => this.#lineStationSids(id)));
    return {
      cityId: this.cityId,
      city: this.cityName,
      stops: splitGenericStopsByCoord(stops, lat, lng),
      allArrivals: arrivals,
    };
  }
}

function normalizeChelaileTimetable(data, detail, lineId, preferHistory = false) {
  const blocks = preferHistory ? [
    ['昨日实际', data.yesterdayTimetable],
    ['前日实际', data.beforeYesterdayTimetable],
    ['今日实际', data.timetable],
  ] : [
    ['今日预测', data.timetable],
    ['昨日实际', data.yesterdayTimetable],
    ['前日实际', data.beforeYesterdayTimetable],
  ];
  const segmentList = (block) => {
    const arr = block?.timetable;
    return Array.isArray(arr) ? arr : [];
  };
  let chosen = blocks.find(([, block]) => segmentList(block).some((seg) => {
    const times = Array.isArray(seg?.times) ? seg.times : [];
    const schedules = Array.isArray(seg?.schedules) ? seg.schedules : [];
    return times.length > 0 || schedules.length > 0;
  }));
  if (!chosen) chosen = blocks.find(([, block]) => block);
  const [source, block] = chosen || ['', null];
  const rawSegments = Array.isArray(data.timetable) ? data.timetable
    : Array.isArray(block?.timetable) ? block.timetable : [];
  const segments = [];
  for (const seg of rawSegments) {
    if (!seg) continue;
    let times = Array.isArray(seg.times) ? seg.times : [];
    if (!times.length && Array.isArray(seg.schedules)) {
      times = seg.schedules.map((t) => (typeof t === 'object' && t ? t.time : t)).filter(Boolean);
    }
    times = times.map((t) => (typeof t === 'object' && t ? t.time : String(t || ''))).filter(Boolean);
    const from = String(seg.fTime ?? '');
    const to = String(seg.eTime ?? '');
    const interval = String(seg.depIntervalTips ?? '');
    if (!times.length && !interval && !from && !to) continue;
    segments.push({ from, to, interval, times });
  }
  const tableType = Number(data.timeTableType ?? block?.timeTableType ?? 0);
  return {
    lineId: data.line?.lineId ?? detail.lineId ?? lineId,
    name: detail.name || data.line?.name || '',
    startSn: detail.startSn || data.line?.startSn || '',
    endSn: detail.endSn || data.line?.endSn || '',
    direction: Number(detail.direction ?? data.line?.direction ?? 0),
    mode: segments.length ? 'scheduled' : (tableType === 2 ? 'interval' : 'none'),
    source,
    title: block?.depTitle ?? '',
    desc: block?.depDesc ?? '',
    tip: block?.tip ?? data.tip ?? '',
    intervalM: Number(block?.stnDepIntervalM ?? data.stnDepIntervalM ?? 0),
    segments,
  };
}

/**
 * 多城市客户端：一次持有多个城市，按需切换。
 * 用于「全省巡检」这类要连着查很多城市的场景。
 */
export class MultiCityClient {
  constructor({ cityIds = CITY_NODES.filter((n) => n.level === 'city').map((n) => n.cityId), timeoutMs = 12000, retries = 1 } = {}) {
    this.timeoutMs = timeoutMs;
    this.retries = retries;
    this.clients = new Map();
    for (const id of cityIds) {
      this.clients.set(String(id), new BusClient({ cityId: String(id), timeoutMs, retries }));
    }
  }

  get(cityId) {
    const key = String(cityId);
    if (!this.clients.has(key)) {
      this.clients.set(key, new BusClient({ cityId: key, timeoutMs: this.timeoutMs, retries: this.retries }));
    }
    return this.clients.get(key);
  }

  /** 逐个城市探活：返回每个城市「能不能查到真实数据」。 */
  async healthCheck({ concurrency = 6 } = {}) {
    const entries = [...this.clients.entries()];
    const results = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < entries.length) {
        const [cityId, client] = entries[cursor++];
        const started = Date.now();
        try {
          const probe = await client.probeCity({ lat: client.city.center?.[0], lng: client.city.center?.[1] });
          results.push({
            cityId,
            city: client.cityName,
            group: client.city.group,
            covered: probe.covered,
            reason: probe.reason ?? '',
            nearest: probe.nearest ?? null,
            sample: probe.sample ?? [],
            ms: Date.now() - started,
          });
        } catch (err) {
          results.push({
            cityId,
            city: client.cityName,
            group: client.city.group,
            covered: false,
            reason: `error: ${err.message}`,
            ms: Date.now() - started,
          });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, entries.length) }, worker));
    return results.sort((a, b) => a.cityId.localeCompare(b.cityId));
  }
}
