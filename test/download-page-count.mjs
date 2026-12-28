import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const js = html.split('<script>')[1].split('</script>')[0];
const gitee = 'https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v3.1.0/gongjiao_laile.apk';
const github = 'https://github.com/yangx4250/chengdu-bus-voice/releases/download/v3.1.0/gongjiao_laile.apk';
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
async function setup(url, opts = {}) {
  const d = new JSDOM(html.replace(/<script>[\s\S]*?<\/script>/, ''), { runScripts: 'outside-only', url: 'https://yangx4250.github.io/chengdu-bus-voice/' });
  const w = d.window, calls = [], timers = [], navigated = [];
  const marks = new Map(); let totalCalls = 0, markerHits = 0;
  let time = Date.UTC(2026, 11, 28, 12, 0, 0);
  w.Date.now = () => time;
  Object.defineProperty(w, 'crypto', { configurable: true, value: { getRandomValues: (arr) => { for (let i = 0; i < arr.length; i++) arr[i] = (i + 1) & 255; return arr; } } });
  w.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; };
  w.HTMLAnchorElement.prototype.click = function () { navigated.push(this.href); };
  w.fetch = async (u, o) => {
    const s = String(u); calls.push({ url: s, opts: o });
    const marker = /\/u-[a-f0-9]+-d\d{8}/.exec(s);
    if (s.includes('/get/') && marker) {
      if (opts.counterFails) throw new Error('计数服务断网');
      const key = marker[0]; const exists = marks.has(key);
      return { status: exists ? 200 : 404, ok: exists, json: async () => ({ value: marks.get(key) || 0 }) };
    }
    if (s.includes('/hit/') && marker) {
      markerHits++;
      if (opts.counterFails) throw new Error('计数服务断网');
      const key = marker[0];
      const v = marks.has(key) ? marks.get(key) + 1 : (opts.hitValue || 1);
      marks.set(key, v);
      return { status: 200, ok: true, json: async () => ({ value: v }) };
    }
    if (s.includes('gitee-start-unique-total')) {
      if (opts.counterFails) throw new Error('计数服务断网');
      totalCalls++;
      return { status: 200, ok: true, json: async () => ({ value: totalCalls }) };
    }
    return { ok: true, json: async () => [{ tag_name: 'v3.1.0', created_at: '2026-12-15T08:18:08Z', assets: [{ name: 'gongjiao_laile.apk', browser_download_url: url }] }] };
  };
  w.eval(js); await settle();
  return { w, calls, navigated,
    totalHits: () => calls.filter(c => c.url.includes('gitee-start-unique-total')).length,
    markerHits: () => markerHits,
    advance: (ms = 3000) => { time += ms; },
    finish: () => { const t = timers.find(t => t.ms === 2200); assert.ok(t); t.f(); },
    close: () => w.close() };
}
let n = 0;
async function check(name, fn) { await fn(); n++; console.log('✓ ' + name); }
await check('打开页面、查版本和恢复前台不计下载', async () => {
  const t = await setup(gitee);
  try { t.w.document.dispatchEvent(new t.w.Event('visibilitychange')); await settle(); assert.equal(t.totalHits(), 0); assert.equal(t.markerHits(), 0); }
  finally { t.close(); }
});
await check('点击下载按浏览器当天去重，只加一次总计数并跳到原APK地址', async () => {
  const t = await setup(gitee);
  try {
    t.w.document.getElementById('dl').click(); await settle();
    assert.equal(t.totalHits(), 1); assert.equal(t.markerHits(), 1);
    assert.equal(t.navigated[0], gitee);
    const total = t.calls.find(c => c.url.includes('gitee-start-unique-total'));
    assert.equal(total.opts.keepalive, true); assert.equal(total.opts.method, 'GET');
  } finally { t.close(); }
});
await check('同一浏览器当天重复点击/手动重试不重复计，隔天再点击计一次', async () => {
  const t = await setup(gitee);
  try {
    t.w.document.getElementById('dl').click(); await settle(); t.finish();
    const a = t.w.document.querySelector('#meta a'); assert.ok(a);
    a.dispatchEvent(new t.w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle();
    assert.equal(t.totalHits(), 1);
    t.advance(); a.dispatchEvent(new t.w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle();
    assert.equal(t.totalHits(), 1, '短时重试不重复计');
    t.advance(86400000); a.dispatchEvent(new t.w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle();
    assert.equal(t.totalHits(), 2, '隔天再次点击应计一次');
  } finally { t.close(); }
});
await check('并发标记已存在（value=2）时不重复加下载总数', async () => {
  const t = await setup(gitee, { hitValue: 2 });
  try { t.w.document.getElementById('dl').click(); await settle(); assert.equal(t.totalHits(), 0); assert.equal(t.markerHits(), 1); }
  finally { t.close(); }
});
await check('GitHub兜底不记入Gitee下载计数', async () => {
  const t = await setup(github);
  try { t.w.document.getElementById('dl').click(); await settle(); assert.equal(t.totalHits(), 0); assert.equal(t.navigated[0], github); }
  finally { t.close(); }
});
await check('计数服务失败仍正常发起下载，无重试重复记数', async () => {
  const t = await setup(gitee, { counterFails: true });
  try { t.w.document.getElementById('dl').click(); await settle(); assert.equal(t.totalHits(), 0); assert.equal(t.navigated[0], gitee); assert.equal(t.markerHits(), 0); }
  finally { t.close(); }
});
// 面板位于用户下载目录；通过参数读取，隔离测试 fetch，不执行在线设备统计。
if (process.argv[2]) {
  const panel = fs.readFileSync(process.argv[2], 'utf8');
  const scripts = panel.split('<script>').slice(1).map(x => x.split('</script>')[0]);
  const code = scripts.find(x => x.includes('function loadDownloadStarts'));
  new vm.Script(code);
  const start = code.indexOf('  function loadDownloadStarts()');
  const loader = code.slice(start, code.indexOf('\n  function render()', start));
  await check('面板读同一个去重计数器，404为零，403/网络错误不伪报零', async () => {
    for (const [status, body, want] of [[200, { value: 7 }, 7], [404, null, 0], [403, null, null], [200, { value: 'bad' }, null]]) {
      const c = vm.createContext({ DOWNLOAD_COUNTER: 'https://abacus.jasoncameron.dev/get/cdbus-file-d6a83b68ea-download/gitee-start-unique-total', fetch: async u => { assert.ok(u.includes('/get/cdbus-file-d6a83b68ea-download/gitee-start-unique-total')); return { status, ok: status === 200, json: async () => body }; } });
      vm.runInContext(loader, c); const r = await c.loadDownloadStarts();
      if (want === null) assert.equal(r.state, 'error'); else { assert.equal(r.state, 'ok'); assert.equal(r.total, want); }
    }
    assert.ok(panel.includes('不代表下载完成或安装台数'));
    assert.ok(panel.includes('同一浏览器同一天只记一次'));
    assert.ok(!panel.includes('api.github.com') && !panel.includes('gitee.com/api/'));
  });
}
console.log(`下载页计数回归通过：${n} 项（无线上计数写入）`);
