#import "ChannelListViewController.h"
#import "ChannelCell.h"
#import "RetroTVClient.h"
#import "SettingsViewController.h"
#import "WeatherViewController.h"
#import "RemoteImageLoader.h"
#import <MediaPlayer/MediaPlayer.h>

static const NSInteger RetroTVLogoOverlayTag = 0x4c4f474f;

@interface RetroTVLogoOverlayView : UIView
@property (nonatomic, assign) CGFloat xFraction;
@property (nonatomic, assign) CGFloat yFraction;
@property (nonatomic, assign) CGFloat widthFraction;
@property (nonatomic, strong) UIImageView *imageView;
@end

@implementation RetroTVLogoOverlayView

- (id)initWithFrame:(CGRect)frame
{
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.userInteractionEnabled = NO;
        self.imageView = [[UIImageView alloc] initWithFrame:CGRectZero];
        self.imageView.contentMode = UIViewContentModeScaleAspectFit;
        self.imageView.userInteractionEnabled = NO;
        [self addSubview:self.imageView];
    }
    return self;
}

- (void)layoutSubviews
{
    [super layoutSubviews];
    CGSize host = self.bounds.size;
    UIImage *image = self.imageView.image;
    if (!image || host.width < 1.0 || host.height < 1.0) return;
    CGFloat width = host.width * MAX(0.03, MIN(0.9, self.widthFraction));
    CGFloat ratio = image.size.width > 0.0 ? image.size.height / image.size.width : 0.4;
    CGFloat height = width * ratio;
    CGFloat x = host.width * MAX(0.0, MIN(1.0, self.xFraction));
    CGFloat y = host.height * MAX(0.0, MIN(1.0, self.yFraction));
    x = MAX(0.0, MIN(host.width - width, x));
    y = MAX(0.0, MIN(host.height - height, y));
    self.imageView.frame = CGRectMake(x, y, width, height);
}

@end

@interface ChannelListViewController ()
@property (nonatomic, strong) NSArray *channels;
@property (nonatomic, strong) NSDictionary *settings;
@property (nonatomic, strong) NSDictionary *state;
@property (nonatomic, strong) UILabel *footerLabel;
@property (nonatomic, strong) UIView *errorView;
@property (nonatomic, strong) UILabel *errorLabel;
@property (nonatomic, strong) NSTimer *refreshTimer;
@property (nonatomic, assign) BOOL loading;
@property (nonatomic, assign) BOOL firstLoad;
@property (nonatomic, strong) NSDictionary *pendingWeatherChannel;
@property (nonatomic, strong) NSDictionary *activeChannel;
@property (nonatomic, copy) NSString *pendingMediaID;
@property (nonatomic, assign) BOOL fallbackAttempted;
@property (nonatomic, strong) MPMoviePlayerViewController *activePlayer;
@property (nonatomic, strong) MPMoviePlayerController *adPlayer;
@property (nonatomic, strong) UIView *adOverlayView;
@property (nonatomic, strong) NSTimer *adTimer;
@property (nonatomic, strong) NSTimer *adWatchdog;
@property (nonatomic, strong) NSArray *adBreaks;
@property (nonatomic, assign) NSInteger nextAdIndex;
@property (nonatomic, assign) NSTimeInterval contentOffset;
@property (nonatomic, assign) BOOL adPlaying;
- (void)playStreamURLString:(NSString *)stream;
- (void)addLogoOverlayToPlayer:(MPMoviePlayerViewController *)player;
- (void)moviePlayerPlaybackDidFinish:(NSNotification *)notification;
- (void)showNativeWeather:(NSDictionary *)channel;
- (void)prepareAdBreaksForChannel:(NSDictionary *)channel offset:(NSTimeInterval)offset;
- (void)scheduleNextAd;
- (void)adTimerFired:(NSTimer *)timer;
- (void)playAdBreak:(NSDictionary *)adBreak;
- (void)adPlaybackDidFinish:(NSNotification *)notification;
- (void)adWatchdogFired:(NSTimer *)timer;
- (void)finishAdPlayback;
- (void)stopAdPlayback;
- (void)cancelAdTimer;
@end

@implementation ChannelListViewController

