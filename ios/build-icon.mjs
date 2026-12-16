/* 从 icon-1024.png（与安卓同款的熊猫公交图标）生成 iOS 所需的全套尺寸。
 * 运行：node ios/build-icon.mjs
 * 注意：不要再用代码画占位图标；1024 源图来自设计稿，脚本只做缩放。 */
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)),
  'ChengduBus/ChengduBus/Assets.xcassets/AppIcon.appiconset');
const src = PNG.sync.read(fs.readFileSync(path.join(dir, 'icon-1024.png')));
if (src.width !== 1024 || src.height !== 1024) throw new Error('icon-1024.png 必须是 1024×1024');

function resize(dw, dh) {
  const out = new PNG({ width: dw, height: dh });
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      const fx = (x + 0.5) * src.width / dw - 0.5;
      const fy = (y + 0.5) * src.height / dh - 0.5;
      const x0 = Math.max(0, Math.min(src.width - 1, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(src.height - 1, Math.floor(fy)));
      const x1 = Math.min(src.width - 1, x0 + 1), y1 = Math.min(src.height - 1, y0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
      const o = (y * dw + x) * 4;
      for (let c = 0; c < 3; c++) {
        const p00 = src.data[(y0 * src.width + x0) * 4 + c];
        const p10 = src.data[(y0 * src.width + x1) * 4 + c];
        const p01 = src.data[(y1 * src.width + x0) * 4 + c];
        const p11 = src.data[(y1 * src.width + x1) * 4 + c];
        const top = p00 + (p10 - p00) * tx;
        const bot = p01 + (p11 - p01) * tx;
        out.data[o + c] = Math.round(top + (bot - top) * ty);
      }
      out.data[o + 3] = 255;       /* iOS 图标不透明 */
    }
  }
  return out;
}

const variants = [
  ['20x20', 'iphone', 'icon-iphone-20@2x.png', '2x', 40],
  ['20x20', 'iphone', 'icon-iphone-20@3x.png', '3x', 60],
  ['29x29', 'iphone', 'icon-iphone-29@2x.png', '2x', 58],
  ['29x29', 'iphone', 'icon-iphone-29@3x.png', '3x', 87],
  ['40x40', 'iphone', 'icon-iphone-40@2x.png', '2x', 80],
  ['40x40', 'iphone', 'icon-iphone-40@3x.png', '3x', 120],
  ['60x60', 'iphone', 'icon-iphone-60@2x.png', '2x', 120],
  ['60x60', 'iphone', 'icon-iphone-60@3x.png', '3x', 180],
  ['20x20', 'ipad', 'icon-ipad-20.png', '1x', 20],
  ['20x20', 'ipad', 'icon-ipad-20@2x.png', '2x', 40],
  ['29x29', 'ipad', 'icon-ipad-29.png', '1x', 29],
  ['29x29', 'ipad', 'icon-ipad-29@2x.png', '2x', 58],
  ['40x40', 'ipad', 'icon-ipad-40.png', '1x', 40],
  ['40x40', 'ipad', 'icon-ipad-40@2x.png', '2x', 80],
  ['76x76', 'ipad', 'icon-ipad-76.png', '1x', 76],
  ['76x76', 'ipad', 'icon-ipad-76@2x.png', '2x', 152],
  ['83.5x83.5', 'ipad', 'icon-ipad-83.5@2x.png', '2x', 167],
  ['1024x1024', 'ios-marketing', 'icon-1024.png', '1x', 1024],
];

const images = [];
for (const [size, idiom, name, scale, px] of variants) {
  if (name !== 'icon-1024.png') {
    fs.writeFileSync(path.join(dir, name), PNG.sync.write(resize(px, px), { colorType: 2 }));
  }
  images.push({ idiom, size, scale, filename: name });
}
fs.writeFileSync(path.join(dir, 'Contents.json'),
  JSON.stringify({ images, info: { author: 'xcode', version: 1 } }, null, 2) + '\n');
console.log(`已生成 ${images.length} 个 iOS 图标尺寸`);
