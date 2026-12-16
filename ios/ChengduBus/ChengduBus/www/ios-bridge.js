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
 *   3) 无返回值的动作（speak/setView/openApp/…）直接 postMessage。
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
  bridge.appInfo   = syncStr("appInfo",   JSON.stringify({ version: "3.1.0", code: 301, platform: "ios" }));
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
  bridge.updateVersion   = syncStr("updateVersion",   JSON.stringify({ name: "3.1.0", code: 301 }));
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
  /* 导航：真正打开系统地图交给原生，JS 侧同步返回一个结果给页面显示 */
  bridge.navigate = function (appId, lat, lng, name, fromLat, fromLng) {
    var ok = typeof lat === "number" && typeof lng === "number" &&
      isFinite(lat) && isFinite(lng);
    if (!ok) return JSON.stringify({ ok: false, error: "坐标无效" });
    post("navigate", { appId: appId || "", lat: lat, lng: lng, name: name || "",
      fromLat: fromLat, fromLng: fromLng });
    return JSON.stringify({ ok: true, label: "系统地图", mode: "walk", distance: -1 });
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
