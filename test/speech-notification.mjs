import fs from 'node:fs';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
const speech=read('app/src/com/chengdu/bus/Speech.java');
const watchJava=read('app/src/com/chengdu/bus/WatchService.java');
const html=read('app/assets/index.html');
// 当前基线：单变量通知音频通道，播放流程保持2.5.5稳定实现
assert.match(speech,/单变量实验：只将原有语音用途切到通知音量/);
assert.match(speech,/\.setUsage\(AudioAttributes\.USAGE_NOTIFICATION\)/);
assert.match(speech,/am\.requestAudioFocus\(null, AudioManager\.STREAM_NOTIFICATION,/);
assert.doesNotMatch(speech,/SpeechNotice/);
assert.ok(!fs.existsSync(new URL('app/src/com/chengdu/bus/SpeechNotice.java',root)));
// 关键稳定路径未被改动
assert.match(speech,/code = tts\.speak\(text, TextToSpeech\.QUEUE_ADD, null, "cdbus"\)/);
assert.match(speech,/if \(code == TextToSpeech\.SUCCESS\) \{\s*\n\s*lastResult = "已交给系统 TTS/);
assert.match(speech,/main\.postDelayed\(new Runnable\(\) \{[\s\S]{0,120}toStart\.start\(\)/);
// 上车提醒：通知ID/渠道沿用，一站节点存在，预热竞态已修复
assert.match(watchJava,/CHANNEL_ID = "cdbus_watch_v4"/);
assert.match(watchJava,/IMPORTANCE_DEFAULT/);
assert.match(watchJava,/NOTIFICATION_ID = 1001/);
assert.match(watchJava,/spoke1s/);
assert.match(watchJava,/if \(RUNNING\) return START_STICKY;/);
assert.match(watchJava,/run\(\) \{ if \(!RUNNING\) stopSelf\(\); \}/);
assert.match(watchJava,/FOREGROUND_SERVICE_IMMEDIATE|Fgs.*IMMEDIATE|setForegroundServiceBehavior/);
// 页面：后台诊断入口存在，无旧独立渠道
assert.doesNotMatch(html,/speechBannerCh|openSpeechChannelSettings|syncWatchNotice|speakWatch/);
assert.match(html,/renderBackgroundSupport/);
assert.match(html,/backgroundStatus/);
console.log('✓ 通知音频单变量通道、2.5.5稳定播放流程、一站节点、预热竞态及跨厂商诊断入口均通过');
