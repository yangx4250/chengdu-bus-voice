/* v20：取消文字浮雕，标题/控件字体跟随手机系统字体。
 * 旧包页面里 @font-face 与标题气泡渐变/描边/投影已经写进 HTML，不能删源码，
 * 这里用覆盖样式把它压平；全页 text-shadow 统一关掉。
 */
(function () {
  "use strict";
  if (window.__cdBusFontFlatV20) return;
  if (window.__cdBusFontFlatHotfixV20) return;
  window.__cdBusFontFlatHotfixV20 = true;
  if (document.getElementById("cdbus-v20-font-flat")) return;
  var style = document.createElement("style");
  style.id = "cdbus-v20-font-flat";
  style.textContent =
    "html body,html body *{text-shadow:none !important;}" +
    "button,input,select,textarea{font-family:inherit !important;}" +
    ".homehead .topline h1{font-family:inherit !important;font-weight:700 !important;" +
      "color:var(--text) !important;background:none !important;" +
      "-webkit-background-clip:border-box !important;background-clip:border-box !important;" +
      "-webkit-text-fill-color:currentColor !important;-webkit-text-stroke:0 !important;" +
      "filter:none !important;}" +
    "html[data-mode=\"dark\"] .homehead .topline h1{background-image:none !important;" +
      "-webkit-text-stroke-color:transparent !important;filter:none !important;}";
  (document.head || document.documentElement).appendChild(style);
})();
