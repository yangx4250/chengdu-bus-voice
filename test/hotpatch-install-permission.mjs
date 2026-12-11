import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
const patch = fs.readFileSync(new URL('../tools/hotpatch-install-permission.js', import.meta.url), 'utf8');
function setup(code = 275) {
  const dom = new JSDOM('<div id="updModal"><div id="updModalState">下载完成，正在打开安装…</div><button id="updModalGo" class="hidden" disabled>立即更新</button><button id="updModalLater" class="hidden">以后再说</button><div id="updSrcRow"></div><div id="updSrcTip"></div></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const s = { allowed: false, installed: 0, opened: 0, oldResume: 0, downloaded: true, ok: true };
  w.AndroidBus = {
    updateVersion: () => JSON.stringify({ code }),
    updateCanInstall: () => s.allowed,
    updateDownloaded: () => s.downloaded ? JSON.stringify({ path: '/cache/app.apk', size: 100, mtime: 1 }) : '',
    updateInstall: () => { s.installed++; return s.ok; },
    updateOpenInstallPermission: () => s.opened++,
  };
  w.cdBusResume = () => s.oldResume++;
  const $ = id => w.document.getElementById(id);
  return { dom, w, s, $, apply: () => w.eval(patch) };
}
let n = 0;
async function test(name, fn) {
  const t = setup();
  try { await fn(t); n++; console.log('✓ ' + name); } finally { t.dom.window.close(); }
}
await test('旧版卡住弹窗恢复按钮，未授权返回保持可操作', async t => {
  t.apply();
  assert.equal(t.$('updModalGo').disabled, false);
  assert.equal(t.$('updModalGo').textContent, '开启安装权限');
  t.w.cdBusResume(); assert.equal(t.s.installed, 0);
  t.$('updModalGo').click(); assert.equal(t.s.opened, 1);
});
await test('授权后双重恢复事件仅拉起一次安装器', async t => {
  t.apply(); t.s.allowed = true;
  t.w.cdBusResume();
  t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));
  await new Promise(r => setTimeout(r, 25));
  assert.equal(t.s.installed, 1); assert.equal(t.s.oldResume, 1);
});
await test('重复注入不重复挂监听，用户取消后能主动继续安装', t => {
  t.apply(); t.apply(); t.s.allowed = true; t.w.cdBusResume();
  t.w.cdBusResume(); assert.equal(t.s.installed, 1);
  t.$('updModalGo').click(); assert.equal(t.s.installed, 2);
});
await test('安装失败恢复可重试按钮', t => {
  t.s.ok = false; t.apply(); t.s.allowed = true; t.w.cdBusResume();
  assert.equal(t.s.installed, 1);
  assert.match(t.$('updModalState').textContent, /失败/);
  t.s.ok = true; t.$('updModalGo').click(); assert.equal(t.s.installed, 2);
});
await test('权限页返回时包已丢失，恢复重新下载入口', t => {
  t.apply(); t.s.allowed = true; t.s.downloaded = false; t.w.cdBusResume();
  assert.equal(t.s.installed, 0);
  assert.equal(t.$('updModalGo').textContent, '立即更新');
});
await test('主动关闭后回前台不自动安装', t => {
  t.apply(); t.$('updModalLater').click();
  t.$('updModal').classList.add('hidden');
  t.s.allowed = true; t.w.cdBusResume(); assert.equal(t.s.installed, 0);
});
await test('补丁先到，下载后再更新弹窗状态也能恢复', async t => {
  t.$('updModalState').textContent = '下载中 10%'; t.apply();
  t.$('updModalState').textContent = '下载完成，正在打开安装…';
  await new Promise(r => setTimeout(r, 30));
  assert.equal(t.$('updModalGo').textContent, '开启安装权限');
});
{
  const t = setup(276);
  try { t.apply(); t.s.allowed = true; t.w.cdBusResume(); assert.equal(t.s.installed, 0); n++; console.log('✓ 新整包保留自身状态机，不重复接管'); }
  finally { t.dom.window.close(); }
}
console.log(`热更新安装权限回归通过：${n} 项（隔离桥接，无线上打点）`);