- (void)viewDidLoad
{
    [super viewDidLoad];

    self.title = @"R.Net TV";
    self.channels = [NSArray array];
    self.settings = [NSDictionary dictionary];
    self.firstLoad = YES;

    self.tableView.backgroundColor = [UIColor colorWithRed:0.045 green:0.055 blue:0.073 alpha:1.0];
    self.tableView.separatorColor = [UIColor colorWithRed:0.16 green:0.18 blue:0.22 alpha:1.0];
    self.tableView.rowHeight = 84.0;
    self.tableView.indicatorStyle = UIScrollViewIndicatorStyleWhite;

    self.refreshControl = [[UIRefreshControl alloc] init];
    self.refreshControl.tintColor = [UIColor lightGrayColor];
    [self.refreshControl addTarget:self action:@selector(refreshPulled:) forControlEvents:UIControlEventValueChanged];

    UIBarButtonItem *settingsItem = [[UIBarButtonItem alloc] initWithTitle:@"Réglages"
                                                                    style:UIBarButtonItemStyleBordered
                                                                   target:self
                                                                   action:@selector(openSettings:)];
    self.navigationItem.leftBarButtonItem = settingsItem;

    UIBarButtonItem *refreshItem = [[UIBarButtonItem alloc] initWithBarButtonSystemItem:UIBarButtonSystemItemRefresh
                                                                                 target:self
                                                                                 action:@selector(refreshTapped:)];
    self.navigationItem.rightBarButtonItem = refreshItem;

    self.footerLabel = [[UILabel alloc] initWithFrame:CGRectMake(0, 0, 320, 30)];
    self.footerLabel.backgroundColor = [UIColor clearColor];
    self.footerLabel.textColor = [UIColor colorWithRed:0.48 green:0.53 blue:0.60 alpha:1.0];
    self.footerLabel.font = [UIFont systemFontOfSize:11.0];
    self.footerLabel.textAlignment = NSTextAlignmentCenter;
    self.tableView.tableFooterView = self.footerLabel;

    [self buildErrorView];
    [self updateFooter];
    [self loadState];
}

- (void)viewWillAppear:(BOOL)animated
{
    [super viewWillAppear:animated];
    if (!self.firstLoad) {
        [self loadState];
    }
}

- (void)viewDidAppear:(BOOL)animated
{
    [super viewDidAppear:animated];
    self.firstLoad = NO;
    [self startRefreshTimer];
}

- (void)viewWillDisappear:(BOOL)animated
{
    [super viewWillDisappear:animated];
    [self stopRefreshTimer];
}

- (void)dealloc
{
    [self stopRefreshTimer];
    [self cancelAdTimer];
    [self.adWatchdog invalidate];
    [self stopAdPlayback];
    [[NSNotificationCenter defaultCenter] removeObserver:self];
}

- (UIInterfaceOrientationMask)supportedInterfaceOrientations
{
    return UIInterfaceOrientationMaskLandscape;
}

- (BOOL)shouldAutorotateToInterfaceOrientation:(UIInterfaceOrientation)toInterfaceOrientation
{
    return UIInterfaceOrientationIsLandscape(toInterfaceOrientation);
}

- (UIInterfaceOrientation)preferredInterfaceOrientationForPresentation
{
    return UIInterfaceOrientationLandscapeLeft;
}

- (void)buildErrorView
{
    self.errorView = [[UIView alloc] initWithFrame:self.view.bounds];
    self.errorView.backgroundColor = self.tableView.backgroundColor;

    self.errorLabel = [[UILabel alloc] initWithFrame:CGRectMake(20, 60, self.view.bounds.size.width - 40, 80)];
    self.errorLabel.backgroundColor = [UIColor clearColor];
    self.errorLabel.textColor = [UIColor colorWithRed:0.86 green:0.89 blue:0.93 alpha:1.0];
    self.errorLabel.font = [UIFont systemFontOfSize:15.0];
    self.errorLabel.textAlignment = NSTextAlignmentCenter;
    self.errorLabel.numberOfLines = 4;
    [self.errorView addSubview:self.errorLabel];

    UIButton *settingsButton = [UIButton buttonWithType:UIButtonTypeRoundedRect];
    settingsButton.frame = CGRectMake((self.view.bounds.size.width - 150.0) / 2.0, 155.0, 150.0, 40.0);
    [settingsButton setTitle:@"Ouvrir les réglages" forState:UIControlStateNormal];
    [settingsButton addTarget:self action:@selector(openSettings:) forControlEvents:UIControlEventTouchUpInside];
    [self.errorView addSubview:settingsButton];

    self.tableView.backgroundView = self.errorView;
    self.errorView.hidden = YES;
}

