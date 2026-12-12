#import <Foundation/Foundation.h>

typedef void (^RetroTVStateHandler)(NSDictionary *state, NSError *error);
typedef void (^RetroTVServerTestHandler)(BOOL ok, NSString *message);

@interface RetroTVClient : NSObject

+ (NSString *)serverURL;
+ (void)setServerURL:(NSString *)serverURL;
+ (NSString *)normalizedServerURL:(NSString *)serverURL;
+ (void)fetchStateWithCompletion:(RetroTVStateHandler)completion;
+ (void)testServerURL:(NSString *)serverURL completion:(RetroTVServerTestHandler)completion;
+ (NSString *)playbackURLStringForMediaID:(NSString *)mediaID offset:(NSTimeInterval)offset state:(NSDictionary *)state;
+ (NSString *)playbackURLStringForMediaID:(NSString *)mediaID offset:(NSTimeInterval)offset quality:(NSString *)quality crt:(BOOL)crt state:(NSDictionary *)state;
+ (NSString *)transcodeURLStringForMediaID:(NSString *)mediaID;
+ (NSString *)liveURLStringForChannel:(NSDictionary *)channel;

@end
