/* 视觉反馈独立于导航：document 捕获先于底栏热更新手势，兼容原生绑定/旧补丁。 */
(function () {
  "use strict";
  var bar = document.getElementById("tabbar");
  if (!bar || bar.getAttribute("data-motion-bound") === "1") return;
  bar.setAttribute("data-motion-bound", "1");
  var start = null, settleTimer = null, lastGestureAt = 0;
  function inside(target) { return target && (target === bar || bar.contains(target)); }
  function button(target) {
    while (target && target !== bar) {
      if (target.classList && target.classList.contains("tabbtn")) return target;
      target = target.parentNode;
    }
    return null;
  }
  function settle() {
    bar.classList.remove("pill-pressed", "pill-dragging", "pill-settle");
    void bar.offsetWidth;
    bar.classList.add("pill-settle");
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () { bar.classList.remove("pill-settle"); }, 450);
  }
  function begin(target, x, y) {
    if (!inside(target)) return;
    clearTimeout(settleTimer);
    bar.classList.remove("pill-settle", "pill-dragging");
    bar.classList.add("pill-pressed");
    start = { x: x, y: y };
  }
  document.addEventListener("touchstart", function (e) {
    if (e.touches && e.touches.length === 1) begin(e.target, e.touches[0].clientX, e.touches[0].clientY);
    else { start = null; bar.classList.remove("pill-pressed", "pill-dragging"); }
  }, { capture: true, passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!start || !e.touches || e.touches.length !== 1) return;
    var dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 5) {
      start = null; bar.classList.remove("pill-pressed", "pill-dragging"); return;
    }
    if (Math.abs(dx) >= 5) {
      bar.classList.remove("pill-pressed");
      bar.classList.add("pill-dragging");
    }
  }, { capture: true, passive: true });
  function end(e) {
    if (!start) return;
    start = null; lastGestureAt = Date.now();
    if (e.type === "touchcancel") bar.classList.remove("pill-pressed", "pill-dragging");
    else settle();
  }
  document.addEventListener("touchend", end, { capture: true, passive: true });
  document.addEventListener("touchcancel", end, { capture: true, passive: true });
  document.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "touch") return;
    if (button(e.target)) begin(e.target, e.clientX, e.clientY);
  }, true);
  document.addEventListener("pointerup", function (e) {
    if (e.pointerType === "touch" || !start) return;
    start = null; lastGestureAt = Date.now(); settle();
  }, true);
  document.addEventListener("pointercancel", function () {
    start = null; bar.classList.remove("pill-pressed", "pill-dragging");
  }, true);
  document.addEventListener("click", function (e) {
    // 键盘或辅助功能触发的 click 同样反馈；触摸合成 click 不再重播动画。
    if (button(e.target) && Date.now() - lastGestureAt > 500) settle();
  }, true);
  window.addEventListener("blur", function () {
    start = null; bar.classList.remove("pill-pressed", "pill-dragging", "pill-settle");
    clearTimeout(settleTimer);
  });
})();
