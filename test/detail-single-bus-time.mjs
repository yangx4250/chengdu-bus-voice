import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
assert.ok(!/chipWhenMore|chipWhenParts|__cdBusChipWhenMoreRows/.test(html),
  '已取消站名条后续车辆时间，不应保留 chipWhenMore 相关逻辑');
assert.ok(!/\.cmore\b|\.cmrow\b/.test(html), '也不应保留 .cmore/.cmrow 样式或代码');
assert.ok(html.includes('if (stForChip) fillWhenNode(whenNode, chipWhenText(stForChip));'),
  '增量刷新应只填当前站主到站时间');
assert.ok(html.includes('fillWhenNode(whenEl, chipWhenText(station));'),
  '新建站名芯片应只填当前站主到站时间');
assert.ok(/var selected = view\.selectedBusId \|\| view\.pickedBusId/.test(html),
  '站名条时间应优先跟随自动/手动选中的车辆');
console.log('PASS 站名条只显示每站最近一辆车的到站时间，不再显示后续车辆小字');