- (void)startRefreshTimer
{
    [self stopRefreshTimer];
    self.refreshTimer = [NSTimer scheduledTimerWithTimeInterval:30.0
                                                        target:self
                                                      selector:@selector(timerFired:)
                                                      userInfo:nil
                                                       repeats:YES];
}

- (void)stopRefreshTimer
{
    [self.refreshTimer invalidate];
    self.refreshTimer = nil;
}

- (void)timerFired:(NSTimer *)timer
{
    [self loadState];
}

- (void)refreshPulled:(id)sender
{
    [self loadState];
}

- (void)refreshTapped:(id)sender
{
    [self.refreshControl beginRefreshing];
    [self loadState];
}

- (void)loadState
{
    if (self.loading) {
        return;
    }
    self.loading = YES;

    [RetroTVClient fetchStateWithCompletion:^(NSDictionary *state, NSError *error) {
        self.loading = NO;
        [self.refreshControl endRefreshing];

        if (state) {
            NSArray *channels = [state objectForKey:@"channels"];
            NSArray *sorted = [channels sortedArrayUsingComparator:^NSComparisonResult(id first, id second) {
                NSNumber *a = [(NSDictionary *)first objectForKey:@"number"];
                NSNumber *b = [(NSDictionary *)second objectForKey:@"number"];
                return [a compare:b];
            }];
            self.channels = sorted;
            self.state = state;
            NSDictionary *settings = [state objectForKey:@"settings"];
            self.settings = [settings isKindOfClass:[NSDictionary class]] ? settings : [NSDictionary dictionary];
            self.tableView.backgroundView.hidden = YES;
        } else {
            self.errorLabel.text = error.localizedDescription ?: @"Serveur injoignable.";
            self.tableView.backgroundView.hidden = NO;
        }

        [self.tableView reloadData];
        [self updateFooter];
    }];
}

- (void)updateFooter
{
    self.footerLabel.text = [NSString stringWithFormat:@"Serveur : %@", [RetroTVClient serverURL]];
    [self.footerLabel sizeToFit];
    CGRect frame = self.footerLabel.frame;
    frame.size.width = self.view.bounds.size.width;
    frame.size.height = 30.0;
    self.footerLabel.frame = frame;
    self.tableView.tableFooterView = self.footerLabel;
}

- (NSInteger)numberOfSectionsInTableView:(UITableView *)tableView
{
    return 1;
}

- (NSInteger)tableView:(UITableView *)tableView numberOfRowsInSection:(NSInteger)section
{
    return self.channels.count;
}

- (UITableViewCell *)tableView:(UITableView *)tableView cellForRowAtIndexPath:(NSIndexPath *)indexPath
{
    static NSString *cellIdentifier = @"ChannelCell";
    ChannelCell *cell = (ChannelCell *)[tableView dequeueReusableCellWithIdentifier:cellIdentifier];
    if (!cell) {
        cell = [[ChannelCell alloc] initWithStyle:UITableViewCellStyleDefault reuseIdentifier:cellIdentifier];
    }

    NSDictionary *channel = [self.channels objectAtIndex:indexPath.row];
    [cell configureWithChannel:channel];
    return cell;
}

