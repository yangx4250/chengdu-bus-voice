import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(/id="setDonate"/.test(html) && /请作者喝可乐，让他更有动力维护/.test(html), '设置页缺少赞赏码及说明');
assert.ok(/id="setAfdian"/.test(html) && /爱发电平台为项目发电/.test(html), '设置页缺少爱发电入口');
assert.ok(/https:\/\/afdian\.com\/a\/yangx2580/.test(html), '爱发电跳转地址不正确');
assert.ok(/id="donateModal"/.test(html) && /id="donateQr"[^>]*src="data:image\/webp;base64,[A-Za-z0-9+/=]+"/.test(html),
  '赞赏码弹窗缺少完整图片（不裁切的原始 webp）');
assert.ok(/width: min\(300px, 78vw\); aspect-ratio: 1 \/ 1/.test(html) && /object-fit: contain/.test(html),
  '赞赏码按原图完整比例显示，不裁切');
assert.ok(/if \(donateModalOpen\) \{ closeDonateModal\(\); return true; \}/.test(html),
  '赞赏码弹窗打开时返回键应先关闭弹窗');
console.log('PASS 设置-赞赏：赞赏码原图弹窗 + 爱发电跳转');
