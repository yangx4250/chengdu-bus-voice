import fs from 'node:fs';
import assert from 'node:assert/strict';

const mf = fs.readFileSync(new URL('../app/AndroidManifest.xml', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const styles = fs.readFileSync(new URL('../app/res/values/styles.xml', import.meta.url), 'utf8');
const bg = fs.readFileSync(new URL('../app/res/drawable/splash_bg.xml', import.meta.url), 'utf8');
const v31 = fs.readFileSync(new URL('../app/res/values-v31/styles.xml', import.meta.url), 'utf8');

assert.ok(/android:theme="@style\/SplashTheme"/.test(mf), 'MainActivity 要用 SplashTheme 启动');
assert.ok(/name="SplashTheme"/.test(styles), '缺少 SplashTheme 定义');
assert.ok(/windowBackground">@drawable\/splash_bg/.test(styles), 'SplashTheme 要用启动背景');
assert.ok(bg.includes('@color/splash_bg_color') && !bg.includes('splash_seamless'), '启动窗口背景只要纯色，不画 logo（避免淡出后露出小遮罩）');
assert.ok(/windowSplashScreenAnimatedIcon">@drawable\/splash_sys_icon/.test(v31), '系统启动图标显示同款 logo 避免先空白');
/* 原生覆盖层：FrameLayout 叠 WebView + splash，页面完成/超时后淡出 */
assert.ok(/FrameLayout root = new FrameLayout\(this\)/.test(java), '要用 FrameLayout 叠加 WebView 与覆盖层');
assert.ok(/setImageResource\(splashRes\)/.test(java) && /288 \* getResources\(\).getDisplayMetrics\(\).density/.test(java) && /splash_sys_icon/.test(java), '覆盖层用系统图标同款 drawable 且同为 288dp 画布，避免两个大小不同的图标');
assert.ok(/getIdentifier\("splash_seamless"/.test(java), '动态查找 drawable（不依赖 R.java）');
assert.ok(/hideSplash\(\);/.test(java) && /onPageFinished/.test(java), '页面加载完成后移除覆盖层');
assert.ok(/postDelayed\([\s\S]{0,120}3000/.test(java), '要有 3 秒兜底移除覆盖层');
assert.ok(/AlphaAnimation\(1f, 0f\)/.test(java), '覆盖层淡出动画');
assert.ok(/setBackgroundDrawable\(new android\.graphics\.drawable\.ColorDrawable/.test(java), '首帧显式把窗口背景设为纯色，清掉 SplashTheme 残留');
/* Android 12+ 退出接管：按系统图标真实位置/尺寸对齐覆盖层 logo，避免交接帧位移 */
assert.ok(/getSplashScreen\(\)/.test(java), '要接管系统启动画面退出动画');
assert.ok(/OnExitAnimationListener/.test(java) && /onSplashScreenExit/.test(java), '缺少启动画面退出回调');
assert.ok(/getLocationOnScreen\(iconLoc\)/.test(java) && /lp\.width = icon\.getWidth\(\)/.test(java), '退出时要按系统图标实际位置/尺寸对齐覆盖层 logo');
assert.ok(/view\.remove\(\)/.test(java), '对齐后立即移除系统启动画面，避免重影');
/* HTML 遮罩必须已移除：只保留原生一层 */
assert.ok(!html.includes('id="splash"'), 'HTML 遮罩应移除，只保留原生覆盖层');
assert.ok(!html.includes('__cdBusHideSplash'), 'HTML 遮罩脚本应移除');
console.log('PASS 原生启动覆盖层：系统图标+窗口背景+原生 View 三层同款 logo，页面就绪淡出，无 HTML 遮罩');
