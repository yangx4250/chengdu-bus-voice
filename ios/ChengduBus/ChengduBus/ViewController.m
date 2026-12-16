#import "ViewController.h"
#import "HotUpdate.h"
#import <WebKit/WebKit.h>
#import <CoreLocation/CoreLocation.h>
#import <AVFoundation/AVFoundation.h>
#import <CommonCrypto/CommonDigest.h>
#import <UserNotifications/UserNotifications.h>
#import <CommonCrypto/CommonCryptor.h>
#import <math.h>

/*
 * 公交来了 iOS 版。
 *
 * 页面 JS 完全复用 app/assets/index.html（单文件 WebView UI），只认
 * window.AndroidBus。WKWebView 没有同步桥接，所以用 WKUserScript 注入
 * ios-bridge.js 适配层：同步方法用预注入值，rpc 走 start/poll 任务表，
 * 真正的网络请求在这里异步执行后回调 window.__cdBusResolve。
 *
 * 网络协议与 Android 版一致（见 ios-bridge-contract.md）：
 *   车来了   https://web.chelaile.net.cn/api/bus/ 与 /api/transfer/
 *   成都地铁 https://app.cdmetro.chengdurail.cn/op/
 *   签名     MD5(按序拼接 "k"="v" + SALT)，SALT=qwihrnbtmj
 *   密文     encryptResult = base64(AES-256-ECB(json))，key 见 kAESKey
 */

/* ---------- 轻量工具（C，避免依赖 self） ---------- */
static NSURLQueryItem *QI(NSString *name, NSString *value) {
    return [NSURLQueryItem queryItemWithName:name value:value ?: @""];
}

static void CDThrow(NSString *msg) {
    [NSException raise:@"CDBusError" format:@"%@", msg ?: @"接口请求失败"];
}

static NSString *CDFormat6(double v) {
    return [NSString stringWithFormat:@"%.6f", v];
}

static long long CDEpochMs(void) {
    return (long long)([[NSDate date] timeIntervalSince1970] * 1000.0);
}

/* JS 侧 postMessage 的动作参数是数组（rpc 才是字典），这里统一取出文本参数。 */
static NSString *CDActionText(id args) {
    if ([args isKindOfClass:[NSArray class]]) {
        NSArray *a = (NSArray *)args;
        return a.count ? [a.firstObject description] : @"";
    }
    if ([args isKindOfClass:[NSDictionary class]]) {
        NSDictionary *d = (NSDictionary *)args;
        id v = d[@"text"] ?: d.allValues.firstObject;
        return v ? [v description] : @"";
    }
    return args ? [args description] : @"";
}

/* 车来了签名的基础参数（顺序严格对齐 Java BASE_PARAMS） */
static NSArray<NSURLQueryItem *> *CDBaseParams(void) {
    return @[
        QI(@"s", @"h5"),
        QI(@"wxs", @"wx_app"),
        QI(@"sign", @"1"),
        QI(@"h5RealData", @"1"),
        QI(@"v", @"3.11.28"),
        QI(@"src", @"weixinapp_cx"),
        QI(@"ctm_mp", @"mp_wx"),
        QI(@"vc", @"2"),
        QI(@"favoriteGray", @"1"),
        QI(@"gpstype", @"wgs"),
        QI(@"geo_type", @"wgs"),
        QI(@"scene", @"1256"),
    ];
}

/* 从字典里按候选 key 取第一个非空字符串（地铁字段名各家不一） */
static NSString *CDPick(NSDictionary *item, NSArray<NSString *> *keys) {
    for (NSString *k in keys) {
        id v = item[k];
        if (!v || v == [NSNull null]) continue;
        NSString *s = [v isKindOfClass:[NSString class]] ? v : [v description];
        if (s.length && ![s isEqualToString:@"null"]) return s;
    }
    return @"";
}

/* WGS84 → GCJ-02（换乘接口起点要求 gcj），移植自 Geo.java */
static BOOL CDOutOfChina(double lat, double lng) {
    return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}
static double CDTransformLat(double x, double y) {
    double pi = M_PI;
    double r = -100.0 + 2.0*x + 3.0*y + 0.2*y*y + 0.1*x*y + 0.2*sqrt(fabs(x));
    r += (20.0*sin(6.0*x*pi) + 20.0*sin(2.0*x*pi)) * 2.0/3.0;
    r += (20.0*sin(y*pi) + 40.0*sin(y/3.0*pi)) * 2.0/3.0;
    r += (160.0*sin(y/12.0*pi) + 320*sin(y*pi/30.0)) * 2.0/3.0;
    return r;
}
static double CDTransformLng(double x, double y) {
    double pi = M_PI;
    double r = 300.0 + x + 2.0*y + 0.1*x*x + 0.1*x*y + 0.1*sqrt(fabs(x));
    r += (20.0*sin(6.0*x*pi) + 20.0*sin(2.0*x*pi)) * 2.0/3.0;
    r += (20.0*sin(x*pi) + 40.0*sin(x/3.0*pi)) * 2.0/3.0;
    r += (150.0*sin(x/12.0*pi) + 300*sin(x/30.0*pi)) * 2.0/3.0;
    return r;
}
static NSArray<NSNumber *> *CDWgsToGcj(double lat, double lng) {
    if (CDOutOfChina(lat, lng)) return @[@(lat), @(lng)];
    double a = 6378245.0, ee = 0.00669342162296594323, pi = M_PI;
    double dLat = CDTransformLat(lng - 105.0, lat - 35.0);
    double dLng = CDTransformLng(lng - 105.0, lat - 35.0);
    double radLat = lat / 180.0 * pi;
    double magic = sin(radLat);
    magic = 1 - ee * magic * magic;
    double sqrtMagic = sqrt(magic);
    dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * pi);
    dLng = (dLng * 180.0) / (a / sqrtMagic * cos(radLat) * pi);
    return @[@(lat + dLat), @(lng + dLng)];
}

/* GCJ-02 → WGS84，迭代反解（页面里高德搜出来的站是 GCJ 坐标） */
static NSArray<NSNumber *> *CDGcjToWgs(double lat, double lng) {
    double a = lat, b = lng;
    for (int i = 0; i < 8; i++) {
        NSArray<NSNumber *> *shifted = CDWgsToGcj(a, b);
        a -= [shifted[0] doubleValue] - lat;
        b -= [shifted[1] doubleValue] - lng;
    }
    return @[@(a), @(b)];
}
static NSArray<NSNumber *> *CDGcjToBd(double lat, double lng) {
    double x = lng, y = lat;
    double z = sqrt(x * x + y * y) + 0.00002 * sin(y * M_PI * 3000.0 / 180.0);
    double theta = atan2(y, x) + 0.000003 * cos(x * M_PI * 3000.0 / 180.0);
    return @[@(z * sin(theta) + 0.006), @(z * cos(theta) + 0.0065)];
}
/* WGS84 → BD-09（百度地图要 BD 坐标） */
static NSArray<NSNumber *> *CDWgsToBd(double lat, double lng) {
    NSArray<NSNumber *> *gcj = CDWgsToGcj(lat, lng);
    return CDGcjToBd([gcj[0] doubleValue], [gcj[1] doubleValue]);
}
/* iOS 可选地图 App：id 与页面 navIcon / Android 保持一致。
   scheme 为空表示系统地图（永远可用）。 */
static NSArray<NSDictionary *> *CDMapApps(void) {
    return @[
        @{ @"id": @"geo", @"label": @"系统地图", @"pkg": @"com.apple.Maps", @"scheme": @"" },
        @{ @"id": @"amap", @"label": @"高德地图", @"pkg": @"com.autonavi.amap", @"scheme": @"iosamap://" },
        @{ @"id": @"baidu", @"label": @"百度地图", @"pkg": @"com.baidu.BaiduMap", @"scheme": @"baidumap://" },
        @{ @"id": @"tencent", @"label": @"腾讯地图", @"pkg": @"com.tencent.qqmap", @"scheme": @"qqmap://" },
        @{ @"id": @"google", @"label": @"谷歌地图", @"pkg": @"com.google.ios.maps", @"scheme": @"comgooglemaps://" },
        @{ @"id": @"petal", @"label": @"花瓣地图", @"pkg": @"com.huawei.petalmaps", @"scheme": @"petalmaps://" },
    ];
}

@interface ViewController () <WKScriptMessageHandler, WKNavigationDelegate, CLLocationManagerDelegate, AVSpeechSynthesizerDelegate>
@property (nonatomic, strong) WKWebView *web;
@property (nonatomic, strong) CLLocationManager *loc;
@property (nonatomic, strong) AVSpeechSynthesizer *speech;
@property (nonatomic, copy) NSString *cityId;
@property (nonatomic, copy) NSString *cityName;
@property (nonatomic, copy) CLLocation *lastFix;
@property (nonatomic, assign) int taskSeq;
@property (nonatomic, strong) NSMutableDictionary *syncCache;
@property (nonatomic, strong) HotUpdate *hotUpdate;
@end

static NSString * const kSalt = @"qwihrnbtmj";
static NSString * const kAESKey = @"FF32AE65FBFD19414EAAFF6291A54B42";
static NSString * const kBusBase = @"https://web.chelaile.net.cn/api/bus/";
static NSString * const kTransitBase = @"https://web.chelaile.net.cn/api/transfer/";
static NSString * const kMetroBase = @"https://app.cdmetro.chengdurail.cn/op/";
static NSString * const kYibinBase = @"https://www.shudaozhigui.com:19013";
/* 天府通（iOS 版 bundle id 是 tftApp.com，和安卓的完全不同）。
   实测抓包：App 内部乘车码走 transportation-qrcode/qrcode/all 接口，需要登录态，
   服务端也没配 Universal Link（apple-app-site-association 全 404），所以只能
   逐个试已注册的 scheme。判断「有没有装」不能靠 canOpenURL —— 未列入白名单的
   scheme 一律返回 false，会把装了的人误送去 App Store；改用 openURL 的
   completion 回调 success 来确认。 */
static NSString * const kTftStoreURL = @"https://apps.apple.com/cn/app/id1358566958";
static NSString * const kTftStoreScheme = @"itms-apps://itunes.apple.com/cn/app/id1358566958";
static NSArray<NSString *> * CD_TFT_ROUTES(void) {
    /* 按可能性排序：cdtft 是安卓端同款官方路由，国产 App 常两端共用同一 scheme；
       tftApp 取自 iOS bundle id；其余为常见命名兜底。 */
    return @[ @"cdtft://cdtft.cn/Tft/TFTQR", @"cdtft://", @"tftApp://", @"tftApp://tft",
              @"tianfutong://qrcode", @"tianfutong://", @"tft://" ];
}
static NSString * const kBusUA =
    @"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
    @"Chrome/132.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) "
    @"NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) "
    @"UnifiedPCWindowsWechat(0xf254160a) XWEB/18055";
static NSString * const kBusReferer = @"https://servicewechat.com/wx71d589ea01ce3321/814/page-frame.html";