- (void)tableView:(UITableView *)tableView didSelectRowAtIndexPath:(NSIndexPath *)indexPath
{
    [tableView deselectRowAtIndexPath:indexPath animated:YES];
    NSDictionary *channel = [self.channels objectAtIndex:indexPath.row];
    NSString *type = [channel objectForKey:@"type"];
    self.activeChannel = channel;
    self.fallbackAttempted = NO;
    self.pendingWeatherChannel = nil;
    self.pendingMediaID = nil;

    [self prepareAdBreaksForChannel:channel offset:0];

    if ([type isEqualToString:@"weather"]) {
        NSString *live = [RetroTVClient liveURLStringForChannel:channel];
        if (live) {
            self.pendingWeatherChannel = channel;
            [self playStreamURLString:live];
            return;
        }
        [self showNativeWeather:channel];
        return;
    }

    NSDictionary *playing = [channel objectForKey:@"playing"];
    id mediaID = nil;
    if ([playing isKindOfClass:[NSDictionary class]]) {
        mediaID = [playing objectForKey:@"mediaId"];
    }

    if (![mediaID isKindOfClass:[NSString class]] || [mediaID length] == 0) {
        [self showMessage:@"Mire technique"
                  message:@"Aucun programme n'est en cours sur cette chaîne."];
        return;
    }

    NSNumber *offsetValue = [playing objectForKey:@"offset"];
    NSTimeInterval offset = [offsetValue respondsToSelector:@selector(doubleValue)] ? [offsetValue doubleValue] : 0.0;
    [self prepareAdBreaksForChannel:channel offset:offset];
    self.pendingMediaID = mediaID;
    NSString *quality = [channel objectForKey:@"videoQuality"];
    if (![quality isKindOfClass:[NSString class]] || quality.length == 0) quality = @"720p";
    BOOL crt = [[channel objectForKey:@"crtFilter"] boolValue];
    NSString *stream = [RetroTVClient playbackURLStringForMediaID:mediaID
                                                           offset:offset
                                                          quality:quality
                                                              crt:crt
                                                            state:self.state];
    [self playStreamURLString:stream];
}

- (void)showNativeWeather:(NSDictionary *)channel
{
    WeatherViewController *weather = [[WeatherViewController alloc] initWithChannel:channel settings:self.settings];
    [self.navigationController pushViewController:weather animated:YES];
}

- (void)playStreamURLString:(NSString *)stream
{
    [self cancelAdTimer];
    [self stopAdPlayback];
    NSURL *url = stream ? [NSURL URLWithString:stream] : nil;
    if (!url) {
        [self showMessage:@"Lecture impossible" message:@"Adresse du flux invalide."];
        return;
    }

    MPMoviePlayerViewController *player = [[MPMoviePlayerViewController alloc] initWithContentURL:url];
    player.moviePlayer.movieSourceType = [stream rangeOfString:@".m3u8"].location != NSNotFound
        ? MPMovieSourceTypeStreaming
        : MPMovieSourceTypeFile;
    player.moviePlayer.controlStyle = MPMovieControlStyleFullscreen;
    player.moviePlayer.scalingMode = MPMovieScalingModeAspectFit;
    player.moviePlayer.shouldAutoplay = YES;

    NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
    [center removeObserver:self name:MPMoviePlayerPlaybackDidFinishNotification object:nil];
    [center addObserver:self
               selector:@selector(moviePlayerPlaybackDidFinish:)
                   name:MPMoviePlayerPlaybackDidFinishNotification
                 object:player.moviePlayer];
    self.activePlayer = player;
    [self presentMoviePlayerViewControllerAnimated:player];

    dispatch_time_t popTime = dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.35 * NSEC_PER_SEC));
    dispatch_after(popTime, dispatch_get_main_queue(), ^{
        [self addLogoOverlayToPlayer:player];
        [self scheduleNextAd];
    });
}

