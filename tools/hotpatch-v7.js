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

/* 旧版更新安装权限恢复：独立 DOM/桥接适配，支持重复注入。 */
(function () {
  "use strict";
  if (window.__cdBusInstallPermissionPatch) return;
  var bus = window.AndroidBus;
  if (!bus || !bus.updateCanInstall || !bus.updateInstall || !bus.updateDownloaded) return;
  // 新整包已有完整状态机，避免两套恢复逻辑同时拉安装器。
  try {
    var version = JSON.parse(bus.updateVersion());
    if (Number(version.code) >= 276) return;
  } catch (e) {}
  window.__cdBusInstallPermissionPatch = true;
  var waiting = false, attempting = false, prompted = false;
  var completed = "", dismissed = "";
  var savedResume = window.cdBusResume;
  var $ = function (id) { return document.getElementById(id); };
  function visible() {
    var modal = $("updModal");
    return modal && !modal.classList.contains("hidden");
  }
  function packageInfo() {
    try {
      var d = JSON.parse(bus.updateDownloaded() || "null");
      return d && d.size > 0 ? d : null;
    } catch (e) { return null; }
  }
  function token(d) { return String(d.path) + "|" + d.size + "|" + d.mtime; }
  function allowed() { try { return Boolean(bus.updateCanInstall()); } catch (e) { return false; } }
  function message(text, label) {
    var state = $("updModalState"), go = $("updModalGo"), later = $("updModalLater");
    if (state && state.textContent === text && go && go.textContent === label && !go.disabled) return;
    if (state) state.textContent = text;
    ["updSrcRow", "updSrcTip"].forEach(function (id) {
      var el = $(id); if (el) el.classList.add("hidden");
    });
    if (go) { go.classList.remove("hidden"); go.disabled = false; go.textContent = label; }
    if (later) later.classList.remove("hidden");
  }
  function install() {
    if (attempting) return;
    var d = packageInfo();
    if (!d) {
      waiting = false; prompted = false;
      message("安装包已失效，请重新下载", "立即更新");
      return;
    }
    attempting = true;
    waiting = false;
    completed = token(d); // 先标记，防止 resume/visibilitychange 双重触发
    var ok = false;
    try { ok = Boolean(bus.updateInstall()); } catch (e) {}
    attempting = false;
    if (ok) message("已打开系统安装器；取消后可点「继续安装」", "继续安装");
    else {
      completed = "";
      waiting = true;
      message("打开安装失败，请点「继续安装」重试", "继续安装");
    }
  }
  function recover() {
    if (!visible()) {
      if (waiting || prompted) {
        var closed = packageInfo(); if (closed) dismissed = token(closed);
      }
      waiting = false; prompted = false;
      return;
    }
    var state = $("updModalState");
    var text = state ? state.textContent : "";
    if (!waiting && /下载完成|正在打开安装/.test(text)) {
      var d = packageInfo();
      if (d && token(d) !== completed && token(d) !== dismissed) waiting = true;
    }
    if (!waiting || document.hidden) return;
    if (allowed()) install();
    else {
      prompted = true;
      message("请允许「安装未知应用」，开启后返回会自动继续", "开启安装权限");
    }
  }
  // 捕获阶段拦截恢复按钮，避开旧版 onclick 重新下载的逻辑。
  document.addEventListener("click", function (ev) {
    var go = $("updModalGo"), later = $("updModalLater"), modal = $("updModal");
    if (ev.target === later || ev.target === modal) {
      var d = packageInfo(); if (d) dismissed = token(d);
      waiting = false; prompted = false;
      return;
    }
    if (!go || !(ev.target === go || go.contains(ev.target)) || (!waiting && !prompted)) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    waiting = true;
    if (allowed()) install();
    else {
      try { bus.updateOpenInstallPermission(); } catch (e) {
        message("请在系统设置中开启安装权限后返回", "开启安装权限");
      }
    }
  }, true);
  window.cdBusResume = function () {
    recover();
    if (typeof savedResume === "function") return savedResume.apply(this, arguments);
    return true;
  };
  document.addEventListener("visibilitychange", function () { if (!document.hidden) recover(); });
  // 旧版 ready 事件由闭包处理；观察弹窗状态即可，无需篡改桥对象或页面函数。
  var modal = $("updModal");
  if (modal && typeof MutationObserver !== "undefined") {
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      setTimeout(function () { queued = false; recover(); }, 0);
    }).observe(modal, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }
  recover();
})();