@implementation ViewController

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    self.cityId = @"007";
    self.cityName = @"成都";
    self.taskSeq = 0;
    self.syncCache = [NSMutableDictionary dictionary];
    self.hotUpdate = [[HotUpdate alloc] init];

    /* ---------- 定位 ---------- */
    self.loc = [[CLLocationManager alloc] init];
    self.loc.delegate = self;
    self.loc.desiredAccuracy = kCLLocationAccuracyHundredMeters;
    [self.loc requestWhenInUseAuthorization];

    /* ---------- 语音 ---------- */
    self.speech = [[AVSpeechSynthesizer alloc] init];
    self.speech.delegate = self;

    /* ---------- WKWebView ---------- */
    WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
    cfg.allowsInlineMediaPlayback = YES;
    WKUserContentController *ucc = [[WKUserContentController alloc] init];
    [ucc addScriptMessageHandler:self name:@"cdBus"];
    cfg.userContentController = ucc;

    /* 页面加载前注入同步值 + 桥接适配层 */
    NSString *syncJS = [self preloadSyncScript];
    WKUserScript *syncScript = [[WKUserScript alloc]
        initWithSource:syncJS injectionTime:WKUserScriptInjectionTimeAtDocumentStart
        forMainFrameOnly:YES];
    [ucc addUserScript:syncScript];

    NSString *adapter = [NSString stringWithContentsOfFile:
        [[NSBundle mainBundle] pathForResource:@"ios-bridge" ofType:@"js"]
        encoding:NSUTF8StringEncoding error:nil] ?: @"";
    WKUserScript *adapterScript = [[WKUserScript alloc]
        initWithSource:adapter injectionTime:WKUserScriptInjectionTimeAtDocumentStart
        forMainFrameOnly:YES];
    [ucc addUserScript:adapterScript];

    self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:cfg];
    self.web.navigationDelegate = self;
    self.web.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:self.web];
    [NSLayoutConstraint activateConstraints:@[
        [self.web.topAnchor constraintEqualToAnchor:self.view.safeAreaLayoutGuide.topAnchor],
        [self.web.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [self.web.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        [self.web.bottomAnchor constraintEqualToAnchor:self.view.bottomAnchor],
    ]];

    NSURL *html = [[NSBundle mainBundle] URLForResource:@"index" withExtension:@"html"];
    [self.web loadFileURL:html allowingReadAccessToURL:[[NSBundle mainBundle] bundleURL]];

    /* 启动时静默检查一次加密热更新（和安卓一致：清单验签 → 下载校验 → 解密 → 注入）。 */
    __weak typeof(self) weakSelf = self;
    [self.hotUpdate autoApplyWithInjector:^(NSString *js) {
        __strong typeof(weakSelf) self2 = weakSelf;
        if (self2) [self2 applyHotUpdateJS:js];
    }];
}

/* 设备指纹：与安卓 deviceFingerprint 同口径，返回 32 位小写十六进制。
   首次用 identifierForVendor（没有就生成 UUID），存 UserDefaults；
   哈希前加 ios: 前缀，避免和安卓指纹空间混淆。 */
- (NSString *)deviceFingerprint {
    NSString *uid = nil;
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    NSString *saved = [ud stringForKey:@"cdbus.deviceId"];
    if ([saved isKindOfClass:[NSString class]] && saved.length >= 8) {
        uid = saved;
    } else {
        NSUUID *vid = [[UIDevice currentDevice] identifierForVendor];
        uid = vid ? vid.UUIDString : [[NSUUID UUID] UUIDString];
        [ud setObject:uid forKey:@"cdbus.deviceId"];
        [ud synchronize];
    }
    NSString *raw = [@"ios:" stringByAppendingString:[uid lowercaseString]];
    NSData *data = [raw dataUsingEncoding:NSUTF8StringEncoding];
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
    NSMutableString *out = [NSMutableString stringWithCapacity:32];
    for (int i = 0; i < 16; i++) [out appendFormat:@"%02x", digest[i]];
    return out;
}

/* 已安装的地图 App 列表（页面画导航按钮用）。canOpenURL 需要 Info.plist 里
   的 LSApplicationQueriesSchemes 白名单，否则第三方地图一律返回 false。 */
- (NSString *)navAppsJSON {
    NSMutableArray *apps = [NSMutableArray array];
    UIApplication *app = [UIApplication sharedApplication];
    for (NSDictionary *m in CDMapApps()) {
        NSString *scheme = m[@"scheme"];
        BOOL installed = scheme.length == 0;
        if (!installed) {
            NSURL *u = [NSURL URLWithString:scheme];
            installed = (u != nil) && [app canOpenURL:u];
        }
        if (installed) {
            [apps addObject:@{ @"id": m[@"id"], @"label": m[@"label"], @"pkg": m[@"pkg"] }];
        }
    }
    return [self jsonString:@{ @"apps": apps, @"fallback": @NO }];
}

/* 页面加载前注入的同步值（appInfo/location/navApps 等同步方法从这里读） */
- (NSString *)preloadSyncScript {
    NSString *ver = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"3.1.0";
    NSString *build = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"CFBundleVersion"] ?: @"301";
    NSString *appInfo = [NSString stringWithFormat:
      @"{\"version\":\"%@\",\"code\":%d,\"platform\":\"ios\",\"device\":\"%@\",\"ios\":\"%@\"}",
      ver, [build intValue], [[UIDevice currentDevice] model],
      [[UIDevice currentDevice] systemVersion]];
    NSString *updInfo = [NSString stringWithFormat:@"{\"name\":\"%@\",\"code\":%d}",
                         ver, [build intValue]];
    NSString *navApps = [self navAppsJSON];
    NSString *deviceFp = [self deviceFingerprint];
    int hotVersion = self.hotUpdate ? [self.hotUpdate localVersion] : 0;
    return [NSString stringWithFormat:
      @"window.__IOS_SYNC__={"
      @"appInfo:'%@',"
      @"updateVersion:'%@',"
      @"deviceFingerprint:'%@',"
      @"hotUpdateVersion:%d,"
      @"backend:'chelaile',"
      @"navApps:'%@',"
      @"status:'',"
      @"location:'{\"lat\":0,\"lng\":0,\"stale\":true,\"provider\":\"none\"}',"
      @"citytable:'[]'"
      @"};", appInfo, updInfo, deviceFp, hotVersion, navApps];
}

/* ============================================================
 * MARK: - WKScriptMessageHandler —— 接收 JS 调用
 * ============================================================ */
- (void)userContentController:(WKUserContentController *)ucc
      didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.name isEqualToString:@"cdBus"]) return;
    NSDictionary *msg = nil;
    @try {
        if ([message.body isKindOfClass:[NSString class]]) {
            NSData *d = [(NSString *)message.body dataUsingEncoding:NSUTF8StringEncoding];
            NSDictionary *parsed = (d.length)
                ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
            if ([parsed isKindOfClass:[NSDictionary class]]) msg = parsed;
        } else if ([message.body isKindOfClass:[NSDictionary class]]) {
            msg = (NSDictionary *)message.body;
        }
    } @catch (NSException *e) {
        NSLog(@"[cdbus] 桥消息解析异常: %@", e.reason ?: e.name);
        return;
    }
    if (!msg) return;
    NSString *method = msg[@"method"];
    id args = msg[@"args"] ?: @{};

    if ([method isEqualToString:@"rpc"]) {
        if (![args isKindOfClass:[NSDictionary class]]) return;
        [self handleRpc:(NSDictionary *)args];
        return;
    }
    @try {
        [self handleAction:method args:args];
    } @catch (NSException *e) {
        NSLog(@"[cdbus] 动作处理异常 %@: %@", method, e.reason ?: e.name);
    }
}

- (void)handleRpc:(NSDictionary *)args {
    NSString *taskId = args[@"id"] ?: @"";
    NSString *method = args[@"method"] ?: @"";
    NSString *payload = args[@"payload"] ?: @"{}";
    NSDictionary *params = [self parseJSONString:payload];

    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        /* 整个 block 必须被 @try 罩住：以前只包了 dispatchMethod，
           quote:/stringWithFormat: 里 NSJSONSerialization 抛出的异常会
           直接冲出 GCD 线程让 App 崩溃（线上崩溃日志已证实）。 */
        NSString *js = nil;
        @try {
            NSString *resultJSON = nil;
            NSString *error = nil;
            @try {
                resultJSON = [self dispatchMethod:method params:params];
                if (!resultJSON) error = [NSString stringWithFormat:@"未知方法 %@", method];
            } @catch (NSException *e) {
                error = e.reason ?: e.name;
            }
            if (error) {
                js = [NSString stringWithFormat:@"window.__cdBusReject(%@,%@);",
                      [self quote:taskId], [self quote:error]];
            } else {
                /* resultJSON 是原始 JSON 文本，直接作为 data 嵌入 */
                js = [NSString stringWithFormat:@"window.__cdBusResolve(%@,%@);",
                      [self quote:taskId], resultJSON];
            }
        } @catch (NSException *e) {
            /* 兜底：即使拼 JS 也失败，也要给页面一个 error，绝不让异常逃出线程 */
            NSLog(@"[cdbus] RPC 兜底异常: %@", e.reason ?: e.name);
            js = [NSString stringWithFormat:@"window.__cdBusReject(\"0\",\"内部错误\");"];
        }
        NSString *finalJS = js ?: @"window.__cdBusReject(\"0\",\"内部错误\");";
        dispatch_async(dispatch_get_main_queue(), ^{
            [self.web evaluateJavaScript:finalJS completionHandler:nil];
        });
    });
}

/* 业务方法分派：返回原始 JSON 文本（数组/对象），未知返回 nil */
- (NSString *)dispatchMethod:(NSString *)method params:(NSDictionary *)p {
    /*语音合成：iOS 用系统 AVSpeechSynthesis 直接播，回空音频占位 */
    if ([method isEqualToString:@"synth"] || [method isEqualToString:@"synthwav"]) {
        NSString *text = [self str:p[@"text"]];
        if (text.length) {
            dispatch_async(dispatch_get_main_queue(), ^{ [self speak:text]; });
        }
        return [self jsonString:@{ @"base64": @"", @"bytes": @0 }];
    }

    /* 基础方法（城市无关 / 本地） */
    if ([method isEqualToString:@"city"]) return [self opCity:p];
    if ([method isEqualToString:@"citytable"]) return [self opCityTable];
    if ([method isEqualToString:@"location"]) return [self opLocation];
    if ([method isEqualToString:@"permissions"]) {
        CLAuthorizationStatus st = [CLLocationManager authorizationStatus];
        BOOL ok = (st == kCLAuthorizationStatusAuthorizedWhenInUse ||
                   st == kCLAuthorizationStatusAuthorizedAlways);
        return [self jsonString:@{ @"location": @(ok) }];
    }

    /* 地铁方法（城市无关，不需要 cityId） */
    if ([method isEqualToString:@"metroLimits"]) return [self jsonString:[self metroLimitsDict]];
    if ([method isEqualToString:@"metroNotices"]) return [self jsonString:[self metroNoticesDict]];
    if ([method isEqualToString:@"metroTrains"])
        return [self jsonString:[self metroTrainsDictWithLineNo:[self str:p[@"lineNo"]] ?: @"01"]];
    if ([method isEqualToString:@"metroNearby"])
        return [self jsonString:[self metroNearbyDictWithLineNo:[self str:p[@"lineNo"]]
                                                       direction:[self str:p[@"direction"]]
                                                       stationNo:[self str:p[@"stationNo"]]]];
    if ([method isEqualToString:@"metroDistances"])
        return [self jsonString:[self metroDistancesDictWithLineNo:[self str:p[@"lineNo"]] ?: @"01"]];
    if ([method isEqualToString:@"metroStationNames"])
        return [self jsonString:[self metroStationNamesDictWithLineNo:[self str:p[@"lineNo"]] ?: @"01"]];

    /* 宜宾智轨：页面自带的 YibinArt 模块负责解析和估算，这里只返回原始数据 */
    if ([method isEqualToString:@"yibinTrains"])
        return [self yibinTrainsWithLineName:[self str:p[@"lineName"]]];
    if ([method isEqualToString:@"yibinSites"]) return [self yibinSites];

    /* 以下方法带 cityId（JS 已自动注入），当前 iOS 版统一走车来了接口 */
    NSString *cid = [self cidFromParams:p];
    if ([method isEqualToString:@"lines"]) return [self jsonString:[self searchKind:@"lines" key:[self str:p[@"key"]] cityId:cid]];
    if ([method isEqualToString:@"stations"]) return [self jsonString:[self searchKind:@"stations" key:[self str:p[@"key"]] cityId:cid]];
    if ([method isEqualToString:@"pois"]) return [self jsonString:[self searchKind:@"pois" key:[self str:p[@"key"]] cityId:cid]];
    if ([method isEqualToString:@"nearby"])
        return [self jsonString:[self nearbyDictWithCityId:cid
                                                       lat:[self dblv:p[@"lat"] def:0]
                                                       lng:[self dblv:p[@"lng"] def:0]
                                                     limit:[self intv:p[@"limit"] def:5]]];
    if ([method isEqualToString:@"nearbyPhysical"])
        return [self jsonString:[self nearbyPhysicalDictWithCityId:cid
                                                               lat:[self dblv:p[@"lat"] def:0]
                                                               lng:[self dblv:p[@"lng"] def:0]]];
    if ([method isEqualToString:@"detail"])
        return [self jsonString:[self detailDictWithLineId:[self str:p[@"lineId"]] cityId:cid]];
    if ([method isEqualToString:@"arrivals"])
        return [self jsonString:[self arrivalsArrayWithLineId:[self str:p[@"lineId"]]
                                                     station:[self dic:p[@"station"]] cityId:cid]];
    if ([method isEqualToString:@"stationStatus"])
        return [self jsonString:[self stationStatusDictWithLineId:[self str:p[@"lineId"]]
                                                         station:[self dic:p[@"station"]] cityId:cid]];
    if ([method isEqualToString:@"matrix"])
        return [self jsonString:[self matrixDictWithLineId:[self str:p[@"lineId"]]
                                                fromOrder:[self intv:p[@"fromOrder"] def:1]
                                                    window:[self intv:p[@"window"] def:10]
                                                    cityId:cid]];
    if ([method isEqualToString:@"transit"]) return [self jsonString:[self transitDictWithParams:p cityId:cid]];
    return nil;
}

- (void)handleAction:(NSString *)method args:(id)args {
    /* 说明：iOS 没有 Android 的前台常驻服务能力，盯站/下车提醒/心跳
       这些只在前台生效（后续可用 UNUserNotificationCenter 增强）。
       这里把无返回值动作都接住，避免 JS 侧报错；真正需要系统能力的
       先保持空实现或给出合理默认。 */
    if ([method isEqualToString:@"speak"]) {
        [self speak:CDActionText(args)];
    } else if ([method isEqualToString:@"note"]) {
        NSLog(@"[cdbus] note: %@", CDActionText(args));
    } else if ([method isEqualToString:@"setView"]) {
        /* 视图切换由 JS 自己处理，原生无需动作 */
    } else if ([method isEqualToString:@"exitApp"]) {
        /* iOS 没有「退到后台」的公开 API，交给用户按 Home */
    } else if ([method isEqualToString:@"setVolume"]) {
        /* 系统音量由 AVSpeechUtterance.volume 控制，在 speak 里处理 */
    } else if ([method isEqualToString:@"requestIgnoreBatteryOptimization"]) {
        /* iOS 无电池优化白名单概念 */
    } else if ([method isEqualToString:@"askNotificationPermission"]) {
        /* 申请通知权限（后续版本用于锁屏提醒） */
        dispatch_async(dispatch_get_main_queue(), ^{
            UNUserNotificationCenter *c = [UNUserNotificationCenter currentNotificationCenter];
            [c requestAuthorizationWithOptions:(UNAuthorizationOptionAlert |
                                               UNAuthorizationOptionSound |
                                               UNAuthorizationOptionBadge)
                            completionHandler:^(BOOL granted, NSError *e) {}];
        });
    } else if ([method isEqualToString:@"hotUpdateCheck"]) {
        [self hotUpdateCheck];
    } else if ([method isEqualToString:@"openApp"]) {
        [self openAppAsync:CDActionText(args)];
    } else if ([method isEqualToString:@"navigate"]) {
        [self handleNavigateAction:args];
    } else {
        /* 其余动作（startWatchService / startAlightService / 各类 test / 更新相关）
           iOS 端暂不实现系统级能力，静默接受即可。 */
    }
}

