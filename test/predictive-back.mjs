import fs from 'node:fs';
import assert from 'node:assert/strict';

/* Android 13+ 预测性返回动画（Predictive Back）：
   Manifest 的 <application android:enableOnBackInvokedCallback="true"> 打开系统手势预览，
   MainActivity 注册 OnBackInvokedCallback 接管返回（启用后 onBackPressed 不再被调用）。 */

const manifest = fs.readFileSync(new URL('../app/AndroidManifest.xml', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');

assert.ok(/<application[\s\S]*?android:enableOnBackInvokedCallback="true"/.test(manifest),
  'Manifest <application> 没开 enableOnBackInvokedCallback');
assert.equal((manifest.match(/<application\b/g) || []).length, 1, 'Manifest 只能有一个 <application> 标签');
assert.ok(/import android\.window\.OnBackInvokedCallback;/.test(main), '缺少 OnBackInvokedCallback import');
assert.ok(/import android\.window\.OnBackInvokedDispatcher;/.test(main), '缺少 OnBackInvokedDispatcher import');
assert.ok(/registerOnBackInvokedCallback\(/.test(main) && /OnBackInvokedDispatcher\.PRIORITY_DEFAULT/.test(main),
  '没有注册预测性返回回调');
assert.ok(/getOnBackInvokedDispatcher\(\)/.test(main), '没有拿 OnBackInvokedDispatcher');
assert.ok(/registerBackCallback\(\);/.test(main), 'onCreate 没调 registerBackCallback');
assert.ok(/public void onBackInvoked\(\)/.test(main), '缺少 onBackInvoked 实现');
assert.ok(/runBackAction\(\)/.test(main), 'onBackInvoked 没走统一返回入口');
assert.ok(/Build\.VERSION\.SDK_INT < 33/.test(main), '没做 API 33 版本守卫');

console.log('PASS 预测性返回：enableOnBackInvokedCallback + OnBackInvokedCallback + runBackAction');
