import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

const dir = new URL('../ios/ChengduBus/ChengduBus/Assets.xcassets/AppIcon.appiconset/', import.meta.url);
const json = JSON.parse(fs.readFileSync(new URL('Contents.json', dir), 'utf8'));

/* 每一项都要有真实文件、尺寸匹配，并且是不带 alpha 通道的 PNG（iOS 图标硬性要求） */
const seen = new Set();
for (const item of json.images) {
  assert.ok(item.filename, 'Contents.json 里有条目没写 filename');
  assert.ok(!seen.has(item.filename), '图标文件重复引用：' + item.filename);
  seen.add(item.filename);
  const raw = fs.readFileSync(new URL(item.filename, dir));
  assert.equal(raw[25], 2, item.filename + ' 必须是 RGB 无 alpha 通道的 PNG（当前 colorType=' + raw[25] + '）');
  const png = PNG.sync.read(raw);
  const [w, h] = item.size.split('x').map(Number);
  const scale = Number(String(item.scale || '1x').replace('x', ''));
  assert.equal(png.width, Math.round(w * scale), item.filename + ' 宽度不符');
  assert.equal(png.height, Math.round(h * scale), item.filename + ' 高度不符');
  for (let i = 3; i < png.data.length; i += 4) {
    assert.equal(png.data[i], 255, item.filename + ' 存在透明像素');
  }
}

/* 必须覆盖 app 图标、Spotlight/设置/通知、iPad 和 App Store 1024 */
for (const want of [
  ['iphone', '60x60', '2x'], ['iphone', '60x60', '3x'],
  ['iphone', '40x40', '2x'], ['iphone', '29x29', '2x'],
  ['ipad', '76x76', '2x'], ['ipad', '83.5x83.5', '2x'],
  ['ios-marketing', '1024x1024', '1x'],
]) {
  assert.ok(json.images.some(i => i.idiom === want[0] && i.size === want[1] && i.scale === want[2]),
    'AppIcon 缺少 ' + want.join(' '));
}

const png = PNG.sync.read(fs.readFileSync(new URL('icon-1024.png', dir)));
assert.equal(png.width, 1024, 'App Store 图标必须是 1024×1024');
assert.equal(png.height, 1024);

/* 必须不是旧的占位蓝圈：中央应能看到深蓝熊猫耳与浅绿车身这类彩色像素 */
let colorful = 0;
for (let i = 0; i < png.data.length; i += 4) {
  const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
  if (Math.max(r, g, b) - Math.min(r, g, b) > 40) colorful++;
}
assert.ok(colorful > png.width * png.height * 0.05,
  `图标应有明显彩色内容（实际 ${colorful} 个彩色像素），不能是纯蓝占位图`);

/* 与安卓/下载页同款：底部应有「公交来了」深蓝标题 */
const at = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
const [r, g, b] = at(512, 900);
assert.ok(b > r && b > g, '底部标题区应是深蓝色文字（公交来了）');

console.log('PASS iOS App 图标：全套 ' + json.images.length + ' 个尺寸、RGB 无 alpha、与安卓同款熊猫公交');
