import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const root=new URL('../',import.meta.url);
const html=fs.readFileSync(new URL('app/assets/index.html',root),'utf8');
// 弹窗结构、持久化键、三个入口调用、机型映射都应在生产页面里
assert.match(html,/id="bgTipModal" class="guidemodal hidden"/);
assert.match(html,/id="bgTipText"/);
assert.match(html,/id="bgTipLater"/);
assert.match(html,/id="bgTipSettings"/);
assert.match(html,/var BG_TIP_KEY = "cdbus\.bg\.tip\.shown"/);
assert.match(html,/function showBackgroundTip\(\)/);
// 小米/荣耀专属关键词
assert.match(html,/检测到小米手机[\s\S]{0,120}省电策略[\s\S]{0,40}无限制/);
assert.match(html,/检测到荣耀手机[\s\S]{0,140}后台运行/);
// 三个开启入口均触发
const calls=[...html.matchAll(/showBackgroundTip\(\);/g)].length;
assert.equal(calls,3,'应有上车提醒/公交下车/地铁下车三个开启入口，实际 '+calls);
console.log('✓ 弹窗结构、一次性标记、机型文案与三个开启入口检查通过');
// 用真实 DOM 提取函数，验证一次性行为与机型文案
// 提取从 bgTipShown 到 showBackgroundTip 结束的整段（含单行/多行函数）
const blockStart=html.indexOf('  var BG_TIP_KEY');
const blockEnd=html.indexOf('\n  $("bgTipLater").onclick',blockStart);
assert.ok(blockStart>0&&blockEnd>blockStart);
const tipFns=html.slice(blockStart,blockEnd);
assert.match(tipFns,/function showBackgroundTip/);
function fn(){return tipFns}
const dom=new JSDOM('<div id="bgTipText"></div><div id="bgTipModal" class="guidemodal hidden"></div>',{runScripts:'outside-only',url:'https://local.test/'});
try{
  const w=dom.window;
  w.bridge={backgroundStatus:()=>JSON.stringify({deviceFamily:'xiaomi'}),openBackgroundAppSettings(){this.opened=(this.opened||0)+1}};
  w.$=id=>w.document.getElementById(id);
  w.eval(fn());
  w.showBackgroundTip();
  assert.equal(w.document.getElementById('bgTipModal').classList.contains('hidden'),false);
  assert.match(w.document.getElementById('bgTipText').textContent,/小米/);
  assert.match(w.document.getElementById('bgTipText').textContent,/无限制/);
  assert.equal(w.localStorage.getItem('cdbus.bg.tip.shown'),'1');
  // 再次调用不再弹（通过文本内容不变与标记验证）
  w.document.getElementById('bgTipModal').classList.add('hidden');
  w.showBackgroundTip();
  assert.equal(w.document.getElementById('bgTipModal').classList.contains('hidden'),true);
  // 荣耀文案
  assert.match(w.bgTipTextFor({deviceFamily:'honor'}),/荣耀/);
  assert.match(w.bgTipTextFor({deviceFamily:'honor'}),/后台运行/);
  // 其他品牌通用文案
  assert.match(w.bgTipTextFor({deviceFamily:'oneplus'}),/后台活动/);
  assert.match(w.bgTipTextFor(null),/后台运行/);
  console.log('✓ 首次弹出、只弹一次、机型专属与通用文案均通过');
}finally{dom.window.close()}