- (void)addLogoOverlayToPlayer:(MPMoviePlayerViewController *)player
{
    NSDictionary *channel = self.activeChannel;
    NSString *logoURL = [channel objectForKey:@"logoUrl"];
    if (![logoURL isKindOfClass:[NSString class]] || logoURL.length == 0) return;

    UIView *host = player.moviePlayer.view;
    if (!host) return;
    for (UIView *view in host.subviews) {
        if (view.tag == RetroTVLogoOverlayTag) [view removeFromSuperview];
    }

    if (![logoURL hasPrefix:@"http://"] && ![logoURL hasPrefix:@"https://"]) {
        logoURL = [[RetroTVClient serverURL] stringByAppendingString:logoURL];
    }
    NSURL *url = [NSURL URLWithString:logoURL];
    if (!url) return;

    CGFloat width = 0.12;
    id widthValue = [channel objectForKey:@"logoWidth"];
    if ([widthValue respondsToSelector:@selector(doubleValue)]) width = [widthValue doubleValue];
    CGFloat x = 0.03;
    CGFloat y = 0.04;
    id xValue = [channel objectForKey:@"logoX"];
    id yValue = [channel objectForKey:@"logoY"];
    if ([xValue respondsToSelector:@selector(doubleValue)]) x = [xValue doubleValue];
    if ([yValue respondsToSelector:@selector(doubleValue)]) y = [yValue doubleValue];
    if (![xValue respondsToSelector:@selector(doubleValue)] || ![yValue respondsToSelector:@selector(doubleValue)]) {
        NSString *position = [channel objectForKey:@"logoPosition"];
        if ([position isEqualToString:@"top-center"]) { x = 0.44; y = 0.04; }
        else if ([position isEqualToString:@"top-right"]) { x = 0.85; y = 0.04; }
        else if ([position isEqualToString:@"middle-left"]) { x = 0.03; y = 0.44; }
        else if ([position isEqualToString:@"center"]) { x = 0.44; y = 0.44; }
        else if ([position isEqualToString:@"middle-right"]) { x = 0.85; y = 0.44; }
        else if ([position isEqualToString:@"bottom-left"]) { x = 0.03; y = 0.78; }
        else if ([position isEqualToString:@"bottom-center"]) { x = 0.44; y = 0.78; }
        else if ([position isEqualToString:@"bottom-right"]) { x = 0.85; y = 0.78; }
    }

    RetroTVLogoOverlayView *overlay = [[RetroTVLogoOverlayView alloc] initWithFrame:host.bounds];
    overlay.tag = RetroTVLogoOverlayTag;
    overlay.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    overlay.xFraction = x;
    overlay.yFraction = y;
    overlay.widthFraction = width;
    [host addSubview:overlay];
    [host bringSubviewToFront:overlay];

    [RemoteImageLoader loadURL:url completion:^(UIImage *image) {
        if (!image) return;
        overlay.imageView.image = image;
        [overlay setNeedsLayout];
    }];
}

- (void)moviePlayerPlaybackDidFinish:(NSNotification *)notification
{
    [self cancelAdTimer];
    [self stopAdPlayback];
    self.activePlayer = nil;
    [[NSNotificationCenter defaultCenter] removeObserver:self
                                                    name:MPMoviePlayerPlaybackDidFinishNotification
                                                  object:notification.object];
    NSNumber *reason = [notification.userInfo objectForKey:MPMoviePlayerPlaybackDidFinishReasonUserInfoKey];
    if (![reason respondsToSelector:@selector(integerValue)]
        || [reason integerValue] != MPMovieFinishReasonPlaybackError) {
        return;
    }

    if (self.pendingWeatherChannel && !self.fallbackAttempted) {
        self.fallbackAttempted = YES;
        NSDictionary *channel = self.pendingWeatherChannel;
        self.pendingWeatherChannel = nil;
        if (self.presentedViewController) {
            [self dismissViewControllerAnimated:YES completion:^{ [self showNativeWeather:channel]; }];
        } else {
            [self showNativeWeather:channel];
        }
        return;
    }

    if (self.pendingMediaID && !self.fallbackAttempted) {
        self.fallbackAttempted = YES;
        self.adBreaks = [NSArray array];
        NSString *fallback = [RetroTVClient transcodeURLStringForMediaID:self.pendingMediaID];
        if (fallback) {
            if (self.presentedViewController) {
                [self dismissViewControllerAnimated:YES completion:^{ [self playStreamURLString:fallback]; }];
            } else {
                [self playStreamURLString:fallback];
            }
            return;
        }
    }

    NSError *error = [notification.userInfo objectForKey:@"error"];
    NSString *detail = error.localizedDescription ?: @"Le flux HLS n’a pas pu démarrer.";
    [self showMessage:@"Lecture impossible" message:detail];
}

