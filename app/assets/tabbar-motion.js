/* 底栏液滴「视觉」增强：只负责形变反馈，不接管导航、不做位移。
 *
 * 重要分工（改这里前先读）：
 *   - 切页 + 气泡水平位移由 index.html 里的 bindTabbar() 负责，
 *     它自带 Math.max/min 限位，气泡不会出界，也处理了纵向手势与 click 抑制。
 *   - 热更新补丁 hotpatch-tabbar-swipe.js 在新包不会安装
 *     （bindTabbar() 里设了 __cdBusTabbarSwipePatch=true，补丁开头就 return）。
 *   - 本脚本**只叠加视觉**：按压压扁、拖动按速度拉伸+剪切、落点涟漪、松手回弹。
 *     绝不能 stopImmediatePropagation（会把 bindTabbar 的切页拦掉，只剩点击），
 *     也绝不能写 transform 的 translateX（会和 bindTabbar 的 left 叠加导致出界）。
 */
(function () {
  "use strict";
  var bar = document.getElementById("tabbar");
  if (!bar || bar.getAttribute("data-motion-bound") === "1") return;
  bar.setAttribute("data-motion-bound", "1");
  var pill = document.getElementById("tabPill");

  var start = null, settleTimer = null, rippleTimer = null, lastGestureAt = 0;
  var drag = null;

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
    if (pill) pill.style.transform = "";
    void bar.offsetWidth;   /* 强制回流，让回弹动画能重播 */
    bar.classList.add("pill-settle");
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () { bar.classList.remove("pill-settle"); }, 560);
  }

  function ripple(target, clientX) {
    if (!pill) return;
    var pr = pill.getBoundingClientRect();
    if (!pr.width) return;
    var size = Math.max(pr.height * 2.2, 56);
    var x = (typeof clientX === "number" ? clientX : pr.left + pr.width / 2) - pr.left;
    var el = document.createElement("span");
    el.className = "tabripple";
    el.style.width = size + "px";
    el.style.height = size + "px";
    el.style.left = (x - size / 2) + "px";
    el.style.top = (pr.height / 2 - size / 2) + "px";
    pill.appendChild(el);
    clearTimeout(rippleTimer);
    rippleTimer = setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 640);
  }

  function begin(target, x, y) {
    if (!inside(target)) return;
    clearTimeout(settleTimer);
    bar.classList.remove("pill-settle", "pill-dragging");
    bar.classList.add("pill-pressed");
    start = { x: x, y: y };
    drag = null;
  }

  function cancelGesture() {
    start = null;
    drag = null;
    if (pill) pill.style.transform = "";
    bar.classList.remove("pill-pressed", "pill-dragging");
  }

  /** 纯形变：按拖动速度横向拉长、纵向压扁、轻微剪切。位移交给 bindTabbar。 */
  function trackTo(x, y, now) {
    if (!start || !pill) return;
    var dx = x - start.x, dy = y - start.y;
    if (!drag && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 5) {
      cancelGesture();   /* 纵向手势让给页面滚动 */
      return;
    }
    if (!drag) {
      if (Math.abs(dx) < 4) return;
      drag = { lastX: x, lastT: now, vx: 0 };
      bar.classList.remove("pill-pressed");
      bar.classList.add("pill-dragging");
    }
    var dt = Math.max(1, now - drag.lastT);
    drag.vx = drag.vx * 0.55 + ((x - drag.lastX) / dt) * 0.45;  /* 低通，防抖 */
    drag.lastX = x;
    drag.lastT = now;

    var speed = Math.min(Math.abs(drag.vx), 2.2);
    var stretch = Math.min(speed * 0.085, 0.20);
    var squash = stretch * 0.62;
    var tilt = Math.max(-1.6, Math.min(1.6, drag.vx * 1.7));
    /* 只写 scale/skew，绝不写 translateX —— 气泡的水平位移由 bindTabbar 的 left 决定 */
    pill.style.transform =
      "scale(" + (1 + stretch).toFixed(3) + "," + (1 - squash).toFixed(3) + ")" +
      " skewX(" + tilt.toFixed(2) + "deg)";
  }

  function end(cancelled) {
    if (!start) return;
    start = null;
    drag = null;
    lastGestureAt = Date.now();
    if (cancelled) { cancelGesture(); return; }
    settle();   /* 只做视觉回弹，切页由 bindTabbar 的 touchend 处理 */
  }

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  /* 注意：所有监听都是 passive / 不 stopImmediatePropagation，
     保证 bindTabbar() 在 bar 上的同名监听照常收到事件、照常切页。 */
  document.addEventListener("touchstart", function (e) {
    if (e.touches && e.touches.length === 1) begin(e.target, e.touches[0].clientX, e.touches[0].clientY);
    else cancelGesture();
  }, { capture: true, passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!e.touches || e.touches.length !== 1) return;
    trackTo(e.touches[0].clientX, e.touches[0].clientY, now());
  }, { capture: true, passive: true });
  document.addEventListener("touchend", function () { end(false); }, { capture: true, passive: true });
  document.addEventListener("touchcancel", function () { end(true); }, { capture: true, passive: true });

  /* 鼠标（桌面/测试）：pointerdown 给涟漪，pointermove 给形变 */
  document.addEventListener("pointerdown", function (e) {
    if (!button(e.target)) return;
    begin(e.target, e.clientX, e.clientY);
    ripple(e.target, e.clientX);
  }, true);
  document.addEventListener("pointermove", function (e) {
    if (!start) return;
    trackTo(e.clientX, e.clientY, now());
  }, true);
  document.addEventListener("pointerup", function () { end(false); }, true);
  document.addEventListener("pointercancel", function () { end(true); }, true);

  /* 触摸没有 pointerdown 涟漪（老 WebView），touchstart 补一次 */
  document.addEventListener("touchstart", function (e) {
    if (e.touches && e.touches.length === 1 && button(e.target)) ripple(e.target, e.touches[0].clientX);
  }, { capture: true, passive: true });

  document.addEventListener("click", function (e) {
    /* 键盘/辅助功能触发的 click 给反馈；触摸合成 click 由 lastGestureAt 排除 */
    if (button(e.target) && Date.now() - lastGestureAt > 500) {
      ripple(e.target);
      settle();
    }
  }, true);

  window.addEventListener("blur", function () {
    cancelGesture();
    bar.classList.remove("pill-settle");
    clearTimeout(settleTimer);
    clearTimeout(rippleTimer);
  });
})();
