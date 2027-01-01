import fs from 'node:fs';import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
const lib=fs.readFileSync(new URL('../lib/mygolbs.mjs',import.meta.url),'utf8');
const java=fs.readFileSync(new URL('../app/src/com/chengdu/bus/MyGolbsClient.java',import.meta.url),'utf8');

/* ① 关于页不再有项目地址行 */
assert.ok(!/id="linkGitee"/.test(html),'关于页不能再有 Gitee 链接');
assert.ok(!/id="linkGithub"/.test(html),'关于页不能再有 GitHub 链接');
assert.ok(!/>项目地址<\/span>/.test(html),'关于页不能再有「项目地址」这一行');
assert.ok(/id="linkWebsite"/.test(html),'官网一行要保留');
assert.ok(/<span>开源许可<\/span><span>MIT License<\/span>/.test(html),'关于页要显示 MIT 开源许可');

/* ② 导航弹层里不再有「系统地图」选项 */
assert.ok(!/makeNavPickBtn\("geo"/.test(html),'不能再注入「系统地图」兜底按钮');
assert.ok(/if \(!apps\.length\)/.test(html),'没装地图 App 时要给提示，不能开空弹层');

/* ③ 弹层按钮圆角 */
assert.ok(/\.guidemodal #dnavpickList \.navbtn \{ border-radius: var\(--radius-14\); \}/.test(html),'地图按钮要圆角');
assert.ok(/#dnavpick \.gmbtns button \{ border-radius: var\(--radius-999\); \}/.test(html),'取消键要圆角');

/* ④ 换向芯片首末班：两方向都要能拿到 06:30/20:00 */
assert.ok(/firstLast/.test(lib),'JS 侧要读 firstLast');
assert.ok(/firstLast/.test(java),'Java 侧要读 firstLast');
console.log('PASS 关于页无项目地址、导航弹层无系统地图、按钮圆角、首末班读 firstLast');