/* ============================================================
 * MARK: - 基础业务方法
 * ============================================================ */
- (NSString *)cidFromParams:(NSDictionary *)p {
    NSString *c = [self str:p[@"cityId"]];
    return c.length ? c : (self.cityId ?: @"007");
}

/* rpc city：调车来了城市定位，未覆盖地区映射到 mg-/xc- */
- (NSString *)opCity:(NSDictionary *)p {
    double lat = [self dblv:p[@"lat"] def:0];
    double lng = [self dblv:p[@"lng"] def:0];
    NSDictionary *info = @{ @"cityId": self.cityId, @"city": self.cityName,
                            @"covered": @YES, @"source": @"chelaile" };
    @try {
        info = [self assertCityWithLat:lat lng:lng];
    } @catch (NSException *e) {
        /* 定位服务不可用时退回默认城市，前端有兜底 */
    }
    return [self jsonString:info];
}

/* 城市识别：cdatasource/citylist?type=gpsRealtimeCity（无签名） */
- (NSDictionary *)assertCityWithLat:(double)lat lng:(double)lng {
    NSString *url = [NSString stringWithFormat:
        @"https://web.chelaile.net.cn/cdatasource/citylist"
        @"?type=gpsRealtimeCity&lat=%@&lng=%@&gpstype=wgs&s=android&v=3.80.0&src=webapp_default",
        CDFormat6(lat), CDFormat6(lng)];
    NSString *raw = [self httpGet:url referer:nil ua:kBusUA];
    NSDictionary *root = [self parseJSONText:[self extractJSONObjectString:raw]];
    NSDictionary *data = [self dic:root[@"data"]];
    NSDictionary *city = [self dic:data[@"gpsRealtimeCity"]];
    if (!city.count) CDThrow(@"城市定位服务不可用");
    NSString *officialId = [self str:city[@"cityId"]];
    NSString *officialName = [self str:city[@"cityName"]];

    NSString *nodeId = [self normalizeCityId:officialId];
    if (nodeId.length) {
        return @{ @"cityId": nodeId, @"city": [self cityNameOfId:nodeId],
                  @"covered": @YES, @"source": @"chelaile" };
    }
    /* 未覆盖地区：凉山→西昌，其他市州→掌上公交占位 */
    NSArray *uncovered = @[@"德阳", @"广元", @"广安", @"甘孜", @"阿坝", @"凉山", @"西昌"];
    for (NSString *name in uncovered) {
        if (officialName.length && [officialName rangeOfString:name].location != NSNotFound) {
            if ([name isEqualToString:@"凉山"] || [name isEqualToString:@"西昌"]) {
                return @{ @"cityId": @"xc-", @"city": @"西昌", @"covered": @YES,
                          @"source": @"xichang", @"transitOnly": @YES };
            }
            NSString *mgId = [NSString stringWithFormat:@"mg-%@", @"德阳"/*占位*/];
            if ([name isEqualToString:@"德阳"]) mgId = @"mg-deyang";
            else if ([name isEqualToString:@"广元"]) mgId = @"mg-guangyuan";
            else if ([name isEqualToString:@"广安"]) mgId = @"mg-guangan";
            else if ([name isEqualToString:@"甘孜"]) mgId = @"mg-ganzi";
            else if ([name isEqualToString:@"阿坝"]) mgId = @"mg-aba";
            return @{ @"cityId": mgId, @"city": officialName, @"covered": @YES,
                      @"source": @"mygolbs" };
        }
    }
    CDThrow(@"城市定位服务未返回所属城市");
    return @{};
}

- (NSString *)normalizeCityId:(NSString *)raw {
    NSString *id = [raw stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
    if ([id isEqualToString:@"557"]) return @"11004";
    for (NSArray *e in [self cityTableEntries]) {
        if ([e[0] isEqualToString:id]) return id;
    }
    return @"";
}

- (NSString *)cityNameOfId:(NSString *)ident {
    for (NSArray *e in [self cityTableEntries]) {
        if ([e[0] isEqualToString:ident]) return e[1];
    }
    return ident ?: @"成都";
}

/* citytable：车来了节点 + 未覆盖占位（被掌上公交覆盖的剔除）+ 西昌 */
- (NSString *)opCityTable {
    NSMutableArray *kept = [NSMutableArray array];
    for (NSArray *e in [self cityTableEntries]) {
        NSMutableDictionary *item = [NSMutableDictionary dictionaryWithDictionary:@{
            @"cityId": e[0], @"name": e[1], @"group": e[2],
            @"level": ([e[0] length] <= 3 ? @"city" : @"county"), @"covered": @YES }];
        [kept addObject:item];
    }
    /* 未覆盖市州：德阳/广元/广安/甘孜/阿坝由掌上公交补，凉山转西昌 */
    NSArray *uncovered = @[
        @[@"德阳", @"德阳市区暂无实时数据；广汉可用", @"135"],
        @[@"广元", @"广元全市暂无实时数据", @""],
        @[@"广安", @"广安市区暂无实时数据；岳池可用", @"399"],
        @[@"阿坝", @"阿坝州全域暂无实时数据", @""],
        @[@"甘孜", @"康定暂无数据；道孚、甘孜县可用", @"369"],
        @[@"凉山", @"凉山州全域暂无实时数据", @""],
    ];
    for (NSArray *e in uncovered) {
        NSString *name = e[0];
        if ([name isEqualToString:@"凉山"]) {
            [kept addObject:@{ @"cityId": @"xc-", @"name": @"凉山", @"covered": @YES,
                               @"source": @"xichang", @"level": @"city",
                               @"transitOnly": @YES,
                               @"note": @"州府西昌 · 有实时车辆 · 无线路搜索" }];
            continue;
        }
        NSMutableDictionary *item = [NSMutableDictionary dictionaryWithDictionary:@{
            @"cityId": [NSNull null], @"name": name, @"group": name,
            @"level": @"city", @"covered": @NO, @"note": e[1] }];
        if ([e[2] length]) {
            item[@"fallback"] = e[2];
            item[@"fallbackName"] = [self cityNameOfId:e[2]];
        }
        [kept addObject:item];
    }
    /* 掌上公交补充城市 */
    NSArray *mg = @[@[@"mg-deyang", @"德阳"], @[@"mg-guangyuan", @"广元"],
                    @[@"mg-guangan", @"广安"], @[@"mg-ganzi", @"甘孜"], @[@"mg-aba", @"阿坝"]];
    for (NSArray *e in mg) {
        [kept addObject:@{ @"cityId": e[0], @"name": e[1], @"covered": @YES,
                           @"source": @"mygolbs", @"level": @"city" }];
    }
    return [self jsonString:kept];
}

- (NSArray<NSArray *> *)cityTableEntries {
    return @[
        @[@"007", @"成都", @"成都"], @[@"371", @"自贡", @"自贡"],
        @[@"192", @"攀枝花", @"攀枝花"], @[@"344", @"泸州", @"泸州"],
        @[@"133", @"绵阳", @"绵阳"], @[@"609", @"遂宁", @"遂宁"],
        @[@"130", @"内江", @"内江"], @[@"191", @"乐山", @"乐山"],
        @[@"526", @"南充", @"南充"], @[@"193", @"宜宾", @"宜宾"],
        @[@"320", @"达州", @"达州"], @[@"194", @"雅安", @"雅安"],
        @[@"282", @"巴中", @"巴中"], @[@"263", @"资阳", @"资阳"],
        @[@"271", @"都江堰", @"成都"], @[@"516", @"崇州", @"成都"],
        @[@"11054", @"彭州", @"成都"], @[@"11057", @"简阳", @"成都"],
        @[@"11043", @"温江", @"成都"], @[@"11051", @"双流", @"成都"],
        @[@"135", @"广汉", @"德阳"], @[@"136", @"江油", @"绵阳"],
        @[@"523", @"隆昌", @"内江"], @[@"272", @"荣县", @"自贡"],
        @[@"11004", @"仁寿", @"眉山"], @[@"547", @"荥经", @"雅安"],
        @[@"399", @"岳池", @"广安"], @[@"369", @"道孚", @"甘孜"],
        @[@"291", @"甘孜县", @"甘孜"],
    ];
}

- (NSString *)opLocation {
    CLLocation *c = self.lastFix;
    NSDictionary *r = c ? @{
        @"lat": @(c.coordinate.latitude), @"lng": @(c.coordinate.longitude),
        @"accuracy": @(c.horizontalAccuracy), @"stale": @NO,
        @"provider": @"gps", @"elapsedMs": @0
    } : @{ @"lat": @0, @"lng": @0, @"stale": @YES, @"provider": @"none" };
    return [self jsonString:r];
}

/* ============================================================
 * MARK: - 网络底层：同步 GET / 签名 / AES 解密
 * ============================================================ */
- (NSString *)urlEncode:(NSString *)s {
    NSString *allowed = @"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~";
    NSString *enc = [s ?: @"" stringByAddingPercentEncodingWithAllowedCharacters:
                     [NSCharacterSet characterSetWithCharactersInString:allowed]] ?: @"";
    /* Java URLEncoder 把空格编成 +，这里对齐 */
    return [enc stringByReplacingOccurrencesOfString:@"%20" withString:@"+"];
}

/* 同步 GET：handleRpc 已在后台 GCD 线程，可阻塞等待。
   NSURLSession 默认自动解压 gzip，无需手动处理。 */
- (NSString *)httpGet:(NSString *)urlString referer:(NSString *)referer ua:(NSString *)ua {
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlString]];
    [req setHTTPMethod:@"GET"];
    [req setValue:(ua ?: kBusUA) forHTTPHeaderField:@"User-Agent"];
    [req setValue:@"1" forHTTPHeaderField:@"xweb_xhr"];
    [req setValue:@"text" forHTTPHeaderField:@"Content-Type"];
    [req setValue:@"*/*" forHTTPHeaderField:@"Accept"];
    [req setValue:(referer ?: kBusReferer) forHTTPHeaderField:@"Referer"];
    [req setValue:@"zh-CN,zh;q=0.9" forHTTPHeaderField:@"Accept-Language"];
    [req setTimeoutInterval:15];

    dispatch_semaphore_t sema = dispatch_semaphore_create(0);
    __block NSData *gotData = nil;
    __block NSError *gotErr = nil;
    __block NSInteger status = 0;
    NSURLSession *session = [NSURLSession sharedSession];
    [[session dataTaskWithRequest:req completionHandler:^(NSData *d, NSURLResponse *resp, NSError *e) {
        gotData = d; gotErr = e;
        status = [resp isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)resp).statusCode : 0;
        dispatch_semaphore_signal(sema);
    }] resume];
    dispatch_semaphore_wait(sema, DISPATCH_TIME_FOREVER);
    if (gotErr) CDThrow(gotErr.localizedDescription ?: @"网络请求失败");
    if (status >= 400) CDThrow([NSString stringWithFormat:@"HTTP %ld", (long)status]);
    if (!gotData || !gotData.length) CDThrow(@"响应为空");
    NSString *text = [[NSString alloc] initWithData:gotData encoding:NSUTF8StringEncoding];
    if (!text) CDThrow(@"响应编码异常");
    return text;
}

