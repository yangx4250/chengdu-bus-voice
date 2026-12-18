import fs from 'node:fs';
import assert from 'node:assert/strict';

const mf = fs.readFileSync(new URL('../app/AndroidManifest.xml', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const styles = fs.readFileSync(new URL('../app/res/values/styles.xml', import.meta.url), 'utf8');
const bg = fs.readFileSync(new URL('../app/res/drawable/splash_bg.xml', import.meta.url), 'utf8');
const v31 = fs.readFileSync(new URL('../app/res/values-v31/styles.xml', import.meta.url), 'utf8');
const animPath = new URL('../app/res/drawable-nodpi/splash_anim.webp', import.meta.url);
const anim = fs.readFileSync(animPath);

/* 系统启动层只铺同色底，logo/动画只在 App 原生覆盖层里 */
assert.ok(/android:theme="@style\/SplashTheme"/.test(mf), 'MainActivity 要用 SplashTheme 启动');
assert.ok(/name="SplashTheme"/.test(styles), '缺少 SplashTheme 定义');
assert.ok(/windowBackground">@drawable\/splash_bg/.test(styles), 'SplashTheme 要用启动背景');
assert.ok(bg.includes('@color/splash_bg_color') && !bg.includes('splash_seamless'), '启动窗口背景只要纯色，不画 logo');
assert.ok(/windowSplashScreenAnimatedIcon">@drawable\/splash_transparent/.test(v31), '系统启动层只铺同色底，不画图标');

/* 启动动画资源：480×480 透明圆角动画 WebP，非静态图 */
assert.ok(anim.length > 100000, '启动动画 WebP 资源太小或缺失');
assert.equal(anim.subarray(0, 4).toString(), 'RIFF', 'WebP 必须是 RIFF 容器');
assert.equal(anim.subarray(8, 12).toString(), 'WEBP', 'WebP 文件头不正确');
{
  const chunks = {};
  let i = 12;
  while (i + 8 <= anim.length) {
    const tag = anim.subarray(i, i + 4).toString();
    const size = anim.readUInt32LE(i + 4);
    chunks[tag] = anim.subarray(i + 8, i + 8 + size);
    if (tag === 'VP8X') {
      const flags = anim[i + 8];
      assert.ok(flags & 0x02, 'WebP 必须带 ANIMATION 标志');
      assert.ok(flags & 0x10, 'WebP 必须带 ALPHA 透明通道（圆角外透明）');
      const w = anim[i + 12] | (anim[i + 13] << 8) | (anim[i + 14] << 16);
      const h = anim[i + 15] | (anim[i + 16] << 8) | (anim[i + 17] << 16);
      assert.equal(w + 1, 480, 'WebP 画布宽应为 480');
      assert.equal(h + 1, 480, 'WebP 画布高应为 480');
    }
    i += 8 + size + (size & 1);
  }
  assert.ok(chunks.ANIM, '缺少 ANIM 动画块');
  assert.ok(chunks.ANMF, '缺少 ANMF 帧块（不是动画 WebP）');
}

/* 原生覆盖层：FrameLayout 叠 WebView + splash，动画 WebP 在 Android 9+ 播放 */
assert.ok(/FrameLayout root = new FrameLayout\(this\)/.test(java), '要用 FrameLayout 叠加 WebView 与覆盖层');
assert.ok(/getIdentifier\("splash_anim", "drawable"/.test(java), '覆盖层应动态查找 splash_anim（不依赖 R.java）');
assert.ok(/getIdentifier\("splash_sys_icon", "drawable"/.test(java), '旧系统要回退静态图标 splash_sys_icon');
assert.ok(/ImageDecoder\.decodeDrawable/.test(java), 'API 28+ 要用 ImageDecoder 播放动画 WebP');
assert.ok(/AnimatedImageDrawable/.test(java) && /setRepeatCount\(0\)/.test(java), '动画只播一次，不循环跳帧');
assert.ok(/180 \* getResources\(\)\.getDisplayMetrics\(\)\.density/.test(java), '覆盖层 180dp 居中');
assert.ok(/android\.graphics\.drawable\.Animatable/.test(java) && /\.start\(\)/.test(java), '要启动动画');
assert.ok(/\.stop\(\)/.test(java), '淡出时要停止动画');
assert.ok(/Build\.VERSION\.SDK_INT >= 28/.test(java), '动画 API 28+ 才启用，旧系统回退静态图');

/* 页面就绪 + 动画播完才淡出；另有 3 秒兜底 */
assert.ok(/splashPageReady = true/.test(java), 'onPageFinished 要标记页面就绪');
assert.ok(/maybeHideSplash\(\)/.test(java) && /splashPageReady && splashAnimDone/.test(java), '页面就绪且动画播完后再隐藏覆盖层');
assert.ok(/2300/.test(java), '动画播完计时（约 2.3 秒）');
assert.ok(/postDelayed\([\s\S]{0,120}3000/.test(java), '要有 3 秒兜底移除覆盖层');
assert.ok(/AlphaAnimation\(1f, 0f\)/.test(java), '覆盖层淡出动画');
assert.ok(/setBackgroundDrawable\(new android\.graphics\.drawable\.ColorDrawable/.test(java), '首帧显式把窗口背景设为纯色，清掉 SplashTheme 残留');

/* Android 12+ 退出回调：系统层只有同色底，直接移除 */
assert.ok(/getSplashScreen\(\)/.test(java), '要接管系统启动画面退出');
assert.ok(/OnExitAnimationListener/.test(java) && /onSplashScreenExit/.test(java), '缺少启动画面退出回调');
assert.ok(/view\.remove\(\)/.test(java), '系统启动画面退出后立即移除，避免重影');

/* HTML 遮罩必须已移除：只保留原生一层 */
assert.ok(!html.includes('id="splash"'), 'HTML 遮罩应移除，只保留原生覆盖层');
assert.ok(!html.includes('__cdBusHideSplash'), 'HTML 遮罩脚本应移除');
console.log('PASS 启动动画：用户视频导出透明圆角 WebP，原生播放一次，页面就绪+播完淡出');
