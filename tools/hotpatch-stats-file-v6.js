/* 文件统计去重热修复：停用旧namespace的Web请求，新计数与本地文件保持一致。 */
(function () {
  'use strict';
  if (!window.AndroidBus || window.__cdBusFileStatsPatch6) return;
  window.__cdBusFileStatsPatch6 = true;
  var NS = 'cdbus-file-d6a83b68ea';
  function oldStatsURL(value) {
    try {
      var u = new URL(String(value), location.href);
      return u.protocol === 'https:' && u.hostname === 'abacus.jasoncameron.dev' &&
        /^\/(hit|get)\/cdbus-(?:f47b5fed5d|1cb40c28e1|64d47b122b)\//.test(u.pathname);
    } catch (e) { return false; }
  }
  var originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function (input, options) {
      var url = input && typeof input === 'object' && input.url ? input.url : input;
      /* 对旧GET返回已登记，防止旧脚本以404/失败路径触发累计计数。 */
      if (oldStatsURL(url)) return Promise.resolve({ok:true,status:200,json:function(){return Promise.resolve({value:1});}});
      return originalFetch.apply(this, arguments);
    };
  }
  try {
    var descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (descriptor && descriptor.set && descriptor.configurable) {
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        configurable: true, enumerable: descriptor.enumerable,
        get: descriptor.get,
        set: function (value) { if (!oldStatsURL(value)) descriptor.set.call(this, value); }
      });
    }
  } catch (e) {}
  window.__HOT_STATS_NS__ = NS;
  /* 新整包内已有同一套实现，不额外登记监听器。 */
  if (window.__cdBusStatsStarted) return;
  var bus = window.AndroidBus, fingerprint = '';
  try { if (bus.deviceFingerprint) fingerprint = String(bus.deviceFingerprint() || ''); } catch (e) {}
  if (!/^[a-f0-9]{32}$/i.test(fingerprint)) {
    /* 缺原生接口的老包使用随机本地ID；不把它冒充跨卸载稳定设备指纹。 */
    try {
      fingerprint = localStorage.getItem('cdbus.stats.legacy.install-id') || '';
      if (!/^[a-f0-9]{32}$/i.test(fingerprint)) {
        var bytes = new Uint8Array(16); crypto.getRandomValues(bytes);
        fingerprint = Array.prototype.map.call(bytes,function(v){return ('0'+v.toString(16)).slice(-2);}).join('');
        localStorage.setItem('cdbus.stats.legacy.install-id', fingerprint);
      }
      window.__cdBusStatsUsesInstallId = true;
    } catch (e) { return; }
  }
  /* 把旧宿主缺少的指纹能力仅传给统计闭包，不伪装修改Android桥。 */
  window.__cdBusStatsFingerprint6 = fingerprint;
})();