/* 同步 POST JSON：宜宾智轨公开接口不需要车来了签名 */
- (NSDictionary *)httpPostJSON:(NSString *)urlString body:(NSDictionary *)body {
    BOOL isYibin = [urlString hasPrefix:kYibinBase];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:urlString]];
    [req setHTTPMethod:@"POST"];
    [req setValue:@"application/json; charset=utf-8" forHTTPHeaderField:@"Content-Type"];
    [req setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    [req setValue:@"CdBus-YibinArt/1.0" forHTTPHeaderField:@"User-Agent"];
    [req setTimeoutInterval:12];
    NSData *jsonBody = [NSJSONSerialization dataWithJSONObject:(body ?: @{}) options:0 error:nil];
    [req setHTTPBody:(jsonBody ?: [NSData data])];

    dispatch_semaphore_t sema = dispatch_semaphore_create(0);
    __block NSData *gotData = nil;
    __block NSError *gotErr = nil;
    __block NSInteger status = 0;
    NSURLSession *session = [NSURLSession sharedSession];
    [[session dataTaskWithRequest:req completionHandler:^(NSData *d, NSURLResponse *resp, NSError *e) {
        gotData = d; gotErr = e;
        status = [resp isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)resp).statusCode : 0;
        dispatch_semaphore_signal(sema);
    }] resume];
    dispatch_semaphore_wait(sema, DISPATCH_TIME_FOREVER);
    if (gotErr) CDThrow(gotErr.localizedDescription ?: @"网络请求失败");
    if (status != 200) CDThrow([NSString stringWithFormat:@"%@ HTTP %ld",
                                isYibin ? @"宜宾智轨接口" : @"接口", (long)status]);
    id obj = [NSJSONSerialization JSONObjectWithData:(gotData ?: [NSData data]) options:0 error:nil];
    if (![obj isKindOfClass:[NSDictionary class]]) CDThrow(@"接口返回异常");
    NSDictionary *res = (NSDictionary *)obj;
    if (isYibin) {
        if (res[@"status"] != nil && [res[@"status"] intValue] != 0) CDThrow(@"宜宾智轨接口返回失败");
        if ([res[@"success"] respondsToSelector:@selector(boolValue)] && ![res[@"success"] boolValue]) {
            CDThrow(@"宜宾智轨接口返回失败");
        }
    }
    return res;
}

/* 宜宾智轨原始车辆：页面 YibinArt.prepareTrains 会按站的经纬度换算位置 */
- (NSString *)yibinTrainsWithLineName:(NSString *)lineName {
    NSString *name = lineName ?: @"";
    NSDictionary *res = [self httpPostJSON:
        [kYibinBase stringByAppendingString:@"/realTimeTram/v1/getTramStatus"]
                                     body:@{ @"lineName": name }];
    id data = res[@"data"];
    NSArray *trams = nil;
    if ([data isKindOfClass:[NSArray class]]) {
        trams = (NSArray *)data;
    } else if ([data isKindOfClass:[NSString class]]) {
        NSData *d = [(NSString *)data dataUsingEncoding:NSUTF8StringEncoding];
        id parsed = [NSJSONSerialization JSONObjectWithData:(d ?: [NSData data]) options:0 error:nil];
        if ([parsed isKindOfClass:[NSArray class]]) trams = (NSArray *)parsed;
    }
    if (!trams) CDThrow(@"宜宾智轨车辆响应 data 不是数组");
    long long now = CDEpochMs();
    return [self jsonString:@{ @"source": @"yibin-art", @"lineNo": name,
        @"lineName": name, @"trains": trams, @"trams": trams, @"count": @(trams.count),
        @"updatedAt": @(now), @"staleAfterSeconds": @120 }];
}

/* 宜宾智轨线路/站序：返回 querySites 的 data.lineInfo 原始结构 */
- (NSString *)yibinSites {
    NSDictionary *res = [self httpPostJSON:
        [kYibinBase stringByAppendingString:@"/travel/v2/querySites"] body:@{}];
    id data = res[@"data"];
    id lineInfo = [data isKindOfClass:[NSDictionary class]] ? ((NSDictionary *)data)[@"lineInfo"] : nil;
    if (![lineInfo isKindOfClass:[NSArray class]]) CDThrow(@"宜宾智轨站序响应缺少 lineInfo");
    long long now = CDEpochMs();
    return [self jsonString:@{ @"source": @"yibin-art", @"lineInfo": lineInfo,
        @"count": @([(NSArray *)lineInfo count]), @"updatedAt": @(now), @"cached": @NO }];
}

/* 取第一个完整 JSON 对象（跳过 **YGKJ... 广告前缀），处理字符串内括号 */
- (NSString *)extractJSONObjectString:(NSString *)raw {
    NSRange first = [raw rangeOfString:@"{"];
    if (first.location == NSNotFound) {
        CDThrow([NSString stringWithFormat:@"响应不是 JSON：%@", [raw substringToIndex:MIN(80, raw.length)]]);
    }
    int depth = 0;
    BOOL inStr = NO, esc = NO;
    for (NSUInteger i = first.location; i < raw.length; i++) {
        unichar ch = [raw characterAtIndex:i];
        if (inStr) {
            if (esc) esc = NO;
            else if (ch == '\\') esc = YES;
            else if (ch == '"') inStr = NO;
            continue;
        }
        if (ch == '"') inStr = YES;
        else if (ch == '{') depth++;
        else if (ch == '}') {
            depth--;
            if (depth == 0) return [raw substringWithRange:NSMakeRange(first.location, i - first.location + 1)];
        }
    }
    CDThrow(@"响应 JSON 被截断");
    return @"{}";
}

/* AES-256-ECB / PKCS7 解密 encryptResult */
- (NSString *)aesDecryptBase64:(NSString *)base64 {
    NSData *cipher = [[NSData alloc] initWithBase64EncodedString:base64 options:
                      NSDataBase64DecodingIgnoreUnknownCharacters];
    if (!cipher) CDThrow(@"密文解码失败");
    NSData *keyData = [kAESKey dataUsingEncoding:NSUTF8StringEncoding];
    size_t outSize = cipher.length + kCCBlockSizeAES128;
    NSMutableData *out = [NSMutableData dataWithLength:outSize];
    size_t moved = 0;
    CCCryptorStatus st = CCCrypt(kCCDecrypt, kCCAlgorithmAES,
                                 kCCOptionECBMode | kCCOptionPKCS7Padding,
                                 keyData.bytes, keyData.length, NULL,
                                 cipher.bytes, cipher.length,
                                 out.mutableBytes, outSize, &moved);
    if (st != kCCSuccess) CDThrow([NSString stringWithFormat:@"AES 解密失败 (%d)", (int)st]);
    out.length = moved;
    NSString *json = [[NSString alloc] initWithData:out encoding:NSUTF8StringEncoding];
    if (!json) CDThrow(@"解密结果编码异常");
    return json;
}

/* 按顺序构造签名参数：BASE + cityId + localCityId + extra（extra 中同名 key 原位覆盖） */
- (NSArray<NSURLQueryItem *> *)buildParamsCityId:(NSString *)cityId extra:(NSArray<NSURLQueryItem *> *)extra {
    NSMutableArray *items = [NSMutableArray arrayWithArray:CDBaseParams()];
    [items addObject:QI(@"cityId", cityId)];
    [items addObject:QI(@"localCityId", cityId)];
    for (NSURLQueryItem *it in extra ?: @[]) {
        NSUInteger idx = NSNotFound;
        for (NSUInteger i = 0; i < items.count; i++) {
            NSURLQueryItem *cur = (NSURLQueryItem *)items[i];
            if ([cur.name isEqualToString:it.name]) { idx = i; break; }
        }
        if (idx == NSNotFound) [items addObject:it];
        else items[idx] = it;
    }
    return items;
}

/* 车来了签名：MD5(按序拼接 "k"="v" & … + SALT)，cryptoSign 本身不参与 */
- (NSString *)signParams:(NSArray<NSURLQueryItem *> *)items {
    NSMutableString *sb = [NSMutableString string];
    for (NSURLQueryItem *it in items) {
        if (sb.length) [sb appendString:@"&"];
        [sb appendFormat:@"\"%@\"=\"%@\"", it.name, it.value ?: @""];
    }
    [sb appendString:kSalt];
    return [self md5:sb];
}

- (NSString *)md5:(NSString *)s {
    const char *c = [s UTF8String];
    unsigned char d[16];
    CC_MD5(c, (CC_LONG)strlen(c), d);
    NSMutableString *out = [NSMutableString stringWithCapacity:32];
    for (int i = 0; i < 16; i++) [out appendFormat:@"%02x", d[i]];
    return out;
}

/* 车来了统一调用：带 3 次重试，返回解密后的 data 字典 */
- (NSDictionary *)busCallBase:(NSString *)base endpoint:(NSString *)endpoint
                      cityId:(NSString *)cityId extra:(NSArray<NSURLQueryItem *> *)extra {
    NSArray *items = [self buildParamsCityId:cityId extra:extra];
    NSString *sign = [self signParams:items];
    NSMutableArray *queryItems = [NSMutableArray arrayWithArray:items];
    [queryItems addObject:QI(@"cryptoSign", sign)];

    NSMutableString *qs = [NSMutableString string];
    for (NSURLQueryItem *it in queryItems) {
        if (qs.length) [qs appendString:@"&"];
        [qs appendFormat:@"%@=%@", [self urlEncode:it.name], [self urlEncode:it.value ?: @""]];
    }
    NSString *url = [NSString stringWithFormat:@"%@%@?%@", base, endpoint, qs];

    NSError *lastErr = nil;
    for (int attempt = 0; attempt < 3; attempt++) {
        @try {
            NSString *raw = [self httpGet:url referer:nil ua:kBusUA];
            NSDictionary *envelope = [self parseJSONText:[self extractJSONObjectString:raw]];
            NSDictionary *jsonr = [self dic:envelope[@"jsonr"]];
            if (!jsonr.count) CDThrow(@"接口返回异常");
            NSString *status = [self str:jsonr[@"status"]];
            if (status.length && ![status isEqualToString:@"00"] &&
                ![status isEqualToString:@"0"] && ![status isEqualToString:@"0000"]) {
                NSString *em = [self str:jsonr[@"errmsg"]];
                CDThrow(em.length ? em : [NSString stringWithFormat:@"接口状态 %@", status]);
            }
            NSDictionary *data = [self dic:jsonr[@"data"]];
            NSString *encrypted = [self str:data[@"encryptResult"]];
            if (encrypted.length) return [self parseJSONText:[self aesDecryptBase64:encrypted]];
            return data ?: @{};
        } @catch (NSException *e) {
            lastErr = [NSError errorWithDomain:@"CDBus" code:-1 userInfo:@{NSLocalizedDescriptionKey: e.reason ?: e.name}];
            NSString *msg = e.reason ?: @"";
            if ([msg rangeOfString:@"无结果"].location != NSNotFound ||
                [msg rangeOfString:@"没有"].location != NSNotFound) break;
            if (attempt < 2) [NSThread sleepForTimeInterval:0.4 * (attempt + 1)];
        }
    }
    CDThrow(lastErr.localizedDescription ?: @"接口请求失败");
    return @{};
}

- (NSDictionary *)busCall:(NSString *)endpoint cityId:(NSString *)cityId extra:(NSArray<NSURLQueryItem *> *)extra {
    return [self busCallBase:kBusBase endpoint:endpoint cityId:cityId extra:extra];
}

/* 地铁公开接口：明文 JSON，无需签名；取第一个 JSON 对象 */
- (NSDictionary *)metroGet:(NSString *)path {
    NSString *url = [NSString stringWithFormat:@"%@%@", kMetroBase, path];
    NSString *raw = [self httpGet:url
                          referer:@"https://app.cdmetro.chengdurail.cn/op/page/"
                               ua:@"Mozilla/5.0 (Linux; Android 13; 2211133C) AppleWebKit/537.36 "
                                  @"(KHTML, like Gecko) Version/4.0 Chrome/120 Mobile Safari/537.36"];
    return [self parseJSONText:[self extractJSONObjectString:raw]];
}

/* ============================================================
 * MARK: - 车来了业务
 * ============================================================ */
/* query!nSearch → lines / stations / pois，过滤 subwayV2==1 */
- (NSArray *)searchKind:(NSString *)kind key:(NSString *)key cityId:(NSString *)cityId {
    NSDictionary *data = [self busCall:@"query!nSearch.action" cityId:cityId
                                 extra:@[ QI(@"key", key ?: @""), QI(@"supportPhyStn", @"true") ]];
    NSDictionary *result = [self dic:data[@"result"]];
    NSMutableArray *out = [NSMutableArray array];
    if ([kind isEqualToString:@"lines"]) {
        for (id obj in [self arr:result[@"lines"]]) {
            NSDictionary *ln = [self dic:obj];
            if ([self intv:ln[@"subwayV2"] def:0] == 1) continue;
            NSString *name = [self str:ln[@"name"]];
            if ([name hasPrefix:@"地铁"]) continue;
            [out addObject:@{
                @"lineId": [self str:ln[@"lineId"]], @"name": name,
                @"direction": @([self intv:ln[@"direction"] def:0]),
                @"startSn": [self str:ln[@"startSn"]], @"endSn": [self str:ln[@"endSn"]],
                @"firstTime": [self str:ln[@"firstTime"]], @"lastTime": [self str:ln[@"lastTime"]],
            }];
        }
    } else if ([kind isEqualToString:@"stations"]) {
        for (id obj in [self arr:result[@"stations"]]) {
            NSDictionary *st = [self dic:obj];
            if ([self intv:st[@"subwayV2"] def:0] == 1) continue;
            NSString *name = [self str:st[@"sn"]];
            if (!name.length) continue;
            [out addObject:@{
                @"stationId": [self str:st[@"sId"]], @"name": name,
                @"lat": @([self dblv:st[@"lat"] def:0]), @"lng": @([self dblv:st[@"lng"] def:0]),
                @"distance": @([self dblv:st[@"distance"] def:0]),
            }];
        }
    } else { /* pois */
        for (id obj in [self arr:result[@"pois"]]) {
            NSDictionary *po = [self dic:obj];
            NSString *name = [self str:po[@"sn1"]];
            if (!name.length) name = [self str:po[@"sn"]];
            if (!name.length) continue;
            NSString *addr = [self str:po[@"sn1Address"]];
            if (!addr.length) addr = [self str:po[@"address"]];
            [out addObject:@{
                @"name": name, @"address": addr,
                @"lat": @([self dblv:po[@"lat"] def:0]), @"lng": @([self dblv:po[@"lng"] def:0]),
            }];
        }
    }
    return out;
}

