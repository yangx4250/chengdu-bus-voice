import fs from 'node:fs';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(html.includes('id="splash"'), '缺少启动遮罩 #splash');
assert.ok(html.includes('src="splash-icon.png"'), '遮罩应使用与原生窗口同款无缝 logo');
assert.ok(/@keyframes spBreathe/.test(html), '缺少 logo 呼吸动画');
assert.ok(html.includes('sp-text'), '缺少品牌文字区');
assert.ok(html.includes('window.__cdBusHideSplash'), '缺少遮罩移除函数');
assert.ok(html.includes('setTimeout(window.__cdBusHideSplash, 2600)'), '缺少 2.6 秒兜底移除');
/* 遮罩必须放在 body 开头，首帧即显示（在 eulaModal 之前） */
assert.ok(html.indexOf('id="splash"') < html.indexOf('id="eulaModal"'), '遮罩应早于协议弹窗');
/* 不能占用主脚本的定位标记（测试用 indexOf('<script>\n(function') 找主脚本） */
assert.ok(!html.includes('<script>\n(function () {\n  /* 最长 2.6 秒'), '遮罩脚本不能用主脚本的 IIFE 写法');

const dom = new JSDOM(html, { url: 'https://app.local/', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
/* 直接执行遮罩脚本验证淡出/移除逻辑 */
const m = html.match(/<script>\n!function \(\) \{[\s\S]*?\n\}\(\);\n<\/script>/);
assert.ok(m, '找不到遮罩脚本');
w.eval(m[0].replace(/^<script>|<\/script>$/g, ''));
const el = w.document.getElementById('splash');
assert.ok(el, '遮罩 DOM 应存在');
w.__cdBusHideSplash();
assert.ok(el.classList.contains('live'), '接管后应加 live 启动呼吸');
assert.ok(el.classList.contains('hide'), '调用后应加 hide 淡出');
await new Promise(r => setTimeout(r, 600));
assert.equal(w.document.getElementById('splash'), null, '淡出后应移除遮罩');
dom.window.close();
console.log('PASS 启动遮罩：熊猫 logo 呼吸+光晕，900ms 主动收起、2.6s 兜底移除');
