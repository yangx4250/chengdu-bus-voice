import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// 用生产页面里的真实函数验证「去开安装权限→返回 App」不卡住
const html = fs.readFileSync(fileURLToPath(new URL('../app/assets/index.html', import.meta.url)), 'utf8');
function source(name) {
  const i = html.indexOf('  function ' + name + '(');
  assert.ok(i >= 0, '缺少函数 ' + name);
  const j = html.indexOf('\n  }', i);
  return html.slice(i, j + 4);
}

let passed = 0;
function check(name, fn) { fn(); passed++; console.log('✓ ' + name); }

// 把三个函数放进一个可控上下文
const ctx = {};
const script = new vm.Script(
  ['updInstallPrompt', 'updTryInstall', 'updResumeInstall', 'updCloseModal'].map(source).join('\n')
  + '\nthis.f={updTryInstall,updResumeInstall,updCloseModal};'
);
function setup(opts) {
  const calls = { install: 0, setState: [], toast: [] };
  const s = {
    updAwaitingInstall: !!opts.awaiting,
    bridge: {
      updateCanInstall: () => opts.canInstall,
      updateDownloaded: () => opts.downloaded ? JSON.stringify({ size: 1234 }) : '',
      updateInstall: () => { calls.install++; return opts.installOk !== false; },
    },
    $: (id) => ({ textContent: '', disabled: false, classList: { add(){}, remove(){} } }),
    updResetSourceRow: () => {},
    updSetState: (t) => calls.setState.push(t),
    showToast: (t) => calls.toast.push(t),
    JSON, Boolean,
    calls,
  };
  vm.createContext(s);
  script.runInContext(s);
  return { s, f: s.f, calls };
}

check('权限已开+包在：回前台自动拉起安装', () => {
  const t = setup({ awaiting: true, canInstall: true, downloaded: true });
  t.f.updResumeInstall();
  assert.equal(t.calls.install, 1);
  assert.equal(t.s.updAwaitingInstall, false);
});

check('权限还没开：不拉安装，保持提示，标记保留', () => {
  const t = setup({ awaiting: true, canInstall: false, downloaded: true });
  t.f.updResumeInstall();
  assert.equal(t.calls.install, 0);
  assert.equal(t.s.updAwaitingInstall, true);
  assert.ok(t.calls.setState.some(x => /还未开启/.test(x)));
});

check('包失效：提示重新下载并恢复按钮，标记清除', () => {
  const t = setup({ awaiting: true, canInstall: true, downloaded: false });
  t.f.updResumeInstall();
  assert.equal(t.calls.install, 0);
  assert.equal(t.s.updAwaitingInstall, false);
  assert.ok(t.calls.setState.some(x => /失效|重新下载/.test(x)));
});

check('没有待装标记：回前台什么都不做', () => {
  const t = setup({ awaiting: false, canInstall: true, downloaded: true });
  t.f.updResumeInstall();
  assert.equal(t.calls.install, 0);
});

check('拉起安装失败：标记保留，给重试提示', () => {
  const t = setup({ awaiting: true, canInstall: true, downloaded: true, installOk: false });
  t.f.updResumeInstall();
  assert.equal(t.calls.install, 1);
  assert.ok(t.calls.setState.some(x => /失败|重试/.test(x)));
});

check('主动关闭弹窗：清掉待装标记', () => {
  const t = setup({ awaiting: true, canInstall: true, downloaded: true });
  t.f.updCloseModal();
  assert.equal(t.s.updAwaitingInstall, false);
});

console.log(`\n更新权限返回状态机验证通过：${passed} 项`);
