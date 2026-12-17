/* v15：详情页站名条时间只显示当前选中车辆的预测。
 * 旧版页面 busForStation 仍在每站挑最快到的车，用户选中一辆车后站名条
 * 会混入其他车的时间。这里不依赖页面闭包，直接观察 DOM / cdBusLineView，
 * 用当前 .vchip.on 的 data-bus-id 找到选中车辆，重写每个站名芯片的时间。
 * 新页面源码已改（__cdBusSelectedBusTimesV15），本补丁直接跳过。
 */
(function () {
  "use strict";
  if (window.__cdBusSelectedBusTimesV15) return;
  if (window.__cdBusSelectedBusTimesHotfixV15) return;
  window.__cdBusSelectedBusTimesHotfixV15 = true;

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function fmtClock(ms) {
    if (!ms) return "";
    var d = new Date(Number(ms));
    if (!isFinite(d.getTime())) return "";
    return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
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
    if (m <= 50) return "已到站";
    if (m <= 100) return m + " 米";
    return (Math.round(m / 10) * 10) + " 米";
  }
  function sliceAt(bus, order) {
    var times = (bus && bus.times) || [];
    for (var i = 0; i < times.length; i++) {
      if (Number(times[i].order) === Number(order)) return times[i];
    }
    return null;
  }
  function timeText(t) {
    if (!t) return "";
    var e = num(t.etaSeconds);
    var d = num(t.distanceMeters);
    var hasPred = (e !== null && e > 0) || (d !== null && d > 0);
    if (t.passed && !hasPred) return "";
    var main = "";
    if (d !== null && d >= 0 && d <= 500) main = fmtDistance(d);
    else if (e !== null && e > 0) main = fmtEta(e);
    else if (e !== null && e === 0) main = "已到站";
    if (!main) return "";
    var clock = "";
    var at = num(t.arrivalAt);
    if (at !== null && at > 0) clock = fmtClock(at);
    else if (e !== null && e > 0) clock = fmtClock(Date.now() + e * 1000);
    return clock ? (main + " — " + clock) : main;
  }
  function selectedBusId() {
    var box = document.getElementById("dbuses");
    if (box && box.querySelector) {
      var on = box.querySelectorAll(".vchip.on");
      for (var i = 0; i < on.length; i++) {
        var id = on[i].getAttribute ? on[i].getAttribute("data-bus-id") : "";
        if (id) return String(id);
      }
    }
    try {
      if (typeof window.cdBusNearestBusForSelected === "function") {
        var near = window.cdBusNearestBusForSelected();
        if (near) return String(near);
      }
    } catch (e) {}
    return "";
  }
  function selectedBus(lv, id) {
    var list = (lv && lv.buses) || [];
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].busId || list[i].plate || "") === id) return list[i];
    }
    return null;
  }
  function fillWhen(when, text) {
    if (!when) return;
    var segs = window.cdBusChipWhenSegments ? window.cdBusChipWhenSegments(text) : [text];
    var want = segs.join("");
    var cur = "";
    var kids = when.children || [];
    for (var i = 0; i < kids.length; i++) {
      if (String(kids[i].className || "").indexOf("cseg") >= 0) cur += kids[i].textContent || "";
    }
    if (cur === want) return;
    while (when.firstChild) when.removeChild(when.firstChild);
    for (var j = 0; j < segs.length; j++) {
      if (!segs[j]) continue;
      var seg = document.createElement("i");
      seg.className = "cseg";
      seg.textContent = segs[j];
      when.appendChild(seg);
    }
  }
  var scheduled = false;
  function apply() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      var lv = null;
      try { lv = window.cdBusLineView && window.cdBusLineView(); } catch (e) {}
      if (!lv || !lv.buses) return;
      var id = selectedBusId();
      if (!id) return;
      var bus = selectedBus(lv, id);
      if (!bus) return;
      var box = document.getElementById("lchips");
      if (!box || !box.querySelectorAll) return;
      var chips = box.querySelectorAll(".chip[data-order]");
      for (var i = 0; i < chips.length; i++) {
        var chip = chips[i];
        var order = Number(chip.getAttribute("data-order"));
        var when = chip.querySelector ? chip.querySelector(".cwhen") : null;
        if (!when) continue;
        fillWhen(when, timeText(sliceAt(bus, order)));
      }
    }, 0);
  }
  function watch(el) {
    if (!el || el.__cdbusSelectedBusWatchV14) return;
    el.__cdbusSelectedBusWatchV14 = true;
    try {
      if (window.MutationObserver) {
        new MutationObserver(apply).observe(el, {
          childList: true, subtree: true, characterData: true,
          attributes: true, attributeFilter: ["class", "data-bus-id", "data-order"]
        });
      }
    } catch (e) {}
  }
  function attach() {
    watch(document.getElementById("lchips"));
    watch(document.getElementById("dbuses"));
  }
  attach();
  apply();
  try { setInterval(function () { attach(); apply(); }, 1000); } catch (e) {}
})();
