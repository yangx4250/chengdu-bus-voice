/* 接管旧版底栏手势：滑动和点击共用现有按钮入口，始终先进入线路选择页。 */
(function () {
  "use strict";
  function install() {
    if (window.__cdBusTabbarSwipePatch) return;
    var bar = document.getElementById("tabbar");
    var pill = document.getElementById("tabPill");
    var bus = document.getElementById("tabBus");
    var metro = document.getElementById("tabMetro");
    if (!bar || !pill || !bus || !metro || typeof metro.onclick !== "function") return;
    window.__cdBusTabbarSwipePatch = true;
    var drag = null, suppressClickUntil = 0;
    function snap(button, animate) {
      var br = bar.getBoundingClientRect(), r = button.getBoundingClientRect();
      if (!r.width) return;
      pill.style.transition = animate === false ? "none" : "";
      pill.style.left = (r.left - br.left) + "px";
      pill.style.width = r.width + "px";
    }
    function current() { return metro.classList.contains("on") ? metro : bus; }
    // 捕获阶段挡住旧的 touch 处理，避免旧闭包把拖动直接导航到详情。
    bar.addEventListener("touchstart", function (e) {
      e.stopImmediatePropagation();
      if (!e.touches || e.touches.length !== 1) { drag = null; snap(current(), true); return; }
      var br = bar.getBoundingClientRect(), pr = pill.getBoundingClientRect();
      drag = { x: e.touches[0].clientX, y: e.touches[0].clientY,
        left: pr.left - br.left, width: pr.width, next: pr.left - br.left,
        barWidth: br.width, moved: false, cancelled: false };
    }, { capture: true, passive: true });
    bar.addEventListener("touchmove", function (e) {
      e.stopImmediatePropagation();
      if (!drag) return;
      if (!e.touches || e.touches.length !== 1) { drag.cancelled = true; return; }
      if (drag.cancelled) return;
      var dx = e.touches[0].clientX - drag.x;
      var dy = e.touches[0].clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) >= 5) { drag.cancelled = true; return; }
        if (Math.abs(dx) < 5) return;
      }
      drag.moved = true;
      if (e.cancelable) e.preventDefault();
      drag.next = Math.max(4, Math.min(drag.barWidth - drag.width - 4, drag.left + dx));
      pill.style.transition = "none";
      pill.style.left = drag.next + "px";
    }, { capture: true, passive: false });
    bar.addEventListener("touchend", function (e) {
      e.stopImmediatePropagation();
      if (!drag) return;
      var last = drag; drag = null;
      if (last.cancelled) { suppressClickUntil = Date.now() + 400; snap(current(), true); return; }
      if (!last.moved) return; // 正常点按交给原来的 onclick。
      if (e.cancelable) e.preventDefault();
      suppressClickUntil = Date.now() + 400;
      var br = bar.getBoundingClientRect(), rb = bus.getBoundingClientRect(), rm = metro.getBoundingClientRect();
      var cx = br.left + last.next + last.width / 2;
      var near = Math.abs(cx - rb.left - rb.width / 2) <= Math.abs(cx - rm.left - rm.width / 2) ? bus : metro;
      // 原来的按钮 onclick 没接收到旧拖动事件，闭包里的 dragged 保持 false。
      if (typeof near.onclick === "function") near.onclick.call(near);
      snap(near, true);
    }, { capture: true, passive: false });
    bar.addEventListener("touchcancel", function (e) {
      e.stopImmediatePropagation(); drag = null;
      suppressClickUntil = Date.now() + 400; snap(current(), true);
    }, { capture: true, passive: true });
    bar.addEventListener("click", function (e) {
      if (Date.now() >= suppressClickUntil) return;
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    snap(current(), false);
  }
  install();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true });
})();