/* 附近站点首页：stop!homePageInfo.action */
- (NSDictionary *)nearbyDictWithCityId:(NSString *)cityId lat:(double)lat lng:(double)lng limit:(int)limit {
    NSString *la = [self strOfDouble:lat], *ln = [self strOfDouble:lng];
    NSDictionary *data = [self busCall:@"stop!homePageInfo.action" cityId:cityId extra:@[
        QI(@"type", @"1"), QI(@"act", @"2"), QI(@"lat", la), QI(@"lng", ln),
        QI(@"geo_lat", la), QI(@"geo_lng", ln),
    ]];
    NSMutableArray *arrivals = [NSMutableArray array];
    for (id obj in [self arr:data[@"lines"]]) {
        NSDictionary *entry = [self dic:obj];
        NSDictionary *target = [self dic:entry[@"targetStation"]];
        NSDictionary *state = [self dic:entry[@"stnState"]];
        if (!target.count || !state.count) continue;
        int stationsAway = MAX(0, [self intv:target[@"order"] def:0] - [self intv:state[@"order"] def:0]);
        NSDictionary *line = [self dic:entry[@"line"]];
        int eta = [self intv:state[@"travelTime"] def:-1];
        [arrivals addObject:@{
            @"stationId": [self str:target[@"sId"]], @"stationName": [self str:target[@"sn"]],
            @"stationOrder": @([self intv:target[@"order"] def:0]),
            @"lineId": [self str:line[@"lineId"]], @"lineName": [self str:line[@"name"]],
            @"firstTime": [self str:line[@"firstTime"]], @"lastTime": [self str:line[@"lastTime"]],
            @"preStartTime": [self str:entry[@"preStartTime"]],
            @"preArrivalTime": [self str:entry[@"preArrivalTime"]],
            @"toward": [self str:line[@"endSn"]],
            @"stationsAway": @(stationsAway),
            @"etaSeconds": (eta > 0 ? @(eta) : [NSNull null]),
            @"arrived": @(stationsAway == 0),
        }];
    }
    NSMutableArray *stops = [NSMutableArray array];
    for (id obj in [self arr:data[@"nearSts"]]) {
        NSDictionary *st = [self dic:obj];
        NSMutableArray *names = [NSMutableArray array];
        for (id n in [self arr:st[@"lineNameList"]]) [names addObject:[self str:n]];
        NSString *sid = [self str:st[@"sId"]];
        NSMutableArray *own = [NSMutableArray array];
        for (NSDictionary *a in arrivals) {
            if ([[self str:a[@"stationId"]] isEqualToString:sid]) [own addObject:a];
        }
        [stops addObject:@{
            @"stationId": sid, @"name": [self str:st[@"sn"]],
            @"distanceMeters": @([self intv:st[@"distance"] def:0]),
            @"lineNames": [self str:st[@"lineNames"]],
            @"lineNameList": names,
            @"namesakeStSize": @([self intv:st[@"namesakeStSize"] def:0]),
            @"dispLineSize": @([self intv:st[@"dispLineSize"] def:0]),
            @"sortPolicy": [self str:st[@"sortPolicy"]],
            @"hasBusInfo": @([self boolv:st[@"hasBusInfo"]]),
            @"lat": @([self dblv:st[@"lat"] def:0]), @"lng": @([self dblv:st[@"lng"] def:0]),
            @"arrivals": own,
        }];
    }
    /* limit 不截断：nearSts 已是服务端排好序的官方首页站点 */
    (void)limit;
    return @{ @"stops": stops, @"allArrivals": arrivals };
}

/* 附近物理站台：stop!nearPhysicalStns.action */
- (NSDictionary *)nearbyPhysicalDictWithCityId:(NSString *)cityId lat:(double)lat lng:(double)lng {
    NSString *la = [self strOfDouble:lat], *ln = [self strOfDouble:lng];
    NSDictionary *data = [self busCall:@"stop!nearPhysicalStns.action" cityId:cityId extra:@[
        QI(@"lat", la), QI(@"lng", ln), QI(@"geo_lat", la), QI(@"geo_lng", ln),
    ]];
    NSMutableArray *list = [NSMutableArray array];
    for (id obj in [self arr:data[@"nearStations"]]) {
        NSDictionary *st = [self dic:obj];
        NSString *pid = [self str:st[@"physicalStId"]];
        if (!pid.length) {
            pid = [NSString stringWithFormat:@"%@@%@,%@", [self str:st[@"sId"]], la, ln];
        }
        [list addObject:@{
            @"physicalStId": pid, @"stationId": [self str:st[@"sId"]],
            @"name": [self str:st[@"sn"]],
            @"lat": @([self dblv:st[@"lat"] def:0]), @"lng": @([self dblv:st[@"lng"] def:0]),
            @"distanceMeters": @([self intv:st[@"distance"] def:-1]),
            @"namesakeStId": [self str:st[@"namesakeStId"]],
        }];
    }
    return @{
        @"stops": list,
        @"userLat": (data[@"userLat"] && data[@"userLat"] != [NSNull null] ? data[@"userLat"] : @(lat)),
        @"userLng": (data[@"userLng"] && data[@"userLng"] != [NSNull null] ? data[@"userLng"] : @(lng)),
    };
}

/* 线路详情 + 站点表：line!encryptedLineDetail.action（AES 解密） */
- (NSDictionary *)detailDictWithLineId:(NSString *)lineId cityId:(NSString *)cityId {
    NSDictionary *data = [self busCall:@"line!encryptedLineDetail.action" cityId:cityId extra:@[
        QI(@"lineId", lineId ?: @""), QI(@"lat", @""), QI(@"lng", @""),
        QI(@"geo_lat", @""), QI(@"geo_lng", @""),
    ]];
    NSDictionary *line = [self dic:data[@"line"]];
    NSArray *rawStations = [self arr:data[@"stations"]];
    BOOL loop = NO;
    NSUInteger loopLen = rawStations.count;
    if (loopLen >= 3) {
        NSString *firstId = [self str:[self dic:rawStations[0]][@"sId"]];
        NSString *lastId = [self str:[self dic:rawStations[loopLen - 1]][@"sId"]];
        loop = firstId.length && [firstId isEqualToString:lastId];
    }
    NSMutableArray *stations = [NSMutableArray array];
    for (id obj in rawStations) {
        NSDictionary *st = [self dic:obj];
        int specialType = [self intv:st[@"specialType"] def:0];
        int rawOrder = [self intv:st[@"order"] def:0];
        BOOL suspended = (specialType == 2 || rawOrder >= 999);
        NSInteger realOrder = (st[@"specialOrder"] && st[@"specialOrder"] != [NSNull null])
            ? [self intv:st[@"specialOrder"] def:rawOrder] : rawOrder;
        [stations addObject:@{
            @"stationId": [self str:st[@"sId"]], @"order": @(realOrder), @"rawOrder": @(rawOrder),
            @"name": [self str:st[@"sn"]],
            @"lat": @([self dblv:st[@"wgsLat"] def:0]), @"lng": @([self dblv:st[@"wgsLng"] def:0]),
            @"suspended": @(suspended),
            @"specialLabel": (suspended ? [self str:st[@"specialLabel"]] : @""),
            @"specialNote": (suspended ? [self str:st[@"fakeDesc"]] : @""),
            @"loop": @(loop), @"loopLen": @(loopLen),
        }];
    }
    NSString *retLineId = [self str:line[@"lineId"]];
    if (!retLineId.length) retLineId = lineId ?: @"";
    return @{
        @"lineId": retLineId, @"name": [self str:line[@"name"]],
        @"startSn": [self str:line[@"startSn"]], @"endSn": [self str:line[@"endSn"]],
        @"firstTime": [self str:line[@"firstTime"]], @"lastTime": [self str:line[@"lastTime"]],
        @"price": [self str:line[@"price"]],
        @"depDesc": [self str:data[@"depDesc"]],
        @"depIntervalM": @([self intv:data[@"depIntervalM"] def:-1]),
        @"departLeft": @([self llongv:data[@"departLeft"] def:0]),
        @"departRight": @([self llongv:data[@"departRight"] def:0]),
        @"intervalLeft": @([self intv:data[@"intervalLeft"] def:-1]),
        @"intervalRight": @([self intv:data[@"intervalRight"] def:-1]),
        @"preArrivalTime": [self str:data[@"preArrivalTime"]],
        @"stations": stations,
    };
}

/* busDetail 请求公共参数 */
- (NSArray<NSURLQueryItem *> *)busDetailExtraForLineId:(NSString *)lineId station:(NSDictionary *)station {
    int order = [self intv:station[@"order"] def:0];
    NSString *orderStr = [NSString stringWithFormat:@"%d", order];
    NSString *la = [self strOfDouble:[self dblv:station[@"lat"] def:0]];
    NSString *ln = [self strOfDouble:[self dblv:station[@"lng"] def:0]];
    return @[
        QI(@"cshow", @"busDetail"), QI(@"specail", @"0"), QI(@"specialType", @"undefined"),
        QI(@"lineId", lineId ?: @""), QI(@"targetOrder", orderStr),
        QI(@"specialTargetOrder", orderStr), QI(@"stationId", [self str:station[@"stationId"]]),
        QI(@"lat", la), QI(@"lng", ln), QI(@"geo_lat", la), QI(@"geo_lng", ln),
        QI(@"userId", @""), QI(@"h5Id", @""), QI(@"unionId", @""),
        QI(@"accountId", @""), QI(@"secret", @""),
    ];
}

/* 从 busDetail 响应构造到站车辆数组（arrivals 与 stationStatus 复用） */
- (NSArray *)busesFromBusDetail:(NSDictionary *)data lineId:(NSString *)lineId
                        station:(NSDictionary *)station {
    int order = [self intv:station[@"order"] def:0];
    NSMutableArray *behind = [NSMutableArray array];   /* 环线上已过站的车辆序 */
    NSMutableArray *list = [NSMutableArray array];
    for (id obj in [self arr:data[@"buses"]]) {
        NSDictionary *bus = [self dic:obj];
        double distance = [self dblv:bus[@"distanceToWaitStn"] def:-1];
        int busOrder = [self intv:bus[@"order"] def:0];
        if (distance < 0) {
            if (busOrder > 0) [behind addObject:@(busOrder)];
            continue;
        }
        NSDictionary *travel = @{};
        for (id t in [self arr:bus[@"travels"]]) { travel = [self dic:t]; break; }
        int eta = [self intv:travel[@"travelTime"] def:-1];
        id arrivalVal = (travel[@"arrivalTime"] && travel[@"arrivalTime"] != [NSNull null])
            ? travel[@"arrivalTime"] : [NSNull null];
        [list addObject:@{
            @"busId": [self str:bus[@"busId"]], @"plate": [self str:bus[@"licence"]],
            @"order": @(busOrder),
            @"lat": @([self dblv:bus[@"lat"] def:0]), @"lng": @([self dblv:bus[@"lng"] def:0]),
            @"stationsAway": @(MAX(0, order - busOrder)),
            @"distanceMeters": @((int)round(distance)),
            @"etaSeconds": (eta > 0 ? @(eta) : [NSNull null]),
            @"arrivalAt": arrivalVal,
        }];
    }
    [list sortUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
        int sa = [self intv:a[@"stationsAway"] def:0];
        int sb = [self intv:b[@"stationsAway"] def:0];
        if (sa < sb) return NSOrderedAscending;
        if (sa > sb) return NSOrderedDescending;
        return NSOrderedSame;
    }];
    NSMutableArray *out = [NSMutableArray arrayWithArray:list];
    /* 环线兜底：本站前方无车时按绕环距离找最近一辆 */
    if (out.count == 0 && [self boolv:station[@"loop"]] && behind.count) {
        int loopLen = [self intv:station[@"loopLen"] def:0];
        if (loopLen > 1 && order > 0) {
            int bestOrder = 0, bestAway = INT_MAX;
            for (NSNumber *n in behind) {
                int bo = n.intValue;
                int away = ((order - bo) % loopLen + loopLen) % loopLen;
                if (away == 0) away = loopLen;
                if (away < bestAway) { bestAway = away; bestOrder = bo; }
            }
            if (bestOrder > 0) {
                [out addObject:@{
                    @"busId": @"", @"plate": @"", @"order": @(bestOrder),
                    @"stationsAway": @(bestAway), @"distanceMeters": @(-1),
                    @"etaSeconds": [NSNull null], @"arrivalAt": [NSNull null],
                    @"wrapped": @YES,
                }];
            }
        }
    }
    return out;
}

- (NSArray *)arrivalsArrayWithLineId:(NSString *)lineId station:(NSDictionary *)station cityId:(NSString *)cityId {
    NSDictionary *data = [self busCall:@"line!encryptedBusDetail.action" cityId:cityId
                                 extra:[self busDetailExtraForLineId:lineId station:station]];
    return [self busesFromBusDetail:data lineId:lineId station:station];
}

