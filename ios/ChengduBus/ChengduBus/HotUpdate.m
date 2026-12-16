#import "HotUpdate.h"
#import <CommonCrypto/CommonCryptor.h>
#import <CommonCrypto/CommonDigest.h>
#import <CommonCrypto/CommonHMAC.h>

static NSString * const kHotManifestURL =
    @"https://gitee.com/yangxiao436426/chengdu-bus-voice/raw/main/hotupdate/manifest.json";
static NSString * const kHotVersionKey = @"cdbus.hotupdate.version";
static NSString * const kHotHashKey = @"cdbus.hotupdate.bundleHash";
static NSString * const kHotAppliedKey = @"cdbus.hotupdate.appliedAt";

static NSError *CDHotError(NSString *message) {
    return [NSError errorWithDomain:@"CdBusHotUpdate" code:1
                           userInfo:@{ NSLocalizedDescriptionKey: message ?: @"热更新失败" }];
}
static void CDHotSetError(NSError **error, NSString *message) {
    if (error) *error = CDHotError(message);
}

static NSString *CDHotSHA256Hex(NSData *data) {
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
    NSMutableString *out = [NSMutableString stringWithCapacity:CC_SHA256_DIGEST_LENGTH * 2];
    for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) [out appendFormat:@"%02x", digest[i]];
    return out;
}

static NSString *CDHotBundlePath(void) {
    NSArray<NSString *> *dirs = NSSearchPathForDirectoriesInDomains(
        NSApplicationSupportDirectory, NSUserDomainMask, YES);
    NSString *base = dirs.firstObject;
    if (base.length == 0) return nil;
    [[NSFileManager defaultManager] createDirectoryAtPath:base
                              withIntermediateDirectories:YES
                                               attributes:nil
                                                    error:nil];
    return [base stringByAppendingPathComponent:@"hot.bundle.js"];
}

@interface HotUpdate ()
@property (nonatomic, copy) NSString *aesKey;
@property (nonatomic, copy) NSString *hmacKey;
- (BOOL)loadKeysWithError:(NSError **)error;
- (NSString *)cachedJS;
- (NSData *)httpGetData:(NSString *)urlString error:(NSError **)error;
- (NSString *)httpGetString:(NSString *)urlString error:(NSError **)error;
- (NSDictionary *)checkWithError:(NSError **)error;
- (NSData *)decryptBundle:(NSData *)bundle error:(NSError **)error;
- (NSDictionary *)applyWithManifest:(NSDictionary *)m error:(NSError **)error;
@end

@implementation HotUpdate

- (int)localVersion {
    return (int)[[NSUserDefaults standardUserDefaults] integerForKey:kHotVersionKey];
}

- (BOOL)loadKeysWithError:(NSError **)error {
    @synchronized (self) {
        if (self.aesKey.length && self.hmacKey.length) return YES;
        NSString *path = [[NSBundle mainBundle] pathForResource:@"hotupdate" ofType:@"key"];
        if (path.length == 0) {
            CDHotSetError(error, @"缺少热更新密钥");
            return NO;
        }
        NSError *readErr = nil;
        NSString *raw = [NSString stringWithContentsOfFile:path
                                                 encoding:NSUTF8StringEncoding
                                                    error:&readErr];
        if (!raw) {
            CDHotSetError(error, readErr.localizedDescription ?: @"读取热更新密钥失败");
            return NO;
        }
        NSArray<NSString *> *all = [raw componentsSeparatedByCharactersInSet:
                                    [NSCharacterSet newlineCharacterSet]];
        NSMutableArray<NSString *> *lines = [NSMutableArray array];
        for (NSString *line in all) {
            NSString *t = [line stringByTrimmingCharactersInSet:
                           [NSCharacterSet whitespaceAndNewlineCharacterSet]];
            if (t.length) [lines addObject:t];
        }
        if (lines.count < 2) {
            CDHotSetError(error, @"热更新密钥格式错误");
            return NO;
        }
        self.aesKey = lines[0];
        self.hmacKey = lines[1];
        return YES;
    }
}

- (NSString *)cachedJS {
    NSString *path = CDHotBundlePath();
    if (path.length == 0) return nil;
    NSData *data = [NSData dataWithContentsOfFile:path];
    if (data.length == 0) return nil;
    NSString *js = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (js.length == 0) return nil;
    return js;
}

- (void)injectLocalWithInjector:(HotUpdateInjector)injector {
    if (!injector) return;
    HotUpdateInjector copy = [injector copy];
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        NSString *js = [self cachedJS];
        if (js.length == 0) return;
        dispatch_async(dispatch_get_main_queue(), ^{
            copy(js);
        });
    });
}

- (NSString *)httpGetString:(NSString *)urlString error:(NSError **)error {
    NSData *data = [self httpGetData:urlString error:error];
    if (!data) return nil;
    NSString *text = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (!text) {
        CDHotSetError(error, @"清单编码异常");
        return nil;
    }
    return text;
}

