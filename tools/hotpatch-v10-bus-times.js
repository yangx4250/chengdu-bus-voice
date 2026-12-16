/* v10：详情页站名条补上「后面几辆车」的时间。
 * 新页面（3.1.1+ 或新 iOS 包）已经内置 chipWhenMore，本补丁直接跳过；
 * 旧 Android 页面没有这个闭包函数，只能从公开的 window.cdBusLineView()
 * 取线路/车辆数据，给每个 .chip[data-order] 的 .cwhen 追加 .cmore。
 */
(function () {
  "use strict";
  if (window.__cdBusBusTimesV10) return;
  window.__cdBusBusTimesV10 = true;
  if (window.cdBusChipWhenMore) return;   /* 新页面已内置，不重复加 */

  var STYLE_ID = "cdbus-bus-times-v10-css";
  var ARRIVE_M = 50;

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function sliceAt(bus, order) {
    var times = (bus && bus.times) || [];
    for (var i = 0; i < times.length; i++) {
      if (Number(times[i].order) === Number(order)) return times[i];
    }
    return null;
  }
  function urgency(sl) {
    if (!sl) return Infinity;
    var e = num(sl.etaSeconds), d = num(sl.distanceMeters);
    var hasE = e !== null;
    var hasD = d !== null && d >= 0;
    if (hasD && d <= ARRIVE_M) return -1;
    if (hasE && e >= 0) return e;
    if (hasD) return d / 5;
    return Infinity;
  }
  function fmtEta(seconds) {
    if (!(seconds > 0)) return "";
    var half = Math.round(seconds / 30);
    if (half <= 1) return "30秒内";
    var m = Math.floor(half / 2);
    var r = half % 2;
    return m + "分" + (r ? "30秒" : "");
  }
  function fmtDistance(meters) {
    var m = Math.max(0, Math.round(Number(meters)));
    if (!isFinite(m)) return "";
    if (m <= ARRIVE_M) return "已到站";
    if (m <= 100) return m + " 米";
    return (Math.round(m / 10) * 10) + " 米";
  }
  function sliceText(t) {
    if (!t) return "";
    var e = num(t.etaSeconds), d = num(t.distanceMeters);
    var hasPred = (e !== null && e > 0) || (d !== null && d > 0);
    if (t.passed && !hasPred) return "";      /* 已经开过本站 */
    if (d !== null && d >= 0 && d <= ARRIVE_M) return "已到站";
    if (d !== null && d >= 0 && d <= 500) return fmtDistance(d);
    if (e !== null && e > 0) return fmtEta(e);
    return "";
  }
  function idOf(bus) {
    return String((bus && (bus.busId || bus.plate)) || "");
  }
  function moreFor(station, lv) {
    var list = (lv && lv.buses) || [];
    var order = Number(station.order);
    if (!list.length) return [];
    /* 复刻旧页面 busForStation：默认每站取最先到的那辆 */
    var primary = null, best = Infinity;
    for (var i = 0; i < list.length; i++) {
      var sl0 = sliceAt(list[i], order);
      var sc0 = urgency(sl0);
      if (isFinite(sc0) && sc0 < best) { best = sc0; primary = list[i]; }
    }
    var rows = [];
    for (var j = 0; j < list.length; j++) {
      var bus = list[j];
      if (!bus || bus === primary) continue;
      if (primary && idOf(bus) === idOf(primary)) continue;
      var t = sliceAt(bus, order);
      if (!t) continue;
      var score = urgency(t);
      if (!isFinite(score)) continue;
      var text = sliceText(t);
      if (text) rows.push({ text: text, score: score });
    }
    rows.sort(function (a, b) { return a.score - b.score; });
    var out = [];
    for (var k = 0; k < rows.length && k < 3; k++) out.push(rows[k].text);
    return out;
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      ".chips.vertical .chip .cwhen .cmore{" +
      "writing-mode:horizontal-tb;text-orientation:mixed;display:block;" +
      "font-style:normal;white-space:nowrap;line-height:1.15;letter-spacing:0;" +
      "margin-top:2px;font-size:calc(var(--fs-sm) * .66);font-weight:500;" +
      "color:var(--muted);}" +
      ".chips.vertical .chip.on .cwhen .cmore{color:var(--muted);font-weight:500;}";
    (document.head || document.documentElement).appendChild(style);
  }

  var boxWatch = null, pending = false;
  function applyAll() {
    var lv = null;
    try { lv = window.cdBusLineView && window.cdBusLineView(); } catch (e) {}
    if (!lv || !lv.stations) return;
    var box = document.getElementById("lchips");
    if (!box || !box.querySelectorAll) return;
    var byOrder = {};
    for (var i = 0; i < lv.stations.length; i++) {
      byOrder[Number(lv.stations[i].order)] = lv.stations[i];
    }
    var chips = box.querySelectorAll(".chip[data-order]");
    var changed = false;
    for (var c = 0; c < chips.length; c++) {
      var chip = chips[c];
      var order = Number(chip.getAttribute("data-order"));
      var station = byOrder[order];
      if (!station) continue;
      var when = chip.querySelector ? chip.querySelector(".cwhen") : null;
      if (!when) continue;
      var more = moreFor(station, lv);
      var existing = when.querySelector ? when.querySelector(".cmore") : null;
      if (more.length) {
        var text = more.join(" · ");
        if (!existing) {
          existing = document.createElement("i");
          existing.className = "cmore";
          when.appendChild(existing);
          changed = true;
        }
        if (existing.textContent !== text) {
          existing.textContent = text;
          changed = true;
        }
      } else if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
        changed = true;
      }
    }
    if (changed) {
      /* 站名条高度变了，让页面重新量一次圆点/连线 */
      try { window.dispatchEvent(new Event("resize")); } catch (e) {}
    }
  }
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; applyAll(); }, 0);
  }
  function attach() {
    var box = document.getElementById("lchips");
    if (!box || box === boxWatch) return;
    boxWatch = box;
    try {
      if (window.MutationObserver) {
        var mo = new MutationObserver(function () {
          if (!pending) schedule();
        });
        mo.observe(box, { childList: true, subtree: true, characterData: true });
      }
    } catch (e) {}
    schedule();
  }

  ensureStyle();
  attach();
  /* DOM 被整块重建或核实时间刷新时兜底重扫；低频即可 */
  try { setInterval(function () { attach(); applyAll(); }, 3000); } catch (e) {}
})();