- (NSDictionary *)stationStatusDictWithLineId:(NSString *)lineId station:(NSDictionary *)station cityId:(NSString *)cityId {
    NSDictionary *data = [self busCall:@"line!encryptedBusDetail.action" cityId:cityId
                                 extra:[self busDetailExtraForLineId:lineId station:station]];
    return @{
        @"depDesc": [self str:data[@"depDesc"]],
        @"preArrivalTime": [self str:data[@"preArrivalTime"]],
        @"departLeft": @([self llongv:data[@"departLeft"] def:0]),
        @"departRight": @([self llongv:data[@"departRight"] def:0]),
        @"depIntervalM": @([self intv:data[@"depIntervalM"] def:-1]),
        @"intervalLeft": @([self intv:data[@"intervalLeft"] def:-1]),
        @"intervalRight": @([self intv:data[@"intervalRight"] def:-1]),
        @"preStartTime": [self str:data[@"preStartTime"]],
        @"predictionText": [self str:data[@"predictionText"]],
        @"buses": [self busesFromBusDetail:data lineId:lineId station:station],
    };
}

/* 单车逐站时间矩阵：对窗口内每站并发查 arrivals 后按 busId 串联 */
- (NSDictionary *)matrixDictWithLineId:(NSString *)lineId fromOrder:(int)fromOrder
                                window:(int)window cityId:(NSString *)cityId {
    NSDictionary *detail = [self detailDictWithLineId:lineId cityId:cityId];
    NSArray *allStations = [self arr:detail[@"stations"]];
    if (!allStations.count) CDThrow(@"这条线路上没有可查询的站点");

    /* 探测：窗口从车的位置起，而不是从用户点的站起 */
    int startOrder = fromOrder;
    for (NSDictionary *st in allStations) {
        if ([self intv:st[@"order"] def:0] == fromOrder) {
            @try {
                NSArray *probe = [self arrivalsArrayWithLineId:lineId station:st cityId:cityId];
                for (NSDictionary *b in probe) {
                    int bo = [self intv:b[@"order"] def:INT_MAX];
                    if (bo > 0) startOrder = MIN(startOrder, bo);
                }
            } @catch (NSException *e) { /* 探测失败退回用户点的站 */ }
            break;
        }
    }
    startOrder = MAX(1, startOrder);

    NSMutableArray *targets = [NSMutableArray array];
    for (NSDictionary *st in allStations) {
        if (targets.count >= window) break;
        if ([self intv:st[@"order"] def:0] >= startOrder) [targets addObject:st];
    }
    if (!targets.count) CDThrow(@"这条线路上没有可查询的站点");

    /* 并发抓取，限 6 路 */
    NSMutableDictionary<NSNumber *, NSArray *> *results = [NSMutableDictionary dictionary];
    dispatch_group_t group = dispatch_group_create();
    dispatch_semaphore_t limiter = dispatch_semaphore_create(6);
    for (NSDictionary *st in targets) {
        NSNumber *key = @([self intv:st[@"order"] def:0]);
        dispatch_semaphore_wait(limiter, DISPATCH_TIME_FOREVER);
        dispatch_group_async(group, dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
            @try {
                NSArray *arr = [self arrivalsArrayWithLineId:lineId station:st cityId:cityId];
                @synchronized (results) { results[key] = arr ?: @[]; }
            } @catch (NSException *e) {
                @synchronized (results) { results[key] = @[]; }
            }
            dispatch_semaphore_signal(limiter);
        });
    }
    dispatch_group_wait(group, DISPATCH_TIME_FOREVER);

    /* busId → meta / order → 切片 */
    NSMutableArray<NSString *> *busOrder = [NSMutableArray array];
    NSMutableDictionary<NSString *, NSMutableDictionary *> *buses = [NSMutableDictionary dictionary];
    NSMutableDictionary<NSString *, NSMutableDictionary *> *times = [NSMutableDictionary dictionary];
    for (NSDictionary *st in targets) {
        int stOrder = [self intv:st[@"order"] def:0];
        NSString *stName = [self str:st[@"name"]];
        NSArray *arr = results[@(stOrder)] ?: @[];
        for (NSDictionary *bus in arr) {
            if ([self boolv:bus[@"wrapped"]]) continue;
            NSString *key = [self str:bus[@"busId"]];
            if (!key.length) key = [NSString stringWithFormat:@"order-%d", [self intv:bus[@"order"] def:0]];
            if (!buses[key]) {
                buses[key] = [NSMutableDictionary dictionaryWithDictionary:@{
                    @"busId": key, @"plate": [self str:bus[@"plate"]],
                    @"order": @([self intv:bus[@"order"] def:0]),
                    @"lat": (bus[@"lat"] ?: @0), @"lng": (bus[@"lng"] ?: @0),
                }];
                times[key] = [NSMutableDictionary dictionary];
                [busOrder addObject:key];
            }
            NSMutableDictionary *slice = [NSMutableDictionary dictionaryWithDictionary:@{
                @"order": @(stOrder), @"name": stName,
                @"etaSeconds": (bus[@"etaSeconds"] ?: [NSNull null]),
                @"arrivalAt": (bus[@"arrivalAt"] ?: [NSNull null]),
                @"distanceMeters": (bus[@"distanceMeters"] ?: @(-1)),
            }];
            times[key][@(stOrder)] = slice;
        }
    }

    NSMutableArray *stationsOut = [NSMutableArray array];
    for (NSDictionary *st in allStations) {
        [stationsOut addObject:@{
            @"order": @([self intv:st[@"order"] def:0]), @"name": [self str:st[@"name"]],
            @"stationId": [self str:st[@"stationId"]],
            @"lat": (st[@"lat"] ?: @0), @"lng": (st[@"lng"] ?: @0),
            @"suspended": @([self boolv:st[@"suspended"]]),
            @"loop": @([self boolv:st[@"loop"]]), @"loopLen": @([self intv:st[@"loopLen"] def:0]),
        }];
    }
    int terminusOrder = [self intv:[allStations lastObject][@"order"] def:0];
    BOOL isLoopLine = [self boolv:[allStations firstObject][@"loop"]];
    int queriedFrom = [self intv:[targets firstObject][@"order"] def:0];
    int queriedTo = [self intv:[targets lastObject][@"order"] def:0];

    /* 车辆按 order 降序 */
    [busOrder sortUsingComparator:^NSComparisonResult(NSString *a, NSString *b) {
        int oa = [self intv:buses[a][@"order"] def:0];
        int ob = [self intv:buses[b][@"order"] def:0];
        if (oa < ob) return NSOrderedDescending;
        if (oa > ob) return NSOrderedAscending;
        return NSOrderedSame;
    }];

    NSMutableArray *busesOut = [NSMutableArray array];
    for (NSString *key in busOrder) {
        NSMutableDictionary *meta = buses[key];
        int busOrderVal = [self intv:meta[@"order"] def:0];
        NSDictionary *tmap = times[key];
        if (!isLoopLine && [self busFinishedLineOrder:busOrderVal terminus:terminusOrder times:tmap]) continue;
        NSMutableDictionary *item = [NSMutableDictionary dictionaryWithDictionary:meta];
        NSMutableArray *slices = [NSMutableArray array];
        for (NSDictionary *st in targets) {
            int order = [self intv:st[@"order"] def:0];
            NSMutableDictionary *slice = [NSMutableDictionary dictionaryWithDictionary:
                (tmap[@(order)] ?: @{ @"order": @(order), @"name": [self str:st[@"name"]],
                                      @"etaSeconds": [NSNull null], @"arrivalAt": [NSNull null] })];
            int etaVal = [self intv:slice[@"etaSeconds"] def:-1];
            int distVal = [self intv:slice[@"distanceMeters"] def:-1];
            BOOL hasPrediction = (etaVal > 0 || distVal > 0);
            slice[@"passed"] = @(order < busOrderVal && !hasPrediction);
            [slices addObject:slice];
        }
        item[@"times"] = slices;
        item[@"stationsAway"] = @(MAX(0, fromOrder - busOrderVal));
        item[@"stationsToEnd"] = @(MAX(0, terminusOrder - busOrderVal));
        item[@"passedSelected"] = @(busOrderVal > fromOrder);
        item[@"terminusOrder"] = @(terminusOrder);
        [busesOut addObject:item];
    }

    NSDictionary *lineOut = @{
        @"lineId": [self str:detail[@"lineId"]], @"name": [self str:detail[@"name"]],
        @"startSn": [self str:detail[@"startSn"]], @"endSn": [self str:detail[@"endSn"]],
        @"firstTime": [self str:detail[@"firstTime"]], @"lastTime": [self str:detail[@"lastTime"]],
        @"depDesc": [self str:detail[@"depDesc"]],
        @"depIntervalM": @([self intv:detail[@"depIntervalM"] def:-1]),
        @"departLeft": @([self llongv:detail[@"departLeft"] def:0]),
        @"departRight": @([self llongv:detail[@"departRight"] def:0]),
        @"intervalLeft": @([self intv:detail[@"intervalLeft"] def:-1]),
        @"intervalRight": @([self intv:detail[@"intervalRight"] def:-1]),
        @"preArrivalTime": [self str:detail[@"preArrivalTime"]],
    };
    return @{
        @"line": lineOut, @"stations": stationsOut, @"buses": busesOut,
        @"queriedFrom": @(queriedFrom), @"queriedTo": @(queriedTo),
    };
}

/* 车是否已跑完全程（order 撞终点站序时再看离终点距离） */
- (BOOL)busFinishedLineOrder:(int)busOrder terminus:(int)terminusOrder times:(NSDictionary *)times {
    if (busOrder > terminusOrder) return YES;
    if (busOrder < terminusOrder) return NO;
    NSDictionary *slice = times[@(terminusOrder)];
    if (!slice) return NO;
    int dist = [self intv:slice[@"distanceMeters"] def:-1];
    if (dist < 0) return NO;
    return dist <= 80;
}

/* 换乘规划：transit!integrate.action（独立路径，起点 WGS→GCJ） */
- (NSDictionary *)transitDictWithParams:(NSDictionary *)p cityId:(NSString *)cityId {
    NSDictionary *from = [self dic:p[@"from"]];
    NSDictionary *dest = [self dic:p[@"dest"]];
    if (!from.count || !dest.count) CDThrow(@"缺少起点或终点");
    double fromLat = [self dblv:from[@"lat"] def:0], fromLng = [self dblv:from[@"lng"] def:0];
    NSArray *gcj = CDWgsToGcj(fromLat, fromLng);
    NSString *strategy = [self str:p[@"strategy"]];
    if (!strategy.length) strategy = @"0";
    NSDictionary *data = [self busCallBase:kTransitBase endpoint:@"transit!integrate.action"
                                   cityId:cityId extra:@[
        QI(@"origin_name", [self str:from[@"name"]].length ? [self str:from[@"name"]] : @"我的位置"),
        QI(@"origin_lat", CDFormat6([gcj[0] doubleValue])),
        QI(@"origin_lng", CDFormat6([gcj[1] doubleValue])),
        QI(@"dest_name", [self str:dest[@"name"]].length ? [self str:dest[@"name"]] : @"目的地"),
        QI(@"dest_lat", CDFormat6([self dblv:dest[@"lat"] def:0])),
        QI(@"dest_lng", CDFormat6([self dblv:dest[@"lng"] def:0])),
        QI(@"gpstype", @"gcj"), QI(@"geo_type", @"gcj"),
        QI(@"strategy", strategy), QI(@"isSelectTime", @"0"),
        QI(@"departure_time", [NSString stringWithFormat:@"%lld", CDEpochMs()]),
    ]];

    NSDictionary *route = [self dic:data[@"route"]];
    NSMutableArray *out = [NSMutableArray array];
    for (id obj in [self arr:route[@"transits"]]) {
        NSDictionary *tr = [self dic:obj];
        NSMutableArray *segsOut = [NSMutableArray array];
        for (id so in [self arr:tr[@"segments"]]) {
            NSDictionary *seg = [self dic:so];
            NSDictionary *walk = [self dic:seg[@"walking"]];
            if (!walk.count) walk = [self dic:seg[@"walk"]];
            int wd = [self intv:walk[@"distance"] def:0];
            if (wd > 0) [segsOut addObject:@{ @"mode": @"walk", @"walkDistance": @(wd) }];
            NSDictionary *bus = [self dic:seg[@"bus"]];
            NSArray *lines = [self arr:bus[@"buslines"]];
            if (lines.count) {
                NSDictionary *ln = [self dic:lines[0]];
                int lineType = [self intv:ln[@"lineType"] def:0];
                NSDictionary *fromStop = [self dic:ln[@"departure_stop"]];
                NSDictionary *toStop = [self dic:ln[@"arrival_stop"]];
                NSMutableDictionary *rs = [NSMutableDictionary dictionaryWithDictionary:@{
                    @"mode": (lineType == 1 ? @"metro" : @"bus"),
                    @"name": [self str:ln[@"name"]], @"lineId": [self str:ln[@"lineId"]],
                    @"lineType": @(lineType),
                    @"from": [self str:fromStop[@"name"]], @"to": [self str:toStop[@"name"]],
                    @"viaNum": @([self intv:ln[@"via_num"] def:0]),
                    @"duration": @([self intv:ln[@"duration"] def:0]),
                }];
                if (fromStop.count) {
                    rs[@"fromLat"] = @([self dblv:fromStop[@"lat"] def:0]);
                    rs[@"fromLng"] = @([self dblv:fromStop[@"lng"] def:0]);
                }
                if (toStop.count) {
                    rs[@"toLat"] = @([self dblv:toStop[@"lat"] def:0]);
                    rs[@"toLng"] = @([self dblv:toStop[@"lng"] def:0]);
                }
                [segsOut addObject:rs];
            }
        }
        [out addObject:@{
            @"duration": @([self intv:tr[@"duration"] def:0]),
            @"walkingDistance": @([self intv:tr[@"walking_distance"] def:0]),
            @"transferCount": @([self intv:tr[@"cc"] def:0]),
            @"tag": [self str:tr[@"tag"]], @"segments": segsOut,
        }];
    }
    return @{ @"transits": out };
}

