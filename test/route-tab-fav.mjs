import fs from 'node:fs';
import assert from 'node:assert/strict';

/* 去哪儿：
   1) 入口移到底栏（轨道交通后面），与公交/轨道交通/设置平级；
   2) 去哪儿页左上角返回按钮取消；
   3) 方案可收藏，收藏的方案只在去哪儿页显示，不进首页收藏。 */

const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const tabbar = (html.match(/<div id="tabbar">[\s\S]*?<\/div>\s*\n\s*<script>/) || [''])[0];

assert.ok(/id="tabBus"[\s\S]*id="tabMetro"[\s\S]*id="tabRoute"[\s\S]*id="settingsBtn"/.test(tabbar),
  '底栏顺序应为 公交 / 轨道交通 / 去哪儿 / 设置');
assert.ok(/id="tabRoute"[^>]*class="tabbtn"/.test(tabbar), '去哪儿不是 tabbtn');
assert.ok(/var ROOT_VIEWS = \{[^}]*route:\s*1/.test(html), '去哪儿未列为平级根视图');
assert.ok(/viewStack = \[name\]/.test(html) && /name === "route"/.test(html), '进入去哪儿未清栈');
assert.ok(!/id="rback"/.test(html), '去哪儿页左上角返回按钮没删');
assert.ok(!/id="routeEntry"/.test(html), '首页去哪儿入口没删');
assert.ok(/else if \(btn === tr\) \{ openRoutePlanner\(\);/.test(html), '底栏去哪儿按钮没接 openRoutePlanner');
assert.ok(/var cands = \[tb, tm, tr, ts\]/.test(html), '底栏滑动气泡未包含去哪儿');

assert.ok(/var PLAN_FAV_KEY = "cdbus\.planFavorites"/.test(html), '缺独立方案收藏存储');
assert.ok(/function togglePlanSaved\(plan, dest, origin\)/.test(html), '缺方案收藏切换');
assert.ok(/function renderSavedPlans\(\)/.test(html), '缺收藏方案渲染');
assert.ok(/id="savedPlans"/.test(html), '去哪儿页缺收藏方案容器');
assert.ok(/plan-save-btn/.test(html), '方案卡片缺收藏按钮');

/* 首页收藏只读 cdbus.favorites，方案收藏写 cdbus.planFavorites */
assert.ok(/var FAV_KEY = "cdbus\.favorites"/.test(html), '首页收藏键不对');

/* 去哪儿页固定视口，内部滚动，顶部输入区不随手指移动 */
assert.ok(/#route \{ position: fixed;[^}]*display: flex; flex-direction: column/.test(html),
  '#route 没有固定视口并有独立滚动容器');
assert.ok(/#routeScroll \{[^}]*overflow-y: auto/.test(html), '#routeScroll 没有内部滚动');
assert.ok(/id="routeScroll"[\s\S]*id="savedPlans"[\s\S]*id="routeBox"/.test(html),
  '收藏方案和结果列表没放进 #routeScroll');

console.log('PASS 去哪儿平级底栏 + 固定视口内部滚动 + 方案收藏（仅去哪儿页显示）');
