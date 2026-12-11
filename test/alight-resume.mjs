import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// 执行生产页面里的真实函数；桩只隔离语音、桥接和 UI，不重写判断逻辑。
const html = fs.readFileSync(fileURLToPath(new URL('../app/assets/index.html', import.meta.url)), 'utf8');
function source(name) {
  const begin = html.indexOf('  function ' + name + '(');
  assert.ok(begin >= 0, '缺少生产函数 ' + name);
  const end = html.indexOf('\n  }', begin);
  assert.ok(end > begin);
  return html.slice(begin, end + 4);
}
const script = new vm.Script(['alightPoll', 'alightArrivedCleanup'].map(source).join('\n'));
function setup(initial = {}) {
  const calls = { speech: [], stop: 0, ui: 0, chips: 0, removed: [] };
  const state = {
    bridge: {
      alightStatus: () => JSON.stringify(state.info),
      stopAlightService: () => calls.stop++,
    },
    document: { hidden: false },
    alight: {}, alightDest: { name: '目的站' }, alightLine: { lineName: 'P02' },
    alightRunning: true, alightSpeakEvent: 0, alightSpeakAt: 0, alightLastText: '',
    alightTimer: 1, ALIGHT_KEY: 'cdbus.alight', view: { name: 'home' },
    localStorage: { removeItem: key => calls.removed.push(key) },
    clearInterval: () => {}, updateAlightUI: () => calls.ui++,
    refreshAlightChips: () => calls.chips++, setStatus: () => {},
    renderTimes: () => {}, alightLinePrefix: () => 'P零二路，',
    speak: (text, force) => calls.speech.push({ text, force }),
    info: { running: true, event: 1, eventText: '还有两站就下车，请提前准备',
      destName: '目的站', remaining: 2, arrived: false, spokenEvent: 0 },
    ...initial,
  };
  vm.createContext(state);
  script.runInContext(state);
  return { state, calls, poll: () => state.alightPoll() };
}
function arrival(s, event = 2, spokenEvent = 2) {
  Object.assign(s.info, { event, spokenEvent, eventText: '到站了，请下车', remaining: 0, arrived: true });
}
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('✓ ' + name); }

check('后台已播提前提醒，回前台和重复轮询均不重播', () => {
  const t = setup(); t.state.info.spokenEvent = 1;
  t.poll(); t.poll();
  assert.equal(t.calls.speech.length, 0);
  assert.equal(t.state.alightSpeakEvent, 1);
  assert.equal(t.calls.ui, 2);
});
check('锁屏到站已提交语音，回前台只清理界面并保留服务播放', () => {
  const t = setup(); arrival(t.state);
  t.poll(); t.poll();
  assert.equal(t.calls.speech.length, 0);
  assert.equal(t.calls.stop, 0);
  assert.equal(t.state.alightRunning, false);
  assert.equal(t.state.alightDest, null);
  assert.equal(t.state.alightTimer, null);
  assert.ok(t.calls.removed.includes('cdbus.alight'));
});
check('前台新提前提醒仍播报一次', () => {
  const t = setup(); t.poll(); t.poll();
  assert.equal(t.calls.speech.length, 1);
  assert.match(t.calls.speech[0].text, /还有两站/);
});
check('前台到站仍播报一次并结束服务', () => {
  const t = setup(); arrival(t.state, 2, 0);
  t.poll(); t.poll();
  assert.equal(t.calls.speech.length, 1);
  assert.match(t.calls.speech[0].text, /到站了/);
  assert.equal(t.calls.stop, 2); // 重复终态快照可重复清理，但语音只能一次
  assert.equal(t.state.alightRunning, false);
});
check('服务重启事件号变小，先清旧进度再同步已播事件', () => {
  const t = setup({ alightSpeakEvent: 2 });
  t.state.info.spokenEvent = 1;
  t.poll(); t.poll();
  assert.equal(t.calls.speech.length, 0);
  assert.equal(t.state.alightSpeakEvent, 1);
});
check('服务重启后的新到站事件正常播报', () => {
  const t = setup({ alightSpeakEvent: 2 });
  arrival(t.state, 1, 0); t.poll();
  assert.equal(t.calls.speech.length, 1);
  assert.match(t.calls.speech[0].text, /到站了/);
});
check('服务重启后的已播到站事件不重播且保留播放', () => {
  const t = setup({ alightSpeakEvent: 2 });
  arrival(t.state, 1, 1); t.poll();
  assert.equal(t.calls.speech.length, 0);
  assert.equal(t.calls.stop, 0);
});
check('后台已播提前提醒，后续前台到站仍播报', () => {
  const t = setup(); t.state.info.spokenEvent = 1; t.poll();
  arrival(t.state, 2, 1); t.poll();
  assert.equal(t.calls.speech.length, 1);
  assert.match(t.calls.speech[0].text, /到站了/);
  assert.equal(t.calls.stop, 1);
});
check('兼容没有 spokenEvent 的旧状态', () => {
  const t = setup(); delete t.state.info.spokenEvent;
  t.poll(); t.poll();
  assert.equal(t.calls.speech.length, 1);
});
check('后台页面不抢服务播报，恢复后同步记录', () => {
  const t = setup(); t.state.document.hidden = true;
  t.state.info.spokenEvent = 1; t.poll();
  t.state.document.hidden = false; t.poll();
  assert.equal(t.calls.speech.length, 0);
});
check('服务停止后清理计时器和本地目标', () => {
  const t = setup(); t.state.info = { running: false }; t.poll();
  assert.equal(t.calls.speech.length, 0);
  assert.equal(t.state.alightRunning, false);
  assert.equal(t.state.alightTimer, null);
  assert.ok(t.calls.removed.includes('cdbus.alight'));
});
console.log(`下车提醒回前台回归通过：${passed} 项`);