/* ============================================================
 * MARK: - 成都地铁业务（明文 JSON，城市无关）
 * ============================================================ */
- (NSDictionary *)metroLimitsDict {
    NSDictionary *res = [self metroGet:@"urgent-limit-stations"];
    NSDictionary *data = [self dic:res[@"data"]];
    id raw = res[@"data"];
    NSArray *arr = nil;
    if ([raw isKindOfClass:[NSArray class]]) arr = (NSArray *)raw;
    if (!arr) arr = [self arr:data[@"data"]];
    if (!arr.count) arr = [self arr:data[@"list"]];
    if (!arr.count) arr = [self arr:data[@"rows"]];

    NSMutableArray *list = [NSMutableArray array];
    for (id obj in arr) {
        NSDictionary *item = [self dic:obj];
        [list addObject:@{
            @"station": CDPick(item, @[@"stationName", @"station", @"name", @"stationCnName", @"stopName"]),
            @"line": CDPick(item, @[@"lineName", @"line", @"lineNo", @"lineCode", @"lineCnName"]),
            @"time": CDPick(item, @[@"limitTime", @"time", @"period", @"startTime", @"beginTime", @"controlTime"]),
            @"desc": CDPick(item, @[@"remark", @"desc", @"description", @"notice", @"reason", @"content"]),
            @"raw": [self jsonString:item],
        }];
    }
    return @{ @"stations": list, @"count": @(list.count), @"updatedAt": @(CDEpochMs()) };
}

- (NSDictionary *)metroNoticesDict {
    NSMutableArray *list = [NSMutableArray array];
    @try {
        NSDictionary *res = [self metroGet:@"get-station-notice"];
        id data = res[@"data"];
        if ([data isKindOfClass:[NSArray class]]) list = [NSMutableArray arrayWithArray:(NSArray *)data];
        else if ([data isKindOfClass:[NSDictionary class]]) {
            NSArray *a = [self arr:[(NSDictionary *)data objectForKey:@"list"]];
            if (!a.count) a = [self arr:[(NSDictionary *)data objectForKey:@"rows"]];
            list = [NSMutableArray arrayWithArray:a];
        }
    } @catch (NSException *e) { /* 公告取不到返回空数组 */ }
    return @{ @"notices": list, @"count": @(list.count) };
}

- (NSDictionary *)metroTrainsDictWithLineNo:(NSString *)lineNo {
    if (!lineNo.length) lineNo = @"01";
    NSDictionary *res = [self metroGet:[NSString stringWithFormat:@"trains/all-locations?lineNo=%@", [self urlEncode:lineNo]]];
    NSDictionary *data = [self dic:res[@"data"]];
    NSMutableArray *trains = [NSMutableArray array];
    for (id go in [self arr:data[@"list"]]) {
        NSDictionary *g = [self dic:go];
        NSString *dir = [self str:g[@"direction"]];
        for (id to in [self arr:g[@"trainsLos"]]) {
            NSDictionary *t = [self dic:to];
            [trains addObject:@{
                @"direction": dir, @"trainNo": [self str:t[@"trainNo"]],
                @"stationNo": [self str:t[@"trainStationNo"]],
                @"stationName": [self str:t[@"trainStationName"]],
                @"nextStationNo": [self str:t[@"trainNextStationNo"]],
                @"nextStationName": [self str:t[@"trainNextStationName"]],
                @"themeName": [self str:t[@"themeName"]],
                @"expressType": @([self intv:t[@"expressType"] def:0]),
                @"trainType": @([self intv:t[@"trainType"] def:0]),
            }];
        }
    }
    return @{ @"lineNo": lineNo, @"trains": trains, @"count": @(trains.count) };
}

- (NSDictionary *)metroNearbyDictWithLineNo:(NSString *)lineNo direction:(NSString *)direction stationNo:(NSString *)stationNo {
    if (!lineNo.length) lineNo = @"01";
    if (!direction.length) direction = @"01";
    NSString *path = [NSString stringWithFormat:@"trains/direction-nearby-station?lineNo=%@&direction=%@&stationNo=%@",
                      [self urlEncode:lineNo], [self urlEncode:direction], [self urlEncode:stationNo ?: @""]];
    NSDictionary *res = [self metroGet:path];
    NSDictionary *data = [self dic:res[@"data"]];
    NSMutableArray *groups = [NSMutableArray array];
    for (id go in [self arr:data[@"list"]]) {
        NSDictionary *g = [self dic:go];
        NSMutableArray *cars = [NSMutableArray array];
        for (id co in [self arr:g[@"trainList"]]) {
            NSDictionary *c = [self dic:co];
            [cars addObject:@{
                @"trainNo": [self str:c[@"trainNo"]],
                @"atStation": [self str:c[@"trainStationName"]],
                @"nextStation": [self str:c[@"trainNextStationName"]],
                @"duration": @([self intv:c[@"duration"] def:-1]),
                @"themeName": [self str:c[@"themeName"]],
            }];
        }
        [groups addObject:@{
            @"direction": [self str:g[@"direction"]],
            @"endStationName": [self str:g[@"endStationName"]], @"cars": cars,
        }];
    }
    return @{ @"lineNo": lineNo, @"stationNo": stationNo ?: @"", @"groups": groups };
}

- (NSDictionary *)metroDistancesDictWithLineNo:(NSString *)lineNo {
    if (!lineNo.length) lineNo = @"01";
    NSDictionary *res = [self metroGet:[NSString stringWithFormat:@"station-distance?lineNo=%@", [self urlEncode:lineNo]]];
    NSMutableArray *seg = [NSMutableArray array];
    for (id so in [self arr:res[@"data"]]) {
        NSDictionary *s = [self dic:so];
        [seg addObject:@{
            @"from": [self str:s[@"startStation"]], @"to": [self str:s[@"endStation"]],
            @"distance": @([self intv:s[@"distance"] def:0]),
        }];
    }
    return @{ @"lineNo": lineNo, @"segments": seg };
}

- (NSDictionary *)metroStationNamesDictWithLineNo:(NSString *)lineNo {
    if (!lineNo.length) lineNo = @"01";
    NSDictionary *res = [self metroGet:[NSString stringWithFormat:@"station-time?lineNo=%@", [self urlEncode:lineNo]]];
    NSMutableDictionary *out = [NSMutableDictionary dictionary];
    for (id io in [self arr:res[@"data"]]) {
        NSDictionary *item = [self dic:io];
        if (![lineNo isEqualToString:[self str:item[@"lineNo"]]]) continue;
        for (id so in [self arr:item[@"subLine"]]) {
            NSDictionary *sb = [self dic:so];
            for (id sto in [self arr:sb[@"stationList"]]) {
                NSDictionary *st = [self dic:sto];
                NSString *no = [self str:st[@"stationNo"]];
                NSString *name = [self str:st[@"stationName"]];
                if (no.length && name.length) out[name] = no;
            }
        }
    }
    return out;
}

/* ============================================================
 * MARK: - 签名（保留）/ 工具
 * ============================================================ */
- (NSDictionary *)parseJSONText:(NSString *)s {
    if (!s || ![s isKindOfClass:[NSString class]]) return @{};
    @try {
        NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding];
        if (!d.length) return @{};
        id o = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
        return [o isKindOfClass:[NSDictionary class]] ? o : @{};
    } @catch (NSException *e) { return @{}; }
}

- (id)obj:(id)o { return (o && o != [NSNull null]) ? o : nil; }
- (NSString *)str:(id)o {
    id v = [self obj:o];
    if (!v) return @"";
    if ([v isKindOfClass:[NSString class]]) return v;
    if ([v isKindOfClass:[NSNumber class]]) return [v stringValue];
    /* 原生 JSON 里的嵌套数组/字典经 %@ 会拼成 "(a, b)" 这种非法文本，
       拼进查询参数或签名会让接口 400，也容易传出非法字符。 */
    if ([v isKindOfClass:[NSArray class]] || [v isKindOfClass:[NSDictionary class]])
        return [self jsonString:v];
    return [v description];
}
- (NSNumber *)num:(id)o {
    id v = [self obj:o];
    return [v isKindOfClass:[NSNumber class]] ? v : nil;
}
- (int)intv:(id)o def:(int)d { NSNumber *n = [self num:o]; return n ? n.intValue : d; }
- (long long)llongv:(id)o def:(long long)d { NSNumber *n = [self num:o]; return n ? n.longLongValue : d; }
- (double)dblv:(id)o def:(double)d { NSNumber *n = [self num:o]; return n ? n.doubleValue : d; }
- (BOOL)boolv:(id)o {
    id v = [self obj:o];
    if ([v isKindOfClass:[NSNumber class]]) return [(NSNumber *)v boolValue];
    if ([v isKindOfClass:[NSString class]]) return [(NSString *)v boolValue];
    return NO;
}
- (NSArray *)arr:(id)o { id v = [self obj:o]; return [v isKindOfClass:[NSArray class]] ? v : @[]; }
- (NSDictionary *)dic:(id)o { id v = [self obj:o]; return [v isKindOfClass:[NSDictionary class]] ? v : @{}; }
- (NSString *)strOfDouble:(double)v { return [NSString stringWithFormat:@"%@", @(v)]; }

- (NSDictionary *)parseJSONString:(NSString *)s {
    if (!s || ![s isKindOfClass:[NSString class]]) return @{};
    @try {
        NSData *d = [s dataUsingEncoding:NSUTF8StringEncoding];
        if (!d.length) return @{};
        id o = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
        return [o isKindOfClass:[NSDictionary class]] ? o : @{};
    } @catch (NSException *e) { return @{}; }
}
/* 递归清理不可序列化的数值：NSJSONSerialization 遇到 NaN/Infinity 会直接抛
   NSInvalidArgumentException，本 App 的多处经纬度/距离计算理论上可能产生
   非有限数。统一在这里兜底换成 NSNull，避免再因数值问题崩溃。 */
- (id)jsonSanitize:(id)obj {
    if ([obj isKindOfClass:[NSNumber class]]) {
        double v = [(NSNumber *)obj doubleValue];
        if (isnan(v) || isinf(v)) return [NSNull null];
        return obj;
    }
    if ([obj isKindOfClass:[NSString class]] || obj == [NSNull null]) return obj;
    if ([obj isKindOfClass:[NSArray class]]) {
        NSMutableArray *out = [NSMutableArray arrayWithCapacity:[(NSArray *)obj count]];
        for (id x in (NSArray *)obj) [out addObject:[self jsonSanitize:x] ?: [NSNull null]];
        return out;
    }
    if ([obj isKindOfClass:[NSDictionary class]]) {
        NSMutableDictionary *out = [NSMutableDictionary dictionaryWithCapacity:[(NSDictionary *)obj count]];
        for (id key in (NSDictionary *)obj) {
            id val = [self jsonSanitize:((NSDictionary *)obj)[key]];
            [out setObject:(val ?: [NSNull null]) forKey:key];
        }
        return out;
    }
    return [NSNull null];
}
- (NSString *)jsonString:(id)obj {
    if (!obj) return @"null";
    @try {
        id safe = [self jsonSanitize:obj];
        NSData *d = [NSJSONSerialization dataWithJSONObject:safe options:0 error:nil];
        if (!d) return @"null";
        NSString *out = [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding];
        return out ?: @"null";
    } @catch (NSException *e) {
        NSLog(@"[cdbus] jsonString 异常: %@", e.reason ?: e.name);
        return @"null";
    }
}
/* 手写 JSON 字符串字面量：不依赖 NSJSONSerialization，
   避免顶层字符串序列化在部分 iOS 版本抛异常导致崩溃。 */
