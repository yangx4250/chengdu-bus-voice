#!/usr/bin/env bash
# 在设备上直接打 APK：javac → d8 → aapt → apksigner（不需要 Gradle / Android Studio）
set -euo pipefail

ROOT=$(cd "$(dirname "$0")" && pwd)
APP="$ROOT/app"
OUT="$ROOT/build"

# 工具链：优先用手机上的 Termux 前缀，没有就用系统 PATH（本机 Ubuntu 环境）
PREFIX=/data/data/com.dsharnessmobile.shell/files/usr
if [ -d "$PREFIX/bin" ]; then
  export PATH="$PREFIX/bin:$PATH"
  [ -d "$PREFIX/lib/jvm/java-17-openjdk" ] && export JAVA_HOME="$PREFIX/lib/jvm/java-17-openjdk"
fi

# android.jar：依次在几个常见位置找，都找不到才报错。
# 依赖不提交进仓库，所以每台机器要自己准备一份。
find_android_jar() {
  local c
  for c in \
    "${ANDROID_JAR:-}" \
    "$ROOT/../sdk/android.jar" \
    "$ROOT/sdk/android.jar" \
    "$ROOT/.sdk/android.jar" \
    "/tmp/android.jar" \
    "${ANDROID_HOME:-}"/platforms/android-34/android.jar \
    "${ANDROID_HOME:-}"/platforms/android-33/android.jar \
    "/usr/lib/android-sdk/platforms/android-33/android.jar"; do
    [ -n "$c" ] && [ -f "$c" ] && { echo "$c"; return 0; }
  done
  return 1
}
SDK=$(find_android_jar) || {
  echo "缺少 android.jar。放到以下任一位置，或设 ANDROID_JAR 环境变量："
  echo "  $ROOT/sdk/android.jar    （推荐，已 gitignore）"
  echo "  /tmp/android.jar"
  exit 1
}
echo "   android.jar: $SDK"

# 液态玻璃架构护栏：CSS token/工具类缺失、CSS 花括号不配平、核心卡片绕过统一 token、
# 站点收藏入口被带回——任一出现都终止打包，避免再出现「改一处全局 UI 变样」。
echo "== 0/5 架构护栏（UI token + 统一地图调用）"
if ! node "$ROOT/test/liquid-glass-architecture.mjs"; then
  echo "!! 液态玻璃架构检查失败，终止打包"; exit 1
fi
if ! node "$ROOT/test/map-call-unified.mjs"; then
  echo "!! 地图统一调用检查失败，终止打包"; exit 1
fi
if ! node "$ROOT/test/no-2d-tile-map.mjs"; then
  echo "!! 2D 瓦片地图剔除检查失败，终止打包"; exit 1
fi
if ! node "$ROOT/test/route-page-functions.mjs"; then
  echo "!! 去哪儿页功能检查失败，终止打包"; exit 1
fi
if ! node "$ROOT/test/nav-stack-architecture.mjs"; then
  echo "!! 统一导航返回栈检查失败，终止打包"; exit 1
fi
if ! node "$ROOT/test/unified-architecture.mjs"; then
  echo "!! 统一基础架构检查失败，终止打包"; exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT/classes" "$OUT/dex"

echo "== 1/5 编译 Java (javac)"
# 高德 SDK：搜索/规划 jar + 3D 矢量地图 SDK（含 arm64-v8a 原生库）。
MAP3D_JAR="$ROOT/sdk/amap/3dmap-10.0.600.jar"
if [ ! -f "$MAP3D_JAR" ]; then
  echo "!! 缺少 sdk/amap/3dmap-10.0.600.jar（高德 3D 地图 SDK，Maven com.amap.api:3dmap:10.0.600）"; exit 1
fi
# search 与 3dmap 重复两个 com.amap.apis 工具类（API 完全一致），R8 不允许重复 program class，
# 生成一份去掉重复类的 3dmap 副本供 javac/R8 使用；assets 和 so 仍从原 jar 取。
python3 - "$MAP3D_JAR" "$OUT/3dmap-r8.jar" <<'PY3D'
import sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
skip = {
    'com/amap/apis/utils/core/api/AMapUtilCoreApi.class',
    'com/amap/apis/utils/core/api/NetProxy.class',
}
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename in skip or item.filename.endswith('/'):
            continue
        if not item.filename.endswith('.class'):
            continue
        zout.writestr(item, zin.read(item.filename))