- (void)prepareAdBreaksForChannel:(NSDictionary *)channel offset:(NSTimeInterval)offset
{
    [self cancelAdTimer];
    NSArray *incoming = [channel objectForKey:@"adBreaks"];
    if (![incoming isKindOfClass:[NSArray class]]) incoming = [NSArray array];

    NSMutableArray *valid = [NSMutableArray array];
    for (NSDictionary *item in incoming) {
        if (![item isKindOfClass:[NSDictionary class]]) continue;
        NSString *stream = [item objectForKey:@"streamUrl"];
        NSNumber *at = [item objectForKey:@"at"];
        if (![stream isKindOfClass:[NSString class]] || stream.length == 0) continue;
        if (![at respondsToSelector:@selector(doubleValue)]) continue;
        [valid addObject:item];
    }
    [valid sortUsingComparator:^NSComparisonResult(NSDictionary *first, NSDictionary *second) {
        return [[first objectForKey:@"at"] compare:[second objectForKey:@"at"]];
    }];
    self.adBreaks = valid;
    self.contentOffset = MAX(0.0, offset);
    self.nextAdIndex = 0;
    while (self.nextAdIndex < (NSInteger)self.adBreaks.count) {
        NSDictionary *item = [self.adBreaks objectAtIndex:self.nextAdIndex];
        if ([[item objectForKey:@"at"] doubleValue] > self.contentOffset + 0.5) break;
        self.nextAdIndex += 1;
    }
}

- (void)cancelAdTimer
{
    [self.adTimer invalidate];
    self.adTimer = nil;
}

- (void)scheduleNextAd
{
    [self cancelAdTimer];
    if (self.adPlaying || !self.activePlayer || self.nextAdIndex >= (NSInteger)self.adBreaks.count) return;
    // Le temps de contenu n'avance que lorsque le lecteur joue : une pause
    // décale la prochaine pub au lieu de la déclencher au retour.
    self.adTimer = [NSTimer scheduledTimerWithTimeInterval:1.0
                                                    target:self
                                                  selector:@selector(adTimerFired:)
                                                  userInfo:nil
                                                   repeats:YES];
}

- (void)adTimerFired:(NSTimer *)timer
{
    if (self.adPlaying || !self.activePlayer || self.nextAdIndex >= (NSInteger)self.adBreaks.count) {
        [self cancelAdTimer];
        return;
    }
    MPMoviePlayerViewController *player = self.activePlayer;
    if (player.moviePlayer.playbackState != MPMoviePlaybackStatePlaying) return;

    self.contentOffset += 1.0;
    NSDictionary *item = [self.adBreaks objectAtIndex:self.nextAdIndex];
    NSTimeInterval at = [[item objectForKey:@"at"] doubleValue];
    if (self.contentOffset + 0.25 < at) return;
    [self playAdBreak:item];
}

- (void)playAdBreak:(NSDictionary *)adBreak
{
    if (self.adPlaying || !self.activePlayer) return;
    NSString *stream = [adBreak objectForKey:@"streamUrl"];
    if (![stream isKindOfClass:[NSString class]] || stream.length == 0) {
        self.nextAdIndex += 1;
        [self scheduleNextAd];
        return;
    }
    if (![stream hasPrefix:@"http://"] && ![stream hasPrefix:@"https://"]) {
        stream = [[RetroTVClient serverURL] stringByAppendingString:stream];
    }
    NSURL *url = [NSURL URLWithString:stream];
    if (!url) {
        self.nextAdIndex += 1;
        [self scheduleNextAd];
        return;
    }

    [self cancelAdTimer];
    self.adPlaying = YES;
    self.contentOffset = [[adBreak objectForKey:@"at"] doubleValue];
    self.nextAdIndex += 1;
    [self.activePlayer.moviePlayer pause];

    MPMoviePlayerController *adPlayer = [[MPMoviePlayerController alloc] initWithContentURL:url];
    adPlayer.movieSourceType = MPMovieSourceTypeFile;
    adPlayer.controlStyle = MPMovieControlStyleNone;
    adPlayer.scalingMode = MPMovieScalingModeAspectFit;
    adPlayer.shouldAutoplay = YES;
    if (!adPlayer.view) {
        self.adPlaying = NO;
        [self.activePlayer.moviePlayer play];
        [self scheduleNextAd];
        return;
    }

    UIView *host = self.activePlayer.view;
    if (!host) {
        self.adPlaying = NO;
        [self.activePlayer.moviePlayer play];
        [self scheduleNextAd];
        return;
    }

    adPlayer.view.frame = host.bounds;
    adPlayer.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    adPlayer.view.backgroundColor = [UIColor blackColor];
    [host addSubview:adPlayer.view];
    [host bringSubviewToFront:adPlayer.view];

    UIView *badge = [[UIView alloc] initWithFrame:CGRectMake(24.0, 24.0, MIN(host.bounds.size.width - 48.0, 460.0), 34.0)];
    badge.backgroundColor = [UIColor colorWithRed:0.89 green:0.03 blue:0.08 alpha:0.94];
    badge.autoresizingMask = UIViewAutoresizingFlexibleRightMargin;
    badge.userInteractionEnabled = NO;
    UILabel *label = [[UILabel alloc] initWithFrame:CGRectInset(badge.bounds, 10.0, 0.0)];
    label.backgroundColor = [UIColor clearColor];
    label.textColor = [UIColor whiteColor];
    label.font = [UIFont boldSystemFontOfSize:12.0];
    label.text = [NSString stringWithFormat:@"PUBLICITÉ · %@", [adBreak objectForKey:@"title"] ?: @""];
    [badge addSubview:label];
    [host addSubview:badge];
    [host bringSubviewToFront:badge];

    self.adPlayer = adPlayer;
    self.adOverlayView = badge;
    [[NSNotificationCenter defaultCenter] addObserver:self
                                             selector:@selector(adPlaybackDidFinish:)
                                                 name:MPMoviePlayerPlaybackDidFinishNotification
                                               object:adPlayer];
    [adPlayer play];

    NSTimeInterval duration = [[adBreak objectForKey:@"duration"] doubleValue];
    if (duration < 1.0) duration = 60.0;
    self.adWatchdog = [NSTimer scheduledTimerWithTimeInterval:duration + 12.0
                                                      target:self
                                                    selector:@selector(adWatchdogFired:)
                                                    userInfo:nil
                                                     repeats:NO];
}

