import fs from 'node:fs';
import assert from 'node:assert/strict';
const html = fs.readFileSync(new URL('../app/assets/index.html', import.meta.url), 'utf8');
const java = fs.readFileSync(new URL('../app/src/com/chengdu/bus/MainActivity.java', import.meta.url), 'utf8');

/* 首页/列表卡片之前每个都带 backdrop-filter，Android WebView 滚动时每帧重算模糊会掉帧 */
assert.ok(/\.bus, \.gcell \{ -webkit-backdrop-filter: none !important; backdrop-filter: none !important; \}/.test(html),
  '首页站点卡片和线路格子要去掉 backdrop-filter');
assert.ok(/\.bus::after, \.gcell::after \{ display: none !important; \}/.test(html),
  '列表卡片不再叠噪点纹理层');
assert.ok(/#tabbar \{ -webkit-backdrop-filter: var\(--g-blur-tab\) !important;/.test(html) && /--g-blur-tab: blur\(16px\) saturate\(150%\)/.test(html),
  '固定底栏模糊半径压到 16px 降低每帧合成成本');
assert.ok(/#tabPill \{ -webkit-backdrop-filter: none !important; backdrop-filter: none !important; \}/.test(html),
  '几乎不透明的底栏选中气泡不再单独建模糊层');

/* 普通滚动时不排下拉刷新 rAF、不读 rect */
assert.ok(/if \(!moving && !refreshing\) \{[\s\S]{0,220}?pullBar\.style\.opacity = "0";\s*\n\s*return;/.test(html),
  '下拉刷新普通滚动帧不要量 #homeBar');
assert.ok(/if \(!pulling\) return;\s*\n\s*pulling = false; dist = 0; updateBar\(\);/.test(html),
  'movePull 未进入下拉态时不要更新下拉条');
assert.ok(/else if \(pulling\) \{\s*\n\s*updateBar\(\);/.test(html),
  '只有下拉态才安排 rAF 重绘');

/* 站名条测量先读完再写，避免每个芯片读写交替触发重排 */
assert.ok(/先把全部宽度量完，再统一写 CSS 变量/.test(html));
assert.ok(/for \(i = 0; i < chips\.length; i\+\+\) \{\s*\n\s*var chip = chips\[i\];\s*\n\s*try \{ chip\.style\.setProperty\("--beat-x"/.test(html),
  'layoutLchipsTrack 的 --beat-x 应放到第二个写循环');

/* 自动刷新跳过无变化的 DOM 重建 */
assert.ok(/if \(node\._whenText === t\) return;/.test(html), '站名条时间文案没变时不重建子节点');
assert.ok(/if \(chip\._trafficSig === sig\) continue;/.test(html), '路况没变时不重建路况条');
assert.ok(/var stByOrder = \{\};[\s\S]{0,300}?stByOrder\[Number\(allStsForMap\[sm\]\.order\)\]/.test(html), 'updateBusMarksOnly 先建站序索引');
assert.ok(/if \(pill\._cdbusTheme === dark\) return;/.test(html), '底栏气泡主题没变时不重复写内联样式');
assert.ok(/data-badge-key/.test(html) && /if \(v2\.textContent !== line2Now\) v2\.textContent = line2Now;/.test(html),
  '车辆芯片文字/徽标没变时不重设 textContent');

/* 滚动中暂停 5 秒一次首页自动刷新，松手后再补刷 */
assert.ok(/lastUserScrollAt = Date\.now\(\);/.test(html) && /if \(Date\.now\(\) - lastUserScrollAt < 700\) return false;/.test(html),
  '滚动时暂停首页自动刷新');
assert.ok(/homeScrollIdleTimer = setTimeout\(function \(\) \{[\s\S]{0,220}?catchUpHome\(\);/.test(html),
  '滚动停止后补刷一次首页');

/* 详情页自动刷新先刷 matrix，GPS 每 30 秒才重定位一次，不再让定位阻塞到站数据 */
assert.ok(/if \(detailLocateTick\+\+ % 6 === 0\) \{/.test(html) && /detailAutoMatrix\(\)\.catch\(function \(\) \{\}\);\s*\n\s*\}, 5000\);/.test(html),
  '详情页自动刷新不能每 5 秒等 GPS');

/* 原生 WebView 去掉边缘光晕和滚动条 */
assert.ok(/web\.setOverScrollMode\(View\.OVER_SCROLL_NEVER\);/.test(java), 'WebView 关闭边缘光晕');
assert.ok(/web\.setVerticalScrollBarEnabled\(false\);/.test(java) && /web\.setHorizontalScrollBarEnabled\(false\);/.test(java),
  'WebView 关闭滚动条');

console.log('PASS 性能与跟手度：列表去模糊/滚动不重排/自动刷新不抖/详情刷新不等GPS');