PY3D
AMAP_CP=""
for j in "$ROOT/sdk/amap/search-9.7.1.jar" "$OUT/3dmap-r8.jar"; do
  [ -f "$j" ] && AMAP_CP="$AMAP_CP:$j"
done
[ -n "$AMAP_CP" ] && echo "   高德SDK: ${AMAP_CP#:}"
find "$APP/src" -name '*.java' > "$OUT/sources.txt"
if ! javac -nowarn -source 8 -target 8 -bootclasspath "$SDK" -cp "${AMAP_CP#:}" \
      -d "$OUT/classes" @"$OUT/sources.txt" > "$OUT/javac.log" 2>&1; then
  echo "!! javac 失败"; grep -E "error:" "$OUT/javac.log" | head -10; exit 1
fi
for class in MainActivity BusBridge ChelaileClient Speech Locator AlightService; do
  [ -f "$OUT/classes/com/chengdu/bus/$class.class" ] || { echo "!! 缺少 $class.class（编译没产出）"; exit 1; }
done

echo "== 2/5 混淆 + 转 dex (r8 --release)"
# 用 R8 而不是 d8：同时做混淆（改名）、裁剪（删死代码）、dex 转换。
# 保留规则见 proguard-rules.pro —— 关键是 @JavascriptInterface 的方法名不能改，
# 网页里是按字符串 "AndroidBus.start(...)" 调用的。
RULES="$ROOT/proguard-rules.pro"
[ -f "$RULES" ] || { echo "!! 缺少 $RULES"; exit 1; }
# R8：优先 R8_JAR 环境变量，其次 sdk/r8.jar，最后找系统里的 r8 命令
find_r8() {
  local c
  for c in "${R8_JAR:-}" "$ROOT/sdk/r8.jar" "$ROOT/../sdk/r8.jar" "/tmp/r8.jar"; do
    [ -n "$c" ] && [ -f "$c" ] && { echo "$c"; return 0; }
  done
  command -v r8 >/dev/null 2>&1 && { echo ""; return 0; }
  return 1
}
R8JAR=$(find_r8) || {
  echo "缺少 R8。放到 sdk/r8.jar，或设 R8_JAR 环境变量，或安装 r8 命令"
  exit 1
}
if [ -n "$R8JAR" ]; then R8_CMD=(java -cp "$R8JAR" com.android.tools.r8.R8); else R8_CMD=(r8); fi
# SDK jar 也作为程序输入一起转 dex（R8 会裁剪未用类），并用 -keep 保留高德反射类。
AMAP_INPUTS=""
for j in "$ROOT/sdk/amap/search-9.7.1.jar" "$OUT/3dmap-r8.jar"; do
  [ -f "$j" ] && AMAP_INPUTS="$AMAP_INPUTS $j"
done
if ! "${R8_CMD[@]}" --release --lib "$SDK" --min-api 24 \
     --output "$OUT/dex" \
     --pg-conf "$RULES" \
     $AMAP_INPUTS \
     $(find "$OUT/classes" -name '*.class') > "$OUT/r8.log" 2>&1; then
  echo "!! r8 失败"; tail -20 "$OUT/r8.log"; exit 1
fi
[ -f "$OUT/dex/classes.dex" ] || { echo "!! r8 没产出 classes.dex"; exit 1; }
echo "   混淆后 dex: $(stat -c %s "$OUT/dex/classes.dex") 字节（混淆前 $(find "$OUT/classes" -name '*.class' -printf '%s\n' | awk '{s+=$1} END {print s}') 字节的 class）"