- (void)adPlaybackDidFinish:(NSNotification *)notification
{
    if (notification.object != self.adPlayer) return;
    [self finishAdPlayback];
}

- (void)adWatchdogFired:(NSTimer *)timer
{
    self.adWatchdog = nil;
    if (self.adPlaying) [self finishAdPlayback];
}

- (void)finishAdPlayback
{
    if (!self.adPlaying && !self.adPlayer) return;
    [self.adWatchdog invalidate];
    self.adWatchdog = nil;
    if (self.adPlayer) {
        [[NSNotificationCenter defaultCenter] removeObserver:self
                                                        name:MPMoviePlayerPlaybackDidFinishNotification
                                                      object:self.adPlayer];
        [self.adPlayer stop];
        [self.adPlayer.view removeFromSuperview];
    }
    [self.adOverlayView removeFromSuperview];
    self.adOverlayView = nil;
    self.adPlayer = nil;
    self.adPlaying = NO;
    if (self.activePlayer) [self.activePlayer.moviePlayer play];
    [self scheduleNextAd];
}

- (void)stopAdPlayback
{
    [self cancelAdTimer];
    [self.adWatchdog invalidate];
    self.adWatchdog = nil;
    if (self.adPlayer) {
        [[NSNotificationCenter defaultCenter] removeObserver:self
                                                        name:MPMoviePlayerPlaybackDidFinishNotification
                                                      object:self.adPlayer];
        [self.adPlayer stop];
        [self.adPlayer.view removeFromSuperview];
    }
    [self.adOverlayView removeFromSuperview];
    self.adOverlayView = nil;
    self.adPlayer = nil;
    self.adPlaying = NO;
}

- (void)openSettings:(id)sender
{
    SettingsViewController *settings = [[SettingsViewController alloc] initWithNibName:nil bundle:nil];
    UINavigationController *navigation = [[UINavigationController alloc] initWithRootViewController:settings];
    navigation.navigationBar.barStyle = UIBarStyleBlack;
    navigation.modalPresentationStyle = UIModalPresentationFullScreen;
    [self presentViewController:navigation animated:YES completion:nil];
}

- (void)showMessage:(NSString *)title message:(NSString *)message
{
    UIAlertView *alert = [[UIAlertView alloc] initWithTitle:title
                                                    message:message
                                                   delegate:nil
                                          cancelButtonTitle:@"OK"
                                          otherButtonTitles:nil];
    [alert show];
}

@end
