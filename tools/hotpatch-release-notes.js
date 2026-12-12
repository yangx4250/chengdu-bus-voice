/* 国内日志兜底：已审核的公开说明随加密补丁下发，不从 file:// 页面额外跨域请求。 */
(function () {
  "use strict";
  if (window.__cdBusReleaseNotesPatchVersion >= 7) return;
  var notes = {
    "3.0.0": [
      "UI 重构，界面改为液态玻璃。",
      "接入宜宾智轨实时到站信息。",
      "增加深／浅色模式跟随系统切换。",
      "修复已知问题，提升用户体验。"
    ],
    "2.5.3": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复已知问题，增加用户体验"
    ],
    "2.5.4": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复已知问题，增加用户体验"
    ],
    "2.5.5": [
      "修复下车提醒在后台/锁屏播报后，回到 App 又重复播报一次的问题",
      "优化打开速度：定位不再空等 GPS 收敛，附近站点显示更快",
      "轨道公交入口更改:用户能更清楚的看到入口",
      "修复第一次更新因开权限而卡住的问题",
      "修复已知问题，增加用户体验"
    ]
  };
  var modal = document.getElementById("updModal");
  var version = document.getElementById("updModalVer");
  var box = document.getElementById("updModalNotes");
  if (!modal || !version || !box) return;
  window.__cdBusReleaseNotesPatch = true;
  window.__cdBusReleaseNotesPatchVersion = 7;
  var ownVersion = "", ownText = "";

  function render() {
    if (window.__cdBusReleaseNotesPatchVersion !== 7 || modal.classList.contains("hidden")) return;
    // 只匹配「版本 v目标（当前 x）」开头的目标版本，绝不按当前版本配日志。
    var match = /^\s*版本\s+[vV]?(\d+\.\d+\.\d+)(?![\d.\w-])/.exec(version.textContent || "");
    var target = match ? match[1] : "";
    var owned = ownVersion && box.textContent === ownText;
    if (owned && ownVersion !== target) {
      box.textContent = "";
      box.classList.add("hidden");
      ownVersion = ""; ownText = "";
    }
    // 接口已经给出了日志时保留原文；只填空白/隐藏区域。
    if (!box.classList.contains("hidden") && box.textContent.trim()) return;
    if (!Object.prototype.hasOwnProperty.call(notes, target)) return;
    box.textContent = "";
    var title = document.createElement("div");
    title.className = "un-title";
    title.textContent = "本版更新";
    box.appendChild(title);
    var list = document.createElement("ul");
    notes[target].forEach(function (text) {
      var li = document.createElement("li");
      li.textContent = text;
      list.appendChild(li);
    });
    box.appendChild(list);
    box.classList.remove("hidden");
    ownVersion = target;
    ownText = box.textContent;
  }
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () { queued = false; render(); }, 0);
  }
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(schedule).observe(modal, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ["class"]
    });
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) schedule(); });
  render();
})();
