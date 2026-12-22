/* v22：更新日志不再限制 5 条。
 * 旧页面的 updNoteLines/updRenderNotes 在 IIFE 闭包里，热更无法直接替换；
 * 更新弹窗打开时用原生 updatePoll 取回完整 release notes，再按同样的
 * Markdown 精简规则重绘全部条目。新页面已带 __cdBusUpdateNotesNoLimitV22 标记。
 */
(function () {
  "use strict";
  if (window.__cdBusUpdateNotesNoLimitV22) return;
  if (window.__cdBusUpdateNotesNoLimitHotfixV22) return;
  var modal = document.getElementById("updModal");
  var box = document.getElementById("updModalNotes");
  var versionEl = document.getElementById("updModalVer");
  if (!modal || !box || !versionEl) return;
  window.__cdBusUpdateNotesNoLimitHotfixV22 = true;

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

  function cleanVersion(value) {
    return String(value || "").replace(/^\s*[vV]/, "").trim();
  }

  function targetVersion() {
    var match = /^\s*版本\s+[vV]?(\d+\.\d+\.\d+)(?![\d.\w-])/.exec(versionEl.textContent || "");
    return match ? match[1] : "";
  }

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
    return true;
  }

  function applyFullNotes() {
    if (modal.classList.contains("hidden")) {
      box.removeAttribute("data-cdbus-v22");
      return;
    }
    var target = targetVersion();
    if (!target) return;
    if (box.getAttribute("data-cdbus-v22") === target) return;
    /* 只在「有新版本可以下载」的状态读取 updatePoll，避免误消费下载/安装终态。 */
    var stateEl = document.getElementById("updModalState");
    if (!stateEl || !/有新版本/.test(stateEl.textContent || "")) return;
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
    if (paint(data.notes || "")) box.setAttribute("data-cdbus-v22", target);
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
