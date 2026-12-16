#import <Foundation/Foundation.h>

/* 加密热更新（与安卓 HotUpdate.java 同一协议、同一密钥）：
 * 启动时拉远端清单 → HMAC 验签 → 下载 bundle → SHA-256 校验 →
 * AES-256-CBC 解密 → 缓存到 Application Support → 注入 WKWebView。
 * 任何一步失败都按“没有热更”处理，不影响 App 正常启动。 */
typedef void (^HotUpdateInjector)(NSString *js);

@interface HotUpdate : NSObject

/** 本地已应用的热更版本号；0 表示还没应用过任何热更。 */
- (int)localVersion;

/** 页面主动触发：检查并应用一次，成功时通过 injector 注入新 JS。
 *  返回 {applied, version?, localVersion?, size?, reason?, error?}。
 *  必须在后台线程调用（内部为同步网络请求）。 */
- (NSDictionary *)applySyncResultWithInjector:(HotUpdateInjector)injector;

/** 启动时静默检查并应用；失败只记日志，不打扰用户。 */
- (void)autoApplyWithInjector:(HotUpdateInjector)injector;

/** 把本地缓存的已解密 bundle 注入页面（onPageFinished 时调用）。 */
- (void)injectLocalWithInjector:(HotUpdateInjector)injector;

@end
