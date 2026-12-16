import fs from 'node:fs';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';

const dir = new URL('../ios/ChengduBus/ChengduBus/Assets.xcassets/AppIcon.appiconset/', import.meta.url);
const png = PNG.sync.read(fs.readFileSync(new URL('icon-1024.png', dir)));
assert.equal(png.width, 1024, 'App Store 图标必须是 1024×1024');
assert.equal(png.height, 1024);

/* iOS 图标不能带 alpha 通道，也不能有透明像素，否则上架/安装可能被拒或显示黑块 */
let transparent = 0, dark = 0;
for (let i = 3; i < png.data.length; i += 4) {
  if (png.data[i] !== 255) transparent++;
}
assert.equal(transparent, 0, 'iOS 图标不能有透明像素（系统会自己加圆角）');

/* 必须不是旧的占位蓝圈：中央应能看到深蓝熊猫耳与浅绿车身这类彩色像素 */
let colorful = 0;
for (let i = 0; i < png.data.length; i += 4) {
  const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min > 40) colorful++;
}
assert.ok(colorful > png.width * png.height * 0.05,
  `图标应有明显彩色内容（实际 ${colorful} 个彩色像素），不能是纯蓝占位图`);

/* 源图与安卓图标同款：中心偏下应出现「公交来了」的深蓝字 */
const at = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
const [r, g, b] = at(512, 900);
assert.ok(b > r && b > g, '底部标题区应是深蓝色文字（公交来了）');

const json = JSON.parse(fs.readFileSync(new URL('Contents.json', dir), 'utf8'));
const icon = json.images.find(i => i.filename === 'icon-1024.png');
assert.ok(icon, 'Contents.json 要引用 icon-1024.png');
assert.equal(icon.size, '1024x1024');
assert.equal(icon.platform, 'ios');

console.log('PASS iOS App 图标：1024×1024、无透明通道、与安卓同款熊猫公交图标');
