import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

/* ============================================================
   液态玻璃统一架构护栏
   目的：无论业务怎么改，材质只有一个真源、工具类齐全、CSS 不断裂。
   ============================================================ */

/* 1) 唯一真源区块必须存在，且包含全部材质 token */
const tokenBlock = styles.match(/\/\* ={10,}[\s\S]*?液态玻璃统一架构[\s\S]*?\*\/[\s\S]*?\.g-plain\s*\{[\s\S]*?\}/);
assert.ok(tokenBlock, '缺少液态玻璃统一架构 token/toolkit 区块');
for (const name of [
  '--glass-surface', '--glass-panel', '--glass-border', '--glass-shadow',
  '--glass-bar', '--glass-pill-bg', '--glass-btn-bg',
  '--g-blur', '--g-blur-strong', '--g-radius-card', '--g-radius-pill',
]) {
  assert.ok(styles.includes(name), `玻璃 token 缺失：${name}`);
}

/* 2) 工具类必须存在且引用统一 token */
for (const cls of ['.g-glass', '.g-panel', '.g-surface', '.g-bar', '.g-round', '.g-card']) {
  assert.ok(styles.includes(cls), `玻璃工具类缺失：${cls}`);
}

/* 3) 深色模式必须覆盖所有基础 token（不是各组件自己写深色渐变） */
const glassPos = styles.indexOf('液态玻璃统一架构');
const darkStart = styles.indexOf('html[data-mode="dark"] {', glassPos);
assert.ok(glassPos >= 0 && darkStart >= 0, '缺少统一架构后的 html[data-mode="dark"] token 覆盖块');
const darkBlock = styles.slice(darkStart, styles.indexOf('}', darkStart) + 1);
for (const name of ['--glass-surface', '--glass-panel', '--glass-border', '--glass-shadow',
  '--glass-bar', '--glass-pill-bg', '--glass-btn-bg']) {
  assert.ok(darkBlock.includes(name), `深色 token 未覆盖：${name}`);
}

/* 4) CSS 花括号必须配平（之前一次替换把规则体 `{` 删掉，整段 CSS 被吞掉） */
let depth = 0;
for (const ch of styles) {
  if (ch === '{') depth += 1;
  if (ch === '}') depth -= 1;
  assert.ok(depth >= 0, 'CSS 出现多余的右花括号');
}
assert.equal(depth, 0, 'CSS 花括号不配平，禁止交付');

/* 5) 核心公共卡片必须从统一 token 继承，而不是另起一套玻璃底座 */
const core = styles.match(/\.plan, \.seg, \.fav, \.watchcard, \.alightcard,[\s\S]*?\n  \}/);
assert.ok(core, '核心公共玻璃卡片规则缺失');
for (const token of ['var(--glass-surface)', 'var(--glass-border)', 'var(--glass-shadow)', 'var(--g-blur)']) {
  assert.ok(core[0].includes(token), `核心公共卡片未引用 ${token}`);
}

/* 5a2) 新增大地图/更多车辆/去哪儿功能面板也必须走统一玻璃 token，不能另起扁平白卡 */
assert.ok(/\.rpx-head, \.rsp-head, \.rmp-head \{[^}]*background: transparent; border-bottom: 0; box-shadow: none;/.test(styles) &&
  /html\[data-mode="dark"\] \.rpx-head, html\[data-mode="dark"\] \.rsp-head, html\[data-mode="dark"\] \.rmp-head \{[^}]*background: transparent;/.test(styles),
  '去哪儿相关页面顶部必须取消蓝色玻璃背景，标题与返回按钮浮空');
assert.ok(/#dmapPage \.dmap-page-head, \.dvp-head \{[^}]*background: transparent;[^}]*backdrop-filter: none;/.test(styles) &&
  /html\[data-mode="dark"\] #dmapPage \.dmap-page-head, html\[data-mode="dark"\] \.dvp-head \{[^}]*background: transparent;/.test(styles),
  '大地图/更多车辆页头部必须取消背景，文字和返回按钮浮空');
assert.ok(/#dmapPage \.dmap-bus-card \{[\s\S]{0,300}var\(--glass-panel\)[\s\S]{0,400}var\(--g-blur\)/.test(styles),
  '大地图车辆卡必须使用统一玻璃面板 token');
assert.ok(/\.dmap-quick-btn, #dmapPage \.dbc-action,[\s\S]{0,400}var\(--glass-surface\)[\s\S]{0,300}var\(--glass-border\)[\s\S]{0,300}box-shadow: var\(--glass-shadow\)/.test(styles),
  '新页面卡片/按钮必须使用统一玻璃表面/边框/阴影 token');
