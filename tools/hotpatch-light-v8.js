/* 浅色模式全局清爽化（热更补丁 v8）
 * 只注入 <style> 覆盖 CSS，不动任何 JS / 手势 / 原生能力。
 * 已发版 v3.0.0 的浅色是 blue-on-blue、发闷发灰；这里把它调成中性冷白 +
 * 亮白控件，强调蓝只留给选中/聚焦。深色模式 (html[data-mode="dark"]) 完全不碰。
 */
(function () {
  "use strict";
  if (window.__cdBusLightThemeV8) return;
  window.__cdBusLightThemeV8 = true;

  var css = [
    /* ① 浅色配色变量：中性冷白，去掉偏蓝 */
    ":root {",
    "  --bg: #f4f7fb;",
    "  --bg2: #fafdff;",
    "  --card2: #eff3f8;",
    "  --line: #e3e8f0;",
    "  --press: #eceff4;",
    "  --text2: #364156;",
    "  --muted: #667287;",
    "}",
    /* html/body 背景跟随 --bg */
    "html:not([data-mode=\"dark\"]), html:not([data-mode=\"dark\"]) body { background: var(--bg); }",
    /* ② 控件/卡片/输入框：亮白玻璃，去半透明蓝与暗内阴影 */
    "html:not([data-mode=\"dark\"]) .chip.dirchip,",
    "html:not([data-mode=\"dark\"]) .chip.vchip,",
    "html:not([data-mode=\"dark\"]) .chip.otherline,",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn,",
    "html:not([data-mode=\"dark\"]) .gcell,",
    "html:not([data-mode=\"dark\"]) #openRoute,",
    "html:not([data-mode=\"dark\"]) .bus,",
    "html:not([data-mode=\"dark\"]) #rplan,",
    "html:not([data-mode=\"dark\"]) #strategyRow .chip,",
    "html:not([data-mode=\"dark\"]) .mtrow,",
    "html:not([data-mode=\"dark\"]) #back,",
    "html:not([data-mode=\"dark\"]) #pback,",
    "html:not([data-mode=\"dark\"]) #rback,",
    "html:not([data-mode=\"dark\"]) #mback,",
    "html:not([data-mode=\"dark\"]) #drefresh,",
    "html:not([data-mode=\"dark\"]) #mrefresh,",
    "html:not([data-mode=\"dark\"]) #prefresh,",
    "html:not([data-mode=\"dark\"]) #dfav,",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn.stationfav.on,",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn.stationwatch.on,",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn.alightbtn.on {",
    "  background: linear-gradient(160deg, rgba(255,255,255,.96), rgba(247,251,255,.92) 55%, rgba(255,255,255,.96)) !important;",
    "  border: 1px solid rgba(255,255,255,.92) !important;",
    "  box-shadow: 0 4px 14px rgba(60,90,130,.10), inset 0 1px 1px rgba(255,255,255,.98), inset 0 -1px 1px rgba(150,185,220,.10) !important;",
    "  color: #1f2b3a !important;",
    "}",
    /* 按下态同色系 */
    "html:not([data-mode=\"dark\"]) .chip.dirchip:active,",
    "html:not([data-mode=\"dark\"]) .chip.vchip:active,",
    "html:not([data-mode=\"dark\"]) .chip.otherline:active,",
    "html:not([data-mode=\"dark\"]) .navrow .navbtn:active,",
    "html:not([data-mode=\"dark\"]) .gcell:active,",
    "html:not([data-mode=\"dark\"]) #openRoute:active,",
    "html:not([data-mode=\"dark\"]) .bus:active,",
    "html:not([data-mode=\"dark\"]) .bus.tap:active,",
    "html:not([data-mode=\"dark\"]) #rplan:active,",
    "html:not([data-mode=\"dark\"]) #strategyRow .chip:active {",
    "  background: linear-gradient(160deg, rgba(255,255,255,.96), rgba(242,249,255,.92) 55%, rgba(255,255,255,.96)) !important;",
    "  box-shadow: 0 2px 8px rgba(60,90,130,.12), inset 0 1px 2px rgba(150,185,220,.12) !important;",
    "}",
    /* 搜索卡 + 输入框 */
    "html:not([data-mode=\"dark\"]) #searchCard {",
    "  background: linear-gradient(160deg, rgba(255,255,255,.80), rgba(248,252,255,.66) 55%, rgba(255,255,255,.78)) !important;",
    "  border-color: rgba(255,255,255,.90) !important;",
    "  box-shadow: 0 4px 15px rgba(60,90,130,.08), inset 0 1px 0 rgba(255,255,255,.82), inset 0 -1px 1px rgba(150,185,220,.08) !important;",
    "}",
    "html:not([data-mode=\"dark\"]) #line,",
    "html:not([data-mode=\"dark\"]) .searchrow input {",
    "  background: linear-gradient(160deg, rgba(255,255,255,.97), rgba(246,251,255,.94) 55%, rgba(255,255,255,.97)) !important;",
    "  border: 1px solid rgba(255,255,255,.92) !important;",
    "  box-shadow: 0 4px 14px rgba(60,90,130,.10), inset 0 1px 0 rgba(255,255,255,.98), inset 0 -1px 1px rgba(150,185,220,.10) !important;",
    "  color: #1f2b3a !important;",
    "}",
    "html:not([data-mode=\"dark\"]) #line:focus,",
    "html:not([data-mode=\"dark\"]) .searchrow input:focus {",
    "  background: linear-gradient(160deg, #ffffff, rgba(240,248,255,.98) 55%, #ffffff) !important;",
    "  border-color: #498ed0 !important;",
    "}",
    /* 选中文字清爽蓝 + 底栏选中气泡亮白（底栏手势不动，只换外观） */
    "html:not([data-mode=\"dark\"]) .tabbtn.on { color: #1c62a8 !important; }",
    "html:not([data-mode=\"dark\"]) .tabbtn:not(.on) { opacity: .72 !important; }",
    "html:not([data-mode=\"dark\"]) #tabPill {",
    "  background: linear-gradient(165deg, rgba(255,255,255,.96), rgba(244,250,255,.94) 55%, rgba(253,255,255,.97)) !important;",
    "  border: 1px solid rgba(255,255,255,.95) !important;",
    "  box-shadow: 0 4px 14px rgba(72,130,190,.13), 0 0 0 1px rgba(120,175,225,.14), inset 0 1px 1px rgba(255,255,255,.98), inset 0 -1px 1px rgba(150,190,225,.10) !important;",
    "}"
  ].join("\n");

  function inject() {
    if (document.getElementById("__cdbus_light_v8")) return;
    var el = document.createElement("style");
    el.id = "__cdbus_light_v8";
    el.textContent = css;
    (document.head || document.documentElement).appendChild(el);
  }
  if (document.head || document.documentElement) inject();
  else document.addEventListener("DOMContentLoaded", inject, { once: true });
})();
