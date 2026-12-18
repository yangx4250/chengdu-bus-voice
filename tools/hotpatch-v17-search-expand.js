/* v17：修复 K1/T1 这类「字母 + 一位数字」搜索被接口 8 条上限截断。
 * 旧包 searchLinesFuzzy 只对纯数字短号展开，K1 只查一次接口，
 * 结果里会漏掉 K17、K1线 等。这里在 AndroidBus 的 lines 调用层展开
 * K1 -> K1线 + K10..K19，合并去重后交给页面；并清掉旧 lines5 缓存。
 * 新页面已内置同样展开和 lines6 缓存（__cdBusSearchExpandV17），自动跳过。
 */
(function () {
  "use strict";
  if (window.__cdBusSearchExpandV17) return;
  if (window.__cdBusSearchExpandHotfixV17) return;
  window.__cdBusSearchExpandHotfixV17 = true;

  try {
    var stale = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && /^cdbus\.lines5\./.test(k)) stale.push(k);
    }
    for (var j = 0; j < stale.length; j++) localStorage.removeItem(stale[j]);
  } catch (e) {}

  var bridge = window.AndroidBus;
  if (!bridge || typeof bridge.start !== "function" || typeof bridge.poll !== "function") return;

  var origStart = bridge.start.bind(bridge);
  var origPoll = bridge.poll.bind(bridge);
  var pending = {};
  var seq = 0;

  function queriesFor(key) {
    var k = String(key || "").trim().toUpperCase();
    if (!/^[A-Z]{1,3}\d$/.test(k)) return null;
    var out = [k, k + "线"];
    for (var d = 0; d <= 9; d++) out.push(k + d);
    return out;
  }
  function startAttempt(t) {
    t.items = [];
    t.results = [];
    t.okCount = 0;
    for (var i = 0; i < t.queries.length; i++) {
      var args = {};
      for (var k in t.base) if (Object.prototype.hasOwnProperty.call(t.base, k)) args[k] = t.base[k];
      args.key = t.queries[i];
      var id = null;
      try { id = origStart("lines", JSON.stringify(args)); } catch (e) {}
      t.items.push({ id: id, done: false });
    }
  }
  function wrappedStart(method, payload) {
    if (method !== "lines") return origStart.apply(bridge, arguments);
    var base = {};
    try { base = JSON.parse(payload || "{}") || {}; } catch (e) { return origStart.apply(bridge, arguments); }
    var qs = queriesFor(base.key);
    if (!qs) return origStart.apply(bridge, arguments);
    var id = "hotLines" + (++seq);
    var t = { base: base, queries: qs, items: [], results: [], okCount: 0 };
    pending[id] = t;
    startAttempt(t);
    return id;
  }
  function wrappedPoll(id) {
    var t = pending[id];
    if (!t) return origPoll(id);
    var running = false;
    for (var i = 0; i < t.items.length; i++) {
      var it = t.items[i];
      if (it.done) continue;
      if (!it.id) { it.done = true; continue; }
      var res;
      try { res = JSON.parse(origPoll(it.id)); }
      catch (e) { res = { state: "error" }; }
      if (res.state === "running") { running = true; continue; }
      it.done = true;
      if (res.state === "ok") {
        t.okCount++;
        if (Array.isArray(res.data)) t.results = t.results.concat(res.data);
      }
    }
    if (running) return JSON.stringify({ state: "running" });
    delete pending[id];
    if (!t.okCount) return JSON.stringify({ state: "error", error: "网络不太稳定，请稍后重试" });
    var seen = {}, merged = [];
    for (var m = 0; m < t.results.length; m++) {
      var line = t.results[m];
      if (!line) continue;
      var key = String(line.lineId || line.name || "") + "|" + String(line.direction || "");
      if (seen[key]) continue;
      seen[key] = true;
      merged.push(line);
    }
    return JSON.stringify({ state: "ok", data: merged });
  }

  try {
    var oldStart = bridge.start;
    var oldPoll = bridge.poll;
    bridge.start = wrappedStart;
    bridge.poll = wrappedPoll;
    if (bridge.start !== wrappedStart || bridge.poll !== wrappedPoll) throw new Error("bridge not writable");
  } catch (e) {
    try { bridge.start = oldStart; bridge.poll = oldPoll; } catch (e2) {}
  }
})();
