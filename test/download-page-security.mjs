import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
const html=fs.readFileSync(new URL('../docs/index.html',import.meta.url),'utf8');
const script=/<script>([\s\S]*?)<\/script>/.exec(html)[1];
const digest=createHash('sha256').update(script).digest('base64');
assert.ok(html.includes("'sha256-"+digest+"'"),'CSP hash must match final script');
assert.ok(!html.includes("'unsafe-eval'"));
const prefix=script.slice(0,script.indexOf('  function ts('));
const dom=new JSDOM('<button id="dl"></button><span id="dl-text"></span><div id="meta"></div><button id="dl-ios"></button><span id="dl-ios-text"></span><div id="meta-ios"></div>',{runScripts:'outside-only',url:'https://local/'});
try{
 dom.window.eval(prefix+'window.isTrusted=trustedApk;window.isTrustedIpa=trustedIpa;})();');
 const trusted=dom.window.isTrusted;
 for(const url of ['https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v2.5.5/chengdu-bus-latest.apk','https://github.com/yangx4250/chengdu-bus-voice/releases/download/v2.5.5/app.apk'])assert.equal(trusted(url),true);
 for(const url of ['javascript:alert(1)','https://evil.test/a.apk','https://gitee.com/evil/repo/releases/download/v1/a.apk','https://user:pass@gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v1/a.apk','https://github.com/yangx4250/chengdu-bus-voice/releases/download/v1/a.apk?q=1'])assert.equal(trusted(url),false,url);
 const trustedIpa=dom.window.isTrustedIpa;
 const ipa='https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v3.1.0/ChengduBus-unsigned.ipa';
 const ipaGh='https://github.com/yangx4250/chengdu-bus-voice/releases/download/v3.1.0/ChengduBus-unsigned.ipa';
 assert.equal(trustedIpa(ipa),true); assert.equal(trustedIpa(ipaGh),true);
 for(const url of ['https://evil.test/a.ipa','https://gitee.com/evil/repo/releases/download/v1/a.ipa','https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v3.1.0/a.ipa?q=1','https://gitee.com/yangxiao436426/chengdu-bus-voice/releases/download/v3.1.0/a.apk','javascript:alert(1)'])assert.equal(trustedIpa(url),false,url);
 console.log('下载页安全回归通过：CSP哈希一致，发行仓库白名单和危险链接过滤通过（APK/IPA）');
}finally{dom.window.close();}
