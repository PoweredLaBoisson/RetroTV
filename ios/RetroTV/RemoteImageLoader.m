#import "RemoteImageLoader.h"

static NSCache *RetroTVImageCache = nil;
static NSOperationQueue *RetroTVImageQueue = nil;

@implementation RemoteImageLoader

+ (void)initialize
{
    if (self == [RemoteImageLoader class]) {
        RetroTVImageCache = [[NSCache alloc] init];
        [RetroTVImageCache setCountLimit:40];
        RetroTVImageQueue = [[NSOperationQueue alloc] init];
        [RetroTVImageQueue setMaxConcurrentOperationCount:3];
    }
}

+ (void)loadURL:(NSURL *)url completion:(void (^)(UIImage *image))completion
{
    if (!url || !completion) {
        return;
    }

    NSString *key = [url absoluteString];
    UIImage *cached = [RetroTVImageCache objectForKey:key];
    if (cached) {
        completion(cached);
        return;
    }

    [RetroTVImageQueue addOperationWithBlock:^{
        NSData *data = [NSData dataWithContentsOfURL:url];
        UIImage *image = data ? [UIImage imageWithData:data] : nil;
        if (image) {
            [RetroTVImageCache setObject:image forKey:key];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            completion(image);
        });
    }];
}

@end
