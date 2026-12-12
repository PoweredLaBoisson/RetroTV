#import <UIKit/UIKit.h>

@interface RemoteImageLoader : NSObject

+ (void)loadURL:(NSURL *)url completion:(void (^)(UIImage *image))completion;

@end
