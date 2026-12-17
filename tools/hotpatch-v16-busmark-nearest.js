/* v16：修复旧包/3.1.1 上两处站名条表现。
 * 1) 同一站同时有「已到站」和「区间驶来」两辆车时，页面把两枚 🚌 合成一枚
 *    并套用 hasbus-between 定位，导致到站车标也被拉到两站之间。这里按
 *    cdBusChipPlacement 重新拆成本站(busmark)和区间(busmark between)两枚。
 * 2) 同站序两辆车时「最近」徽标按接口顺序乱标；按到站紧迫度决胜并优先选中车。
 * 新页面已内置修复（__cdBusV16Fixes），本补丁自动跳过。
 */
(function () {
  "use strict";
  if (window.__cdBusV16Fixes) return;
  if (window.__cdBusV16Hotfix) return;
  window.__cdBusV16Hotfix = true;

  function ensureStyle() {
    if (document.getElementById("cdbus-v16-style")) return;
    var style = document.createElement("style");
    style.id = "cdbus-v16-style";
    style.textContent =
      ".chips.vertical .chip .busmark{left:var(--beat-x,50%) !important;}" +
      ".chips.vertical .chip .busmark.between{left:calc(var(--beat-gap) / -2) !important;top:0 !important;font-size:13px !important;}";
    (document.head || document.documentElement).appendChild(style);
  }

  function marksOf(chip) {
    var out = [];
    var kids = (chip && chip.children) || [];
    for (var i = 0; i < kids.length; i++) {
      if (String(kids[i].className || "").split(/\s+/).indexOf("busmark") >= 0) out.push(kids[i]);
    }
    return out;
  }
  function idsOf(buses) {
    var ids = [];
    for (var i = 0; i < (buses || []).length; i++) {
      if (buses[i]) ids.push(String(buses[i].busId || buses[i].plate || ""));
    }
    return ids.join(",");
  }
  function makeMark(buses, between) {
    var bm = document.createElement("i");
    bm.className = "busmark" + (between ? " between" : "");
    for (var i = 0; i < (buses || []).length; i++) {
      var one = document.createElement("em");
      one.className = "onebus";
      one.textContent = "🚌";
      bm.appendChild(one);
    }
    bm.setAttribute("data-buses", idsOf(buses));
    return bm;
  }
  function removeMarks(chip) {
    var marks = marksOf(chip);
    for (var i = 0; i < marks.length; i++) {
      if (chip.removeChild) {
        try { chip.removeChild(marks[i]); } catch (e) {}
      } else if (chip.children && chip.children.splice) {
        var idx = Array.prototype.indexOf.call(chip.children, marks[i]);
        if (idx >= 0) chip.children.splice(idx, 1);
      }
    }
  }
  function fixMarks() {
    var lv = null;
    try { lv = window.cdBusLineView && window.cdBusLineView(); } catch (e) {}
    if (!lv || !lv.buses || typeof window.cdBusChipPlacement !== "function") return;
    var box = document.getElementById("lchips");
    if (!box || !box.children) return;
    var at = {}, between = {};
    for (var i = 0; i < lv.buses.length; i++) {
      var bus = lv.buses[i];
      var place = window.cdBusChipPlacement(bus);
      if (place.atOrder !== null && place.atOrder !== undefined) {
        (at[place.atOrder] = at[place.atOrder] || []).push(bus);
      } else if (place.between) {
        (between[place.between.to] = between[place.between.to] || []).push(bus);
      }
    }
    for (var c = 0; c < box.children.length; c++) {
      var chip = box.children[c];
      var ord = Number(chip.getAttribute && chip.getAttribute("data-order"));
      if (!isFinite(ord)) continue;
      var here = at[ord] || [];
      var mid = between[ord] || [];
      var want = (here.length ? "a:" + idsOf(here) : "") + "|" +
        (mid.length ? "b:" + idsOf(mid) : "");
      var marks = marksOf(chip);
      var got = marks.map(function (m) {
        return (String(m.className || "").split(/\s+/).indexOf("between") >= 0 ? "b:" : "a:") +
          (m.getAttribute ? m.getAttribute("data-buses") : "");
      }).join("|");
      if (got === want) continue;
      removeMarks(chip);
      if (here.length) chip.appendChild(makeMark(here, false));
      if (mid.length) chip.appendChild(makeMark(mid, true));
    }
  }

  function sliceScore(bus, order) {
    var times = (bus && bus.times) || [];
    for (var i = 0; i < times.length; i++) {
      if (Number(times[i].order) !== Number(order)) continue;
      var s = times[i];
      var d = s.distanceMeters === null || s.distanceMeters === undefined || s.distanceMeters === "" ? null : Number(s.distanceMeters);
      var e = s.etaSeconds === null || s.etaSeconds === undefined || s.etaSeconds === "" ? null : Number(s.etaSeconds);
      if (d !== null && isFinite(d) && d >= 0 && d <= 50) return -1;
      if (e !== null && isFinite(e) && e >= 0) return e;
      if (d !== null && isFinite(d) && d >= 0) return d / 5;
      return Infinity;
    }
    return Infinity;
  }
  function fixBadge() {
    var lv = null;
    try { lv = window.cdBusLineView && window.cdBusLineView(); } catch (e) {}
    if (!lv || !lv.buses) return;
    var onStation = document.querySelector("#lchips .chip.on[data-order]");
    if (!onStation) return;
    var f = Number(onStation.getAttribute("data-order"));
    if (!isFinite(f)) return;
    var selectedChip = document.querySelector("#dbuses .vchip.on[data-bus-id]");
    var selected = selectedChip ? String(selectedChip.getAttribute("data-bus-id")) : "";
    var bestId = null, bestAway = Infinity, bestScore = Infinity, bestSel = false;
    for (var i = 0; i < lv.buses.length; i++) {
      var bus = lv.buses[i];
      var o = Number(bus.order);
      if (!isFinite(o)) continue;
      var away = f - o;
      if (away < 0) continue;
      var score = sliceScore(bus, o);
      var isSel = selected && String(bus.busId || bus.plate || "") === selected;
      if (away < bestAway ||
          (away === bestAway && (score < bestScore ||
            (score === bestScore && isSel && !bestSel)))) {
        bestAway = away; bestScore = score; bestId = bus.busId; bestSel = isSel;
      }
    }
    var chips = document.querySelectorAll("#dbuses .vchip");
    for (var c = 0; c < chips.length; c++) {
      var chip = chips[c];
      var id = String(chip.getAttribute("data-bus-id") || "");
      var v1 = chip.children && chip.children[0];
      if (!v1) continue;
      var badge = null;
      for (var k = v1.children.length - 1; k >= 0; k--) {
        if (String(v1.children[k].className || "").indexOf("vbadge") >= 0) badge = v1.children[k];
      }
      var want = bestId !== null && id === String(bestId);
      if (want && !badge) {
        var b = document.createElement("i");
        b.className = "vbadge";
        b.textContent = "最近";
        v1.appendChild(b);
      } else if (!want && badge && badge.parentNode) {
        badge.parentNode.removeChild(badge);
      }
    }
  }

  var scheduled = false;
  function apply() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      fixMarks();
      fixBadge();
    }, 0);
  }
  function watch(el) {
    if (!el || el.__cdbusV16Watch) return;
    el.__cdbusV16Watch = true;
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
  ensureStyle();
  attach();
  apply();
  try { setInterval(function () { attach(); apply(); }, 1000); } catch (e) {}
})();