for (const cls of ['dvp-card g-glass g-panel', 'rpl-card g-glass g-panel', 'rpp-result g-glass g-panel', 'route-plan-card g-glass g-panel']) {
  assert.ok(html.includes(cls), '新页面卡片缺少统一工具类：' + cls);
}

/* 5b) 全量迁移不变量：所有渐变与模糊只允许出现在唯一真源区块里。
   页面其余规则一律 var(--glass-*) / var(--g-*) 引用，不允许再有裸渐变/裸 blur。 */
const tokenMatch = styles.match(/\/\* ={10,}[\s\S]*?液态玻璃统一架构[\s\S]*?\*\/[\s\S]*?\.g-plain\s*\{[\s\S]*?\}/);
assert.ok(tokenMatch, '无法定位唯一真源区块');
const outsideToken = styles.replace(tokenMatch[0], '');
assert.ok(!/(?:linear|radial)-gradient\(/.test(outsideToken),
  '唯一真源区块外仍有裸渐变，请定义成 token 再引用（不要让组件自己写渐变）');
assert.ok(!/blur\(/.test(outsideToken),
  '唯一真源区块外仍有裸 blur，请改用 var(--g-blur-*)/var(--glass-*-blur)');
for (const m of outsideToken.matchAll(/backdrop-filter:\s*([^;}]+)/g)) {
  const val = m[1].trim();
  assert.ok(val.startsWith('var(') || val.startsWith('none'),
    `backdrop-filter 只能引用 token 或 none：${val}`);
}
/* 5c) 阴影与圆角同样必须来自唯一真源：裸 box-shadow / 数字 px 圆角一律禁止 */
for (const m of outsideToken.matchAll(/box-shadow\s*:\s*([^;{}]+)/g)) {
  const val = m[1].trim().replace(/\s+/g, ' ');
  const ok = /^(none|inherit|initial|unset)(\s*!important)?$/.test(val) ||
    /^var\(--[a-z0-9_-]+\)(\s*!important)?$/.test(val);
  assert.ok(ok, `box-shadow 必须引用统一 token 或 none/inherit：${val}`);
}
assert.ok(!/border-radius\s*:[^;{}]*\d+(?:\.\d+)?px/.test(outsideToken),
  'border-radius 数字 px 必须改用 var(--radius-*) token（百分比/0/inherit 除外）');

/* 5d) 颜色也必须来自 token：裸 hex/rgb/rgba 一律禁止（调色板定义块和动态 rgb(var(--badge-rgb)) 除外） */
const lightPalette = (styles.match(/:root \{[\s\S]*?\n  \}/) || [''])[0];
const darkPalette = (styles.match(/html\[data-mode="dark"\] \{[\s\S]*?\n  \}/) || [''])[0];
let outsideColor = outsideToken.replace(lightPalette, '').replace(darkPalette, '');
outsideColor = outsideColor.replace(/\/\*[\s\S]*?\*\//g, '');
outsideColor = outsideColor.replace(/rgb\(\s*var\(--[a-z0-9_-]+(?:\s*,[^)]*)?\)\s*\)/g, '');
assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(outsideColor), '唯一真源区块外仍有裸 hex 颜色');
assert.ok(!/rgba?\(/.test(outsideColor), '唯一真源区块外仍有裸 rgb/rgba 颜色');

/* 5e) 核心界面实际挂上 g-* 工具类（不再只是“定义未使用”的模板） */
const body = html.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '');
const gUsage = (body.match(/\bg-(?:glass|panel|surface|bar|round|card)\b/g) || []).length;
assert.ok(gUsage >= 10, '核心界面元素应实际使用 g-* 工具类（当前仅 ' + gUsage + ' 处）');
for (const cls of ['g-glass', 'g-surface', 'g-panel']) {
  assert.ok(new RegExp('class=[\\"\'][^\\"\']*\\b' + cls + '\\b').test(body) ||
    new RegExp('className = \\"[^\\"]*\\b' + cls + '\\b').test(body),
    `界面元素没有实际挂上工具类：${cls}`);
}

