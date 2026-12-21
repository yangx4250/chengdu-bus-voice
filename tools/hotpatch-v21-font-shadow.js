/* v21：彻底取消字体浮雕和字体阴影。
 * v20 只关了 text-shadow；旧页面里部分文字/图标还用了 filter: drop-shadow
 * （例如线路芯片 .chip .v1、.gcell .gname、按钮图标），仍会有浮雕感。
 * 这里再统一关掉 -webkit-text-stroke 与 filter。
 */
(function () {
  "use strict";
  if (window.__cdBusFontShadowNoneV21) return;
  if (window.__cdBusFontShadowNoneHotfixV21) return;
  window.__cdBusFontShadowNoneHotfixV21 = true;
  if (document.getElementById("cdbus-v21-font-shadow")) return;
  var style = document.createElement("style");
  style.id = "cdbus-v21-font-shadow";
  style.textContent =
    "html body,html body *{text-shadow:none !important;-webkit-text-stroke:0 !important;" +
    "-webkit-filter:none !important;filter:none !important;}";
  (document.head || document.documentElement).appendChild(style);
})();
