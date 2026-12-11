(function(){
  var bus=window.AndroidBus, code=0;
  try { code=Number(JSON.parse(bus.updateVersion()).code)||0; } catch(e){}
  if (!bus || !code || code>=275 || window.__cdBusLegacyStatsPatch) return;
  window.__cdBusLegacyStatsPatch=true;
/*
 * 热更新补丁：统计打点迁移到新 namespace + 在线按设备去重
 *
 * 背景：旧打点用 cdbus-f47b5fed5d，live-<桶> 每次启动/回前台都 +1，
 *       同一设备一个桶被记多次，出现「在线 4 人 > 累计安装 2 台」。
 *       本补丁切到新 namespace，并让每台设备每 10 分钟桶只打一次点。
 *
 * 下发方式：make_hotupdate.py 打成加密 bundle，manifest 放到
 *          HotUpdate.MANIFEST_URL。App 启动静默检查会自动应用。
 */
(function () {
  "use strict";
  var NS = "cdbus-1cb40c28e1";
  var BASE = "https://abacus.jasoncameron.dev/hit/" + NS + "/";

  var LS = null;
  try { LS = window.localStorage; LS.setItem("__hp", "1"); LS.removeItem("__hp"); }
  catch (e) { LS = null; }
  function get(k) { try { return LS ? LS.getItem(k) : null; } catch (e) { return null; } }
  function put(k, v) { try { if (LS) LS.setItem(k, v); } catch (e) {} }
  function ping(k) {
    try {
      var im = new Image();
      im.referrerPolicy = "no-referrer";
      im.src = BASE + k + "?_=" + Date.now();
    } catch (e) {}
  }
  function dayStr() {
    var d = new Date();
    return "" + d.getFullYear()
      + (d.getMonth() + 1 < 10 ? "0" : "") + (d.getMonth() + 1)
      + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }
  function bucket() { return Math.floor(Date.now() / 600000); }

  function tick() {
    ping("open");
    var bk = "live-" + bucket();
    /* 每设备每桶只记一次：在线数 = 真设备数，不再是打点次数 */
    if (get("cdbus2_live_bucket") !== bk) {
      put("cdbus2_live_bucket", bk);
      ping(bk);
    }
    var day = dayStr();
    if (get("cdbus2_day") !== day) {
      put("cdbus2_day", day);
      ping("dev-" + day);
      ping("day-" + day);
    }
  }

  /* 累计安装：新 namespace 下的设备首次；卸载重装 localStorage 会清空，重新算一台 */
  if (LS && !get("cdbus2_installed")) {
    put("cdbus2_installed", "1");
    ping("uniq");
  }
  tick();

  /* 回前台也打点（新 namespace）；旧脚本的监听器仍打旧 namespace，不影响新面板 */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) tick();
  });

  window.__HOT_STATS_NS__ = NS;
})();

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
