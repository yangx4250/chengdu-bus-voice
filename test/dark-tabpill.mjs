import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 深色气泡必须是深色玻璃，且优先级能压过旧热更的浅色 !important */
assert.ok(/html\[data-mode="dark"\] body #tabPill \{[^}]*background: var\(--glass-pill-bg\) !important/.test(html),
  '深色气泡应有 body 前缀 + !important 的深色玻璃背景（统一 token --glass-pill-bg）');
assert.ok(/html\[data-mode="dark"\] #tabbar\.pill-dragging #tabPill \{[^}]*background: var\(--glass-dark-head\) !important/.test(html),
  '拖拽态也应显式指定深色背景');
assert.ok(/html\[data-mode="dark"\] #tabbar\.pill-pressed #tabPill/.test(html) &&
  /html\[data-mode="dark"\] #tabbar\.pill-settle #tabPill/.test(html), '按下/吸附态也要覆盖');
assert.ok(/html\[data-mode="dark"\] #tabPill \{ --glass-dark-head: linear-gradient/.test(html), '深色变量应有兜底定义');
assert.ok(/function syncPillTheme\(\)/.test(html), '缺少运行时主题同步兜底');
/* 主题切换交给 CSS token；运行时只清旧内联覆盖，不再注入 literal 渐变 */
assert.ok(!/setProperty\("background",[\s\S]{0,220}"important"\)/.test(html), 'syncPillTheme 不应再写内联深色渐变');
assert.ok(!/linear-gradient\(/.test((html.match(/function syncPillTheme\(\) \{[\s\S]*?\n  \}/) || [''])[0]),
  'syncPillTheme 不应包含 literal linear-gradient');
assert.ok(/pill\.style\.removeProperty\("background"\)/.test(html), '浅色时应清掉内联覆盖');
assert.ok(/window\.cdBusSyncTabPillTheme = syncPillTheme/.test(html), '应暴露同步函数');
assert.ok(/if \(window\.cdBusSyncTabPillTheme\) window\.cdBusSyncTabPillTheme\(\)/.test(html), '切换主题时应调用同步');
assert.ok(/syncPillTheme\(\);/.test(html), '摆位气泡时应同步主题');

/* 浅色规则仍必须限定 :not([data-mode="dark"])，不能污染深色 */
const lightRule = html.match(/html:not\(\[data-mode="dark"\]\) #tabPill \{[^}]*\}/);
if (lightRule) assert.ok(/255,255,255/.test(lightRule[0]), '浅色气泡规则应只在浅色下生效');
console.log('PASS 深色底栏气泡：深色玻璃 + 拖拽/按下/吸附全覆盖 + 运行时同步兜底');
