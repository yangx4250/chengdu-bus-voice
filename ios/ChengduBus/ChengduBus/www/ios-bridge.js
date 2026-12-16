/* ============================================================
 * 公交来了 iOS 桥接适配层
 *
 * JS 页面只认 window.AndroidBus，且所有方法都是「同步调用」——
 * 这是 Android addJavascriptInterface 的能力。WKWebView 的
 * messageHandlers.postMessage 是异步无返回值的，做不到同步。
 *
 * 解决办法：
 *   1) 需要同步返回的方法（appInfo/status/navApps/backend/location 等）
 *      用原生在页面加载前注入的 window.__IOS_SYNC__ 值/函数；
 *   2) rpc 走 start/poll：start 建一个任务（JS 侧同步建表），
 *      原生异步做完后调用 window.__cdBusResolve(taskId, json) 回填，
 *      poll 从表里读状态（running/ok/error），一次性交付；
 *   3) 无返回值的动作（speak/setView/…）直接 postMessage；
 *      有返回值的（导航、天府通）同步返回结果，同时 postMessage 让原生执行。
 * ============================================================ */
(function () {
  "use strict";

  var tasks = {};      /* id -> {state, data/error} */
  var seq = 0;
  var sync = window.__IOS_SYNC__ || {};
  var mh = (window.webkit && window.webkit.messageHandlers &&
            window.webkit.messageHandlers.cdBus) || null;

  function post(method, args) {
    if (mh) {
      try { mh.postMessage(JSON.stringify({ method: method, args: args || {} })); }
      catch (e) {}
    }
  }

  /* 原生异步完成后调用：window.__cdBusResolve(taskId, jsonString) */
  window.__cdBusResolve = function (id, json) {
    var t = tasks[id];
    if (!t) return;
    t.state = "ok";
    t.data = json;
  };
  window.__cdBusReject = function (id, error) {
    var t = tasks[id];
    if (!t) return;
    t.state = "error";
    t.error = error || "失败";
  };

  var bridge = {};

  /* ---------- 加密热更新（与安卓 BusBridge 同接口） ---------- */
  var hotState = "";
  var hotData = {};
  var hotVersion = 0;
  try { hotVersion = parseInt(sync.hotUpdateVersion, 10) || 0; } catch (e) {}
  window.__cdBusHotUpdateVersion = function (v) { hotVersion = Number(v) || 0; };
  window.__cdBusHotUpdateResult = function (state, data) {
    hotState = String(state || "");
    hotData = (data && typeof data === "object") ? data : {};
  };
  bridge.hotUpdateCheck = function () {
    hotState = "checking";
    hotData = {};
    post("hotUpdateCheck", []);
  };
  bridge.hotUpdatePoll = function () {
    var st = hotState, dt = hotData;
    if (st === "applied" || st === "error" || st === "idle") {
      hotState = "";
      hotData = {};
    }
    try { return JSON.stringify({ state: st || "", data: dt || {} }); }
    catch (e) { return '{"state":"","data":{}}'; }
  };
  bridge.hotUpdateVersion = function () { return Number(hotVersion) || 0; };

  /* ---------- rpc 的同步 start/poll ---------- */
  bridge.start = function (method, payload) {
    var id = "t" + (++seq);
    tasks[id] = { state: "running", data: null, error: null };
    post("rpc", { id: id, method: method, payload: payload });
    return id;
  };
  bridge.poll = function (id) {
    var t = tasks[id];
    if (!t) return JSON.stringify({ state: "error", error: "任务不存在" });
    var out;
    if (t.state === "running") {
      out = { state: "running" };
    } else if (t.state === "error") {
      out = { state: "error", error: t.error };
    } else {
      out = { state: "ok", data: t.data };
      delete tasks[id];                 /* 一次性交付 */
    }
    return JSON.stringify(out);
  };

  /* ---------- 需要同步返回的方法：用原生预注入值 ---------- */
  function syncStr(name, fallback) {
    return function () {
      var v = sync[name];
      if (v === undefined || v === null) return fallback === undefined ? "" : fallback;
      return typeof v === "function" ? v() : v;
    };
  }
  bridge.appInfo   = syncStr("appInfo",   JSON.stringify({ version: "3.1.0", code: 304, platform: "ios" }));
  /* 使用统计用：原生预注入 32 位 hex 设备指纹；缺失返回空串，页面不会统计 */
  bridge.deviceFingerprint = syncStr("deviceFingerprint", "");
  bridge.backend   = syncStr("backend",   "");
  bridge.navApps   = syncStr("navApps",   "[]");
  bridge.status    = syncStr("status",    "");
  bridge.location  = syncStr("location",  JSON.stringify({ lat: 0, lng: 0, stale: true, provider: "none" }));
  bridge.city      = function (a) { return (sync.city && sync.city(a)) || ""; };
  bridge.citytable = syncStr("citytable", "[]");
  bridge.watchStatus       = syncStr("watchStatus",       "{}");
  bridge.alightStatus      = syncStr("alightStatus",      "{}");
  bridge.heartbeatStatus   = syncStr("heartbeatStatus",   "{}");
  bridge.ignoringBatteryOptimizations = syncStr("ignoringBatteryOptimizations", true);
  bridge.updateVersion   = syncStr("updateVersion",   JSON.stringify({ name: "3.1.0", code: 304 }));
  bridge.updateCanInstall = syncStr("updateCanInstall", false);
  bridge.updateDownloaded = syncStr("updateDownloaded", "");
  bridge.lockNotifyOn    = syncStr("lockNotifyOn",    true);
  bridge.testLockNotify  = syncStr("testLockNotify",  "");
  bridge.lockNotifyDiag  = syncStr("lockNotifyDiag",  "");

  /* ---------- 无返回值的动作：postMessage ---------- */
  var VOID_METHODS = [
    "speak", "note", "setView", "exitApp", "setUiMode",
    "testTone", "testPcm", "testSysTone", "testSpeak", "setVolume",
    "startWatchService", "stopWatchService", "toggleWatchDiag",
    "setLockNotify", "askNotificationPermission", "primeNotificationChannels",
    "openWatchChannelSettings", "openAlightChannelSettings",
    "requestIgnoreBatteryOptimization", "startHeartbeat",
    "startAlightService", "stopAlightService", "updateAlightEta",
    "updateCheck", "updateDownload", "updateDownloadFrom", "updateCancel",
    "updateOpenInstallPermission", "updateInstall"
  ];
  VOID_METHODS.forEach(function (m) {
    bridge[m] = function () {
      var args = Array.prototype.slice.call(arguments);
      post(m, args);
    };
  });

  /* iOS 不能像 Android 一样在 App 内下载安装新包：更新检查立刻给出
     “没有新版”，页面就不会每 250ms 一直轮询 updatePoll。 */
  bridge.updatePoll = function () {
    return JSON.stringify({ state: "checked", data: { hasUpdate: false, latest: "" } });
  };
  bridge.getSystemUiMode = function () {
    try {
      return (window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
    } catch (e) { return "light"; }
  };

  /* ---------- 有返回值但异步场景可给默认值的 ---------- */
  /* 已安装的地图 App（原生 preloadSyncScript 用 canOpenURL 探测后注入） */
  function navInstalledApps() {
    var raw = sync.navApps;
    if (typeof raw === "function") raw = raw();
    if (!raw) return [];
    try {
      var d = JSON.parse(raw);
      return (d && Array.isArray(d.apps)) ? d.apps : [];
    } catch (e) { return []; }
  }
  /* 按页面选中的 id 找地图 App；找不到就退回系统地图（永远可用） */
  function navPickApp(appId) {
    var apps = navInstalledApps();
    var id = String(appId == null ? "" : appId);
    var i;
    for (i = 0; i < apps.length; i++) {
      if (String(apps[i].id) === id) return apps[i];
    }
    for (i = 0; i < apps.length; i++) {
      if (String(apps[i].id) === "geo") return apps[i];
    }
    if (apps.length) return apps[0];
    return { id: "geo", label: "系统地图", pkg: "com.apple.Maps" };
  }
  function navNum(v) { return typeof v === "number" && isFinite(v); }
  /* 只用于页面显示「约 N 米」，真正路线由地图 App 算 */
  function navDistance(fromLat, fromLng, lat, lng) {
    if (!navNum(fromLat) || !navNum(fromLng) || !navNum(lat) || !navNum(lng)) return -1;
    if (Math.abs(fromLat) < 1e-9 && Math.abs(fromLng) < 1e-9) return -1;
    var rad = Math.PI / 180;
    var dLat = (lat - fromLat) * rad, dLng = (lng - fromLng) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(fromLat * rad) * Math.cos(lat * rad) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
    return Math.round(6371000 * c);
  }
  /* 导航统一入口。返回结构与 Android Navigator 一致：
     {ok, app, label, mode:"walk"|"search", distance} 或 {ok:false,error} */
  function navGo(p) {
    if (p.searchOnly) {
      var q = String(p.query || p.name || "").replace(/^\s+|\s+$/g, "");
      if (!q) return { ok: false, error: "地点名称为空" };
      /* iOS 没有跨地图 App 的通用关键词搜索 scheme，统一交给系统地图 */
      post("navigate", { appId: "geo", lat: 0, lng: 0, name: "", searchOnly: true, query: q });
      return { ok: true, app: "geo", label: "系统地图", mode: "search" };
    }
    var lat = Number(p.lat), lng = Number(p.lng);
    if (!navNum(lat) || !navNum(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
        (lat === 0 && lng === 0)) {
      return { ok: false, error: "目标坐标无效" };
    }
    var app = navPickApp(p.appId);
    var appId = String(app.id || "geo");
    post("navigate", {
      appId: appId, lat: lat, lng: lng, name: String(p.name || ""),
      coordType: String(p.coordType || "wgs84"),
      fromLat: p.fromLat, fromLng: p.fromLng
    });
    return { ok: true, app: appId, label: app.label || "系统地图", mode: "walk",
      distance: navDistance(p.fromLat, p.fromLng, lat, lng) };
  }
  /* 新版规划页：带 coordType / searchOnly / query 的 JSON 入参 */
  bridge.navigateTarget = function (payload) {
    var p = {};
    try {
      p = (typeof payload === "string") ? (JSON.parse(payload) || {}) : (payload || {});
    } catch (e) { return JSON.stringify({ ok: false, error: "导航参数无效" }); }
    if (!p || typeof p !== "object") return JSON.stringify({ ok: false, error: "导航参数无效" });
    return JSON.stringify(navGo(p));
  };
  /* 旧调用：appId, lat, lng, name, fromLat, fromLng（坐标固定 WGS84） */
  bridge.navigate = function (appId, lat, lng, name, fromLat, fromLng) {
    return JSON.stringify(navGo({
      appId: appId, lat: lat, lng: lng, name: name,
      coordType: "wgs84", fromLat: fromLat, fromLng: fromLng
    }));
  };
  /* 天府通乘车码：页面按同步调用解析返回 JSON（ok/codepage/via），
     原生在后台打开 App Store / 天府通后立刻回一个结果，不能丢进 void 列表。 */
  bridge.openApp = function (pkg) {
    var target = String(pkg == null ? "" : pkg).replace(/^\s+|\s+$/g, "");
    if (!target) return JSON.stringify({ ok: false, error: "缺少包名" });
    var isTft = target === "com.chinarainbow.tft" ||
      target.toLowerCase() === "tftapp.com";
    post("openApp", isTft ? "com.chinarainbow.tft" : target);
    /* iOS 无法同步得知 App 是否安装：先回 pending，原生确定结果后
       再调用页面上的 cdbusAppOpenResult 更新提示。 */
    return JSON.stringify({ ok: true, pending: true });
  };
  bridge.permissions = function () { return "true"; };
  bridge.udp = function () { post("udp", Array.prototype.slice.call(arguments)); };

  window.AndroidBus = bridge;
})();