/* 国内日志兜底：已审核的公开说明随加密补丁下发，不从 file:// 页面额外跨域请求。 */
(function () {
  "use strict";
  if (window.__cdBusReleaseNotesPatch) return;
  var notes = {
    "2.5.3": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复已知问题，增加用户体验"
    ],
    "2.5.4": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复已知问题，增加用户体验"
    ],
    "2.5.5": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复第一次更新因开权限而卡住的问题",
      "修复已知问题，增加用户体验"
    ]
  };
  var modal = document.getElementById("updModal");
  var version = document.getElementById("updModalVer");
  var box = document.getElementById("updModalNotes");
  if (!modal || !version || !box) return;
  window.__cdBusReleaseNotesPatch = true;
  var ownVersion = "", ownText = "";

  function render() {
    if (modal.classList.contains("hidden")) return;
    // 只匹配「版本 v目标（当前 x）」开头的目标版本，绝不按当前版本配日志。
    var match = /^\s*版本\s+[vV]?(\d+\.\d+\.\d+)(?![\d.\w-])/.exec(version.textContent || "");
    var target = match ? match[1] : "";
    var owned = ownVersion && box.textContent === ownText;
    if (owned && ownVersion !== target) {
      box.textContent = "";
      box.classList.add("hidden");
      ownVersion = ""; ownText = "";
    }
    // 接口已经给出了日志时保留原文；只填空白/隐藏区域。
    if (!box.classList.contains("hidden") && box.textContent.trim()) return;
    if (!Object.prototype.hasOwnProperty.call(notes, target)) return;
    box.textContent = "";
    var title = document.createElement("div");
    title.className = "un-title";
    title.textContent = "本版更新";
    box.appendChild(title);
    var list = document.createElement("ul");
    notes[target].forEach(function (text) {
      var li = document.createElement("li");
      li.textContent = text;
      list.appendChild(li);
    });
    box.appendChild(list);
    box.classList.remove("hidden");
    ownVersion = target;
    ownText = box.textContent;
  }
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () { queued = false; render(); }, 0);
  }
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(schedule).observe(modal, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["class"]
    });
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) schedule(); });
  render();
})();

/* 接管旧版底栏手势：滑动和点击共用现有按钮入口，始终先进入线路选择页。 */
(function () {
  "use strict";
  function install() {
    if (window.__cdBusTabbarSwipePatch) return;
    var bar = document.getElementById("tabbar");
    var pill = document.getElementById("tabPill");
    var bus = document.getElementById("tabBus");
    var metro = document.getElementById("tabMetro");
    if (!bar || !pill || !bus || !metro || typeof metro.onclick !== "function") return;
    window.__cdBusTabbarSwipePatch = true;
    var drag = null, suppressClickUntil = 0;
    function snap(button, animate) {
      var br = bar.getBoundingClientRect(), r = button.getBoundingClientRect();
      if (!r.width) return;
      pill.style.transition = animate === false ? "none" : "";
      pill.style.left = (r.left - br.left) + "px";
      pill.style.width = r.width + "px";
    }
    function current() { return metro.classList.contains("on") ? metro : bus; }
    // 捕获阶段挡住旧的 touch 处理，避免旧闭包把拖动直接导航到详情。
    bar.addEventListener("touchstart", function (e) {
      e.stopImmediatePropagation();
      if (!e.touches || e.touches.length !== 1) { drag = null; snap(current(), true); return; }
      var br = bar.getBoundingClientRect(), pr = pill.getBoundingClientRect();
      drag = { x: e.touches[0].clientX, y: e.touches[0].clientY,
        left: pr.left - br.left, width: pr.width, next: pr.left - br.left,
        barWidth: br.width, moved: false, cancelled: false };
    }, { capture: true, passive: true });
    bar.addEventListener("touchmove", function (e) {
      e.stopImmediatePropagation();
      if (!drag) return;
      if (!e.touches || e.touches.length !== 1) { drag.cancelled = true; return; }
      if (drag.cancelled) return;
      var dx = e.touches[0].clientX - drag.x;
      var dy = e.touches[0].clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) >= 5) { drag.cancelled = true; return; }
        if (Math.abs(dx) < 5) return;
      }
      drag.moved = true;
      if (e.cancelable) e.preventDefault();
      drag.next = Math.max(4, Math.min(drag.barWidth - drag.width - 4, drag.left + dx));
      pill.style.transition = "none";
      pill.style.left = drag.next + "px";
    }, { capture: true, passive: false });
    bar.addEventListener("touchend", function (e) {
      e.stopImmediatePropagation();
      if (!drag) return;
      var last = drag; drag = null;
      if (last.cancelled) { suppressClickUntil = Date.now() + 400; snap(current(), true); return; }
      if (!last.moved) return; // 正常点按交给原来的 onclick。
      if (e.cancelable) e.preventDefault();
      suppressClickUntil = Date.now() + 400;
      var br = bar.getBoundingClientRect(), rb = bus.getBoundingClientRect(), rm = metro.getBoundingClientRect();
      var cx = br.left + last.next + last.width / 2;
      var near = Math.abs(cx - rb.left - rb.width / 2) <= Math.abs(cx - rm.left - rm.width / 2) ? bus : metro;
      // 原来的按钮 onclick 没接收到旧拖动事件，闭包里的 dragged 保持 false。
      if (typeof near.onclick === "function") near.onclick.call(near);
      snap(near, true);
    }, { capture: true, passive: false });
    bar.addEventListener("touchcancel", function (e) {
      e.stopImmediatePropagation(); drag = null;
      suppressClickUntil = Date.now() + 400; snap(current(), true);
    }, { capture: true, passive: true });
    bar.addEventListener("click", function (e) {
      if (Date.now() >= suppressClickUntil) return;
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    snap(current(), false);
  }
  install();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true });
})();