- (NSData *)httpGetData:(NSString *)urlString error:(NSError **)error {
    NSURL *url = [NSURL URLWithString:urlString ?: @""];
    if (!url) {
        CDHotSetError(error, @"热更新地址无效");
        return nil;
    }
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url
                                                       cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                   timeoutInterval:20];
    req.HTTPMethod = @"GET";
    [req setValue:@"Mozilla/5.0 (iPhone; CPU iPhone OS) CdBus/3.1"
            forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"*/*" forHTTPHeaderField:@"Accept"];

    dispatch_semaphore_t sema = dispatch_semaphore_create(0);
    __block NSData *gotData = nil;
    __block NSError *gotErr = nil;
    __block NSInteger status = 0;
    NSURLSessionDataTask *task = [[NSURLSession sharedSession]
        dataTaskWithRequest:req
          completionHandler:^(NSData *data, NSURLResponse *response, NSError *err) {
              gotData = data;
              gotErr = err;
              if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
                  status = ((NSHTTPURLResponse *)response).statusCode;
              }
              dispatch_semaphore_signal(sema);
          }];
    [task resume];
    dispatch_time_t wait = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(35.0 * NSEC_PER_SEC));
    if (dispatch_semaphore_wait(sema, wait) != 0) {
        [task cancel];
        CDHotSetError(error, @"热更新请求超时");
        return nil;
    }
    if (gotErr) {
        CDHotSetError(error, gotErr.localizedDescription ?: @"热更新请求失败");
        return nil;
    }
    if (status < 200 || status >= 300) {
        CDHotSetError(error, [NSString stringWithFormat:@"热更新 HTTP %ld", (long)status]);
        return nil;
    }
    return gotData ?: [NSData data];
}

- (BOOL)verifyHMAC:(NSString *)payload signature:(NSString *)sigBase64 {
    NSData *keyData = [self.hmacKey dataUsingEncoding:NSUTF8StringEncoding];
    NSData *msgData = [payload dataUsingEncoding:NSUTF8StringEncoding];
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CCHmac(kCCHmacAlgSHA256, keyData.bytes, keyData.length, msgData.bytes, msgData.length, digest);
    NSData *mine = [NSData dataWithBytes:digest length:sizeof(digest)];
    NSData *theirs = [[NSData alloc] initWithBase64EncodedString:sigBase64
                                                         options:NSDataBase64DecodingIgnoreUnknownCharacters];
    if (!theirs || theirs.length != mine.length) return NO;
    const unsigned char *a = mine.bytes;
    const unsigned char *b = theirs.bytes;
    unsigned char diff = 0;
    for (NSUInteger i = 0; i < mine.length; i++) diff |= (unsigned char)(a[i] ^ b[i]);
    return diff == 0;
}

- (NSDictionary *)checkWithError:(NSError **)error {
    if (![self loadKeysWithError:error]) return nil;
    NSString *raw = [self httpGetString:kHotManifestURL error:error];
    if (!raw) return nil;
    id obj = nil;
    @try {
        NSError *jsonErr = nil;
        obj = [NSJSONSerialization JSONObjectWithData:
               [raw dataUsingEncoding:NSUTF8StringEncoding] options:0 error:&jsonErr];
        if (!obj) {
            CDHotSetError(error, jsonErr.localizedDescription ?: @"清单解析失败");
            return nil;
        }
    } @catch (NSException *e) {
        CDHotSetError(error, e.reason ?: @"清单解析异常");
        return nil;
    }
    if (![obj isKindOfClass:[NSDictionary class]]) {
        CDHotSetError(error, @"清单格式错误");
        return nil;
    }
    NSDictionary *m = (NSDictionary *)obj;
    id versionRaw = m[@"version"];
    id minCodeRaw = m[@"minCode"];
    id urlRaw = m[@"url"];
    id shaRaw = m[@"sha256"];
    id sigRaw = m[@"signature"];
    long long version = [versionRaw isKindOfClass:[NSNumber class]] ? [versionRaw longLongValue] : 0;
    long long minCode = [minCodeRaw isKindOfClass:[NSNumber class]] ? [minCodeRaw longLongValue] : 0;
    NSString *url = [urlRaw isKindOfClass:[NSString class]] ? urlRaw : nil;
    NSString *sha = [shaRaw isKindOfClass:[NSString class]] ? shaRaw : nil;
    NSString *sig = [sigRaw isKindOfClass:[NSString class]] ? sigRaw : nil;
    if (version <= 0 || url.length == 0 || sha.length == 0 || sig.length == 0) {
        CDHotSetError(error, @"清单字段不完整");
        return nil;
    }
    NSString *payload = [NSString stringWithFormat:@"%lld|%lld|%@|%@", version, minCode, url, sha];
    if (![self verifyHMAC:payload signature:sig]) {
        CDHotSetError(error, @"清单签名不匹配（可能被篡改）");
        return nil;
    }
    return @{ @"version": @(version), @"minCode": @(minCode),
              @"url": url, @"sha256": sha, @"signature": sig };
}