echo "== 3/5 打包资源 (aapt)"
# 热更新密钥：从 keystore/hotupdate.key（已 gitignore）注入到 assets，
# 打完包立刻删除，保证源码树和 git 里都不留明文密钥。
KEY_FILE="$ROOT/keystore/hotupdate.key"
[ -f "$KEY_FILE" ] || {
  echo "!! 缺少热更新密钥 keystore/hotupdate.key（两行：AES_KEY / HMAC_KEY）"
  echo "   密钥文件已在下载目录给你一份，放到 keystore/hotupdate.key 后再打包"
  exit 1
}
cp "$KEY_FILE" "$APP/assets/hotupdate.key"
# 高德 key 注入 manifest（占位符替换），打完包还原，源码树不留明文。
AMAP_KEY_FILE="$ROOT/keystore/amap.key"
MANIFEST="$APP/AndroidManifest.xml"
MANIFEST_BAK="$OUT/AndroidManifest.xml.orig"
cp "$MANIFEST" "$MANIFEST_BAK"
if [ -f "$AMAP_KEY_FILE" ]; then
  AMAP_KEY=$(head -n 1 "$AMAP_KEY_FILE" | tr -d '\r\n')
  sed -i "s/__AMAP_KEY__/$AMAP_KEY/" "$MANIFEST"
else
  echo "   ! 无 keystore/amap.key，高德功能将不可用（其余功能正常）"
  sed -i 's/__AMAP_KEY__/MISSING_AMAP_KEY/' "$MANIFEST"
fi
cleanup_key() {
  rm -f "$APP/assets/hotupdate.key"
  [ -f "$MANIFEST_BAK" ] && cp "$MANIFEST_BAK" "$MANIFEST"
}
trap cleanup_key EXIT

# 高德 3D 地图 SDK 自带 assets（地图样式、字体纹理等）必须放在 assets 根目录。
# 不污染 app/assets：复制到 build/assets 后再叠加。
ASSETS_OUT="$OUT/assets"
rm -rf "$ASSETS_OUT"
cp -r "$APP/assets" "$ASSETS_OUT"
if [ -f "$MAP3D_JAR" ]; then
  python3 - "$MAP3D_JAR" "$ASSETS_OUT" <<'PYMAP'
import sys, zipfile, os
jar, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(jar) as z:
    for name in z.namelist():
        if name.startswith('assets/') and not name.endswith('/'):
            target = os.path.join(dest, name[len('assets/'):])
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, 'wb') as f:
                f.write(z.read(name))
PYMAP
fi

# 3D 矢量地图原生库：只带 arm64-v8a，失败时页面仍可回退到网页瓦片地图。
LIBS_OUT="$OUT/libs"
rm -rf "$LIBS_OUT"
python3 - "$MAP3D_JAR" "$LIBS_OUT" <<'PYSO'
import sys, zipfile, os
jar, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(jar) as z:
    for name in z.namelist():
        if name.startswith('lib/arm64-v8a/') and name.endswith('.so'):
            target = os.path.join(dest, name)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, 'wb') as f:
                f.write(z.read(name))
PYSO

aapt package -f \
  -M "$APP/AndroidManifest.xml" \
  -S "$APP/res" \
  -A "$ASSETS_OUT" \
  -I "$SDK" \
  -F "$OUT/base.apk" \
  --min-sdk-version 24 --target-sdk-version 33 2>&1 | grep -v "^$" || true

echo "== 4/5 塞入 classes.dex"
cp "$OUT/dex/classes.dex" "$OUT/classes.dex"
# 不用 zip 命令（部分环境没装），直接用 Python 的 zipfile 重写一遍
python3 - "$OUT/base.apk" "$OUT/classes.dex" "$OUT/libs" <<'PYZIP'
import sys, zipfile, shutil, os
apk, dex, libs = sys.argv[1], sys.argv[2], sys.argv[3]
tmp = apk + ".tmp"
with zipfile.ZipFile(apk) as zin, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        zout.writestr(item, zin.read(item.filename))
    zout.write(dex, "classes.dex")
    if os.path.isdir(libs):
        for root, _, files in os.walk(libs):
            for f in files:
                path = os.path.join(root, f)
                arc = os.path.relpath(path, libs).replace(os.sep, "/")
                zout.write(path, arc)
shutil.move(tmp, apk)
PYZIP

echo "== 5/6 对齐 (zipalign)"
python3 "$ROOT/tools/zipalign.py" "$OUT/base.apk" "$OUT/aligned.apk"

