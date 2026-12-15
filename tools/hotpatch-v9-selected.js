/* 热更补丁 v9（选中框）：浅色模式下恢复所有“当前选中”的框
 * v8 的清爽化把所有控件用 !important 刷成同一块白玻璃，选中项（.on）
 * 的描边、浅底、主题色全被冲掉：去哪儿的策略芯片、公交详情的方向芯片 /
 * 车辆芯片、收藏 / 盯站 / 下车提醒按钮都看不出选中。
 * 这里用更高优先级把选中态补回来，只作用浅色，深色保持原样。
 */
(function () {
  "use strict";
  if (window.__cdBusSelectedV9) return;
  window.__cdBusSelectedV9 = true;

  var css = [
    /* 策略芯片：浅蓝底 + 蓝框 */
    "html:not([data-mode=\"dark\"]) #strategyRow .chip.on {",
    "  background: linear-gradient(160deg, #e9f3ff, #d6e9ff 55%, #eaf5ff) !important;",
    "  border-color: #498ed0 !important;",
    "  box-shadow: 0 4px 15px rgba(49, 107, 167, .16),",
    "    inset 0 0 0 1px rgba(73, 142, 208, .55) !important;",
    "  color: #175c98 !important;",
    "}",
    /* 方向芯片 / 车辆芯片：恢复蓝框和内描边 */
    "html:not([data-mode=\"dark\"]) .chip.dirchip.on,",
    "html:not([data-mode=\"dark\"]) .chip.vchip.on {",
    "  border-color: #498ed0 !important;",
    "  box-shadow: 0 4px 15px rgba(49, 107, 167, .16),",
    "    inset 0 0 0 1px rgba(73, 142, 208, .66),",
    "    inset 0 1px 0 rgba(255, 255, 255, .82) !important;",
    "}",
    /* 收藏 / 盯站 / 下车提醒：恢复各自语义色的边框和文字 */
    "html:not([data-mode=\"dark\"]) .navrow .navbtn.stationfav.on {",
    "  border-color: #a17616 !important;",
    "  color: #79560e !important;",
    "}",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn.stationwatch.on {",
    "  border-color: #278358 !important;",
    "  color: #12603d !important;",
    "}",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn.alightbtn.on {",
    "  border-color: #ca565b !important;",
    "  color: #a12832 !important;",
    "}"
  ].join("\n");

  function inject() {
    if (document.getElementById("__cdbus_selected_v9")) return;
    var el = document.createElement("style");
    el.id = "__cdbus_selected_v9";
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
  }
  if (document.head || document.documentElement) inject();
  else document.addEventListener("DOMContentLoaded", inject, { once: true });
})();