- (NSData *)decryptBundle:(NSData *)bundle error:(NSError **)error {
    if (bundle.length <= 16) {
        CDHotSetError(error, @"热更新包过短");
        return nil;
    }
    NSData *keyData = [self.aesKey dataUsingEncoding:NSUTF8StringEncoding];
    if (keyData.length != kCCKeySizeAES256) {
        CDHotSetError(error, @"AES 密钥长度错误");
        return nil;
    }
    NSData *iv = [bundle subdataWithRange:NSMakeRange(0, 16)];
    NSData *cipher = [bundle subdataWithRange:NSMakeRange(16, bundle.length - 16)];
    size_t outSize = cipher.length + kCCBlockSizeAES128;
    NSMutableData *out = [NSMutableData dataWithLength:outSize];
    size_t moved = 0;
    CCCryptorStatus st = CCCrypt(kCCDecrypt, kCCAlgorithmAES, kCCOptionPKCS7Padding,
                                 keyData.bytes, keyData.length, iv.bytes,
                                 cipher.bytes, cipher.length,
                                 out.mutableBytes, outSize, &moved);
    if (st != kCCSuccess) {
        CDHotSetError(error, [NSString stringWithFormat:@"AES 解密失败 (%d)", (int)st]);
        return nil;
    }
    out.length = moved;
    return out;
}

- (NSDictionary *)applyWithManifest:(NSDictionary *)m error:(NSError **)error {
    long long version = [m[@"version"] longLongValue];
    long long minCode = [m[@"minCode"] longLongValue];
    NSString *url = m[@"url"];
    NSString *wantHash = m[@"sha256"];
    int local = [self localVersion];
    if (version <= local) {
        return @{ @"version": @(version), @"localVersion": @(local),
                  @"applied": @NO, @"reason": @"本地已是最新" };
    }
    int code = (int)[[[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] integerValue];
    if (minCode > 0 && code < minCode) {
        CDHotSetError(error, @"宿主版本过低，跳过热更");
        return nil;
    }
    NSData *bundle = [self httpGetData:url error:error];
    if (!bundle) return nil;
    NSString *gotHash = CDHotSHA256Hex(bundle);
    if ([gotHash caseInsensitiveCompare:wantHash] != NSOrderedSame) {
        CDHotSetError(error, @"bundle 哈希不匹配（下载损坏或被替换）");
        return nil;
    }
    NSData *plain = [self decryptBundle:bundle error:error];
    if (!plain) return nil;
    NSString *js = [[NSString alloc] initWithData:plain encoding:NSUTF8StringEncoding];
    if (!js || [js stringByTrimmingCharactersInSet:
                [NSCharacterSet whitespaceAndNewlineCharacterSet]].length == 0) {
        CDHotSetError(error, @"解密出的 JS 为空");
        return nil;
    }
    NSString *target = CDHotBundlePath();
    if (target.length == 0) {
        CDHotSetError(error, @"无法写入热更新缓存");
        return nil;
    }
    NSError *writeErr = nil;
    if (![plain writeToFile:target options:NSDataWritingAtomic error:&writeErr]) {
        CDHotSetError(error, writeErr.localizedDescription ?: @"写入热更新缓存失败");
        return nil;
    }
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    [ud setInteger:(NSInteger)version forKey:kHotVersionKey];
    [ud setObject:gotHash forKey:kHotHashKey];
    [ud setDouble:[[NSDate date] timeIntervalSince1970] * 1000.0 forKey:kHotAppliedKey];
    [ud synchronize];
    return @{ @"version": @(version), @"size": @(plain.length), @"applied": @YES };
}

- (NSDictionary *)applySyncResultWithInjector:(HotUpdateInjector)injector {
    @try {
        NSError *err = nil;
        NSDictionary *m = [self checkWithError:&err];
        if (!m) {
            return @{ @"applied": @NO, @"error": err.localizedDescription ?: @"热更新失败" };
        }
        NSDictionary *r = [self applyWithManifest:m error:&err];
        if (!r) {
            return @{ @"applied": @NO, @"error": err.localizedDescription ?: @"热更新失败" };
        }
        if ([r[@"applied"] boolValue]) [self injectLocalWithInjector:injector];
        return r;
    } @catch (NSException *e) {
        return @{ @"applied": @NO, @"error": e.reason ?: e.name ?: @"热更新异常" };
    }
}

- (void)autoApplyWithInjector:(HotUpdateInjector)injector {
    HotUpdateInjector copy = [injector copy];
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        @try {
            NSError *err = nil;
            NSDictionary *m = [self checkWithError:&err];
            if (!m) {
                NSLog(@"[cdbus] 静默热更新跳过：%@", err.localizedDescription ?: @"清单无效");
                return;
            }
            if ([m[@"version"] longLongValue] <= [self localVersion]) return;
            NSDictionary *r = [self applyWithManifest:m error:&err];
            if (!r) {
                NSLog(@"[cdbus] 静默热更新失败：%@", err.localizedDescription ?: @"应用失败");
                return;
            }
            if ([r[@"applied"] boolValue]) [self injectLocalWithInjector:copy];
        } @catch (NSException *e) {
            NSLog(@"[cdbus] 静默热更新异常：%@", e.reason ?: e.name);
        }
    });
}

@end
