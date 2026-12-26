/* v23：更新日志不再限制 5 条，超过 5 条时在日志框内滑动。
 * v22 错误地把“有新版本”当成弹窗内的状态文字，实际上打开弹窗时该节点为空，
 * 所以旧页面一直没有拿到完整日志。这里只在日志框内状态为空（刚打开弹窗）
 * 或仍在“有新版本”阶段时调用 updatePoll，避免误消费下载/安装终态。
 * 新页面已带 __cdBusUpdateNotesScrollV23 标记。
 */
(function () {
  "use strict";
  if (window.__cdBusUpdateNotesScrollV23) return;
  if (window.__cdBusUpdateNotesScrollHotfixV23) return;
  var modal = document.getElementById("updModal");
  var box = document.getElementById("updModalNotes");
  var versionEl = document.getElementById("updModalVer");
  if (!modal || !box || !versionEl) return;
  window.__cdBusUpdateNotesScrollHotfixV23 = true;

  function noteLines(notes) {
    var raw = String(notes || "").replace(/\r/g, "");
    if (!raw.trim()) return [];
    var out = [];
    var lines = raw.split("\n");
    var i;
    var k;
    for (i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t) continue;
      if (/^```/.test(t)) continue;
      if (/^\|/.test(t)) continue;
      if (/^[|\-*_=]{3,}$/.test(t)) continue;
      if (/^#{1,6}\s/.test(t)) continue;
      if (/^>\s?/.test(t)) t = t.replace(/^>\s?/, "");
      t = t.replace(/^[-*+]\s+/, "").replace(/^\d+[.)]\s+/, "");
      t = t.replace(/\*\*/g, "").replace(/`/g, "");
      if (!t) continue;
      var parts = t.length > 40 ? t.split(/[。；;]/) : [t];
      for (k = 0; k < parts.length; k++) {
        var seg = parts[k].trim();
        if (!seg) continue;
        if (seg.length > 40) seg = seg.slice(0, 40) + "…";
        out.push(seg);
      }
    }
    return out;
  }

  function fitNoteScroll() {
    var list = box.querySelector ? box.querySelector("ul") : null;
    var items = list && list.children ? list.children : [];
    if (!items || items.length <= 5) {
      box.style.maxHeight = "";
      return;
    }
    if (typeof box.getBoundingClientRect !== "function"
        || typeof items[4].getBoundingClientRect !== "function") return;
    var previous = box.style.maxHeight;
    box.style.maxHeight = "none";
    try {
      var boxRect = box.getBoundingClientRect();
      var fifthRect = items[4].getBoundingClientRect();
      if (!boxRect || !fifthRect || !boxRect.height || !fifthRect.height) {
        box.style.maxHeight = previous;
        return;
      }
      var height = Math.ceil(fifthRect.bottom - boxRect.top + 10);
      var cap = Math.floor((window.innerHeight || 0) * 0.32);
      if (cap > 0 && height > cap) height = cap;
      box.style.maxHeight = height + "px";
    } catch (e) {
      box.style.maxHeight = previous;
    }
  }

  function cleanVersion(value) {
    return String(value || "").replace(/^\s*[vV]/, "").trim();
  }

  function targetVersion() {
    var match = /^\s*版本\s+[vV]?(\d+\.\d+\.\d+)(?![\d.\w-])/.exec(versionEl.textContent || "");
    return match ? match[1] : "";
  }

  var fullNotes = "";

  function paint(notes) {
    var lines = noteLines(notes);
    if (!lines.length) return false;
    box.textContent = "";
    var title = document.createElement("div");
    title.className = "un-title";
    title.textContent = "本版更新";
    box.appendChild(title);
    var list = document.createElement("ul");
    lines.forEach(function (text) {
      var li = document.createElement("li");
      li.textContent = text;
      list.appendChild(li);
    });
    box.appendChild(list);
    box.classList.remove("hidden");
    fitNoteScroll();
    return true;
  }

  function applyFullNotes() {
    if (modal.classList.contains("hidden")) {
      box.removeAttribute("data-cdbus-v23");
      box.style.maxHeight = "";
      return;
    }
    var target = targetVersion();
    if (!target) return;
    if (box.getAttribute("data-cdbus-v23") === target) {
      if (fullNotes) {
        var expected = noteLines(fullNotes).length;
        var current = box.querySelectorAll ? box.querySelectorAll("li").length : expected;
        if (expected && current < expected) paint(fullNotes);
        else fitNoteScroll();
      }
      return;
    }
    var stateEl = document.getElementById("updModalState");
    var stateText = stateEl ? String(stateEl.textContent || "").trim() : "";
    if (stateText && !/有新版本/.test(stateText)) return;
    var bridge = window.AndroidBus;
    if (!bridge || typeof bridge.updatePoll !== "function") return;
    var result;
    try {
      result = JSON.parse(bridge.updatePoll() || "{}");
    } catch (e) {
      return;
    }
    if (!result || result.state !== "checked") return;
    var data = result.data || {};
    if (!data.hasUpdate || cleanVersion(data.latest) !== target) return;
    fullNotes = String(data.notes || "");
    if (paint(fullNotes)) box.setAttribute("data-cdbus-v23", target);
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      applyFullNotes();
    }, 0);
  }

  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(schedule).observe(modal, {
      attributes: true,
      attributeFilter: ["class"],
      childList: true,
      subtree: true
    });
  }
  applyFullNotes();
})();
