#!/usr/bin/env python3
"""生成统计热修复源码：拦截旧打点，复用文件统计去重实现；不读取密钥。"""
from pathlib import Path
import re
root = Path(__file__).resolve().parent.parent
snippet = (root / 'tools/stats-snippet-v3.html').read_text()
body = re.search(r'<script>([\s\S]*?)</script>', snippet)[1]
namespace = re.search(r'var NS = "([^"]+)"', body)[1]
body = body.replace('var bridge = window.AndroidBus || null;', 'var bridge = statsBridge;')
body = body.replace('window.__cdBusStatsStarted', 'window.__cdBusStatsHotfixCounterStarted')
preamble = r'''/* 统计热修复：隔离旧统计的fetch/Image/XHR，恢复文件看板的新基线。
 * 已发出的旧请求不追溯修改；新脚本的请求使用捕获的原始fetch。
 * 旧宿主缺少原生指纹时使用本地安装标识，仅作为激活估算，不冒充跨卸载设备ID。
 */
(function () {
  "use strict";
  if (window.__cdBusStatsHotfixV6 || window.__CDBUS_DISABLE_STATS__) return;
  var bus = window.AndroidBus;
  if (!bus || typeof window.fetch !== "function") return;
  window.__cdBusStatsHotfixV6 = true;
  var originalFetch = window.fetch.bind(window);
  var reuseCurrentCounter = false;
  try {
    var scripts = document.scripts || [];
    for (var i = 0; i < scripts.length; i++) {
      var source = scripts[i].textContent || "";
      if (source.indexOf('var NS = "__CURRENT_STATS_NS__"') >= 0 && source.indexOf('var pending = {}, completed = {}') >= 0 && window.__cdBusStatsStarted) reuseCurrentCounter = true;
    }
  } catch (e) {}
  function isStatsURL(value) {
    try {
      var url = new URL(String(value || ""), window.location.href);
      if (url.hostname === "bus-stats.bus-admin.workers.dev") return true;
      if (reuseCurrentCounter && url.pathname.indexOf('/__CURRENT_STATS_NS__/') >= 0) return false;
      return url.hostname === "abacus.jasoncameron.dev" && /^\/(get|hit)\/cdbus-(?!download-page)(?!file-[^/]+-download\/)[^/]+\//.test(url.pathname);
    } catch (e) { return false; }
  }
  window.fetch = function (input, options) {
    if (isStatsURL(input && input.url ? input.url : input)) {
      return Promise.resolve(new Response('{"error":"retired stats channel"}', {status:503,headers:{"Content-Type":"application/json"}}));
    }
    return originalFetch(input, options);
  };
  var imageProto = window.HTMLImageElement && window.HTMLImageElement.prototype;
  var imageSrc = imageProto && Object.getOwnPropertyDescriptor(imageProto, "src");
  if (imageSrc && imageSrc.set && imageSrc.configurable) {
    Object.defineProperty(imageProto, "src", {
      configurable: true, enumerable: imageSrc.enumerable,
      get: imageSrc.get,
      set: function (value) { if (!isStatsURL(value)) imageSrc.set.call(this, value); }
    });
  }
  var setAttr = window.Element && window.Element.prototype.setAttribute;
  if (setAttr) window.Element.prototype.setAttribute = function (name, value) {
    if (this.tagName === "IMG" && String(name).toLowerCase() === "src" && isStatsURL(value)) return;
    return setAttr.call(this, name, value);
  };
  var xhrProto = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (xhrProto) {
    var open = xhrProto.open, send = xhrProto.send;
    xhrProto.open = function (method, url) {
      this.__cdBusRetiredStats = isStatsURL(url);
      if (!this.__cdBusRetiredStats) return open.apply(this, arguments);
    };
    xhrProto.send = function () { if (!this.__cdBusRetiredStats) return send.apply(this, arguments); };
  }
  window.__cdBusStatsStarted = true;
  window.__cdBusPrivateStatsStarted = true;
  window.__cdBusLegacyStatsPatch = true;
  var statsBridge = { deviceFingerprint: function () {
    try {
      if (bus.deviceFingerprint) {
        var fp = String(bus.deviceFingerprint() || "");
        if (/^[a-f0-9]{32}$/i.test(fp)) return fp;
      }
    } catch (e) {}
    try {
      var key = "cdbus.fileStats.installId", value = localStorage.getItem(key);
      if (!/^[a-f0-9]{32}$/i.test(value || "")) {
        var bytes = new Uint8Array(16);
        if (!window.crypto || !window.crypto.getRandomValues) return "";
        window.crypto.getRandomValues(bytes);
        value = Array.prototype.map.call(bytes, function (v) { return ("0"+v.toString(16)).slice(-2); }).join("");
        localStorage.setItem(key, value);
      }
      return value;
    } catch (e) { return ""; }
  }};
  if (reuseCurrentCounter) { window.__HOT_STATS_NS__ = "__CURRENT_STATS_NS__"; return; }
  /* 新统计单独持有原fetch，绕过对旧脚本的网络拦截。 */
  (function (fetch) {
'''
preamble = preamble.replace('__CURRENT_STATS_NS__', namespace)
ending = '''\n  })(originalFetch);\n  window.__HOT_STATS_NS__ = "''' + namespace + '''";\n})();\n'''
(root / 'tools/hotpatch-stats-v6.js').write_text(preamble + body + ending)
# 旧统计补丁不再执行，只保留v5的安装权限、日志和底栏等非统计修复。
v5 = (root / 'tools/hotpatch-v5.js').read_text()
start = v5.index('/* 旧版更新安装权限恢复')
(root / 'tools/hotpatch-v6.js').write_text(preamble + body + ending + '\n' + v5[start:])
print('已生成统计独立补丁与累计v6补丁，namespace:', namespace)
