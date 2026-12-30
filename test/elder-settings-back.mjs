import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const fn = (html.match(/function setElderMode\(on\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(fn.length > 0, '缺少 setElderMode');
assert.ok(/if \(on && view\.name === "diag"\) \{[\s\S]{0,320}viewStack = \["home", "diag"\];/.test(fn),
  '开启老人模式后从设置返回要回首页');
assert.ok(/viewStack\[0\] !== "home"[\s\S]{0,160}resetRouteState\(\)/.test(fn),
  '从去哪儿进设置再开老人模式要清掉路线状态');
assert.ok(/if \(view\.name === "diag" && backFromDiag\(\)\)/.test(html) && /if \(goBack\(\)\) return true;/.test(html),
  '设置返回仍按内部层级后退，再走 viewStack');
console.log('PASS 开启老人模式后从设置返回回首页');
