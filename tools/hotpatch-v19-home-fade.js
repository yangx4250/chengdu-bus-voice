/* v19：首页吸顶区下方渐变会盖住 homeBody 第一块内容（盯站中 / 收藏线路）。
 * 不能直接去掉渐变（会变回硬横线）；改为给 homeBody 加同高顶部内边距，
 * 静止时渐变只盖住空白，滚动时仍保留柔和淡入效果。
 */
(function () {
  "use strict";
  if (window.__cdBusHomeTopFadeV19) return;
  if (window.__cdBusHomeTopFadeHotfixV19) return;
  window.__cdBusHomeTopFadeHotfixV19 = true;
  if (document.getElementById("cdbus-v19-home-fade")) return;
  var style = document.createElement("style");
  style.id = "cdbus-v19-home-fade";
  style.textContent = "#homeBody{padding-top:24px !important;}";
  (document.head || document.documentElement).appendChild(style);
})();
