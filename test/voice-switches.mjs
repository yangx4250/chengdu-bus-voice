import fs from 'node:fs';
import assert from 'node:assert/strict';
const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const html = read('app/assets/index.html');
const watch = read('app/src/com/chengdu/bus/WatchService.java');
const alight = read('app/src/com/chengdu/bus/AlightService.java');
const bridge = read('app/src/com/chengdu/bus/BusBridge.java');
const prefs = read('app/src/com/chengdu/bus/VoicePrefs.java');

assert.ok(/id="watchVoiceToggle"[^>]*aria-label="上车提醒播报"/.test(html), '设置页缺少上车提醒播报开关');
assert.ok(/id="alightVoiceToggle"[^>]*aria-label="下车提醒播报"/.test(html), '设置页缺少下车提醒播报开关');
assert.ok(/function watchSpeak\(/.test(html) && /function watchVoiceOn\(/.test(html), '醒目缺少上车提醒播报门控');
assert.ok(/function alightSpeak\(/.test(html) && /function alightVoiceOn\(/.test(html), '醒目缺少下车提醒播报门控');
assert.ok((html.match(/watchSpeak\(/g) || []).length >= 6, '前端上车提醒播报未全部走开关'); // 1 function + 5 calls
assert.ok((html.match(/alightSpeak\(/g) || []).length >= 3, '前端下车提醒播报未全部走开关');
assert.ok(/VoicePrefs\.watchOn\(this\)/.test(watch), '原生上车提醒播报未读取开关');
assert.ok(/VoicePrefs\.alightOn\(this\)/.test(alight), '原下车提醒播报未读取开关');
assert.ok(/setWatchVoice\(/.test(bridge) && /setAlightVoice\(/.test(bridge), '桥接缺少播报设置方法');
assert.ok(/WATCH|KEY_WATCH/.test(prefs) && /KEY_ALIGHT/.test(prefs), '原生设置未持久化');
console.log('PASS 播报开关：设置页两个开关，前后台上车提醒/下车提醒播报均已门控');