echo "== 6/6 签名 (apksigner)"
# 固定签名：keystore 放在 build/ 之外，只生成一次，之后每次更新都用同一把钥匙
KEYSTORE="$ROOT/keystore/cdbus.jks"
mkdir -p "$ROOT/keystore"
if [ ! -f "$KEYSTORE" ]; then
  echo "-- 首次生成签名密钥（之后固定复用）"
  keytool -genkeypair -v -keystore "$KEYSTORE" \
    -alias cdbus -keyalg RSA -keysize 2048 -validity 36500 \
    -storepass cdbus123 -keypass cdbus123 \
    -dname "CN=Chengdu Bus, OU=DSH, O=local, L=Chengdu, S=Sichuan, C=CN" >/dev/null 2>&1
fi
apksigner sign --ks "$KEYSTORE" --ks-pass pass:cdbus123 \
  --key-pass pass:cdbus123 --out "$ROOT/build/公交来了.apk" "$OUT/aligned.apk" 2>&1 | grep -v "^$" || true
apksigner verify --print-certs "$ROOT/build/公交来了.apk" 2>&1 | head -3

# 6.5 产物自检：混淆后这些「按名字被调用」的东西必须还在
python3 - "$ROOT/build/公交来了.apk" "$ROOT/app/src/com/chengdu/bus/BusBridge.java" <<'PYEOF'
import sys, zipfile, re
apk, bridge_src = sys.argv[1], sys.argv[2]
dex = zipfile.ZipFile(apk).read("classes.dex")

# (1) Manifest 里按类名注册的组件，必须保留原始类名
need_classes = [b"Lcom/chengdu/bus/MainActivity;", b"Lcom/chengdu/bus/WatchService;",
                b"Lcom/chengdu/bus/AlightService;", b"Lcom/chengdu/bus/HeartbeatService;",
                b"Lcom/chengdu/bus/ApkProvider;"]
missing = [n.decode() for n in need_classes if n not in dex]
if missing:
    print("!! dex 缺少类:", missing); sys.exit(1)

# (2) JS 桥的方法名：从 BusBridge.java 里抓 @JavascriptInterface 注解后的方法名，
#     逐个确认 dex 里还有这个字符串 —— 混淆改了就说明 -keep 规则漏了。
#     网页侧是 var bridge = window.AndroidBus; 然后 bridge.start(...)，
#     所以字符串里查不到 "AndroidBus.start("，必须从 Java 源码这边取名字。
src = open(bridge_src, encoding="utf-8").read()
called = sorted(set(re.findall(
    r"@JavascriptInterface\s+public\s+[\w.<>\[\]]+\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(", src)))
if not called:
    print("!! 没从 BusBridge.java 里找到任何 @JavascriptInterface 方法"); sys.exit(1)
lost = [m for m in called if m.encode() not in dex]
if lost:
    print("!! 混淆把 JS 桥方法名改掉了（网页会调不通）:", lost); sys.exit(1)

# (3) 反向确认：内部实现类应该已经被改名（否则说明 R8 没生效）
internal = [b"Lcom/chengdu/bus/ChelaileClient;", b"Lcom/chengdu/bus/Locator;",
            b"Lcom/chengdu/bus/Navigator;", b"Lcom/chengdu/bus/Geo;"]
still = [n.decode() for n in internal if n in dex]
print("dex 校验通过：组件类 %d 个、JS 桥方法 %d 个都保留" % (len(need_classes), len(called)))
if still:
    print("   注意：这些内部类名没被混淆（-keep 放宽了）:", still)
else:
    print("   内部实现类已全部改名（ChelaileClient/Locator/Navigator/Geo 在 dex 里都查不到）")
PYEOF
[ $? -eq 0 ] || exit 1

FINGERPRINT=$(apksigner verify --print-certs "$ROOT/build/公交来了.apk" 2>/dev/null | grep -m1 "SHA-256 digest" | sed "s/.*: //")
echo "== 签名 SHA-256: $FINGERPRINT"

SIZE=$(stat -c %s "$ROOT/build/公交来了.apk")
echo "== 完成：$ROOT/build/公交来了.apk ($((SIZE/1024)) KB)"