import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const js = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'));
const giteeIpa = 'https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v3.1.0/ChengduBus-unsigned.ipa';
const githubIpa = 'https://github.com/yangx4250/chengdu-bus-voice/releases/download/v3.1.0/ChengduBus-unsigned.ipa';
const giteeApk = 'https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v3.1.0/chengdu-bus-latest.apk';

async function settle() { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); }

function setup({ mode = 'both', failAll = false } = {}) {
  const dom = new JSDOM(html.replace(/<script>[\s\S]*?<\/script>/, ''), {
    runScripts: 'outside-only', url: 'https://yangx4250.github.io/chengdu-bus-voice/',
  });
  const w = dom.window, calls = [], navigated = [], timers = [], counts = [];
  w.HTMLAnchorElement.prototype.click = function () { navigated.push(this.href); };
  w.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; };
  w.fetch = async (u) => {
    u = String(u); calls.push(u);
    if (u.includes('/hit/')) {
      counts.push(u);
      return { ok: true, json: async () => ({ value: 1 }) };
    }
    if (failAll) throw new Error('offline');
    if (mode === 'github' && u.includes('gitee.com/api')) throw new Error('gitee down');
    const assets = [];
    if (mode !== 'no-ipa') assets.push({ name: 'chengdu-bus-latest.apk', browser_download_url: giteeApk });
    if (mode !== 'no-ipa') {
      assets.push({ name: 'ChengduBus-unsigned.ipa',
        browser_download_url: u.includes('gitee.com') ? giteeIpa : githubIpa });
    } else {
      assets.push({ name: 'chengdu-bus-latest.apk', browser_download_url: giteeApk });
    }
    return { ok: true, json: async () => [{ tag_name: 'v3.1.0', created_at: '2026-12-15T08:18:08Z', assets }] };
  };
  w.eval(js);
  return { w, calls, navigated, timers, counts, close: () => w.close() };
}

/* 1) 页面结构：有 iOS 按钮和单独的状态行 */
{
  const d = new JSDOM(html.replace(/<script>[\s\S]*?<\/script>/, ''));
  assert.ok(d.window.document.getElementById('dl-ios'), '缺少 iOS 下载按钮');
  assert.match(d.window.document.getElementById('dl-ios-text').textContent, /iOS/);
  assert.ok(d.window.document.getElementById('meta-ios'), '缺少 iOS 版本状态行');
  assert.match(html, /未签名 IPA/);
  d.window.close();
}

/* 2) 点 iOS 按钮：取 IPA 附件并跳转，不计入 Gitee APK 下载计数 */
{
  const t = setup();
  try {
    await settle();
    assert.match(t.w.document.getElementById('meta-ios').textContent, /v3\.1\.0/);
    t.w.document.getElementById('dl-ios').click();
    await settle();
    assert.equal(t.navigated[0], giteeIpa, '应跳转到 Gitee 的 IPA');
    assert.equal(t.counts.length, 0, 'iOS 下载不应计进 Gitee APK 计数');
    for (const x of t.timers.filter(x => x.ms === 2200)) x.f();
    const retry = t.w.document.querySelector('#meta-ios a');
    assert.ok(retry && retry.href === giteeIpa, '应提供 iOS 手动下载链接');
  } finally { t.close(); }
}

/* 3) API 里没有 IPA 时用已知最新直链兜底 */
{
  const t = setup({ mode: 'no-ipa' });
  try {
    await settle();
    assert.match(t.w.document.getElementById('meta-ios').textContent, /版本获取失败/);
    t.w.document.getElementById('dl-ios').click();
    await settle();
    assert.equal(t.navigated[0], giteeIpa, '没有 IPA 附件时应使用已知直链');
  } finally { t.close(); }
}

/* 4) Gitee API 挂了切 GitHub，IPA 链接仍是白名单仓库 */
{
  const t = setup({ mode: 'github' });
  try {
    await settle();
    t.w.document.getElementById('dl-ios').click();
    await settle();
    assert.equal(t.navigated[0], githubIpa, '应使用 GitHub 的 IPA');
    assert.equal(t.counts.length, 0);
  } finally { t.close(); }
}

/* 5) 两个接口都失败：仍回退到 Gitee 直链 */
{
  const t = setup({ failAll: true });
  try {
    await settle();
    t.w.document.getElementById('dl-ios').click();
    await settle();
    assert.equal(t.navigated[0], giteeIpa);
  } finally { t.close(); }
}

console.log('PASS 下载页 iOS 按钮：动态取 IPA、Gitee/GitHub 切换、缺附件兜底且不影响 APK 计数');