/* 国内日志兜底：已审核的公开说明随加密补丁下发，不从 file:// 页面额外跨域请求。 */
(function () {
  "use strict";
  if (window.__cdBusReleaseNotesPatchVersion >= 7) return;
  var notes = {
    "3.0.0": [
      "UI 重构，界面改为液态玻璃。",
      "接入宜宾智轨实时到站信息。",
      "增加深／浅色模式跟随系统切换。",
      "修复已知问题，提升用户体验。"
    ],
    "2.5.3": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复已知问题，增加用户体验"
    ],
    "2.5.4": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复已知问题，增加用户体验"
    ],
    "2.5.5": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复第一次更新因开权限而卡住的问题",
      "修复已知问题，增加用户体验"
    ]
  };
  var modal = document.getElementById("updModal");
  var version = document.getElementById("updModalVer");
  var box = document.getElementById("updModalNotes");
  if (!modal || !version || !box) return;
  window.__cdBusReleaseNotesPatch = true;
  window.__cdBusReleaseNotesPatchVersion = 7;
  var ownVersion = "", ownText = "";

  function render() {
    if (window.__cdBusReleaseNotesPatchVersion !== 7 || modal.classList.contains("hidden")) return;
    // 只匹配「版本 v目标（当前 x）」开头的目标版本，绝不按当前版本配日志。
    var match = /^\s*版本\s+[vV]?(\d+\.\d+\.\d+)(?![\d.\w-])/.exec(version.textContent || "");
    var target = match ? match[1] : "";
    var owned = ownVersion && box.textContent === ownText;
    if (owned && ownVersion !== target) {
      box.textContent = "";
      box.classList.add("hidden");
      ownVersion = ""; ownText = "";
    }
    // 接口已经给出了日志时保留原文；只填空白/隐藏区域。
    if (!box.classList.contains("hidden") && box.textContent.trim()) return;
    if (!Object.prototype.hasOwnProperty.call(notes, target)) return;
    box.textContent = "";
    var title = document.createElement("div");
    title.className = "un-title";
    title.textContent = "本版更新";
    box.appendChild(title);
    var list = document.createElement("ul");
    notes[target].forEach(function (text) {
      var li = document.createElement("li");
      li.textContent = text;
      list.appendChild(li);
    });
    box.appendChild(list);
    box.classList.remove("hidden");
    ownVersion = target;
    ownText = box.textContent;
  }
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () { queued = false; render(); }, 0);
  }
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(schedule).observe(modal, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["class"]
    });
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) schedule(); });
  render();
})();
