import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
assert.ok(/href="https:\/\/afdian\.com\/a\/yangx2580"/.test(html), '官网缺少爱发电跳转');
assert.ok(/href="https:\/\/github\.com\/yangx4250\/chengdu-bus-voice"/.test(html), '官网缺少 GitHub 仓库跳转');
assert.ok(/为我发电/.test(html) && /GitHub 源码/.test(html), '官网缺少爱发电/GitHub 按钮文案');
assert.ok(/\.cta\.support \{[^}]*#ff7a00/.test(html), '爱发电按钮应为橙色');
assert.ok(/\.cta-row:not\(\.sponsor-row\) \{[^}]*display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/.test(html),
  '下载与 GitHub 应并排两列，不能换行堆叠');
assert.ok(/\.cta-row\.sponsor-row \{[^}]*justify-content: center/.test(html), '爱发电按钮应单独居中一行');
assert.ok(/rel="noopener noreferrer"/.test(html) && /target="_blank"/.test(html), '外部链接要新窗口安全打开');
assert.ok(/sha256-ao5x3XBqwYYuZhGt7ULxejuVk0qsw8A0ANBsO\/wmnuU=/.test(html), 'CSP 脚本哈希不能被意外改动');
console.log('PASS 官网首屏：爱发电与 GitHub 仓库跳转按钮');
