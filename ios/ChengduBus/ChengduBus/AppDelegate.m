#import "AppDelegate.h"
#import "SceneDelegate.h"

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application
didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    return YES;
}

- (UISceneConfiguration *)application:(UIApplication *)application
configurationForConnectingSceneSession:(UISceneSession *)connectingSceneSession
options:(UISceneConnectionOptions *)options {
    UISceneConfiguration *config =
        [[UISceneConfiguration alloc] initWithName:@"Default Configuration"
                                       sessionRole:connectingSceneSession.role];
    /* Info.plist 里虽然写了 SceneDelegate，但返回的配置对象自带 delegateClass，
       让人为场景会话时一定实例化 SceneDelegate；否则可能启动了却没有根窗口。 */
    config.delegateClass = [SceneDelegate class];
    return config;
}

@end
