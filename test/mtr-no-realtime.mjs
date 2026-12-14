import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
// 静态断言：判断与样式都在
assert.match(html,/line\.id === "M-TR"/);
assert.match(html,/无实时到站/);
assert.match(html,/\.mpwarn \{/);
assert.match(html,/html\[data-mode="dark"\] \.mpwarn/);
console.log('PASS M-TR 无实时到站判断与明暗样式已就位');
