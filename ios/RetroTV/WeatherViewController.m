#import "WeatherViewController.h"

static NSDictionary *QueryParameters(NSString *query)
{
    NSMutableDictionary *parameters = [NSMutableDictionary dictionary];
    if (![query isKindOfClass:[NSString class]] || query.length == 0) {
        return parameters;
    }

    NSArray *pairs = [query componentsSeparatedByString:@"&"];
    for (NSString *pair in pairs) {
        NSRange separator = [pair rangeOfString:@"="];
        if (separator.location == NSNotFound) {
            continue;
        }
        NSString *key = [pair substringToIndex:separator.location];
        NSString *value = [pair substringFromIndex:separator.location + 1];
        key = [key stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
        value = [value stringByReplacingPercentEscapesUsingEncoding:NSUTF8StringEncoding];
        if (key && value) {
            value = [value stringByReplacingOccurrencesOfString:@"+" withString:@" "];
            [parameters setObject:value forKey:key];
        }
    }
    return parameters;
}

static NSString *WeatherDescription(NSInteger code)
{
    if (code == 0) return @"Ciel dégagé";
    if (code == 1) return @"Plutôt dégagé";
    if (code == 2) return @"Partiellement nuageux";
    if (code == 3) return @"Couvert";
    if (code == 45 || code == 48) return @"Brouillard";
    if (code >= 51 && code <= 57) return @"Bruine";
    if (code >= 61 && code <= 67) return @"Pluie";
    if (code >= 71 && code <= 77) return @"Neige";
    if (code >= 80 && code <= 82) return @"Averses";
    if (code == 85 || code == 86) return @"Averses de neige";
    if (code == 95) return @"Orage";
    if (code == 96 || code == 99) return @"Orage avec grêle";
    return @"Conditions variables";
}

@interface WeatherViewController ()
@property (nonatomic, strong) NSDictionary *channel;
@property (nonatomic, strong) NSDictionary *settings;
@property (nonatomic, strong) UILabel *cityLabel;
@property (nonatomic, strong) UILabel *temperatureLabel;
@property (nonatomic, strong) UILabel *conditionLabel;
@property (nonatomic, strong) UILabel *windLabel;
@property (nonatomic, strong) UILabel *updatedLabel;
@property (nonatomic, strong) UIButton *refreshButton;
@property (nonatomic, strong) UIActivityIndicatorView *spinner;
@property (nonatomic, assign) BOOL loading;
@end

@implementation WeatherViewController

- (id)initWithChannel:(NSDictionary *)channel settings:(NSDictionary *)settings
{
    self = [super initWithNibName:nil bundle:nil];
    if (self) {
        self.channel = channel;
        self.settings = settings;
    }
    return self;
}

- (void)viewDidLoad
{
    [super viewDidLoad];

    self.title = @"Météo";
    self.view.backgroundColor = [UIColor colorWithRed:0.045 green:0.055 blue:0.073 alpha:1.0];

    CGFloat width = self.view.bounds.size.width - 60.0;

    self.cityLabel = [[UILabel alloc] initWithFrame:CGRectMake(30.0, 14.0, width, 24.0)];
    self.cityLabel.backgroundColor = [UIColor clearColor];
    self.cityLabel.textColor = [UIColor colorWithRed:0.65 green:0.71 blue:0.78 alpha:1.0];
    self.cityLabel.font = [UIFont systemFontOfSize:15.0];
    self.cityLabel.textAlignment = NSTextAlignmentCenter;
    [self.view addSubview:self.cityLabel];

    self.temperatureLabel = [[UILabel alloc] initWithFrame:CGRectMake(30.0, 40.0, width, 62.0)];
    self.temperatureLabel.backgroundColor = [UIColor clearColor];
    self.temperatureLabel.textColor = [UIColor whiteColor];
    self.temperatureLabel.font = [UIFont boldSystemFontOfSize:54.0];
    self.temperatureLabel.textAlignment = NSTextAlignmentCenter;
    self.temperatureLabel.text = @"—";
    [self.view addSubview:self.temperatureLabel];

    self.conditionLabel = [[UILabel alloc] initWithFrame:CGRectMake(30.0, 104.0, width, 24.0)];
    self.conditionLabel.backgroundColor = [UIColor clearColor];
    self.conditionLabel.textColor = [UIColor whiteColor];
    self.conditionLabel.font = [UIFont systemFontOfSize:17.0];
    self.conditionLabel.textAlignment = NSTextAlignmentCenter;
    self.conditionLabel.text = @"Chargement…";
    [self.view addSubview:self.conditionLabel];

    self.windLabel = [[UILabel alloc] initWithFrame:CGRectMake(30.0, 130.0, width, 20.0)];
    self.windLabel.backgroundColor = [UIColor clearColor];
    self.windLabel.textColor = [UIColor colorWithRed:0.65 green:0.71 blue:0.78 alpha:1.0];
    self.windLabel.font = [UIFont systemFontOfSize:13.0];
    self.windLabel.textAlignment = NSTextAlignmentCenter;
    [self.view addSubview:self.windLabel];

    self.refreshButton = [UIButton buttonWithType:UIButtonTypeRoundedRect];
    self.refreshButton.frame = CGRectMake((self.view.bounds.size.width - 130.0) / 2.0, 160.0, 130.0, 34.0);
    [self.refreshButton setTitle:@"Rafraîchir" forState:UIControlStateNormal];
    [self.refreshButton addTarget:self action:@selector(refreshTapped:) forControlEvents:UIControlEventTouchUpInside];
    [self.view addSubview:self.refreshButton];

    self.spinner = [[UIActivityIndicatorView alloc] initWithActivityIndicatorStyle:UIActivityIndicatorViewStyleWhite];
    self.spinner.frame = CGRectMake(self.view.bounds.size.width - 52.0, 16.0, 24.0, 24.0);
    self.spinner.hidesWhenStopped = YES;
    [self.view addSubview:self.spinner];

    self.updatedLabel = [[UILabel alloc] initWithFrame:CGRectMake(30.0, 200.0, width, 18.0)];
    self.updatedLabel.backgroundColor = [UIColor clearColor];
    self.updatedLabel.textColor = [UIColor colorWithRed:0.48 green:0.53 blue:0.60 alpha:1.0];
    self.updatedLabel.font = [UIFont systemFontOfSize:11.0];
    self.updatedLabel.textAlignment = NSTextAlignmentCenter;
    [self.view addSubview:self.updatedLabel];

    UILabel *noteLabel = [[UILabel alloc] initWithFrame:CGRectMake(30.0, 220.0, width, 34.0)];
    noteLabel.backgroundColor = [UIColor clearColor];
    noteLabel.textColor = [UIColor colorWithRed:0.48 green:0.53 blue:0.60 alpha:1.0];
    noteLabel.font = [UIFont systemFontOfSize:10.0];
    noteLabel.textAlignment = NSTextAlignmentCenter;
    noteLabel.numberOfLines = 2;
    noteLabel.text = @"Météo simplifiée de secours. Le direct WeatherStar est disponible avec le serveur 1.5.";
    [self.view addSubview:noteLabel];

    [self loadWeather];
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

- (void)refreshTapped:(id)sender
{
    [self loadWeather];
}

- (void)showMessage:(NSString *)message color:(UIColor *)color
{
    self.conditionLabel.text = message;
    self.conditionLabel.textColor = color ?: [UIColor whiteColor];
}

- (void)loadWeather
{
    if (self.loading) {
        return;
    }

    NSString *channelQuery = [self.channel objectForKey:@"weatherQuery"];
    NSString *query = nil;
    if ([channelQuery isKindOfClass:[NSString class]] && channelQuery.length > 0) {
        query = channelQuery;
    } else {
        query = [self.settings objectForKey:@"ws4kpQuery"];
    }

    if (![query isKindOfClass:[NSString class]] || query.length == 0) {
        [self showMessage:@"Ville non configurée dans le studio." color:[UIColor colorWithRed:0.95 green:0.38 blue:0.36 alpha:1.0]];
        return;
    }

    NSDictionary *parameters = QueryParameters(query);
    NSString *cityQuery = [parameters objectForKey:@"latLonQuery"];
    NSString *latLonValue = [parameters objectForKey:@"latLon"];

    NSString *city = nil;
    if ([cityQuery isKindOfClass:[NSString class]] && cityQuery.length > 0) {
        NSArray *parts = [cityQuery componentsSeparatedByString:@","];
        city = [[parts objectAtIndex:0] stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
    }
    self.cityLabel.text = city.length > 0 ? city : @"Météo";

    double latitude = 0.0;
    double longitude = 0.0;
    BOOL hasCoordinates = NO;
    if ([latLonValue isKindOfClass:[NSString class]] && latLonValue.length > 0) {
        NSData *jsonData = [latLonValue dataUsingEncoding:NSUTF8StringEncoding];
        NSError *jsonError = nil;
        NSDictionary *coordinates = [NSJSONSerialization JSONObjectWithData:jsonData options:0 error:&jsonError];
        if (!jsonError && [coordinates isKindOfClass:[NSDictionary class]]) {
            NSNumber *lat = [coordinates objectForKey:@"lat"];
            NSNumber *lon = [coordinates objectForKey:@"lon"];
            if ([lat isKindOfClass:[NSNumber class]] && [lon isKindOfClass:[NSNumber class]]) {
                latitude = [lat doubleValue];
                longitude = [lon doubleValue];
                hasCoordinates = YES;
            }
        }
    }

    if (!hasCoordinates) {
        [self showMessage:@"Coordonnées de la ville absentes. Reconfigure la ville dans le studio." color:[UIColor colorWithRed:0.95 green:0.38 blue:0.36 alpha:1.0]];
        return;
    }

    self.loading = YES;
    self.refreshButton.enabled = NO;
    [self.spinner startAnimating];
    [self showMessage:@"Chargement…" color:[UIColor whiteColor]];
    self.windLabel.text = @"";
    self.updatedLabel.text = @"";

    NSString *urlString = [NSString stringWithFormat:@"https://api.open-meteo.com/v1/forecast?latitude=%.5f&longitude=%.5f&current_weather=true&timezone=auto",
                           latitude, longitude];
    NSURL *url = [NSURL URLWithString:urlString];
    NSURLRequest *request = [NSURLRequest requestWithURL:url
                                             cachePolicy:NSURLRequestReloadIgnoringLocalCacheData
                                         timeoutInterval:10.0];
    NSOperationQueue *queue = [[NSOperationQueue alloc] init];

    [NSURLConnection sendAsynchronousRequest:request queue:queue completionHandler:^(NSURLResponse *response, NSData *data, NSError *connectionError) {
        NSDictionary *current = nil;
        NSInteger statusCode = 0;
        if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
            statusCode = [(NSHTTPURLResponse *)response statusCode];
        }
        if (!connectionError && statusCode >= 200 && statusCode < 300 && data) {
            NSError *jsonError = nil;
            id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:&jsonError];
            if (!jsonError && [json isKindOfClass:[NSDictionary class]]) {
                NSDictionary *weather = [(NSDictionary *)json objectForKey:@"current_weather"];
                if ([weather isKindOfClass:[NSDictionary class]]) {
                    current = weather;
                }
            }
        }

        dispatch_async(dispatch_get_main_queue(), ^{
            self.loading = NO;
            self.refreshButton.enabled = YES;
            [self.spinner stopAnimating];

            if (!current) {
                [self showMessage:@"Météo indisponible. Vérifie la connexion Internet." color:[UIColor colorWithRed:0.95 green:0.38 blue:0.36 alpha:1.0]];
                return;
            }

            NSNumber *temperature = [current objectForKey:@"temperature"];
            NSNumber *windspeed = [current objectForKey:@"windspeed"];
            NSNumber *weathercode = [current objectForKey:@"weathercode"];
            NSString *time = [current objectForKey:@"time"];

            if ([temperature isKindOfClass:[NSNumber class]]) {
                self.temperatureLabel.text = [NSString stringWithFormat:@"%.0f °C", [temperature doubleValue]];
            }
            if ([weathercode isKindOfClass:[NSNumber class]]) {
                [self showMessage:WeatherDescription([weathercode integerValue]) color:[UIColor whiteColor]];
            } else {
                [self showMessage:@"Conditions variables" color:[UIColor whiteColor]];
            }
            if ([windspeed isKindOfClass:[NSNumber class]]) {
                self.windLabel.text = [NSString stringWithFormat:@"Vent : %.0f km/h", [windspeed doubleValue]];
            } else {
                self.windLabel.text = @"";
            }
            if ([time isKindOfClass:[NSString class]]) {
                self.updatedLabel.text = [NSString stringWithFormat:@"Mise à jour : %@", time];
            }
        });
    }];
}

@end
