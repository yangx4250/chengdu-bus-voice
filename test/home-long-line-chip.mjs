import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const m = /\.gname\.schip \{([\s\S]*?)\}/.exec(html);
assert.ok(m, '缺少首页线路号角标 .gname.schip 样式');
const css = m[1];
assert.ok(/white-space:\s*normal/.test(css), '长线路号要允许换行');
assert.ok(/max-width:\s*58%/.test(css), '线路号要限制最大宽度，避免把方向挤出');
assert.ok(/text-align:\s*center/.test(css) && /justify-content:\s*center/.test(css),
  '线路号换行后要居中显示');
assert.ok(/overflow-wrap:\s*anywhere/.test(css) && /word-break:\s*break-word/.test(css),
  '长线路号要能在任意位置断行');
console.log('PASS 首页长线路号自动换行并居中显示');
