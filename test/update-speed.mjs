import fs from 'node:fs';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/Updater.java',import.meta.url),'utf8');

/* 启动就要查：原来等 6 秒 */
const m=/if \(bridge && bridge\.updateCheck\) updCheck\(false\);\s*\n\s*\}, (\d+)\);/.exec(html);
assert.ok(m,'要能找到启动检查的延时');
assert.ok(Number(m[1]) <= 1000,`启动检查延时必须 ≤1000ms，现在是 ${m[1]}ms`);

/* 原生侧：4 个源并行竞速，且检查用短超时 */
assert.ok(/CompletionService<Release>/.test(java),'四个更新源要并行竞速');
assert.ok(!/Release r = checkFromGitee\(\);\s*\n\s*if \(r != null\) \{\s*\n\s*Log\.i\(TAG, "Gitee 命中/.test(java),'不能再串行试源');
assert.ok(/CHECK_CONNECT_TIMEOUT = 4000/.test(java) && /CHECK_READ_TIMEOUT = 6000/.test(java),'检查要短超时');
assert.ok(/conn\.setConnectTimeout\(CHECK_CONNECT_TIMEOUT\)/.test(java),'检查请求要真的用上短超时');
/* 下载仍用长超时，别把大文件下载掐断 */
assert.ok(/CONNECT_TIMEOUT = 15000/.test(java) && /READ_TIMEOUT = 30000/.test(java),'下载超时要保留');
console.log('PASS 更新检查提速：启动 800ms 即查、4 源并行竞速、检查 4s/6s 超时、下载超时不变');
