import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

/* 被误判「车来了没有数据」而走掌上公交的城市（2026-12-26 审计）：
   1) 县级后缀过滤误杀地级市：新乡 / 萍乡（以乡结尾）、景德镇（以镇结尾）、
      和田地区 / 喀什地区 / 塔城地区（「地区」是地级行政区，不是市辖区）。
   2) 城市名比对只看原样：掌上公交的「临沂市(公交)」「保定市(保运)」「宿州市(公交)」
      和自治州全称「湘西土家族苗族自治州」等，车来了只有「临沂」「保定」「宿州」「湘西」，
      于是同一座城多出一张掌上公交卡 —— 明明车来了有数据。
   3) 车来了首末班之外 state<0 被当成「没有实时数据」，晚上整城都可能回退掌上公交。 */

const bridge = readFileSync(new URL('../app/src/com/chengdu/bus/BusBridge.java', import.meta.url), 'utf8');

function extractMethod(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, '找不到方法：' + signature);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error('方法没有闭合：' + signature);
}

/* 生产代码里的 isCountyLevelName 用真实 javac 跑，不是 JS 重写 */
const fn = extractMethod(bridge, 'private static boolean isCountyLevelName(');
const java = `
public class CityCountyFilterTest {
    static int checks;
${fn}
    static void check(boolean cond, String label) {
        checks++;
        if (!cond) throw new AssertionError(label);
    }
    public static void main(String[] args) {
        check(!isCountyLevelName("新乡"), "新乡 是地级市，不能被县级过滤");
        check(!isCountyLevelName("新乡市"), "新乡市 是地级市");
        check(!isCountyLevelName("萍乡"), "萍乡 是地级市");
        check(!isCountyLevelName("景德镇"), "景德镇 是地级市");
        check(!isCountyLevelName("景德镇市"), "景德镇市 是地级市");
        check(!isCountyLevelName("和田地区"), "和田地区 是地级行政区");
        check(!isCountyLevelName("喀什地区"), "喀什地区 是地级行政区");
        check(!isCountyLevelName("塔城地区"), "塔城地区 是地级行政区");
        check(isCountyLevelName("荣县"), "县 仍要过滤");
        check(isCountyLevelName("内乡"), "内乡县 仍要过滤");
        check(isCountyLevelName("乌拉特前旗"), "旗 仍要过滤");
        check(isCountyLevelName("雄安新区"), "新区 仍要过滤");
        check(isCountyLevelName("浦东新区"), "市辖区 仍要过滤");
        System.out.println("PASS: isCountyLevelName (" + checks + " checks)");
    }
}
`;

const dir = mkdtempSync(join(tmpdir(), 'city-county-filter-'));
try {
  const src = join(dir, 'CityCountyFilterTest.java');
  writeFileSync(src, java, 'utf8');
  for (const [cmd, args] of [
    ['javac', ['-encoding', 'UTF-8', '-d', dir, src]],
    ['java', ['-cp', dir, 'CityCountyFilterTest']],
  ]) {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 30_000 });
    if (r.status !== 0) {
      console.error(r.stdout, r.stderr);
      process.exit(1);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

/* 掌上公交重名去重：去括号、脱「市」、自治州/地区前缀比对；甘孜例外（车来了没线路） */
assert.ok(bridge.includes('nm.replaceAll("[（(][^）)]*[）)]", "")'), '城市名没有去掉括号运营名（临沂市(公交)）');
assert.ok(/boolean dup = seenNames\.contains\(nm\) \|\| seenNames\.contains\(base\);/.test(bridge), '保留原有去重判定');
assert.ok(/chelaileNames/.test(bridge), '缺少「车来了确实覆盖」的城市名集合（自治州前缀去重要用）');
assert.ok(/plain\.endsWith\("自治州"\) \|\| plain\.endsWith\("州"\) \|\| plain\.endsWith\("地区"\)/.test(bridge), '未按自治州/地区前缀去重');
assert.ok(/plain\.startsWith\("甘孜"\)/.test(bridge), '甘孜例外缺失：车来了甘孜没线路，不能把 mg-甘孜州删掉');

/* 回退判定：首末班之外 state<0 不算「没有实时」，且不缓存这个结论 */
assert.ok(/private static boolean outsideServiceTime\(/.test(bridge), '缺少首末班判断');
assert.ok(/if \(outsideServiceTime\(cd\.optString\("firstTime", ""\), cd\.optString\("lastTime", ""\)\)\) \{\s*\n\s*noReal = false;/.test(bridge),
  '首末班之外 state<0 仍被当成无实时回退');
assert.ok(/else \{\s*\n\s*fallbackNoReal\.put\(key, noReal\);/.test(bridge),
  '首末班之外的「无实时」结论被缓存（白天会不再回退）');
assert.ok(/if \(last >= first\) return !\(cur >= first - 30 && cur <= last \+ 5\);/.test(bridge), '首末班判断口径应与前端一致');
assert.ok(/return !\(cur >= first - 30 \|\| cur <= last \+ 5\);/.test(bridge), '跨零点末班（00:30）未处理');

console.log('✓ 城市误判审计通过：地级市不被当县级、掌上公交重名不再抢「车来了城市」、夜间不误判无实时');
