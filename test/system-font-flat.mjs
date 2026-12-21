import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 字体跟随手机：不再内置/加载专用标题字体 */
assert.ok(!/@font-face/.test(html), '不应再有 @font-face 自定义字体');
assert.ok(!/BusTitleBubble/.test(html), '不应再引用 BusTitleBubble 标题字体');
assert.ok(!/mplus-rounded-title\.ttf/.test(html), '不应再加载 mplus 字体文件');
const title = (html.match(/\.homehead \.topline h1 \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(title, '缺少标题样式');
assert.ok(/font-family: inherit/.test(title), '标题字体应继承手机系统字体');
assert.ok(!/background-clip|text-fill-color|text-stroke|drop-shadow/.test(title), '标题不应再有气泡渐变/描边/浮雕');

/* 全局取消字体浮雕 */
assert.ok(/html body, html body \* \{[^}]*text-shadow: none !important;[^}]*filter: none !important;/.test(html), '应全局取消文字浮雕和文字/图标阴影');
assert.ok(/-webkit-text-stroke: 0 !important/.test(html), '应取消文字描边');
assert.ok(/button, input, select, textarea \{ font-family: inherit; \}/.test(html), '表单控件字体应继承系统字体');

console.log('PASS 字体：取消标题定制字体与浮雕，整页字体跟随手机系统字体');
