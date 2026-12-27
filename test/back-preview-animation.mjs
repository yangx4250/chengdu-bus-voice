import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 全返回场景的预测性滑动预览动画：
   系统返回键（OnBackInvokedCallback）→ cdBusBackView → backHandler：
   覆盖层往下滑出淡出、页面往右滑出 + 下一页从左侧跟进。 */

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

assert.ok(/@keyframes backOutRight/.test(html), '缺 backOutRight 关键帧');
assert.ok(/@keyframes backInLeft/.test(html), '缺 backInLeft 关键帧');
assert.ok(/@keyframes sheetOutDown/.test(html), '缺 sheetOutDown 关键帧');
assert.ok(/\.back-out-right\s*\{[^}]*animation:\s*backOutRight/.test(html), 'back-out-right 类未绑定动画');
assert.ok(/\.back-in-left\s*\{[^}]*animation:\s*backInLeft/.test(html), 'back-in-left 类未绑定动画');
assert.ok(/\.back-sheet-out\s*\{[^}]*animation:\s*sheetOutDown/.test(html), 'back-sheet-out 类未绑定动画');

assert.ok(/function playBackPreview\(fromEl, toEl, sheet\)/.test(html), '缺 playBackPreview()');
const fn = (html.match(/function playBackPreview\(fromEl, toEl, sheet\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(/cloneNode\(true\)/.test(fn), '滑出层没有 clone 当前页');
assert.ok(/back-sheet-out/.test(fn) && /back-out-right/.test(fn) && /back-in-left/.test(fn), '滑出/滑入类没用上');
assert.ok(/removeChild\(ghost\)/.test(fn), '动画结束没有清理 ghost');

/* goBack 所有返回路径：栈回来源 + 栈底兜底回首页，两条都要播动画 */
const goBack = (html.match(/function goBack\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.equal((goBack.match(/playBackPreview\(/g) || []).length, 2, 'goBack 两条返回路径都要播动画');

/* backHandler 所有关闭分支 */
const bh = (html.match(/function backHandler\(\) \{[\s\S]*?\n  \}/) || [''])[0];
for (const token of ['optSheet', 'rideSheet', 'msheet', 'mpCityMenu', 'ttModal',
                     'detailHistory', 'dnavpick', 'cityPicker', 'backFromDiag']) {
  assert.ok(bh.includes(token), 'backHandler 分支缺失 ' + token);
}
assert.ok((bh.match(/playBackPreview\(/g) || []).length >= 9, 'backHandler 返回分支动画覆盖不全');

console.log('PASS 全返回场景预测性滑动预览：页面右滑出 + 下一页左跟进 + 覆盖层下滑收起');