- (NSString *)quote:(NSString *)s {
    NSString *v = s ?: @"";
    NSMutableString *out = [NSMutableString stringWithCapacity:v.length + 2];
    [out appendString:@"\""];
    for (NSUInteger i = 0; i < v.length; i++) {
        unichar c = [v characterAtIndex:i];
        switch (c) {
            case '\"': [out appendString:@"\\\""]; break;
            case '\\': [out appendString:@"\\\\"]; break;
            case '\n': [out appendString:@"\\n"]; break;
            case '\r': [out appendString:@"\\r"]; break;
            case '\t': [out appendString:@"\\t"]; break;
            default:
                if (c < 0x20) [out appendFormat:@"\\u%04x", (unsigned)c];
                else [out appendFormat:@"%C", c];
        }
    }
    [out appendString:@"\""];
    return out;
}
/* iOS 导航跳转：按用户选的地图 App 拼对应 scheme。
   - 坐标系：页面传的是 WGS84 或 GCJ-02（高德搜索来的站）；先统一成 WGS84，
     再按各家要求转 GCJ-02 / BD-09，否则终点会偏几百米。
   - 一律步行（和安卓一致）。
   - searchOnly（没有坐标、只有站名）统一用系统地图搜索。
   - 传名字容易让地图按 POI 搜错，所以只传坐标（百度/腾讯需要 name 就写「公交站」）。 */
- (void)handleNavigateAction:(id)args {
    if (![args isKindOfClass:[NSDictionary class]]) return;
    NSDictionary *d = (NSDictionary *)args;
    BOOL searchOnly = [self boolv:d[@"searchOnly"]];
    if (searchOnly) {
        NSString *q = [self str:d[@"query"]];
        if (!q.length) q = [self str:d[@"name"]];
        if (!q.length) return;
        NSString *urlString = [NSString stringWithFormat:
            @"https://maps.apple.com/?q=%@", [self urlEncode:q]];
        [self openNavigationURL:urlString fallback:nil];
        return;
    }
    double lat = [self dblv:d[@"lat"] def:NAN];
    double lng = [self dblv:d[@"lng"] def:NAN];
    if (!isfinite(lat) || !isfinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 ||
        (lat == 0 && lng == 0)) return;
    NSString *coordType = [self str:d[@"coordType"]];
    if ([coordType isEqualToString:@"gcj02"]) {
        NSArray<NSNumber *> *w = CDGcjToWgs(lat, lng);
        lat = [w[0] doubleValue]; lng = [w[1] doubleValue];
    }
    NSString *appId = [self str:d[@"appId"]];
    if (!appId.length) appId = @"geo";

    NSArray<NSNumber *> *gcj = CDWgsToGcj(lat, lng);
    NSArray<NSNumber *> *bd = CDWgsToBd(lat, lng);
    double gLat = [gcj[0] doubleValue], gLng = [gcj[1] doubleValue];
    double bLat = [bd[0] doubleValue], bLng = [bd[1] doubleValue];
    NSString *station = [self urlEncode:@"公交站"];
    NSString *urlString = nil;
    if ([appId isEqualToString:@"amap"]) {
        /* 高德：navi 是驾车；步行必须走 route/plan + t=2 */
        urlString = [NSString stringWithFormat:
            @"iosamap://route/plan/?sourceApplication=CdBus&dlat=%.6f&dlon=%.6f&dev=0&t=2",
            gLat, gLng];
    } else if ([appId isEqualToString:@"baidu"]) {
        /* 百度：direction + mode=walking，收 BD-09 */
        urlString = [NSString stringWithFormat:
            @"baidumap://map/direction?destination=latlng:%.6f,%.6f|name:%@"
             @"&mode=walking&coord_type=bd09ll&src=cdbus-ios",
            bLat, bLng, station];
    } else if ([appId isEqualToString:@"tencent"]) {
        /* 腾讯：routeplan type=walk，收 GCJ-02 */
        urlString = [NSString stringWithFormat:
            @"qqmap://map/routeplan?type=walk&to=%@&tocoord=%.6f,%.6f"
             @"&referer=CdBus&coord_type=gcj02",
            station, gLat, gLng];
    } else if ([appId isEqualToString:@"google"]) {
        /* 谷歌：directionsmode=walking，收 WGS84 */
        urlString = [NSString stringWithFormat:
            @"comgooglemaps://?daddr=%.6f,%.6f&directionsmode=walking", lat, lng];
    } else if ([appId isEqualToString:@"petal"]) {
        /* 花瓣地图：步行导航，收 GCJ-02 */
        urlString = [NSString stringWithFormat:
            @"petalmaps://navigation?daddr=%.6f,%.6f&type=walk", gLat, gLng];
    } else {
        /* 系统地图（Apple 地图）：WGS84，dirflg=w 步行 */
        urlString = [NSString stringWithFormat:
            @"https://maps.apple.com/?daddr=%.6f,%.6f&dirflg=w", lat, lng];
    }
    /* 第三方 scheme 打不开（版本差异/被卸载）时退回系统地图，别让用户卡住 */
    NSString *fallback = [NSString stringWithFormat:
        @"https://maps.apple.com/?daddr=%.6f,%.6f&dirflg=w", lat, lng];
    if ([appId isEqualToString:@"geo"]) fallback = nil;
    [self openNavigationURL:urlString fallback:fallback];
}

- (void)openNavigationURL:(NSString *)urlString fallback:(NSString *)fallbackString {
    NSURL *url = [NSURL URLWithString:urlString ?: @""];
    if (!url) {
        if (fallbackString.length) [self openNavigationURL:fallbackString fallback:nil];
        return;
    }
    __weak typeof(self) weakSelf = self;
    [[UIApplication sharedApplication] openURL:url options:@{} completionHandler:^(BOOL success) {
        if (success || !fallbackString.length) return;
        /* 回调线程不保证是主线程，回主线程再开兜底 URL */
        dispatch_async(dispatch_get_main_queue(), ^{
            __strong typeof(weakSelf) self2 = weakSelf;
            if (self2) [self2 openNavigationURL:fallbackString fallback:nil];
        });
    }];
}

/* 打开天府通乘车码：装了 App 就尽量进乘车码页，没装就跳 App Store。
   结果通过页面上的 cdBusAppOpenResult 回调，字段和安卓一致
   （ok/codepage/via/uri/error）。 */
- (void)openAppAsync:(NSString *)pkg {
    NSString *target = [pkg stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceCharacterSet]];
    if (!target.length) { [self reportAppOpen:@{ @"ok": @NO, @"error": @"缺少包名" }]; return; }

    /* 安卓包名在这里等价映射到 iOS 的天府通 App */
    BOOL isTft = [target isEqualToString:@"com.chinarainbow.tft"] ||
                 [target.lowercaseString isEqualToString:@"tftapp.com"];
    if (!isTft) {
        /* 其他目标按普通 URL 处理（浏览器链接等） */
        NSURL *u = [NSURL URLWithString:target];
        if (!u) { [self reportAppOpen:@{ @"ok": @NO, @"error": @"无法打开应用" }]; return; }
        [[UIApplication sharedApplication] openURL:u options:@{} completionHandler:^(BOOL ok) {
            [self reportAppOpen:ok ? @{ @"ok": @YES, @"via": @"url" }
                               : @{ @"ok": @NO, @"error": @"无法打开应用" }];
        }];
        return;
    }

    [self tryTftRoute:CD_TFT_ROUTES() index:0];
}

/* 逐个试天府通的 scheme：openURL 的 success 为真就说明真的打开了。
   全部失败才判定未安装，转 App Store。 */
- (void)tryTftRoute:(NSArray<NSString *> *)routes index:(NSUInteger)i {
    if (i >= routes.count) {
        /* 都没打开 → 未安装，跳 App Store（itms-apps 会直接进 App Store，
           老系统不认时再退回 https 网页） */
        NSURL *schemeURL = [NSURL URLWithString:kTftStoreScheme];
        NSURL *webURL = [NSURL URLWithString:kTftStoreURL];
        UIApplication *app = [UIApplication sharedApplication];
        void (^fallback)(BOOL) = ^(BOOL ok) {
            if (ok || !webURL) {
                [self reportAppOpen:@{ @"ok": @NO, @"codepage": @NO, @"via": @"appstore",
                    @"uri": kTftStoreURL, @"error": @"没装天府通，已打开 App Store" }];
                return;
            }
            [app openURL:webURL options:@{} completionHandler:^(BOOL ok2) {
                [self reportAppOpen:@{ @"ok": @NO, @"codepage": @NO, @"via": @"appstore",
                    @"uri": kTftStoreURL, @"error": @"没装天府通，已打开 App Store" }];
            }];
        };
        if (schemeURL) [app openURL:schemeURL options:@{} completionHandler:fallback];
        else fallback(NO);
        return;
    }
    NSURL *u = [NSURL URLWithString:routes[i]];
    if (!u) { [self tryTftRoute:routes index:i + 1]; return; }
    __weak typeof(self) weakSelf = self;
    [[UIApplication sharedApplication] openURL:u options:@{} completionHandler:^(BOOL ok) {
        __strong typeof(weakSelf) self2 = weakSelf;
        if (!self2) return;
        if (ok) {
            [self2 reportAppOpen:@{ @"ok": @YES, @"codepage": @YES,
                @"via": @"url-scheme", @"uri": routes[i] }];
        } else {
            /* completion 可能不在主线程，切回主线程继续试下一个 */
            dispatch_async(dispatch_get_main_queue(), ^{
                [self2 tryTftRoute:routes index:i + 1];
            });
        }
    }];
}

/* 把打开结果回传给页面（页面定义 window.cdBusAppOpenResult） */
- (void)reportAppOpen:(NSDictionary *)result {
    NSString *json = [self jsonString:result ?: @{}];
    NSString *js = [NSString stringWithFormat:
        @"window.cdBusAppOpenResult && window.cdBusAppOpenResult(%@);",
        [self quote:json]];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self.web evaluateJavaScript:js completionHandler:nil];
    });
}

/* ---------- 加密热更新 ---------- */

/* 注入解密后的热更 JS，同时把当前热更版本号同步给 ios-bridge 的 hotUpdateVersion。 */
- (void)applyHotUpdateJS:(NSString *)js {
    if (js.length == 0 || !self.web) return;
    int ver = self.hotUpdate ? [self.hotUpdate localVersion] : 0;
    NSString *verJS = [NSString stringWithFormat:
        @"window.__cdBusHotUpdateVersion && window.__cdBusHotUpdateVersion(%d);", ver];
    [self.web evaluateJavaScript:verJS completionHandler:nil];
    [self.web evaluateJavaScript:js completionHandler:nil];
}

- (void)injectLocalHotUpdate {
    __weak typeof(self) weakSelf = self;
    [self.hotUpdate injectLocalWithInjector:^(NSString *js) {
        __strong typeof(weakSelf) self2 = weakSelf;
        if (self2) [self2 applyHotUpdateJS:js];
    }];
}

/* 页面主动触发：后台线程检查/下载/解密，完成后回调页面结果。 */
- (void)hotUpdateCheck {
    if (!self.hotUpdate) {
        NSString *js = @"window.__cdBusHotUpdateResult && window.__cdBusHotUpdateResult('error',{message:'热更新模块不可用'});";
        dispatch_async(dispatch_get_main_queue(), ^{
            [self.web evaluateJavaScript:js completionHandler:nil];
        });
        return;
    }
    __weak typeof(self) weakSelf = self;
    dispatch_async(dispatch_get_global_queue(DISPATCH_QUEUE_PRIORITY_DEFAULT, 0), ^{
        __strong typeof(weakSelf) self2 = weakSelf;
        if (!self2) return;
        NSDictionary *result = [self2.hotUpdate applySyncResultWithInjector:^(NSString *js) {
            __strong typeof(weakSelf) self3 = weakSelf;
            if (self3) [self3 applyHotUpdateJS:js];
        }];
        BOOL applied = [result[@"applied"] boolValue];
        NSString *state = applied ? @"applied" : @"idle";
        dispatch_async(dispatch_get_main_queue(), ^{
            __strong typeof(weakSelf) self3 = weakSelf;
            if (!self3) return;
            if (applied) {
                int ver = [self3.hotUpdate localVersion];
                NSString *verJS = [NSString stringWithFormat:
                    @"window.__cdBusHotUpdateVersion && window.__cdBusHotUpdateVersion(%d);", ver];
                [self3.web evaluateJavaScript:verJS completionHandler:nil];
            }
            NSString *cb = [NSString stringWithFormat:
                @"window.__cdBusHotUpdateResult && window.__cdBusHotUpdateResult(%@,%@);",
                [self3 quote:state], [self3 jsonString:result ?: @{}]];
            [self3.web evaluateJavaScript:cb completionHandler:nil];
        });
    });
}

- (void)speak:(NSString *)text {
    if (!text.length) return;
    AVSpeechUtterance *u = [AVSpeechUtterance speechUtteranceWithString:text];
    u.voice = [AVSpeechSynthesisVoice voiceWithLanguage:@"zh-CN"];
    [self.speech speakUtterance:u];
}

/* ============================================================
 * MARK: - 定位 / 语音回调
 * ============================================================ */
- (void)locationManager:(CLLocationManager *)manager
      didUpdateLocations:(NSArray<CLLocation *> *)locations {
    self.lastFix = locations.lastObject;
}
- (void)locationManager:(CLLocationManager *)manager
 didChangeAuthorizationStatus:(CLAuthorizationStatus)status {
    if (status == kCLAuthorizationStatusAuthorizedWhenInUse ||
        status == kCLAuthorizationStatusAuthorizedAlways) {
        [self.loc startUpdatingLocation];
    }
}
- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    /* 页面每次加载完成都注入一次已缓存的热更 JS（和安卓 onPageFinished 一致）。 */
    [self injectLocalHotUpdate];
}

@end
