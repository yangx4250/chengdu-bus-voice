/* v11：修正 v10 / 旧 iOS 304 页面里「后面车辆时间」的样式。
 * v10 只用灰色小字横排一行，在浅色主题下看着发黑，而且多个时间横着串到
 * 旁边站的列里；这里改成与到站时间同色，并且每辆一行。
 * 新 Android 页面已内置 .cmrow 结构和 __cdBusChipWhenMoreRows 标记，直接跳过。
 * 为了不触发 v10 的 textContent 一致性判断，行与行之间保留一个 display:none
 * 的 " · " 分隔节点，使 textContent 仍是原来的 "a · b"。
 */
(function () {
  "use strict";
  if (window.__cdBusBusTimesV11) return;
  window.__cdBusBusTimesV11 = true;
  if (window.__cdBusChipWhenMoreRows) return;

  var STYLE_ID = "cdbus-bus-times-v11-css";

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent =
      ".chips.vertical .chip .cwhen .cmore{" +
      "writing-mode:horizontal-tb;text-orientation:mixed;" +
      "display:flex;flex-direction:column;align-items:center;" +
      "font-style:normal;white-space:nowrap;letter-spacing:0;margin-top:2px;" +
      "font-size:calc(var(--fs-sm) * .66);font-weight:500;color:var(--err);}" +
      ".chips.vertical .chip .cwhen .cmore .cmrow{" +
      "display:block;font-style:normal;white-space:nowrap;line-height:1.15;}" +
      ".chips.vertical .chip .cwhen .cmore .cmsep{display:none;}" +
      ".chips.vertical .chip.on .cwhen .cmore{color:var(--err);font-weight:500;}";
    (document.head || document.documentElement).appendChild(style);
  }

  function makeRow(text, cls) {
    var el = document.createElement("i");
    el.className = cls;
    el.textContent = text;
    return el;
  }

  function upgradeOne(node) {
    if (!node || !node.children) return;
    for (var i = 0; i < node.children.length; i++) {
      if (String(node.children[i].className || "").indexOf("cmrow") >= 0) return;
    }
    var text = String(node.textContent || "");
    if (!text) return;
    var parts = text.split(" · ");
    while (node.firstChild) node.removeChild(node.firstChild);
    for (var j = 0; j < parts.length; j++) {
      if (!parts[j]) continue;
      if (j > 0) node.appendChild(makeRow(" · ", "cmsep"));
      node.appendChild(makeRow(parts[j], "cmrow"));
    }
  }

  function applyAll() {
    if (!document.querySelectorAll) return;
    var nodes = document.querySelectorAll("#lchips .chip .cwhen .cmore");
    for (var i = 0; i < nodes.length; i++) upgradeOne(nodes[i]);
  }

  var pending = false, boxWatch = null;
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
        var mo = new MutationObserver(function () { if (!pending) schedule(); });
        mo.observe(box, { childList: true, subtree: true, characterData: true });
      }
    } catch (e) {}
    schedule();
  }

  ensureStyle();
  attach();
  applyAll();
  try { setInterval(function () { attach(); applyAll(); }, 1500); } catch (e) {}
})();
