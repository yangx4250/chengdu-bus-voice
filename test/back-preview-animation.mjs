import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 返回动画已取消：返回时直接关闭/切页，不再 clone 页面滑出或让下一页滑入。 */
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

assert.ok(!/playBackPreview/.test(html), '返回动画函数/调用应已移除');
assert.ok(!/back-preview|backOutRight|backInLeft|sheetOutDown/.test(html), '返回动画关键帧应已移除');
assert.ok(!/back-out-right|back-in-left|back-sheet-out/.test(html), '返回动画样式类应已移除');

const goBack = (html.match(/function goBack\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(goBack.includes('viewStack.pop()') && goBack.includes('showView(next'), 'goBack 仍应按栈返回');
const bh = (html.match(/function backHandler\(\) \{[\s\S]*?\n  \}/) || [''])[0];
for (const token of ['optSheetOpen', 'rideSheetOpen', 'metroSheetOpen', 'metroCityMenuOpen',
                     'timetableModalOpen', 'detailHistory', 'navPickOpen', 'cityPickerOpen',
                     'backFromDiag']) {
  assert.ok(bh.includes(token), 'backHandler 分支缺失 ' + token);
}
console.log('PASS 返回动画已取消：返回直接切页/关闭，无滑出滑入预览');
