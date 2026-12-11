/*
 * 热更新补丁：统计打点迁移到新 namespace + 在线按设备去重
 *
 * 背景：旧打点用 cdbus-f47b5fed5d，live-<桶> 每次启动/回前台都 +1，
 *       同一设备一个桶被记多次，出现「在线 4 人 > 累计安装 2 台」。
 *       本补丁切到新 namespace，并让每台设备每 10 分钟桶只打一次点。
 *
 * 下发方式：make_hotupdate.py 打成加密 bundle，manifest 放到
 *          HotUpdate.MANIFEST_URL。App 启动静默检查会自动应用。
 */
(function () {
  "use strict";
  var NS = "cdbus-1cb40c28e1";
  var BASE = "https://abacus.jasoncameron.dev/hit/" + NS + "/";

  var LS = null;
  try { LS = window.localStorage; LS.setItem("__hp", "1"); LS.removeItem("__hp"); }
  catch (e) { LS = null; }
  function get(k) { try { return LS ? LS.getItem(k) : null; } catch (e) { return null; } }
  function put(k, v) { try { if (LS) LS.setItem(k, v); } catch (e) {} }
  function ping(k) {
    try {
      var im = new Image();
      im.referrerPolicy = "no-referrer";
      im.src = BASE + k + "?_=" + Date.now();
    } catch (e) {}
  }
  function dayStr() {
    var d = new Date();
    return "" + d.getFullYear()
      + (d.getMonth() + 1 < 10 ? "0" : "") + (d.getMonth() + 1)
      + (d.getDate() < 10 ? "0" : "") + d.getDate();
  }
  function bucket() { return Math.floor(Date.now() / 600000); }

  function tick() {
    ping("open");
    var bk = "live-" + bucket();
    /* 每设备每桶只记一次：在线数 = 真设备数，不再是打点次数 */
    if (get("cdbus2_live_bucket") !== bk) {
      put("cdbus2_live_bucket", bk);
      ping(bk);
    }
    var day = dayStr();
    if (get("cdbus2_day") !== day) {
      put("cdbus2_day", day);
      ping("dev-" + day);
      ping("day-" + day);
    }
  }

  /* 累计安装：新 namespace 下的设备首次；卸载重装 localStorage 会清空，重新算一台 */
  if (LS && !get("cdbus2_installed")) {
    put("cdbus2_installed", "1");
    ping("uniq");
  }
  tick();

  /* 回前台也打点（新 namespace）；旧脚本的监听器仍打旧 namespace，不影响新面板 */
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) tick();
  });

  window.__HOT_STATS_NS__ = NS;
})();
