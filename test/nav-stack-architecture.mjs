import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');

/* 统一导航返回架构：子页/弹层打开时登记 AppNav，返回键优先按栈后进先出，
   跳转不销毁上一页 DOM/状态；根视图仍由 viewStack 处理。 */
assert.ok(/var AppNav = \(function \(\) \{[\s\S]{0,1600}function register\(id, onBack\)/.test(html) &&
  /window\.cdBusAppNav = AppNav;/.test(html), '缺少统一 AppNav 返回栈');
assert.ok(/function backHandler\(\) \{[\s\S]{0,1800}AppNav\.back\(\)\) return true;/.test(html),
  '返回键必须优先走 AppNav 栈');
for (const id of ['routePicker', 'routeSearchPick', 'routeMapPick', 'routePlaces',
  'routePlanDetail', 'routeRideChoice', 'routeTime', 'navPage', 'dmapVehicles', 'detailMapBig', 'routePickerAdd']) {
  assert.ok(new RegExp('(?:AppNav\\.register|ModalManager\\.show)\\("' + id + '"').test(html), '页面未登记 AppNav：' + id);
}
assert.ok(/body\.route-under-detail #routePlanDetailPage/.test(html) &&
  /function routeOpenLineDetail\(/.test(html) && /function routeRestoreAfterLineDetail\(/.test(html) &&
  /routeRestoreAfterLineDetail\(\);/.test(html), '线路详情跳转必须保留并恢复方案详情页');
const backFn = (html.match(/function backHandler\(\) \{[\s\S]*?\n  \}/) || [''])[0];
assert.ok(backFn.indexOf('AppNav.back()') < backFn.indexOf('routePlacesState.detailOpen'),
  'AppNav.back 必须在旧分支前执行');
console.log('PASS 统一导航返回栈：子页登记/返回按键 LIFO/线路详情保留恢复/根视图栈');
