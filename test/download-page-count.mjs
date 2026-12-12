import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const js = html.split('<script>')[1].split('</script>')[0];
const gitee = 'https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v2.5.5/chengdu-bus-latest.apk';
const github = 'https://github.com/yangx4250/chengdu-bus-voice/releases/download/v2.5.5/chengdu-bus-latest.apk';
const settle = () => new Promise(r => setImmediate(r));
async function setup(url, counterFails = false) {
  const d = new JSDOM(html.replace(/<script>[\s\S]*?<\/script>/, ''), { runScripts: 'outside-only', url: 'https://yangx4250.github.io/chengdu-bus-voice/' });
  const w = d.window, calls = [], timers = [], navigated = [];
  let time = 10000;
  w.Date.now = () => time;
  w.setTimeout = (f, ms) => { timers.push({ f, ms }); return timers.length; };
  w.HTMLAnchorElement.prototype.click = function () { navigated.push(this.href); };
  w.fetch = async (u, opts) => {
    calls.push({ url: String(u), opts });
    if (String(u).includes('/hit/')) {
      if (counterFails) throw new Error('计数服务断网');
      return { ok: true, json: async () => ({ value: 1 }) };
    }
    return { ok: true, json: async () => [{ tag_name: 'v2.5.5', created_at: '2026-12-11T21:02:22+08:00', assets: [{name:'chengdu-bus-latest.apk', browser_download_url:url}] }] };
  };
  w.eval(js); await settle();
  return { w, calls, navigated,
    counts: () => calls.filter(c => c.url.includes('/hit/')),
    advance: () => { time += 3000; },
    finish: () => { const t = timers.find(t => t.ms === 2200); assert.ok(t); t.f(); },
    close: () => w.close() };
}
let n = 0;
async function check(name, fn) { await fn(); n++; console.log('✓ ' + name); }
await check('打开页面、查版本和恢复前台不计下载', async () => {
  const t = await setup(gitee);
  try { t.w.document.dispatchEvent(new t.w.Event('visibilitychange')); await settle(); assert.equal(t.counts().length, 0); }
  finally { t.close(); }
});
await check('点击下载只加一次Gitee计数，仍跳到原APK地址', async () => {
  const t = await setup(gitee);
  try { t.w.document.getElementById('dl').click(); await settle(); assert.equal(t.counts().length,1); assert.equal(t.navigated[0],gitee); assert.equal(t.counts()[0].opts.keepalive,true); assert.equal(t.counts()[0].opts.method,'GET'); }
  finally { t.close(); }
});
await check('手动下载链接计入，短时双击去重，后续主动重试可再次计数', async () => {
  const t = await setup(gitee);
  try {
    t.w.document.getElementById('dl').click(); await settle(); t.finish();
    const a = t.w.document.querySelector('#meta a'); assert.ok(a);
    a.dispatchEvent(new t.w.MouseEvent('click', {bubbles:true,cancelable:true}));
    assert.equal(t.counts().length,1);
    t.advance(); a.dispatchEvent(new t.w.MouseEvent('click', {bubbles:true,cancelable:true}));
    assert.equal(t.counts().length,2);
  } finally { t.close(); }
});
await check('GitHub兜底不记入Gitee下载计数', async () => {
  const t = await setup(github);
  try { t.w.document.getElementById('dl').click(); await settle(); assert.equal(t.counts().length,0); assert.equal(t.navigated[0],github); }
  finally { t.close(); }
});
await check('计数服务失败仍正常发起下载，无重试重复记数', async () => {
  const t = await setup(gitee,true);
  try { t.w.document.getElementById('dl').click(); await settle(); assert.equal(t.counts().length,1); assert.equal(t.navigated[0],gitee); }
  finally { t.close(); }
});
// 面板位于用户下载目录；通过参数读取，隔离测试 fetch，不执行在线设备统计。
if (process.argv[2]) {
  const panel = fs.readFileSync(process.argv[2],'utf8');
  const code = panel.split('<script>')[1].split('</script>')[0];
  new vm.Script(code);
  const start = code.indexOf('  function loadDownloadStarts()');
  const loader = code.slice(start,code.indexOf('\n  function render()',start));
  await check('面板读同一个计数器，404为零，403/网络错误不伪报零', async () => {
    for (const [status,body,want] of [[200,{value:7},7],[404,null,0],[403,null,null],[200,{value:'bad'},null]]) {
      const c = vm.createContext({DOWNLOAD_COUNTER:'https://abacus.jasoncameron.dev/get/cdbus-file-d6a83b68ea-download/gitee-start-total', fetch:async u=>{assert.ok(u.includes('/get/cdbus-file-d6a83b68ea-download/gitee-start-total')); return {status,ok:status===200,json:async()=>body};}});
      vm.runInContext(loader,c); const r = await c.loadDownloadStarts();
      if (want===null) assert.equal(r.state,'error'); else { assert.equal(r.state,'ok'); assert.equal(r.total,want); }
    }
    assert.ok(panel.includes('不代表下载完成或安装台数'));
    assert.ok(!panel.includes('api.github.com') && !panel.includes('gitee.com/api/'));
  });
}
console.log(`下载页计数回归通过：${n} 项（无线上计数写入）`);
