#import <Foundation/Foundation.h>

typedef void (^AFCompletion)(NSURLSessionDataTask *task);

@interface AFProbe : NSObject

@property (nonatomic, copy) void (^progressBlock)(NSProgress *progress);
@property (nonatomic, strong) NSString *format;

- (void)runWithSuccess:(nullable void (^)(NSURLSessionDataTask *task))success
               failure:(nullable void (^)(NSURLSessionDataTask *task, NSError *error))failure;

@end

@implementation AFProbe

- (void)runWithSuccess:(nullable void (^)(NSURLSessionDataTask *task))success
               failure:(nullable void (^)(NSURLSessionDataTask *task, NSError *error))failure
{
    NSURLSessionDataTask *task = nil;
    if (success) {
        success(task);
    }
    if (failure) {
        failure(task, nil);
    }
    AFCompletion cb = ^(NSURLSessionDataTask *t) {
        [t resume];
    };
    cb(task);
    [self setFormat:@"json"];
    [self doUnicornThing];
    dispatch_async(dispatch_get_main_queue(), ^{
        [self progressBlock];
    });
}

@end