/* 外部引用的玻璃/模糊/阴影/圆角/颜色 token 必须在唯一真源区块里有定义 */
const definedGlassTokens = new Set([...tokenMatch[0].matchAll(/(--(?:g|glass|shadow|radius|c)-[a-z0-9_-]+)\s*:/g)].map((x) => x[1]));
const usedGlassTokens = new Set([...outsideToken.matchAll(/var\((--(?:g|glass|shadow|radius|c)-[a-z0-9_-]+)/g)].map((x) => x[1]));
for (const name of usedGlassTokens) {
  assert.ok(definedGlassTokens.has(name), `引用了未定义的玻璃/阴影/圆角/颜色 token：${name}`);
}

/* 6) 代表性组件必须用统一 token，不允许再写裸渐变 */
function ruleOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = styles.match(new RegExp('(?:^|\\n)\\s*' + esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : '';
}
const MUST_USE_TOKEN = [
  '#tabbar', '#tabPill', '#strategyRow .chip', '.ride-menu', '.elder-detail-alert',
  'html[data-mode="dark"] #tabbar', 'html[data-mode="dark"] body #tabPill',
  'html[data-mode="dark"] #strategyRow .chip',
];
for (const sel of MUST_USE_TOKEN) {
  const body = ruleOf(sel);
  assert.ok(body, `找不到玻璃组件规则：${sel}`);
  assert.ok(/var\(--glass-/.test(body), `${sel} 没有引用统一玻璃 token`);
  assert.ok(!/linear-gradient\(/.test(body), `${sel} 仍在写裸 linear-gradient`);
}

/* 7) 详情页按钮的 --liquid-btn-* 只能是统一真源的别名，不能有第二套定义 */
const aliasBlock = styles.match(/--liquid-btn-bg:\s*var\(--glass-btn-bg\)/);
assert.ok(aliasBlock, '--liquid-btn-bg 必须别名为 --glass-btn-bg');
assert.ok(!/--liquid-btn-bg:\s*\n?\s*radial-gradient/.test(styles), '--liquid-btn-bg 不允许重新定义渐变');
assert.ok(/--liquid-btn-border:\s*var\(--glass-btn-border\)/.test(styles), '--liquid-btn-border 必须别名');
assert.ok(/--liquid-btn-shadow:\s*var\(--glass-btn-shadow\)/.test(styles), '--liquid-btn-shadow 必须别名');

/* 8) 运行时不能再往气泡里注入 literal 渐变（必须交给 CSS token） */
const syncFn = (html.match(/function syncPillTheme\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(syncFn, '缺少 syncPillTheme 函数');
assert.ok(!/linear-gradient\(/.test(syncFn), 'syncPillTheme 不得再注入 literal gradient');
assert.ok(!/setProperty\("background"/.test(syncFn), 'syncPillTheme 不得再写内联 background');

/* 9) 站点收藏入口已取消，不允许重新带回导航行 */
assert.ok(!/function makeStationFavBtn\(/.test(html), '站点收藏入口已取消，不应重新出现');
assert.ok(!/makeNavBtn\("fav"\s*,\s*isFav\([^)]*\)\s*\?\s*"已收藏"\s*:\s*"站点收藏"/.test(html),
  '导航行不应恢复站点收藏按钮');

/* 10) 运行时探针：玻璃工具类在浅/深色下必须解析出不同材质（防止 token 被写死或断裂） */
let JSDOM, VirtualConsole;
try {
  ({ JSDOM, VirtualConsole } = await import('jsdom'));
} catch (e) {
  JSDOM = null;
}
if (JSDOM) {
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://local/',
    virtualConsole: new VirtualConsole(),
  });
  await new Promise((r) => setTimeout(r, 500));
  const doc = dom.window.document;
  const probe = doc.createElement('div');
  probe.className = 'g-glass g-panel';
  doc.body.appendChild(probe);
  const light = dom.window.getComputedStyle(probe);
  const lightBg = light.background || light.backgroundColor;
  const lightShadow = light.boxShadow;
  doc.documentElement.setAttribute('data-mode', 'dark');
  const dark = dom.window.getComputedStyle(probe);
  const darkBg = dark.background || dark.backgroundColor;
  const darkShadow = dark.boxShadow;
  assert.ok(lightBg && lightBg !== 'none', '玻璃工具类浅色背景未生效');
  assert.ok(lightShadow && lightShadow !== 'none', '玻璃工具类浅色阴影未生效');
  assert.ok(darkBg !== lightBg, '深色模式未切换玻璃背景');
  assert.ok(darkShadow !== lightShadow, '深色模式未切换玻璃阴影');
  dom.window.close();
  console.log('PASS 液态玻璃运行时探针：.g-glass.g-panel 浅/深色计算样式随主题切换');
}

console.log('PASS 液态玻璃架构：唯一真源 token、工具类实际挂载、深色覆盖、CSS 配平、颜色/渐变/阴影/圆角全 token 化与站点收藏护栏');
