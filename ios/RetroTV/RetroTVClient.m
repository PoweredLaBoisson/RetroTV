#import "RetroTVClient.h"

static NSString * const RetroTVServerDefaultsKey = @"RetroTVServerURL";
static NSString * const RetroTVDefaultServer = @"http://192.168.1.100:8099";
static NSString * const RetroTVErrorDomain = @"cloud.tigrou.retrotv";

@implementation RetroTVClient

+ (NSString *)normalizedServerURL:(NSString *)serverURL
{
    NSString *value = [serverURL stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    if (value.length == 0) {
        value = RetroTVDefaultServer;
    }

    NSString *lowercase = [value lowercaseString];
    if (![lowercase hasPrefix:@"http://"] && ![lowercase hasPrefix:@"https://"]) {
        value = [@"http://" stringByAppendingString:value];
    }

    while (value.length > 1 && [value hasSuffix:@"/"]) {
        value = [value substringToIndex:value.length - 1];
    }
    return value;
}

+ (NSString *)serverURL
{
    NSString *saved = [[NSUserDefaults standardUserDefaults] stringForKey:RetroTVServerDefaultsKey];
    return [self normalizedServerURL:saved];
}

+ (void)setServerURL:(NSString *)serverURL
{
    NSString *normalized = [self normalizedServerURL:serverURL];
    [[NSUserDefaults standardUserDefaults] setObject:normalized forKey:RetroTVServerDefaultsKey];
    [[NSUserDefaults standardUserDefaults] synchronize];
}

+ (NSString *)absoluteServerPath:(NSString *)path
{
    if (path.length == 0) {
        return nil;
    }
    if ([path hasPrefix:@"http://"] || [path hasPrefix:@"https://"]) {
        return path;
    }
    if (![path hasPrefix:@"/"]) {
        path = [@"/" stringByAppendingString:path];
    }
    return [[self serverURL] stringByAppendingString:path];
}

+ (NSDictionary *)mediaWithID:(NSString *)mediaID inState:(NSDictionary *)state
{
    if (mediaID.length == 0 || ![state isKindOfClass:[NSDictionary class]]) {
        return nil;
    }
    NSArray *mediaList = [state objectForKey:@"media"];
    if (![mediaList isKindOfClass:[NSArray class]]) {
        return nil;
    }
    for (NSDictionary *media in mediaList) {
        if (![media isKindOfClass:[NSDictionary class]]) {
            continue;
        }
        id identifier = [media objectForKey:@"id"];
        if ([identifier isKindOfClass:[NSString class]] && [identifier isEqualToString:mediaID]) {
            return media;
        }
    }
    return nil;
}

+ (NSString *)playbackURLStringForMediaID:(NSString *)mediaID offset:(NSTimeInterval)offset state:(NSDictionary *)state
{
    return [self playbackURLStringForMediaID:mediaID offset:offset quality:nil crt:NO state:state];
}

+ (NSString *)playbackURLStringForMediaID:(NSString *)mediaID offset:(NSTimeInterval)offset quality:(NSString *)quality crt:(BOOL)crt state:(NSDictionary *)state
{
    NSDictionary *media = [self mediaWithID:mediaID inState:state];
    NSString *source = [media objectForKey:@"source"];

    // Le serveur 1.3+ fournit un HLS H.264/AAC pour tous les médias (MKV, H.265).
    NSString *hlsUrl = [media objectForKey:@"hlsUrl"];
    if ([hlsUrl isKindOfClass:[NSString class]] && hlsUrl.length > 0) {
        NSMutableArray *query = [NSMutableArray array];
        if (offset > 1.0) [query addObject:[NSString stringWithFormat:@"offset=%.0f", offset]];
        if ([quality isKindOfClass:[NSString class]] && quality.length > 0) {
            [query addObject:[NSString stringWithFormat:@"quality=%@", quality]];
        }
        [query addObject:crt ? @"crt=1" : @"crt=0"];
        NSString *separator = [hlsUrl rangeOfString:@"?"].location == NSNotFound ? @"?" : @"&";
        hlsUrl = [hlsUrl stringByAppendingFormat:@"%@%@", separator, [query componentsJoinedByString:@"&"]];
        return [self absoluteServerPath:hlsUrl];
    }

    if ([source isEqualToString:@"jellyfin"]) {
        NSString *streamUrl = [media objectForKey:@"streamUrl"];
        if ([streamUrl isKindOfClass:[NSString class]] && streamUrl.length > 0) {
            return [self absoluteServerPath:streamUrl];
        }
        id jellyfinID = [media objectForKey:@"jellyfinId"];
        if ([jellyfinID isKindOfClass:[NSString class]] && [jellyfinID length] > 0) {
            NSString *escaped = [jellyfinID stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
            return [self absoluteServerPath:[NSString stringWithFormat:@"/api/jellyfin/stream/%@", escaped]];
        }
    }

    // Ancien serveur : flux MPEG-TS du transcodeur.
    NSString *escaped = [mediaID stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    return [self absoluteServerPath:[NSString stringWithFormat:@"/api/transcode/%@", escaped]];
}

+ (NSString *)transcodeURLStringForMediaID:(NSString *)mediaID
{
    if (mediaID.length == 0) {
        return nil;
    }
    NSString *escaped = [mediaID stringByAddingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
    return [self absoluteServerPath:[NSString stringWithFormat:@"/api/transcode/%@", escaped]];
}

+ (NSString *)liveURLStringForChannel:(NSDictionary *)channel
{
    NSString *liveUrl = [channel objectForKey:@"liveUrl"];
    if ([liveUrl isKindOfClass:[NSString class]] && liveUrl.length > 0) {
        return [self absoluteServerPath:liveUrl];
    }
    return nil;
}

+ (NSError *)errorWithMessage:(NSString *)message
{
    return [NSError errorWithDomain:RetroTVErrorDomain
                               code:1
                           userInfo:[NSDictionary dictionaryWithObject:message forKey:NSLocalizedDescriptionKey]];
}

+ (void)fetchStateFromServer:(NSString *)serverURL completion:(RetroTVStateHandler)completion
{
    NSString *base = [self normalizedServerURL:serverURL];
    NSURL *url = [NSURL URLWithString:[base stringByAppendingString:@"/api/state"]];
    if (!url) {
        dispatch_async(dispatch_get_main_queue(), ^{
            completion(nil, [self errorWithMessage:@"Adresse du serveur invalide."]);
        });
        return;
    }

    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url
                                                           cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                                       timeoutInterval:8.0];
    [request setValue:@"RetroTV-iOS/1.5" forHTTPHeaderField:@"User-Agent"];

    NSOperationQueue *queue = [[NSOperationQueue alloc] init];
    [NSURLConnection sendAsynchronousRequest:request queue:queue completionHandler:^(NSURLResponse *response, NSData *data, NSError *connectionError) {
        NSDictionary *state = nil;
        NSError *resultError = connectionError;

        if (resultError) {
            resultError = [self errorWithMessage:@"Serveur injoignable. Vérifie l'adresse et le Wi-Fi."];
        } else {
            NSInteger statusCode = 0;
            if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
                statusCode = [(NSHTTPURLResponse *)response statusCode];
            }
            if (statusCode < 200 || statusCode >= 300) {
                resultError = [self errorWithMessage:[NSString stringWithFormat:@"Le serveur a répondu %ld.", (long)statusCode]];
            } else {
                NSError *jsonError = nil;
                id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:&jsonError];
                if (!jsonError && [json isKindOfClass:[NSDictionary class]]) {
                    state = (NSDictionary *)json;
                    NSArray *channels = [state objectForKey:@"channels"];
                    if (![channels isKindOfClass:[NSArray class]]) {
                        state = nil;
                        resultError = [self errorWithMessage:@"Réponse invalide : liste des chaînes absente."];
                    }
                } else {
                    resultError = [self errorWithMessage:@"Réponse invalide du serveur RetroTV."];
                }
            }
        }

        dispatch_async(dispatch_get_main_queue(), ^{
            completion(state, resultError);
        });
    }];
}

+ (void)fetchStateWithCompletion:(RetroTVStateHandler)completion
{
    [self fetchStateFromServer:[self serverURL] completion:completion];
}

+ (void)testServerURL:(NSString *)serverURL completion:(RetroTVServerTestHandler)completion
{
    [self fetchStateFromServer:serverURL completion:^(NSDictionary *state, NSError *error) {
        if (state) {
            completion(YES, @"Serveur RetroTV trouvé.");
        } else {
            completion(NO, error.localizedDescription ?: @"Serveur injoignable.");
        }
    }];
}

@end
