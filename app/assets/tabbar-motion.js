/* 底栏液滴动效：视觉反馈独立于导航逻辑，document 捕获先于底栏自己的手势处理，
   兼容原生绑定与旧补丁。

   液体的三件事：
     ① 跟手 —— 手指横向拖时气泡（#tabPill）跟着走，不是等松手才跳过去；
     ② 形变 —— 拖得越快横向拉得越长、纵向压得越扁，并带一点剪切倾斜，
        看起来像被指尖拽着的一滴液体；
     ③ 落位 —— 松手按最近的 tab 吸附，带回弹；真换了 tab 就替用户点一下。
   点击时额外在落点扩散一圈高光涟漪（液面被点了一下）。 */
(function () {
  "use strict";
  var bar = document.getElementById("tabbar");
  if (!bar || bar.getAttribute("data-motion-bound") === "1") return;
  bar.setAttribute("data-motion-bound", "1");
  var pill = document.getElementById("tabPill");

  var start = null, settleTimer = null, rippleTimer = null, lastGestureAt = 0;
  /* 拖动中：起点、气泡基准 left/width、基准中心、最近两次位置（算速度） */
  var drag = null;
  /* 这次手势已经因为拖动切了 tab：抑制浏览器随后补发的 click */
  var suppressClick = false;

  function inside(target) { return target && (target === bar || bar.contains(target)); }
  function button(target) {
    while (target && target !== bar) {
      if (target.classList && target.classList.contains("tabbtn")) return target;
      target = target.parentNode;
    }
    return null;
  }
  function tabs() {
    var out = [], kids = bar.children || [];
    for (var i = 0; i < kids.length; i++) {
      if (kids[i].classList && kids[i].classList.contains("tabbtn")) out.push(kids[i]);
    }
    return out;
  }
  /** 取元素相对底栏的几何：优先 offset*，缺失时回退 rect（老 WebView/测试桩）。 */
  function geom(el) {
    var left = el.offsetLeft, width = el.offsetWidth;
    if (!width && el.getBoundingClientRect) {
      var r = el.getBoundingClientRect();
      var br = bar.getBoundingClientRect();
      left = r.left - (br.left || 0);
      width = r.width;
    }
    return { left: left || 0, width: width || 0 };
  }

  function activeTab() {
    var list = tabs();
    for (var i = 0; i < list.length; i++) {
      if (list[i].classList.contains("on")) return list[i];
    }
    return list[0] || null;
  }
  function nearestTab(centerX) {
    var list = tabs(), best = null, bestGap = Infinity;
    for (var i = 0; i < list.length; i++) {
      var g = geom(list[i]);
      var c = g.left + g.width / 2;
      var gap = Math.abs(c - centerX);
      if (gap < bestGap) { bestGap = gap; best = list[i]; }
    }
    return best;
  }

  /** 把气泡摆到某个 tab 上（animate=false 时不做过渡）。 */
  function placePill(btn, animate) {
    if (!pill || !btn) return;
    var g = geom(btn);
    if (!g.width) return;
    pill.style.transition = animate === false ? "none" : "";
    pill.style.left = g.left + "px";
    pill.style.width = g.width + "px";
  }

  function settle() {
    bar.classList.remove("pill-pressed", "pill-dragging", "pill-settle");
    if (pill) pill.style.transform = "";
    void bar.offsetWidth;   /* 强制回流，让动画能重播 */
    bar.classList.add("pill-settle");
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () { bar.classList.remove("pill-settle"); }, 560);
  }

  /** 落点处扩散一圈高光。 */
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
    if (pill) { pill.style.transition = ""; pill.style.transform = ""; }
    bar.classList.remove("pill-pressed", "pill-dragging");
  }

  /** 跟手：dx 位移 + 按速度拉伸/压扁 + 按最近 tab 过渡宽度。 */
  function trackTo(x, y, now) {
    if (!start || !pill) return;
    var dx = x - start.x, dy = y - start.y;
    /* 纵向为主的手势交给页面滚动，不要抢 */
    if (!drag && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 5) {
      cancelGesture();
      return;
    }
    if (!drag) {
      if (Math.abs(dx) < 4) return;
      var base = activeTab();
      if (!base) return;
      var bg = geom(base);
      /* 拿不到尺寸（首帧/极旧 WebView）：仍进拖动态，只做形变不做位移 */
      var hasLayout = bg.width > 0;
      var bounds = null;
      if (hasLayout) {
        var list = tabs();
        var first = list[0], last = list[list.length - 1];
        if (first && last) {
          var fg = geom(first), lg = geom(last);
          if (lg.width) bounds = { min: fg.left + fg.width / 2, max: lg.left + lg.width / 2 };
        }
      }
      drag = {
        left: bg.left,
        width: bg.width,
        center: hasLayout ? bg.left + bg.width / 2 : 0,
        bounds: bounds,
        lastX: x,
        lastT: now,
        vx: 0,
        hasLayout: hasLayout,
        target: hasLayout ? base : null
      };
      bar.classList.remove("pill-pressed");
      bar.classList.add("pill-dragging");
      pill.style.transition = "none";
    }
    var dt = Math.max(1, now - drag.lastT);
    /* 速度做低通，避免手指抖动让气泡抽一下 */
    drag.vx = drag.vx * 0.55 + ((x - drag.lastX) / dt) * 0.45;
    drag.lastX = x;
    drag.lastT = now;

    var speed = Math.min(Math.abs(drag.vx), 2.2);          /* px/ms 上限 */
    var stretch = Math.min(speed * 0.085, 0.20);            /* 横向最多拉 20% */
    var squash = stretch * 0.62;                            /* 纵向少压一点，保持可读 */
    var tilt = Math.max(-1.6, Math.min(1.6, drag.vx * 1.7)); /* 轻微剪切，方向跟随拖拽 */
    if (!drag.hasLayout) {
      /* 拿不到尺寸：只做形变，不做位移（平移量无意义） */
      pill.style.transform =
        " scale(" + (1 + stretch).toFixed(3) + "," + (1 - squash).toFixed(3) + ")";
      return;
    }
    /* 位移限位：气泡中心只能在「第一个 tab 中心 ~ 最后一个 tab 中心」之间移动。
       以前直接 translateX(dx)，拖出底栏时气泡会被 overflow 裁掉一半，
       看起来就是「滑到底栏外面去了」。越界部分按橡皮筋衰减，最多再探出 22px。 */
    if (drag.bounds) {
      var want = drag.center + dx;
      var clamped = Math.min(drag.bounds.max, Math.max(drag.bounds.min, want));
      if (clamped !== want) {
        var over = want - clamped;
        clamped += Math.max(-22, Math.min(22, over * 0.28));
      }
      dx = clamped - drag.center;
    }
    pill.style.transform =
      "translateX(" + dx.toFixed(2) + "px)" +
      " scale(" + (1 + stretch).toFixed(3) + "," + (1 - squash).toFixed(3) + ")" +
      " skewX(" + tilt.toFixed(2) + "deg)";

    /* 液体「流过去」：宽度向最近的 tab 靠拢，这样越过中线时气泡形状先过去、
       位移再收尾，比整块一起平移更像流动。 */
    var near = nearestTab(drag.center + dx);
    if (near && near !== drag.target) {
      drag.target = near;
      pill.style.width = near.offsetWidth + "px";
    }
  }

  /** 松手：带走一个 tab 就替用户点它（滑动切换），然后回弹落位。 */
  function end(x, cancelled) {
    if (!start) return;
    var wasDrag = !!drag;
    var target = drag && drag.target;
    var base = activeTab();
    start = null;
    drag = null;
    lastGestureAt = Date.now();
    if (cancelled) { cancelGesture(); return; }
    if (pill) { pill.style.transition = ""; pill.style.transform = ""; }
    bar.classList.remove("pill-pressed", "pill-dragging");
    if (wasDrag && target) {
      placePill(target, false);
      /* 气泡位移已被本脚本独占（见下面的 stopImmediatePropagation），
         热更新补丁收不到 touch 事件，切页只能由这里做。
         先主动点，再设拦截标记吃掉浏览器随后补发的那一次 click。 */
      if (target !== base) {
        try { target.click(); } catch (e) {}
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 0);
      }
    }
    settle();
  }

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  document.addEventListener("touchstart", function (e) {
    /* document 捕获早于 bar 捕获：底栏手势在这里独占，
       不让热更新补丁再驱动一次气泡（它改 left、我改 transform，两段叠加就出界）。 */
    if (e.touches && e.touches.length === 1 && inside(e.target)) {
      e.stopImmediatePropagation();
      begin(e.target, e.touches[0].clientX, e.touches[0].clientY);
    } else if (e.touches && e.touches.length === 1) {
      begin(e.target, e.touches[0].clientX, e.touches[0].clientY);
    } else cancelGesture();
  }, { capture: true, passive: true });
  document.addEventListener("touchmove", function (e) {
    if (!e.touches || e.touches.length !== 1) return;
    if (start) e.stopImmediatePropagation();
    trackTo(e.touches[0].clientX, e.touches[0].clientY, now());
  }, { capture: true, passive: true });
  document.addEventListener("touchend", function (e) {
    if (start) e.stopImmediatePropagation();
    end(null, false);
  }, { capture: true, passive: true });
  document.addEventListener("touchcancel", function (e) {
    if (start) e.stopImmediatePropagation();
    end(null, true);
  }, { capture: true, passive: true });

  document.addEventListener("pointerdown", function (e) {
    if (!button(e.target)) return;
    if (e.pointerType === "touch") { begin(e.target, e.clientX, e.clientY); return; }
    begin(e.target, e.clientX, e.clientY);
    ripple(e.target, e.clientX);
  }, true);
  document.addEventListener("pointermove", function (e) {
    if (!start) return;
    trackTo(e.clientX, e.clientY, now());
  }, true);
  document.addEventListener("pointerup", function (e) {
    if (!start) return;
    end(e.clientX, false);
  }, true);
  document.addEventListener("pointercancel", function () { end(null, true); }, true);

  /* 触摸没有 pointerdown 的涟漪（老 WebView），在 touchstart 补一次 */
  document.addEventListener("touchstart", function (e) {
    if (e.touches && e.touches.length === 1 && button(e.target)) {
      ripple(e.target, e.touches[0].clientX);
    }
  }, { capture: true, passive: true });

  document.addEventListener("click", function (e) {
    if (suppressClick) { suppressClick = false; e.stopPropagation(); e.preventDefault(); return; }
    /* 键盘或辅助功能触发的 click 同样给反馈；触摸合成 click 不再重复播动画 */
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
