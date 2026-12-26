/* v25：更新弹窗里的滑动手势不再冒泡到首页。
 * v24 只锁了 html/body 的滚动，但首页还有 document 级的下拉刷新 touch/pointer 监听：
 * 在弹窗日志框里下滑时，这些监听仍会把 #homeBody 的 --pull-y 改掉，看起来首页跟着动。
 * 这里在弹窗打开时截住触摸/指针事件，不让它们到达文档级手势；日志框本身仍原生滚动。
 * 新页面已带 __cdBusUpdateNotesIndependentScrollV25 标记。
 */
(function () {
  "use strict";
  if (window.__cdBusUpdateNotesIndependentScrollV25) return;
  if (window.__cdBusUpdateNotesIndependentScrollHotfixV25) return;
  var modal = document.getElementById("updModal");
  if (!modal) return;
  window.__cdBusUpdateNotesIndependentScrollHotfixV25 = true;

  function stop(ev) {
    if (modal.classList.contains("hidden")) return;
    if (ev && ev.stopPropagation) ev.stopPropagation();
  }

  modal.addEventListener("touchstart", stop, { passive: true });
  modal.addEventListener("touchmove", stop, { passive: true });
  modal.addEventListener("touchend", stop, { passive: true });
  modal.addEventListener("touchcancel", stop, { passive: true });
  modal.addEventListener("pointerdown", stop, { passive: true });
  modal.addEventListener("pointermove", stop, { passive: true });
  modal.addEventListener("pointerup", stop, { passive: true });
  modal.addEventListener("pointercancel", stop, { passive: true });
})();
