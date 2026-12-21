/* v20：首页留白太大。
 * v19 给 #homeBody 加了 24px 顶部内边距；再加上首页里空的 #dirs/#chips
 * 仍带 .chips 的 padding+margin，整体空得太多。
 * 这里把渐变和顶部留白一起收到 12px，并让空的 #dirs/#chips 不占位；
 * 渐变保留，不会变回硬横线。
 */
(function () {
  "use strict";
  if (window.__cdBusHomeSpacingV20) return;
  if (window.__cdBusHomeSpacingHotfixV20) return;
  window.__cdBusHomeSpacingHotfixV20 = true;
  if (document.getElementById("cdbus-v20-home-spacing")) return;
  var style = document.createElement("style");
  style.id = "cdbus-v20-home-spacing";
  style.textContent =
    "#homeTop::after{height:12px !important;}" +
    "#homeBody{padding-top:12px !important;}" +
    "#dirs:empty,#chips:empty{display:none !important;}";
  (document.head || document.documentElement).appendChild(style);
})();
