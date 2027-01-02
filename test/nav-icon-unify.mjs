import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
assert.ok(!/🧭/.test(html),'页面里不应再残留旧导航 emoji 图标');
assert.ok(/id="tabRoute"[\s\S]{0,180}tbicon-nav/.test(html) && /--icon-nav: url\("data:image\/png;base64,/.test(html) && /\.tbicon-nav \{ -webkit-mask-image: var\(--icon-nav\); mask-image: var\(--icon-nav\); \}/.test(html),'底栏去哪儿要用统一遮罩导航图标');
assert.ok(/id="mnavBtn"><img class="navico" src="nav-icons\/nav\.png"/.test(html),'地铁站面板导航按钮要用统一导航图标');
assert.ok(/cl-walk-nav/.test(html) && /步行导航/.test(html),'规划详情步行段应提供步行导航按钮');
assert.ok(/html\[data-mode="dark"\] \.mabtn \.navico \{ content: url\("nav-icons\/nav-white\.png"\)/.test(html),'深色模式地铁导航图标要换白色图片');
console.log('PASS 导航图标统一：底栏去哪儿改用遮罩图标，地铁站面板/规划步行段沿用统一图标');
