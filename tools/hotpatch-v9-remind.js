/* 热更补丁 v9（更新提醒）：关闭弹窗不再记住版本，下次打开继续提醒
 * 旧页面点“以后再说”会把版本号写进 localStorage 的 cdbus.updSkip，
 * 下次打开看到同一版本就跳过静默提醒。这里删掉旧记录，并拦下之后
 * 对该键的写入：只要用户这次没更新，下次打开仍会弹更新弹窗。
 * 只改更新提醒的持久化，不动下载、安装和手动检查。
 */
(function () {
  "use strict";
  var KEY = "cdbus.updSkip";
  try { localStorage.removeItem(KEY); } catch (e) {}
  try {
    var proto = window.Storage && window.Storage.prototype;
    if (proto && typeof proto.setItem === "function" && !proto.__cdBusNoUpdateSkip) {
      var rawSet = proto.setItem;
      proto.setItem = function (k, v) {
        if (String(k) === KEY) return;      /* 这次关掉，下次打开还要提醒 */
        return rawSet.apply(this, arguments);
      };
      proto.__cdBusNoUpdateSkip = true;
    }
  } catch (e2) {}
})();
