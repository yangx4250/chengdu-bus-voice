#!/usr/bin/env python3
"""
热更新包生成器：把一段 JS 打成「AES-256-CBC 加密 + HMAC 签名」的 bundle 和 manifest。

用法：
    python3 tools/make_hotupdate.py 3 patch.js --out hotupdate/
    python3 tools/make_hotupdate.py 3 patch.js --out hotupdate/ --min-code 273

产物：
    hotupdate/bundle-<version>.bin   加密的 JS（布局：[16字节IV][AES-CBC密文]）
    hotupdate/manifest.json          清单（含 HMAC 签名、bundle 的 SHA-256）

密钥从 keystore/hotupdate.key 读，两行：AES_KEY / HMAC_KEY，和 App 内的读取一致。
密钥文件已 gitignore，绝不进仓库。

manifest 字段被签名的部分是：version|minCode|url|sha256，顺序与 Java 端 hmacEquals
完全一致，改顺序会导致验签失败。
"""

import argparse
import base64
import hashlib
import hmac
import json
import os
import sys

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives import padding


def load_keys(path):
    with open(path, encoding="utf-8") as f:
        lines = [x.strip() for x in f.read().splitlines() if x.strip()]
    if len(lines) < 2:
        sys.exit("密钥文件格式错误：需要两行 AES_KEY / HMAC_KEY")
    return lines[0].encode(), lines[1].encode()


def encrypt(js_bytes, aes_key):
    iv = os.urandom(16)
    padder = padding.PKCS7(128).padder()
    padded = padder.update(js_bytes) + padder.finalize()
    enc = Cipher(algorithms.AES(aes_key), modes.CBC(iv)).encryptor()
    cipher = enc.update(padded) + enc.finalize()
    return iv + cipher          # 布局：IV 在前，密文在后；Java 端按此切分


def main():
    ap = argparse.ArgumentParser(description="生成加密热更新包")
    ap.add_argument("version", type=int, help="单调递增的整数版本号（必须比已发布的大）")
    ap.add_argument("js", help="要下发的 JS 文件")
    ap.add_argument("--out", default="hotupdate", help="输出目录")
    ap.add_argument("--url", default="", help="bundle 的公网直链；留空自动生成相对名")
    ap.add_argument("--min-code", type=int, default=273, help="接受此热更的最低宿主 versionCode")
    ap.add_argument("--key", default="keystore/hotupdate.key", help="密钥文件")
    args = ap.parse_args()

    aes_key, hmac_key = load_keys(args.key)
    js_bytes = open(args.js, "rb").read()
    bundle = encrypt(js_bytes, aes_key)

    os.makedirs(args.out, exist_ok=True)
    name = "bundle-%d.bin" % args.version
    bundle_path = os.path.join(args.out, name)
    open(bundle_path, "wb").write(bundle)

    sha256 = hashlib.sha256(bundle).hexdigest()
    url = args.url or ("hotupdate/" + name)

    sign_payload = "%d|%d|%s|%s" % (args.version, args.min_code, url, sha256)
    signature = base64.b64encode(
        hmac.new(hmac_key, sign_payload.encode(), hashlib.sha256).digest()
    ).decode()

    manifest = {
        "version": args.version,
        "minCode": args.min_code,
        "url": url,
        "sha256": sha256,
        "signature": signature,
    }
    manifest_path = os.path.join(args.out, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print("已生成：")
    print("  bundle :", bundle_path, "(%d 字节)" % len(bundle))
    print("  manifest:", manifest_path)
    print("  version :", args.version, " minCode:", args.min_code)
    print("  把 bundle 上传到 url 指向的位置，manifest.json 放到 MANIFEST_URL")


if __name__ == "__main__":
    main()
