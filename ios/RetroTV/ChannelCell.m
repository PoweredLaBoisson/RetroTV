#import "ChannelCell.h"
#import "RemoteImageLoader.h"
#import "RetroTVClient.h"
#import <QuartzCore/QuartzCore.h>
#import <math.h>

@interface ChannelCell ()
@property (nonatomic, strong) UIImageView *artView;
@property (nonatomic, strong) UILabel *numberLabel;
@property (nonatomic, strong) UILabel *nameLabel;
@property (nonatomic, strong) UILabel *categoryLabel;
@property (nonatomic, strong) UILabel *programLabel;
@end

@implementation ChannelCell

- (id)initWithStyle:(UITableViewCellStyle)style reuseIdentifier:(NSString *)reuseIdentifier
{
    self = [super initWithStyle:style reuseIdentifier:reuseIdentifier];
    if (self) {
        self.backgroundColor = [UIColor colorWithRed:0.075 green:0.090 blue:0.118 alpha:1.0];
        self.contentView.backgroundColor = self.backgroundColor;
        self.selectionStyle = UITableViewCellSelectionStyleGray;
        self.accessoryType = UITableViewCellAccessoryDisclosureIndicator;

        UIView *selected = [[UIView alloc] initWithFrame:self.bounds];
        selected.backgroundColor = [UIColor colorWithRed:0.16 green:0.18 blue:0.22 alpha:1.0];
        self.selectedBackgroundView = selected;

        self.artView = [[UIImageView alloc] initWithFrame:CGRectZero];
        self.artView.contentMode = UIViewContentModeScaleAspectFill;
        self.artView.clipsToBounds = YES;
        self.artView.backgroundColor = [UIColor colorWithRed:0.10 green:0.12 blue:0.15 alpha:1.0];
        self.artView.layer.cornerRadius = 4.0;
        [self.contentView addSubview:self.artView];

        self.numberLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        self.numberLabel.backgroundColor = [UIColor clearColor];
        self.numberLabel.textColor = [UIColor colorWithRed:0.93 green:0.16 blue:0.20 alpha:1.0];
        self.numberLabel.font = [UIFont boldSystemFontOfSize:20.0];
        [self.contentView addSubview:self.numberLabel];

        self.nameLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        self.nameLabel.backgroundColor = [UIColor clearColor];
        self.nameLabel.textColor = [UIColor whiteColor];
        self.nameLabel.font = [UIFont boldSystemFontOfSize:17.0];
        [self.contentView addSubview:self.nameLabel];

        self.categoryLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        self.categoryLabel.backgroundColor = [UIColor clearColor];
        self.categoryLabel.textColor = [UIColor colorWithRed:0.65 green:0.71 blue:0.78 alpha:1.0];
        self.categoryLabel.font = [UIFont systemFontOfSize:12.0];
        [self.contentView addSubview:self.categoryLabel];

        self.programLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        self.programLabel.backgroundColor = [UIColor clearColor];
        self.programLabel.textColor = [UIColor colorWithRed:0.86 green:0.89 blue:0.93 alpha:1.0];
        self.programLabel.font = [UIFont systemFontOfSize:12.0];
        self.programLabel.lineBreakMode = NSLineBreakByTruncatingTail;
        [self.contentView addSubview:self.programLabel];
    }
    return self;
}

- (void)layoutSubviews
{
    [super layoutSubviews];

    CGRect bounds = self.contentView.bounds;
    CGFloat artWidth = 96.0;
    CGFloat artHeight = 54.0;
    CGFloat artX = 12.0;
    CGFloat artY = floorf((bounds.size.height - artHeight) / 2.0);
    self.artView.frame = CGRectMake(artX, artY, artWidth, artHeight);

    CGFloat textX = artX + artWidth + 12.0;
    CGFloat textWidth = bounds.size.width - textX - 34.0;
    if (textWidth < 80.0) {
        textWidth = bounds.size.width - textX - 8.0;
    }

    self.numberLabel.frame = CGRectMake(textX, 13.0, 52.0, 24.0);
    self.nameLabel.frame = CGRectMake(textX + 54.0, 13.0, textWidth - 54.0, 22.0);
    self.categoryLabel.frame = CGRectMake(textX + 54.0, 35.0, textWidth - 54.0, 16.0);
    self.programLabel.frame = CGRectMake(textX, 57.0, textWidth, 18.0);
}

- (void)configureWithChannel:(NSDictionary *)channel
{
    self.channel = channel;

    NSNumber *number = [channel objectForKey:@"number"];
    NSString *name = [channel objectForKey:@"name"];
    NSString *category = [channel objectForKey:@"category"];
    NSString *type = [channel objectForKey:@"type"];
    NSDictionary *playing = [channel objectForKey:@"playing"];
    if (![playing isKindOfClass:[NSDictionary class]]) {
        playing = nil;
    }

    self.numberLabel.text = [number respondsToSelector:@selector(stringValue)] ? [number stringValue] : @"";
    self.nameLabel.text = [name isKindOfClass:[NSString class]] ? name : @"Chaîne";

    NSString *kind = [type isEqualToString:@"weather"] ? @"Météo" : @"TV";
    self.categoryLabel.text = [NSString stringWithFormat:@"%@  •  %@", kind,
                               [category isKindOfClass:[NSString class]] ? category : @"Général"];

    NSString *title = [playing objectForKey:@"title"];
    if (![title isKindOfClass:[NSString class]] || title.length == 0) {
        title = [type isEqualToString:@"weather"] ? @"WeatherStar 4000 en direct" : @"Mire technique";
    }
    self.programLabel.text = [NSString stringWithFormat:@"▶  %@", title];

    // iOS 6 ne décode ni le SVG ni le WebP. Si l'art est dans un de ces formats,
    // on essaie le logo PNG/JPEG de la chaîne, puis la vignette embarquée.
    NSString *artURL = [channel objectForKey:@"artUrl"];
    NSString *logoURL = [channel objectForKey:@"logoUrl"];
    NSString *candidate = nil;
    NSArray *unsupported = [NSArray arrayWithObjects:@".svg", @".webp", nil];

    if ([artURL isKindOfClass:[NSString class]] && artURL.length > 0) {
        NSString *lower = [artURL lowercaseString];
        BOOL skip = NO;
        for (NSString *extension in unsupported) {
            if ([lower hasSuffix:extension]) {
                skip = YES;
                break;
            }
        }
        if (!skip) {
            candidate = artURL;
        }
    }

    if (!candidate && [logoURL isKindOfClass:[NSString class]] && logoURL.length > 0) {
        NSString *lower = [logoURL lowercaseString];
        if (![lower hasSuffix:@".svg"] && ![lower hasSuffix:@".webp"]) {
            candidate = logoURL;
        }
    }

    UIImage *placeholder = [UIImage imageNamed:@"ChannelPlaceholder"];
    self.artView.image = placeholder;

    if (!candidate) {
        self.artURLString = nil;
        return;
    }

    artURL = candidate;
    if (![artURL hasPrefix:@"http://"] && ![artURL hasPrefix:@"https://"]) {
        artURL = [[RetroTVClient serverURL] stringByAppendingString:artURL];
    }
    self.artURLString = artURL;
    NSURL *url = [NSURL URLWithString:artURL];
    NSString *expected = artURL;
    [RemoteImageLoader loadURL:url completion:^(UIImage *image) {
        if (image && [self.artURLString isEqualToString:expected]) {
            self.artView.image = image;
        }
    }];
}

@end
