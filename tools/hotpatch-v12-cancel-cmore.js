/* v12：按用户要求取消站名条下面的「后续车辆小字时间」。
 * v10/v11 只在历史 bundle 里保留，bundle-12 重新基于 bundle-9 + 本补丁生成；
 * 此处再用 !important 隐藏旧 iOS 304 页面自带的 .cmore（该页面不改源码）。
 */
(function () {
  "use strict";
  if (window.__cdBusBusTimesV12) return;
  window.__cdBusBusTimesV12 = true;

  function hide() {
    if (document.getElementById("cdbus-bus-times-v12-css")) return;
    var style = document.createElement("style");
    style.id = "cdbus-bus-times-v12-css";
    style.textContent =
      ".chips.vertical .chip .cwhen .cmore," +
      ".chips.vertical .chip .cwhen .cmore .cmrow," +
      ".chips.vertical .chip .cwhen .cmore .cmsep{display:none !important;}";
    (document.head || document.documentElement).appendChild(style);
  }

  hide();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", hide, { once: true });
  }
  try { setInterval(hide, 2000); } catch (e) {}
})();
