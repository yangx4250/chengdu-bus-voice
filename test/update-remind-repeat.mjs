import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const v9 = fs.readFileSync(new URL('../tools/hotpatch-v9-remind.js', import.meta.url), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

/* 线上旧页面（已装 v3.0.0/v3.1.0）仍会写“以后再说”的版本号：热更 v9 要清掉并拦下后续写入 */
{
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>',
    { url: 'https://old.local/', runScripts: 'outside-only' });
  const w = dom.window;
  w.localStorage.setItem('cdbus.updSkip', 'v9.9.9');
  w.localStorage.setItem('cdbus.other', 'keep');
  w.eval(v9);
  assert.equal(w.localStorage.getItem('cdbus.updSkip'), null, 'v9 要清掉旧的“以后再说”记录');
  w.localStorage.setItem('cdbus.updSkip', 'v9.9.9');
  assert.equal(w.localStorage.getItem('cdbus.updSkip'), null, 'v9 要拦下旧页面对“以后再说”记录的写入');
  assert.equal(w.localStorage.getItem('cdbus.other'), 'keep', '其他本地数据不受影响');
  dom.window.close();
}

/* 模拟一次冷启动：只保留上一次启动留下的 localStorage（不保留 JS 内存）。 */
async function launch(saved) {
  const dom = new JSDOM(html, {
    url: 'https://app.local/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.matchMedia = () => ({
        matches: false, addEventListener() {}, removeEventListener() {},
        addListener() {}, removeListener() {},
      });
      w.speechSynthesis = undefined;
      let seq = 0;
      const tasks = {};
      w.AndroidBus = {
        backend: () => '',
        updateVersion: () => JSON.stringify({ name: '3.1.0', code: 301 }),
        start: m => {
          const id = 't' + (++seq);
          tasks[id] = { state: 'ok', data: [] };
          return id;
        },
        poll: id => JSON.stringify(tasks[id] || { state: 'running' }),
        location: () => '30.65,104.06',
        navApps: () => JSON.stringify({ apps: [], fallback: true }),
        speechNotificationAudio: () => true,
        watchNativeSpeech: () => true,
        status: () => '{}',
        setUiMode: () => {},
        watchStatus: () => JSON.stringify({ running: false }),
        city: () => JSON.stringify({ cityId: '007', city: '成都', covered: true }),
        updateCheck: () => {},
        updatePoll: () => JSON.stringify({
          state: 'checked',
          data: { latest: 'v9.9.9', hasUpdate: true, notes: '- 测试更新说明', source: 'gitee' },
        }),
      };
      /* 已有用户：已经同意协议、看过使用说明、选过字号。 */
      const seed = Object.assign({
        'cdbus.eula.seen': '1', 'cdbus.guide.seen.v3': '1', 'cdbus.fontPicked': '1',
      }, saved || {});
      for (const k of Object.keys(seed)) {
        try { w.localStorage.setItem(k, seed[k]); } catch (e) {}
      }
    },
  });
  const w = dom.window, d = w.document;
  await new Promise(r => w.addEventListener('load', r, { once: true }));
  /* 启动 800ms 后才检查更新，再等一次 250ms 轮询 */
  await wait(1700);
  const modal = d.getElementById('updModal');
  return {
    w, d, dom,
    shown: !!(modal && !modal.classList.contains('hidden')),
    close() { dom.window.close(); },
    snapshot() {
      const out = {};
      for (let i = 0; i < w.localStorage.length; i++) {
        const k = w.localStorage.key(i);
        out[k] = w.localStorage.getItem(k);
      }
      return out;
    },
  };
}

let app = await launch();
try {
  assert.equal(app.shown, true, '有新版时启动应弹出更新弹窗');
  assert.equal(app.d.getElementById('updModalLater') !== null, true);
  /* 用户这次不更新，点“以后再说”关闭弹窗 */
  app.d.getElementById('updModalLater').onclick({});
  assert.equal(app.d.getElementById('updModal').classList.contains('hidden'), true, '关闭后弹窗要收起');
  assert.ok(!('cdbus.updSkip' in app.snapshot()), '关闭弹窗不能把版本记成“以后不再提醒”');

  /* 下次冷启动：同一份 localStorage，同一新版仍应再次弹窗 */
  const saved = app.snapshot();
  app.close();
  app = await launch(saved);
  assert.equal(app.shown, true, '这次没更新，下次打开要继续弹更新弹窗');
} finally {
  app.close();
}

console.log('PASS 更新提醒：关闭弹窗不记版本，下次打开仍会提醒');
