import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
const patch = fs.readFileSync(new URL('../tools/hotpatch-release-notes.js', import.meta.url), 'utf8');
const expected = fs.readFileSync(new URL('../notes-v2.5.5.md', import.meta.url), 'utf8').trim().split('\n').map(x => x.replace(/^-\s*/, ''));
function setup() {
  const dom = new JSDOM('<div id="updModal"><span id="updModalVer">版本 v2.5.5（当前 2.5.4）</span><div id="updModalNotes" class="updnotes hidden"></div><button id="updModalGo">立即更新</button></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.fetch = () => { throw new Error('日志补丁不应发起网络请求'); };
  return { dom, w, $: id => w.document.getElementById(id), apply: () => w.eval(patch) };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 25));
let passed = 0;
async function test(name, fn) {
  const t = setup();
  try { await fn(t); passed++; console.log('✓ ' + name); } finally { t.w.close(); }
}
await test('截图场景 2.5.4 升 2.5.5，API 全不可用仍显示完整五条日志', async t => {
  t.apply(); await settle();
  assert.equal(t.$('updModalNotes').classList.contains('hidden'), false);
  assert.deepEqual([...t.$('updModalNotes').querySelectorAll('li')].map(e => e.textContent), expected);
  assert.equal(t.$('updModalGo').textContent, '立即更新');
});
await test('补丁先加载，检查更新后弹窗出现时自动补齐', async t => {
  t.$('updModal').classList.add('hidden');
  t.$('updModalVer').textContent = '—';
  t.apply();
  assert.equal(t.$('updModalNotes').textContent, '');
  t.$('updModalVer').textContent = '版本 v2.5.5（当前 2.5.3）';
  t.$('updModal').classList.remove('hidden'); await settle();
  assert.equal(t.$('updModalNotes').querySelectorAll('li').length, 5);
});
await test('重复注入、重开弹窗无重复日志', async t => {
  t.apply(); t.apply();
  t.$('updModalNotes').textContent = '';
  t.$('updModalNotes').classList.add('hidden');
  await settle();
  assert.equal(t.$('updModalNotes').querySelectorAll('li').length, 5);
});
await test('原接口有更新说明时保持原文', async t => {
  const box = t.$('updModalNotes'); box.textContent = '接口原文 <img src=x>';
  box.classList.remove('hidden'); t.apply(); await settle();
  assert.equal(box.textContent, '接口原文 <img src=x>');
  assert.equal(box.querySelector('img'), null);
});
await test('按目标版本配日志，2.5.4 不混入 2.5.5 条目', async t => {
  t.apply(); t.$('updModalVer').textContent = '版本 v2.5.4（当前 2.5.3）'; await settle();
  assert.equal(t.$('updModalNotes').querySelectorAll('li').length, 4);
  assert.ok(!t.$('updModalNotes').textContent.includes('开权限而卡住'));
});
await test('未来未知版本不冒用旧日志', async t => {
  t.apply(); t.$('updModalVer').textContent = '版本 v2.5.6（当前 2.5.5）'; await settle();
  assert.equal(t.$('updModalNotes').textContent, '');
  assert.ok(t.$('updModalNotes').classList.contains('hidden'));
});
await test('预发布版本不冒用正式版本日志', async t => {
  t.$('updModalVer').textContent = '版本 v2.5.5-beta（当前 2.5.4）'; t.apply(); await settle();
  assert.equal(t.$('updModalNotes').textContent, '');
});
await test('累计补丁保留权限恢复，显示日志后仍可打开权限和安装', async t => {
  let can = false, installs = 0, opens = 0;
  t.w.AndroidBus = {
    updateVersion: () => JSON.stringify({ code: 275 }),
    updateCanInstall: () => can,
    updateDownloaded: () => JSON.stringify({path:'/cache/app.apk',size:123,mtime:1}),
    updateInstall: () => { installs++; return true; },
    updateOpenInstallPermission: () => opens++,
  };
  const s = t.w.document.createElement('div'); s.id = 'updModalState';
  s.textContent = '下载完成，正在打开安装…'; t.$('updModal').appendChild(s);
  const combined = fs.readFileSync(new URL('../tools/hotpatch-v4.js', import.meta.url), 'utf8');
  t.w.eval(combined); t.w.eval(combined); await settle();
  assert.equal(t.$('updModalNotes').querySelectorAll('li').length,5);
  t.$('updModalGo').click(); assert.equal(opens,1);
  can = true; t.w.cdBusResume(); t.w.document.dispatchEvent(new t.w.Event('visibilitychange'));
  await settle(); assert.equal(installs,1);
});
await test('截图场景2.5.5升级3.0.0，接口日志为空仍显示用户提供的四条日志', async t => {
  t.$('updModalVer').textContent = '版本 v3.0.0（当前 2.5.5）';
  t.apply(); await settle();
  const expected300 = fs.readFileSync(new URL('../release-notes-3.0.0.md', import.meta.url), 'utf8').trim().split('\n').map(x => x.replace(/^-\s*/, ''));
  assert.deepEqual([...t.$('updModalNotes').querySelectorAll('li')].map(e => e.textContent), expected300);
  assert.equal(t.$('updModalNotes').classList.contains('hidden'), false);
});
await test('旧日志补丁已注入时新版仍可接管，不被旧布尔标记挡住', async t => {
  t.w.__cdBusReleaseNotesPatch = true;
  t.$('updModalVer').textContent = '版本 v3.0.0（当前 2.5.5）';
  t.apply(); t.apply(); await settle();
  assert.equal(t.w.__cdBusReleaseNotesPatchVersion, 7);
  assert.equal(t.$('updModalNotes').querySelectorAll('li').length, 4);
  t.$('updModalNotes').textContent = ''; t.$('updModalNotes').classList.add('hidden');
  await settle(); assert.equal(t.$('updModalNotes').querySelectorAll('li').length, 4);
});
await test('3.0.0预发布不冒用正式日志，原接口有效日志优先', async t => {
  t.$('updModalVer').textContent = '版本 v3.0.0-beta（当前 2.5.5）'; t.apply(); await settle();
  assert.equal(t.$('updModalNotes').textContent, '');
  const box = t.$('updModalNotes'); box.textContent = '服务器正式说明'; box.classList.remove('hidden');
  t.$('updModalVer').textContent = '版本 v3.0.0（当前 2.5.5）'; await settle();
  assert.equal(box.textContent, '服务器正式说明');
});
console.log(`国内静态日志热更新回归通过：${passed} 项，无网络请求、无线上统计写入`);
