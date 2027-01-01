import fs from 'node:fs';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../app/assets/index.html',import.meta.url),'utf8');
/* 四张透明图标资源，统一 128×128 RGBA */
for (const name of ['nav','fav','board','alight']) {
  const buf=fs.readFileSync(new URL('../app/assets/nav-icons/'+name+'.png',import.meta.url));
  assert.equal(buf.toString('hex',0,8),'89504e470d0a1a0a','图标 '+name+' 应为 PNG');
  assert.equal(buf.readUInt32BE(16),128,'图标 '+name+' 宽度统一');
  assert.equal(buf.readUInt32BE(20),128,'图标 '+name+' 高度统一');
  assert.equal(buf[25],6,'图标 '+name+' 应为透明 RGBA');
}
assert.ok(/function makeNavBtn\(icon, label, extraClass\)[\s\S]{0,500}nav-icons\/" \+ icon \+ "\.png"/.test(html),'导航行按钮应统一用图片图标');
assert.ok(/makeNavBtn\("nav", "导航"/.test(html),'导航按钮图标/文案');
/* 站点收藏已取消：导航行的收藏按钮改为「收藏线路」 */
assert.ok(/makeNavBtn\("fav", isFav\(view\.lineName \|\| ""\) \? "已收藏" : "收藏线路"/.test(html),
  '导航行收藏按钮应为「收藏线路」');
assert.ok(/makeNavBtn\("board", on \? "已开启" : "上车提醒"/.test(html),'上车提醒按钮改为上车提醒，图标用向上箭头');
assert.ok(/makeNavBtn\("alight", on \? "已开启" : "下车提醒"/.test(html),'提醒按钮改为下车提醒，图标用向下箭头');
const navCss=(html.match(/\.navrow \.navbtn \{([^}]*)\}/)||[])[1]||'';
assert.ok(/display:\s*flex/.test(navCss) && /flex-direction:\s*column/.test(navCss),'按钮应上下两排（图标上、文字下）');
assert.ok(/min-height:\s*66px/.test(navCss),'按钮高度要适配双排');
const icoCss=(html.match(/\.navrow \.navbtn \.navico \{([^}]*)\}/)||[])[1]||'';
assert.ok(/width:\s*26px/.test(icoCss) && /height:\s*26px/.test(icoCss) && /object-fit:\s*contain/.test(icoCss),'四个图标大小统一');
assert.ok(/\.navrow \.navbtn \.navlabel/.test(html),'文字应有独立标签层');
assert.ok(/html\[data-mode="dark"\] \.navrow \.navbtn \.navico \{[^}]*content: url\("nav-icons\/nav-white\.png"\)/.test(html) && /html\[data-mode="dark"\] \.navrow \.navbtn\.linefav \.navico \{ content: url\("nav-icons\/fav-white\.png"\)/.test(html) && /html\[data-mode="dark"\] \.tabbtn \.tbicon\.navimg \{ content: url\("nav-icons\/nav-white\.png"\)/.test(html),'深色模式导航行和底栏图标要在图片层换白色版本');
assert.ok(/\.navrow \.navbtn\.alightbtn \.navico \{ width: 30px; height: 30px; flex: 0 0 30px; \}/.test(html),'下车提醒图标单独放大一档');
assert.ok(/\.navrow \.navbtn \.navlabel \{ display: block; max-width: 100%; \}\n  \/\* 大字模式/.test(html) || /overflow-wrap: anywhere; text-align: center;/.test(html),'大字模式导航行按钮文字要能换行，不截成省略号');
assert.ok(/\.dbc-title \{[^}]*overflow-wrap: anywhere;/.test(html),'大字模式车辆卡标题要允许换行');
assert.ok(/#dmapPageBack \{[^}]*white-space: nowrap; word-break: keep-all;/.test(html),'大地图返回按钮要单行显示，大字模式压字号不折行');
assert.ok(/html\[data-mode="dark"\] \.navrow \.navbtn \.navico \{[^}]*content: url\("nav-icons\/nav-white\.png"\)/.test(html) && /html\[data-mode="dark"\] \.tabbtn \.tbicon\.navimg \{ content: url\("nav-icons\/nav-white\.png"\)/.test(html),'深色模式导航行/底栏图标要换白色图片');
console.log('PASS 导航行：四等分上下两排图标+文字，站点收藏/上车提醒/下车提醒文案与四张图统一');
