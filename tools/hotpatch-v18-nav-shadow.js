/* v18：去掉“选择地图”弹层圆角外的灰影（backdrop-filter / 卡片阴影）。
 * 旧包和 3.1.1 没有 v18 标记，注入覆盖样式；新页面自带同规则。
 */
(function () {
  "use strict";
  if (window.__cdBusNavModalShadowV18) return;
  if (window.__cdBusNavModalShadowHotfixV18) return;
  window.__cdBusNavModalShadowHotfixV18 = true;
  if (document.getElementById("cdbus-v18-nav-shadow")) return;
  var style = document.createElement("style");
  style.id = "cdbus-v18-nav-shadow";
  style.textContent =
    "#dnavpick{-webkit-backdrop-filter:none !important;backdrop-filter:none !important;box-shadow:none !important;}" +
    "#dnavpick .gmbox{box-shadow:none !important;-webkit-box-shadow:none !important;}";
  (document.head || document.documentElement).appendChild(style);
})();
