import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 收起时最多显示 4 个线路号；超过 4 条时在末尾补省略号 */
assert.ok(/\.bus\.collapsed \.gcell:nth-child\(n\+5\) \{ display: none; \}/.test(html),
  '收起态应只保留前 4 个线路号');
assert.ok(/\.bus\.collapsed \.gridlines\.has-more::after \{[^}]*content: "…"/.test(html),
  '收起态超过 4 条线路时末尾应显示省略号');
assert.ok(/rowsBox\.classList\.toggle\("has-more", cnt > 4\)/.test(html),
  '站点卡应根据实际线路数量给 .gridlines 加 has-more');

console.log('PASS 站点卡收起线路超过 4 条显示省略号');
