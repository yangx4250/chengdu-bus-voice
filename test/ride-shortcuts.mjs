import fs from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('..', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

/* 桌面长按应用图标 → 静态快捷方式「支付宝乘车码 / 天府通乘车码」 */
const manifest = read('app/AndroidManifest.xml');
const shortcuts = read('app/res/xml/shortcuts.xml');
const strings = read('app/res/values/strings.xml');
const main = read('app/src/com/chengdu/bus/MainActivity.java');
const html = read('app/assets/index.html');

assert.ok(/android:name="android\.app\.shortcuts"/.test(manifest), 'Manifest 没挂 android.app.shortcuts meta-data');
assert.ok(/android:resource="@xml\/shortcuts"/.test(manifest), 'meta-data 没指向 @xml/shortcuts');
assert.ok(/android:launchMode="singleTop"/.test(manifest), 'MainActivity 要 singleTop（已在运行时点快捷方式走 onNewIntent）');

assert.ok(/<shortcut[\s\S]*android:shortcutId="ride_alipay"/.test(shortcuts), '缺少支付宝乘车码快捷方式');
assert.ok(/<shortcut[\s\S]*android:shortcutId="ride_tft"/.test(shortcuts), '缺少天府通乘车码快捷方式');
assert.ok(/android:action="com\.chengdu\.bus\.action\.RIDE_ALIPAY"/.test(shortcuts), '支付宝快捷方式 action 不对');
assert.ok(/android:action="com\.chengdu\.bus\.action\.RIDE_TFT"/.test(shortcuts), '天府通快捷方式 action 不对');
assert.ok(/android:targetClass="com\.chengdu\.bus\.MainActivity"/.test(shortcuts), '快捷方式没指向 MainActivity');
assert.ok(/shortcutShortLabel="@string\/shortcut_alipay_short"/.test(shortcuts), '支付宝快捷方式没配短标签');
assert.ok(/shortcutShortLabel="@string\/shortcut_tft_short"/.test(shortcuts), '天府通快捷方式没配短标签');
assert.ok(/shortcut_alipay_short">支付宝乘车码</.test(strings), '支付宝快捷方式文案不对');
assert.ok(/shortcut_tft_short">天府通乘车码</.test(strings), '天府通快捷方式文案不对');
assert.ok(/android:shortcutId="ride_cst"/.test(shortcuts), '缺少城市通乘车码快捷方式');
assert.ok(/android:action="com\.chengdu\.bus\.action\.RIDE_CITYTONG"/.test(shortcuts), '城市通快捷方式 action 不对');
assert.ok(/shortcut_cst_short">城市通乘车码</.test(strings), '城市通快捷方式文案不对');

/* 图标资源：两个快捷方式各有自己的圆形图标（各密度） */
for (const name of ['ic_shortcut_alipay', 'ic_shortcut_tft', 'ic_shortcut_cst']) {
  for (const d of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    const p = `app/res/drawable-${d}/${name}.png`;
    assert.ok(fs.existsSync(new URL(p, root)), `缺少 ${p}`);
  }
}

/* MainActivity：onCreate 读 intent，onNewIntent 也处理，页面就绪后调 JS */
assert.ok(/rideShortcutOf\(Intent intent\)/.test(main), '没有解析快捷方式 action');
assert.ok(/RIDE_ALIPAY/.test(main) && /RIDE_TFT/.test(main) && /RIDE_CITYTONG/.test(main),
  'MainActivity 没识别三个快捷方式 action');
assert.ok(/pendingRideShortcut = rideShortcutOf\(getIntent\(\)\)/.test(main), 'onCreate 没读快捷方式 intent');
assert.ok(/protected void onNewIntent\(Intent intent\)/.test(main), '缺少 onNewIntent（App 已在运行时点快捷方式）');
assert.ok(/window\.cdBusOpenRideShortcut && window\.cdBusOpenRideShortcut\('" \+ which \+ "'\)/.test(main), '没调用页面乘车码入口');

/* 页面：直接打开指定乘车码，不走「每次询问」 */
assert.ok(/window\.cdBusOpenRideShortcut = function \(id\)/.test(html), '页面缺少 cdBusOpenRideShortcut');
const fn = (html.match(/window\.cdBusOpenRideShortcut = function \(id\) \{[\s\S]*?\n  \};/) || [''])[0];
assert.ok(/RIDE_OPTS/.test(fn) && /openRideProvider\(hit\)/.test(fn), '快捷方式应直接 openRideProvider 指定乘车码');
assert.ok(!/rideDefault\(\)/.test(fn), '快捷方式不该受「默认乘车码」设置影响');

console.log('PASS 桌面快捷方式：支付宝 / 天府通 / 城市通乘车码（静态 shortcuts + singleTop + 页面直开）');
