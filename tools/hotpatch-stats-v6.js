/* 统计热修复：隔离旧统计的fetch/Image/XHR，恢复文件看板的新基线。
 * 已发出的旧请求不追溯修改；新脚本的请求使用捕获的原始fetch。
 * 旧宿主缺少原生指纹时使用本地安装标识，仅作为激活估算，不冒充跨卸载设备ID。
 */
(function () {
  "use strict";
  if (window.__cdBusStatsHotfixV6 || window.__CDBUS_DISABLE_STATS__) return;
  var bus = window.AndroidBus;
  if (!bus || typeof window.fetch !== "function") return;
  window.__cdBusStatsHotfixV6 = true;
  var originalFetch = window.fetch.bind(window);
  var reuseCurrentCounter = false;
  try {
    var scripts = document.scripts || [];
    for (var i = 0; i < scripts.length; i++) {
      var source = scripts[i].textContent || "";
      if (source.indexOf('var NS = "cdbus-file-d6a83b68ea"') >= 0 && source.indexOf('var pending = {}, completed = {}') >= 0 && window.__cdBusStatsStarted) reuseCurrentCounter = true;
    }
  } catch (e) {}
  function isStatsURL(value) {
    try {
      var url = new URL(String(value || ""), window.location.href);
      if (url.hostname === "bus-stats.bus-admin.workers.dev") return true;
      if (reuseCurrentCounter && url.pathname.indexOf('/cdbus-file-d6a83b68ea/') >= 0) return false;
      return url.hostname === "abacus.jasoncameron.dev" && /^\/(get|hit)\/cdbus-(?!download-page)(?!file-[^/]+-download\/)[^/]+\//.test(url.pathname);
    } catch (e) { return false; }
  }
  window.fetch = function (input, options) {
    if (isStatsURL(input && input.url ? input.url : input)) {
      return Promise.resolve(new Response('{"error":"retired stats channel"}', {status:503,headers:{"Content-Type":"application/json"}}));
    }
    return originalFetch(input, options);
  };
  var imageProto = window.HTMLImageElement && window.HTMLImageElement.prototype;
  var imageSrc = imageProto && Object.getOwnPropertyDescriptor(imageProto, "src");
  if (imageSrc && imageSrc.set && imageSrc.configurable) {
    Object.defineProperty(imageProto, "src", {
      configurable: true, enumerable: imageSrc.enumerable,
      get: imageSrc.get,
      set: function (value) { if (!isStatsURL(value)) imageSrc.set.call(this, value); }
    });
  }
  var setAttr = window.Element && window.Element.prototype.setAttribute;
  if (setAttr) window.Element.prototype.setAttribute = function (name, value) {
    if (this.tagName === "IMG" && String(name).toLowerCase() === "src" && isStatsURL(value)) return;
    return setAttr.call(this, name, value);
  };
  var xhrProto = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (xhrProto) {
    var open = xhrProto.open, send = xhrProto.send;
    xhrProto.open = function (method, url) {
      this.__cdBusRetiredStats = isStatsURL(url);
      if (!this.__cdBusRetiredStats) return open.apply(this, arguments);
    };
    xhrProto.send = function () { if (!this.__cdBusRetiredStats) return send.apply(this, arguments); };
  }
  window.__cdBusStatsStarted = true;
  window.__cdBusPrivateStatsStarted = true;
  window.__cdBusLegacyStatsPatch = true;
  var statsBridge = { deviceFingerprint: function () {
    try {
      if (bus.deviceFingerprint) {
        var fp = String(bus.deviceFingerprint() || "");
        if (/^[a-f0-9]{32}$/i.test(fp)) return fp;
      }
    } catch (e) {}
    try {
      var key = "cdbus.fileStats.installId", value = localStorage.getItem(key);
      if (!/^[a-f0-9]{32}$/i.test(value || "")) {
        var bytes = new Uint8Array(16);
        if (!window.crypto || !window.crypto.getRandomValues) return "";
        window.crypto.getRandomValues(bytes);
        value = Array.prototype.map.call(bytes, function (v) { return ("0"+v.toString(16)).slice(-2); }).join("");
        localStorage.setItem(key, value);
      }
      return value;
    } catch (e) { return ""; }
  }};
  if (reuseCurrentCounter) { window.__HOT_STATS_NS__ = "cdbus-file-d6a83b68ea"; return; }
  /* 新统计单独持有原fetch，绕过对旧脚本的网络拦截。 */
  (function (fetch) {

(function () {
  "use strict";
  if (window.__CDBUS_DISABLE_STATS__ || window.__cdBusStatsHotfixCounterStarted) return;
  var bridge = statsBridge;
  var fp = "";
  try { if (bridge && bridge.deviceFingerprint) fp = String(bridge.deviceFingerprint() || ""); } catch (e) {}
  /* 普通浏览器、无指纹桥的测试环境不发送任何统计请求。 */
  if (!/^[a-f0-9]{32}$/i.test(fp)) return;
  window.__cdBusStatsHotfixCounterStarted = true;
  var NS = "cdbus-file-d6a83b68ea";
  var BASE = "https://abacus.jasoncameron.dev/";
  var pending = {}, completed = {};
  var STORE = "cdbus.stats.confirmed." + NS + ".";
  function read(key) { try { return localStorage.getItem(STORE + key) === "1"; } catch (e) { return false; } }
  function save(key) { try { localStorage.setItem(STORE + key, "1"); } catch (e) {} }
  /* 超时/网络错误状态为 unknown。取消等待不等于服务端没处理，绝不重放写请求。 */
  function request(action, key) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () { finish("unknown"); }, 5000);
      function finish(value) {
        if (settled) return;
        settled = true; clearTimeout(timer); resolve(value);
      }
      try {
        fetch(BASE + action + "/" + NS + "/" + key + "?_=" + Date.now(), {
          cache: "no-store", mode: "cors", credentials: "omit", referrerPolicy: "no-referrer"
        }).then(function (r) {
          if (action === "get" && r.status === 404) { finish("missing"); return; }
          if (!r.ok) { finish("unknown"); return; }
          return r.json().then(function (data) {
            finish(data && typeof data.value === "number" && isFinite(data.value) && data.value >= 0 ? "exists" : "unknown");
          });
        }).catch(function () { finish("unknown"); });
      } catch (e) { finish("unknown"); }
    });
  }
  function countOnce(markKey, countKey) {
    if (pending[markKey] || completed[markKey] || read(markKey)) return;
    pending[markKey] = true;
    request("get", markKey).then(function (state) {
      if (state === "exists") { completed[markKey] = true; save(markKey); return; }
      if (state !== "missing") return;
      /* 只有明确404才登记。先确认设备标记，后加总数，避免总数成功而标记失败造成反复累加。
         两步不是事务，异常时可能少计；已发出的写请求不自动重试。 */
      completed[markKey] = true;
      return request("hit", markKey).then(function (marked) {
        if (marked !== "exists") return;
        save(markKey);
        return request("hit", countKey);
      });
    }).then(function () { delete pending[markKey]; }, function () { delete pending[markKey]; });
  }
  function dayStr() {
    var d = new Date();
    return "" + d.getFullYear() + (d.getMonth()+1 < 10 ? "0" : "") + (d.getMonth()+1) + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }
  function tick() {
    var day = dayStr(), bk = Math.floor(Date.now() / 600000);
    countOnce("u-" + fp, "uniq");
    countOnce("u-" + fp + "-d" + day, "dev-" + day);
    countOnce("u-" + fp + "-l" + bk, "live-" + bk);
    request("hit", "open"); request("hit", "day-" + day);
  }
  tick();
  document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });
})();

  })(originalFetch);
  window.__HOT_STATS_NS__ = "cdbus-file-d6a83b68ea";
})();
