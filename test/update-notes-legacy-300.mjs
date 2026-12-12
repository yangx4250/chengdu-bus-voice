import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import jsdom from 'jsdom';
const { JSDOM, VirtualConsole } = jsdom;

// Run the actual tagged document; never substitute the current page or a hand-built modal.
const root = fileURLToPath(new URL('../', import.meta.url));
const html = execFileSync('git', ['show', 'v2.5.5:app/assets/index.html'], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const v6 = read('tools/hotpatch-v6.js');
const v7Path = process.env.LEGACY_300_PATCH || fileURLToPath(new URL('../tools/hotpatch-v7.js', import.meta.url));
const v7 = fs.existsSync(v7Path) ? fs.readFileSync(v7Path, 'utf8') : read('tools/hotpatch-release-notes.js');
const expected = [
  'UI 重构，界面改为液态玻璃。',
  '接入宜宾智轨实时到站信息。',
  '增加深／浅色模式跟随系统切换。',
  '修复已知问题，提升用户体验。',
];
assert.deepEqual(read('release-notes-3.0.0.md').trim().split(/\r?\n/).map(s => s.replace(/^-\s*/, '')), expected);

function setup() {
  const errors = [], network = [], calls = [], timers = new Map();
  let seq = 0, result = { state: 'checking' };
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (e.type !== 'css-parsing' && e.type !== 'css parsing') errors.push(e.message); });
  const block = (kind, url) => { network.push({ kind, url: String(url) }); };
  const dom = new JSDOM(html, {
    url: 'https://legacy-page.invalid/', runScripts: 'dangerously', pretendToBeVisual: true,
    virtualConsole: vc, // jsdom defaults to no external subresource loading.
    beforeParse(w) {
      w.__CDBUS_DISABLE_STATS__ = true;
      w.Response = Response;
      w.fetch = async url => { block('fetch', url); return new Response('{}', { status: 503 }); };
      w.XMLHttpRequest.prototype.open = function (_method, url) { this.__blockedURL = url; };
      w.XMLHttpRequest.prototype.send = function () { block('xhr', this.__blockedURL); };
      w.navigator.sendBeacon = url => { block('beacon', url); return false; };
      Object.defineProperty(w.HTMLImageElement.prototype, 'src', { configurable: true, get() { return ''; }, set(url) { block('image', url); } });
      const setAttr = w.HTMLImageElement.prototype.setAttribute;
      w.HTMLImageElement.prototype.setAttribute = function (name, value) { if (name.toLowerCase() === 'src') block('image-attribute', value); else setAttr.call(this, name, value); };
      w.WebSocket = class { constructor(url) { block('websocket', url); throw new Error('offline fixture'); } };
      w.EventSource = class { constructor(url) { block('eventsource', url); throw new Error('offline fixture'); } };
      // Explicitly drive only real updater callbacks, leaving home/location timers dormant.
      w.setTimeout = (fn, ms = 0, ...args) => { const id = ++seq; timers.set(id, { fn: () => fn(...args), ms: Number(ms), interval: false }); return id; };
      w.setInterval = (fn, ms = 0, ...args) => { const id = ++seq; timers.set(id, { fn: () => fn(...args), ms: Number(ms), interval: true }); return id; };
      w.clearTimeout = w.clearInterval = id => timers.delete(id);
      for (const key of ['cdbus.eula.seen', 'cdbus.guide.seen.v3', 'cdbus.fontPicked']) w.localStorage.setItem(key, '1');
      w.AndroidBus = {
        backend: () => 'offline fixture',
        start: () => { throw new Error('Home RPC disabled in update regression'); },
        updateVersion: () => { calls.push(['version']); return JSON.stringify({ name: '2.5.5', code: 276 }); },
        updateCheck: silent => { calls.push(['check', silent]); },
        updatePoll: () => { calls.push(['poll']); return JSON.stringify(result); },
      };
      w.addEventListener('error', e => errors.push(e.error?.stack || e.message));
      w.addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
    },
  });
  const w = dom.window, $ = id => w.document.getElementById(id);
  async function settle() {
    for (let turn = 0; turn < 12; turn++) {
      await Promise.resolve();
      for (const [id, t] of [...timers]) if (!t.interval && t.ms === 0) { timers.delete(id); t.fn(); }
    }
  }
  function poll() {
    const entries = [...timers].filter(([, t]) => t.interval && t.ms === 250);
    assert.equal(entries.length, 1, 'real page must register its 250ms update poll');
    entries[0][1].fn();
  }
  return {
    w, $, calls, network, errors, settle,
    applyOld: () => w.eval(v6), apply: () => w.eval(v7),
    async check(latest = 'v3.0.0', notes = '') {
      result = { state: 'checking' };
      $('updCheck').click();
      assert.deepEqual(calls.at(-1), ['check', false], 'manual check passes false to updateCheck');
      poll();
      assert.equal($('updState').textContent, '正在检查…');
      result = { state: 'checked', data: { latest, hasUpdate: true, notes, source: 'gitee' } };
      poll(); await settle();
      assert.equal($('updModalVer').textContent, `版本 ${latest}（当前 2.5.5）`);
      assert.equal($('updModal').classList.contains('hidden'), false);
    },
    async finish() {
      await settle();
      assert.deepEqual(errors, [], 'real page must have no uncaught JS errors');
      assert.deepEqual(network, [], 'all network and statistics remain dormant');
      timers.clear(); w.close();
    },
    close: () => { timers.clear(); w.close(); },
  };
}
function notes(t) { return [...t.$('updModalNotes').querySelectorAll('li')].map(e => e.textContent); }
function assertNotes(t) {
  assert.deepEqual(notes(t), expected);
  assert.equal(t.$('updModalNotes').classList.contains('hidden'), false);
  assert.equal(t.$('updModalNotes').querySelectorAll('ul').length, 1);
  assert.equal(t.$('updModalGo').textContent, '立即更新');
  assert.equal(t.$('updModalGo').disabled, false);
  assert.equal(t.w.__cdBusReleaseNotesPatchVersion, 7);
}
let passed = 0;
async function test(name, fn) {
  const t = setup();
  try { await t.settle(); await fn(t); await t.finish(); passed++; console.log('✓ ' + name); }
  finally { t.close(); }
}
await test('真实2.5.5旧页：v6→v7早于检查结果，空notes仍显示四条日志', async t => {
  t.applyOld(); assert.equal(t.w.__cdBusReleaseNotesPatch, true);
  t.apply(); await t.check(); assertNotes(t);
});
await test('真实2.5.5旧页：v6先存在，v7晚于已打开的空日志弹窗', async t => {
  t.applyOld(); await t.check();
  assert.deepEqual(notes(t), []);
  assert.equal(t.$('updModalNotes').classList.contains('hidden'), true);
  t.apply(); await t.settle(); assertNotes(t);
});
await test('真实旧日志已显示后切3.0.0，v7接管且重复注入/重开不重复', async t => {
  t.applyOld(); await t.check('v2.5.4'); assert.equal(notes(t).length, 4);
  t.apply(); t.apply(); await t.check(); assertNotes(t);
  t.$('updModalLater').click();
  assert.equal(t.$('updModal').classList.contains('hidden'), true);
  await t.check(); t.applyOld(); t.apply(); await t.settle(); assertNotes(t);
});
await test('未知版本及预发布经真实检查链路不冒用正式日志', async t => {
  t.applyOld(); t.apply(); await t.check(); assertNotes(t);
  for (const version of ['v3.0.1', 'v3.0.0-beta', 'v3.0.0-rc.1', 'v9.9.9']) {
    await t.check(version);
    assert.deepEqual(notes(t), [], version);
    assert.equal(t.$('updModalNotes').classList.contains('hidden'), true, version);
  }
});
await test('真实接口有日志时保持接口原文，3.0.0空日志才补齐', async t => {
  t.applyOld(); t.apply(); await t.check('v3.0.0', '- 服务器更新说明');
  assert.deepEqual(notes(t), ['服务器更新说明']);
  await t.check(); assertNotes(t);
});
console.log(`真实v2.5.5→3.0.0更新日志回归通过：${passed}项；补丁源：${v7Path}；真实网络请求0，统计写入0。`);
