/* v13：修复首页首次获取附近站点偶发失败。
 * 旧版页面里 nearby 的 RPC 一次 IOException 就把英文异常直接甩到首页，
 * 而且 autoLoad 失败后 15 秒定时器不会启动，页面永远停在错误/加载中。
 * 这里跨过页面闭包，在 AndroidBus 桥接层给 nearby 加 9 秒超时 + 二次重试，
 * 并在首页仍显示加载中/英文网络错误时兜底重拉。
 * 新页面已在源码里内置 rpcNearbyWithRetry/friendlyErrorText，会带
 * __cdBusNearbyRetryV13 标记，本补丁自动跳过。
 */
(function () {
  "use strict";
  if (window.__cdBusNearbyRetryV13) return;
  if (window.__cdBusHomeNearbyHotfixV13) return;
  window.__cdBusHomeNearbyHotfixV13 = true;

  var bridge = window.AndroidBus;
  if (bridge && typeof bridge.start === "function" && typeof bridge.poll === "function") {
    var origStart = bridge.start.bind(bridge);
    var origPoll = bridge.poll.bind(bridge);
    var pending = {};
    var seq = 0;

    function startAttempt(t) {
      t.started = Date.now();
      try {
        t.inner = origStart("nearby", t.payload);
        t.startError = "";
      } catch (e) {
        t.inner = null;
        t.startError = "网络不太稳定，请稍后重试";
      }
    }

    var wrappedStart = function (method, payload) {
      if (method !== "nearby") return origStart.apply(bridge, arguments);
      var id = "hotNearby" + (++seq);
      var t = { payload: payload, inner: null, attempt: 1, started: 0, startError: "" };
      pending[id] = t;
      startAttempt(t);
      return id;
    };

    var wrappedPoll = function (id) {
      var t = pending[id];
      if (!t) return origPoll(id);
      if (t.startError) {
        delete pending[id];
        return JSON.stringify({ state: "error", error: t.startError });
      }
      if (!t.inner) {
        delete pending[id];
        return JSON.stringify({ state: "error", error: "网络不太稳定，请稍后重试" });
      }
      var res;
      try { res = JSON.parse(origPoll(t.inner)); }
      catch (e) { res = { state: "error", error: "网络错误" }; }

      if (res.state === "running") {
        if (Date.now() - t.started > 9000) {
          if (t.attempt < 2) {
            t.attempt++;
            startAttempt(t);
            return JSON.stringify({ state: "running" });
          }
          delete pending[id];
          return JSON.stringify({ state: "error", error: "网络不太稳定，请稍后重试" });
        }
        return JSON.stringify({ state: "running" });
      }
      if (res.state === "ok") {
        delete pending[id];
        return JSON.stringify({ state: "ok", data: res.data });
      }
      if (t.attempt < 2) {
        t.attempt++;
        startAttempt(t);
        return JSON.stringify({ state: "running" });
      }
      delete pending[id];
      return JSON.stringify({ state: "error", error: "网络不太稳定，请稍后重试" });
    };

    /* Android 的 @JavascriptInterface 对象不一定可写：两个方法都成功装上
       才启用包装，装不上就保持原样，后面还有 DOM 兜底重拉，不能把页面弄坏。 */
    try {
      var oldStart = bridge.start;
      var oldPoll = bridge.poll;
      bridge.start = wrappedStart;
      bridge.poll = wrappedPoll;
      if (bridge.start !== wrappedStart || bridge.poll !== wrappedPoll) {
        throw new Error("bridge not writable");
      }
    } catch (e) {
      try { bridge.start = oldStart; bridge.poll = oldPoll; } catch (e2) {}
    }
  }

  var retryBusy = false;
  var lastRetry = 0;

  function homeNeedsRetry() {
    try {
      if (window.cdBusShouldAutoRefresh && !window.cdBusShouldAutoRefresh()) return false;
    } catch (e) {}
    var home = document.getElementById("home");
    if (home && String(home.className || "").indexOf("hidden") >= 0) return false;
    var list = document.getElementById("list");
    if (!list) return false;
    var text = String(list.textContent || list.innerHTML || "");
    return /正在获取附近公交站|SocketTimeout|java\.net|UnknownHost|Unable to resolve|Failed to connect|connect timed out|network is unreachable|网络不太稳定|出错了/i.test(text);
  }

  function retryHome() {
    if (retryBusy) return;
    if (typeof window.cdBusRefreshHome !== "function") return;
    retryBusy = true;
    lastRetry = Date.now();
    try {
      Promise.resolve(window.cdBusRefreshHome({ announce: false, budget: 18 })).then(function () {
        retryBusy = false;
      }, function () {
        retryBusy = false;
      });
    } catch (e) {
      retryBusy = false;
    }
  }

  setInterval(function () {
    if (retryBusy) return;
    if (Date.now() - lastRetry < 5000) return;
    if (!homeNeedsRetry()) return;
    retryHome();
  }, 3000);
})();
