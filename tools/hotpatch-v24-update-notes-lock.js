/* v24：更新弹窗打开时锁住后面的页面滚动。
 * v23 已经让日志框可滚动，但外层首页没有锁滚，滑动日志到底时页面也会跟着动。
 * 这里补一个和地铁抽屉相同的 body fixed 滚动锁，弹窗关闭后恢复原滚动位置。
 * 新页面已带 __cdBusUpdateNotesScrollLockV24 标记。
 */
(function () {
  "use strict";
  if (window.__cdBusUpdateNotesScrollLockV24) return;
  if (window.__cdBusUpdateNotesScrollLockHotfixV24) return;
  var modal = document.getElementById("updModal");
  if (!modal) return;
  window.__cdBusUpdateNotesScrollLockHotfixV24 = true;

  if (!document.getElementById("cdbus-v24-upd-lock")) {
    var style = document.createElement("style");
    style.id = "cdbus-v24-upd-lock";
    style.textContent =
      "html.upd-modal-locked{overflow:hidden !important;overscroll-behavior:none !important;}" +
      "body.upd-modal-locked{position:fixed !important;overflow:hidden !important;width:100% !important;}" +
      "#updModalNotes{-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;}";
    (document.head || document.documentElement).appendChild(style);
  }

  var lock = null;
  function lockScroll() {
    if (lock) return;
    var body = document.body;
    var root = document.documentElement;
    var x = window.scrollX || 0;
    var y = window.scrollY || 0;
    lock = {
      x: x, y: y,
      top: body.style.top, left: body.style.left, right: body.style.right,
      rootHad: root.classList.contains("upd-modal-locked"),
      bodyHad: body.classList.contains("upd-modal-locked")
    };
    body.style.top = -y + "px";
    body.style.left = "0";
    body.style.right = "0";
    root.classList.add("upd-modal-locked");
    body.classList.add("upd-modal-locked");
  }

  function unlockScroll() {
    if (!lock) return;
    var saved = lock;
    lock = null;
    var body = document.body;
    var root = document.documentElement;
    if (!saved.bodyHad) body.classList.remove("upd-modal-locked");
    if (!saved.rootHad) root.classList.remove("upd-modal-locked");
    body.style.top = saved.top;
    body.style.left = saved.left;
    body.style.right = saved.right;
    try { window.scrollTo(saved.x, saved.y); } catch (e) {}
  }

  function sync() {
    if (modal.classList.contains("hidden")) unlockScroll();
    else lockScroll();
  }

  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(sync).observe(modal, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }
  sync();
})();
