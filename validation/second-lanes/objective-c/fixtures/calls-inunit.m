#import <Foundation/Foundation.h>

@interface AFInUnit : NSObject
- (void)fire;
@end

static void AFHelper(void) {
    NSLog(@"helper");
}

@implementation AFInUnit

- (void)fire {
    AFHelper();
    dispatch_async(dispatch_get_main_queue(), ^{
        AFHelper();
    });
}

@end
