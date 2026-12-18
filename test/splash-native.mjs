import fs from 'node:fs';
import assert from 'node:assert/strict';

const mf = fs.readFileSync(new URL('../app/AndroidManifest.xml', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');
const styles = fs.readFileSync(new URL('../app/res/values/styles.xml', import.meta.url), 'utf8');
const bg = fs.readFileSync(new URL('../app/res/drawable/splash_bg.xml', import.meta.url), 'utf8');
assert.ok(/android:theme="@style\/SplashTheme"/.test(mf), 'MainActivity 要用 SplashTheme 启动');
assert.ok(/name="SplashTheme"/.test(styles), '缺少 SplashTheme 定义');
assert.ok(/windowBackground">@drawable\/splash_bg/.test(styles), 'SplashTheme 要用启动背景');
assert.ok(/@drawable\/splash_seamless/.test(bg) && /gravity="center"/.test(bg) && /117dp/.test(bg), '启动背景要居中显示同款无缝 logo(117dp，与系统图标对齐)');
assert.ok(/setTheme\(android\.R\.style\.Theme_DeviceDefault_NoActionBar\)/.test(java), '首帧后要切回普通主题');
/* setTheme 必须在 setContentView 之后（否则冲掉启动背景白屏） */
assert.ok(java.indexOf('setContentView(web)') < java.indexOf('setTheme(android.R.style'), 'setTheme 要在 setContentView 之后');
const v31 = fs.readFileSync(new URL('../app/res/values-v31/styles.xml', import.meta.url), 'utf8');
assert.ok(/windowSplashScreenAnimatedIcon">@drawable\/splash_sys_icon/.test(v31), 'Android 12+ 系统启动图标要显示同款 logo，避免先空白');
console.log('PASS 原生启动窗口：系统图标+窗口背景+页面遮罩同款 logo 居中，首帧后切回普通主题');
