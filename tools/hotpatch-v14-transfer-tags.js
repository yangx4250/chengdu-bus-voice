/* v14：给旧包补全地铁/BRT 换乘标签（含 BRT）。
 * 新包已经把车来了随站点返回的 metros/stationTags 透传到页面（window.cdBusStationTransitTags），
 * 本补丁检测到新页面就直接跳过；旧包没有原生字段，只能用内嵌 metroData + 本地 BRT 站表补标。
 */
(function () {
  "use strict";
  if (window.cdBusStationTransitTags) return;
  if (window.__cdBusTransferTagsV14) return;
  window.__cdBusTransferTagsV14 = true;

  var BRT = {
    "万年场":1,"三友路口":1,"三环路（BRT）":1,"东安湖":1,"东湖公园":1,"东风渠（BRT）":1,
    "中环神仙树":1,"中环路（BRT）":1,"五桂桥":1,"交子大道":1,"人南立交东":1,"光华北三路口":1,
    "光华村街口":1,"兴城大道（BRT）":1,"凤凰山公园（BRT）":1,"双林北支路口":1,"双桥子北":1,
    "双桥子南":1,"同诚路口":1,"和盛西街":1,"和锦路":1,"商贸大道口":1,"围城路（BRT）":1,
    "塔子山公园":1,"天丰路（BRT）":1,"天宝路（BRT）":1,"导航路口":1,"少陵路口":1,"平安场":1,
    "府南新区":1,"建设南路口":1,"建设路口":1,"成仁公交站":1,"文家路口":1,"桃蹊路口":1,
    "桃都大道":1,"洪河立交":1,"清水河":1,"火车北站东":1,"火车北站西":1,"牛市口":1,
    "玉石湿地":1,"省医院东院":1,"科华路口":1,"紫荆北路口":1,"红牌楼东":1,"红牌楼西":1,
    "苏坡立交桥西":1,"莲桂东路口":1,"营门口北":1,"蜀汉路口北（西区医院）":1,"西南交大":1,
    "西货站路口":1,"赖家坡":1,"迎晖路（BRT）":1,"邛崃山路":1,"金沙公交枢纽站":1,
    "金牛高科北区":1,"青龙湖":1,"高朋大道北":1,"高朋大道南":1,"高笋塘":1,"龙舟路口":1
  };
  var PREFIX = /^(地铁|轨道|有轨电车|轻轨|蓉城|成都地铁|BRT|brt)/;
  var stationCache = null;
  var lineCache = null;

  function norm(v) {
    return String(v == null ? "" : v).trim()
      .replace(PREFIX, "")
      .replace(/[（(][^）)]*[）)]\s*$/, "")
      .replace(/站$/, "")
      .replace(/[·•.\s]/g, "");
  }
  function baseName(v) {
    return String(v == null ? "" : v)
      .replace(/[（(][^）)]*[）)]\s*$/, "")
      .replace(/(东南|西南|东北|西北|[东南西北])$/, "")
      .replace(/站$/, "")
      .replace(/[A-Z]?口$/, "");
  }
  function hexColor(raw) {
    var s = String(raw == null ? "" : raw).trim();
    var m = /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/.exec(s);
    if (!m) return s;
    function h(v) { v = Math.max(0, Math.min(255, Number(v))); var t = v.toString(16); return t.length < 2 ? "0" + t : t; }
    return "#" + h(m[1]) + h(m[2]) + h(m[3]);
  }
  function contrast(hex) {
    var h = String(hex || "").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6) return "#fff";
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return "#fff";
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#10141c" : "#fff";
  }
  function load() {
    if (stationCache) return;
    stationCache = {};
    lineCache = {};
    try {
      var el = document.getElementById("metroData");
      var data = JSON.parse((el && (el.textContent || el.innerHTML)) || "{}");
      (data.lines || []).forEach(function (ln) {
        lineCache[String(ln.id)] = ln;
        (ln.stations || []).forEach(function (st) {
          var k = norm(st.name);
          if (!k) return;
          (stationCache[k] = stationCache[k] || []).push(String(ln.id));
        });
      });
      Object.keys(data.transfers || {}).forEach(function (name) {
        var k = norm(name);
        if (!k) return;
        (data.transfers[name] || []).forEach(function (id) {
          stationCache[k] = stationCache[k] || [];
          if (stationCache[k].indexOf(String(id)) < 0) stationCache[k].push(String(id));
        });
      });
    } catch (e) {}
  }
  function lineLabel(id) {
    var lid = String(id);
    if (lid === "T2") return "蓉2号线";
    if (lid === "T2B") return "蓉2支线";
    if (/^\d+$/.test(lid)) return lid + "号线";
    if (lid === "S3") return "S3线";
    return lid + "线";
  }
  function near(tag, lat, lng) {
    var best = Infinity;
    (tag.stations || []).forEach(function (st) {
      var la = Number(st.lat), ln = Number(st.lng);
      if (!isFinite(la) || !isFinite(ln) || !la || !ln) return;
      var d = geo(lat, lng, la, ln);
      if (d < best) best = d;
    });
    return best;
  }
  function geo(lat1, lng1, lat2, lng2) {
    var R = 6371000, r = Math.PI / 180;
    var dp = (lat2 - lat1) * r, dl = (lng2 - lng1) * r;
    var a = Math.sin(dp / 2) * Math.sin(dp / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function tagsFor(st) {
    load();
    var out = [];
    if (BRT[String(st.name || "")]) {
      out.push({ label: "BRT", colour: "#66BE30", text: "#fff" });
    }
    var base = norm(st.name);
    var ids = stationCache[base];
    if (!ids) {
      var b2 = baseName(base);
      if (b2 && b2 !== base) ids = stationCache[b2];
    }
    if (!ids && base.indexOf("成都") === 0 && base.length > 2) ids = stationCache[base.slice(2)];
    if (!ids) {
      var best = "";
      for (var k in stationCache) {
        if (!Object.prototype.hasOwnProperty.call(stationCache, k)) continue;
        if (k.length >= 4 && base.indexOf(k) >= 0 && k.length > best.length) best = k;
      }
      if (best) ids = stationCache[best];
    }
    var has = st.lat != null && st.lng != null && Number(st.lat) !== 0 && Number(st.lng) !== 0 &&
      isFinite(Number(st.lat)) && isFinite(Number(st.lng));
    if (!ids && has) {
      var nearIds = [], seenNear = {};
      for (var id in lineCache) {
        if (!lineCache.hasOwnProperty(id)) continue;
        if (near(lineCache[id], Number(st.lat), Number(st.lng)) <= 350 && !seenNear[id]) {
          seenNear[id] = 1; nearIds.push(id);
        }
      }
      ids = nearIds.length ? nearIds : null;
    }
    if (!ids) return out;
    /* 名称命中的线路按 1500 米保留（和原逻辑一致）；纯坐标补标已经 <=350 米。 */
    var seen = {};
    ids.forEach(function (id) {
      var ln = lineCache[String(id)];
      if (has && ln && near(ln, Number(st.lat), Number(st.lng)) > 1500) return;
      if (seen[id]) return;
      seen[id] = 1;
      var colour = hexColor(ln && ln.colour);
      out.push({ label: lineLabel(id), colour: colour, text: contrast(colour) });
    });
    return out;
  }

  function applyChip(chip, st) {
    var lead = chip.querySelector ? chip.querySelector(".clead") : null;
    if (!lead) return;
    var tags = tagsFor(st);
    if (!tags.length) return;
    var box = lead.querySelector ? lead.querySelector(".mlines") : null;
    var existing = {};
    if (box) {
      for (var i = 0; i < box.children.length; i++) {
        existing[String(box.children[i].textContent || "").trim()] = 1;
      }
    }
    for (var j = 0; j < tags.length; j++) {
      var t = tags[j];
      if (existing[t.label]) continue;
      if (!box) {
        box = document.createElement("span");
        box.className = "mlines";
        lead.appendChild(box);
      }
      var tag = document.createElement("i");
      tag.className = "mtag";
      tag.textContent = t.label;
      if (t.colour) tag.style.background = t.colour;
      tag.style.color = t.text || "#fff";
      if (t.label === "BRT" && box.firstChild) box.insertBefore(tag, box.firstChild);
      else box.appendChild(tag);
      existing[t.label] = 1;
    }
  }
  var pending = false;
  function applyAll() {
    var lv = window.cdBusLineView && window.cdBusLineView();
    if (!lv || !lv.stations) return;
    var byOrder = {};
    lv.stations.forEach(function (st) { byOrder[Number(st.order)] = st; });
    var chips = document.querySelectorAll("#lchips .chip[data-order]");
    for (var i = 0; i < chips.length; i++) {
      var st = byOrder[Number(chips[i].getAttribute("data-order"))];
      if (st) applyChip(chips[i], st);
    }
  }
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; applyAll(); }, 0);
  }
  var boxWatch = null;
  function attach() {
    var box = document.getElementById("lchips");
    if (!box || box === boxWatch) return;
    boxWatch = box;
    try {
      if (window.MutationObserver) {
        var mo = new MutationObserver(function () { if (!pending) schedule(); });
        mo.observe(box, { childList: true, subtree: true, characterData: true });
      }
    } catch (e) {}
    schedule();
  }
  attach();
  try { setInterval(function () { attach(); applyAll(); }, 2500); } catch (e) {}
})();
