import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const buf = fs.readFileSync(new URL('../app/assets/nav-icons/bus-stop.png', import.meta.url));
assert.equal(buf.toString('hex', 0, 8), '89504e470d0a1a0a', '站牌标志应为 PNG');
assert.equal(buf[25], 6, '站牌标志应为透明 RGBA');
const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
assert.ok(w > 0 && h > w && h >= 120, '站牌标志尺寸应保留高挑站牌比例');
assert.ok(/\.bus \.stophead \.line-name \{ display: flex; align-items: center; gap: 6px; \}/.test(html),
  '首页站名行要横向排列图标、站名、星标');
assert.ok(/\.bus \.stophead \.line-name \.stop-signic \{[^}]*height: 1\.32em/.test(html),
  '站牌标志高度要跟随站名字号');
assert.ok(/\.bus \.stophead \.line-name \.stopname \{[^}]*text-overflow: ellipsis/.test(html),
  '长站名仍要省略，不能把星标挤掉');
assert.ok(/html\[data-mode="dark"\] \.bus \.line-name \.stop-signic \{[^}]*content: url\("nav-icons\/bus-stop-white\.png"\)/.test(html),
  '深色模式站牌标志要换白色图片（WebView filter 不稳定）');
const wbuf = fs.readFileSync(new URL('../app/assets/nav-icons/bus-stop-white.png', import.meta.url));
assert.equal(wbuf.toString('hex', 0, 8), '89504e470d0a1a0a', '白色站牌标志应为 PNG');
assert.equal(wbuf[25], 6, '白色站牌标志应为透明 RGBA');
assert.equal(wbuf.readUInt32BE(16), w, '白色站牌宽度与深色版一致');
assert.equal(wbuf.readUInt32BE(20), h, '白色站牌高度与深色版一致');
assert.ok(/class="head stophead"><span class="line-name">' \+\s*'<img class="stop-signic" src="nav-icons\/bus-stop\.png"/.test(html),
  '首页站点卡标题里要渲染站牌标志');
assert.ok(/<span class="stopname">' \+ group\.name \+ '<\/span>/.test(html),
  '站名要单独包一层用于省略');
console.log('PASS 首页站名旁增加透明站牌标志，深色模式反白适配');
