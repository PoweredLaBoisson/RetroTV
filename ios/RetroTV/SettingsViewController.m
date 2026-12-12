#import "SettingsViewController.h"
#import "RetroTVClient.h"
#import <math.h>

@interface SettingsViewController ()
@property (nonatomic, strong) UITextField *serverField;
@property (nonatomic, strong) UIButton *saveButton;
@property (nonatomic, strong) UILabel *statusLabel;
@property (nonatomic, assign) BOOL testing;
@end

@implementation SettingsViewController

- (void)viewDidLoad
{
    [super viewDidLoad];

    self.title = @"Réglages";
    self.view.backgroundColor = [UIColor colorWithRed:0.045 green:0.055 blue:0.073 alpha:1.0];

    UIBarButtonItem *closeItem = [[UIBarButtonItem alloc] initWithTitle:@"Fermer"
                                                                  style:UIBarButtonItemStyleBordered
                                                                 target:self
                                                                 action:@selector(close:)];
    self.navigationItem.leftBarButtonItem = closeItem;

    CGFloat width = self.view.bounds.size.width - 80.0;
    if (width > 520.0) {
        width = 520.0;
    }
    CGFloat x = floorf((self.view.bounds.size.width - width) / 2.0);

    UILabel *titleLabel = [[UILabel alloc] initWithFrame:CGRectMake(x, 18.0, width, 22.0)];
    titleLabel.backgroundColor = [UIColor clearColor];
    titleLabel.textColor = [UIColor whiteColor];
    titleLabel.font = [UIFont boldSystemFontOfSize:16.0];
    titleLabel.text = @"Adresse du serveur RetroTV";
    [self.view addSubview:titleLabel];

    self.serverField = [[UITextField alloc] initWithFrame:CGRectMake(x, 46.0, width, 38.0)];
    self.serverField.backgroundColor = [UIColor colorWithRed:0.12 green:0.14 blue:0.18 alpha:1.0];
    self.serverField.textColor = [UIColor whiteColor];
    self.serverField.font = [UIFont systemFontOfSize:14.0];
    self.serverField.borderStyle = UITextBorderStyleRoundedRect;
    self.serverField.keyboardType = UIKeyboardTypeURL;
    self.serverField.autocapitalizationType = UITextAutocapitalizationTypeNone;
    self.serverField.autocorrectionType = UITextAutocorrectionTypeNo;
    self.serverField.clearButtonMode = UITextFieldViewModeWhileEditing;
    self.serverField.returnKeyType = UIReturnKeyDone;
    self.serverField.placeholder = @"http://192.168.1.100:8099";
    self.serverField.text = [RetroTVClient serverURL];
    self.serverField.delegate = self;
    [self.view addSubview:self.serverField];

    self.saveButton = [UIButton buttonWithType:UIButtonTypeRoundedRect];
    self.saveButton.frame = CGRectMake(x, 96.0, 190.0, 38.0);
    [self.saveButton setTitle:@"Tester et enregistrer" forState:UIControlStateNormal];
    self.saveButton.titleLabel.font = [UIFont boldSystemFontOfSize:14.0];
    [self.saveButton addTarget:self action:@selector(saveTapped:) forControlEvents:UIControlEventTouchUpInside];
    [self.view addSubview:self.saveButton];

    self.statusLabel = [[UILabel alloc] initWithFrame:CGRectMake(x + 200.0, 96.0, width - 200.0, 38.0)];
    self.statusLabel.backgroundColor = [UIColor clearColor];
    self.statusLabel.textColor = [UIColor colorWithRed:0.72 green:0.76 blue:0.82 alpha:1.0];
    self.statusLabel.font = [UIFont systemFontOfSize:12.0];
    self.statusLabel.numberOfLines = 2;
    [self.view addSubview:self.statusLabel];

    UILabel *note = [[UILabel alloc] initWithFrame:CGRectMake(x, 148.0, width, 54.0)];
    note.backgroundColor = [UIColor clearColor];
    note.textColor = [UIColor colorWithRed:0.52 green:0.57 blue:0.64 alpha:1.0];
    note.font = [UIFont systemFontOfSize:11.0];
    note.numberOfLines = 3;
    note.text = @"Le serveur doit être joignable sur le réseau local. Les chaînes TV et l'écran WeatherStar sont lus en HLS depuis le serveur 1.5. Les coupures pub sont jouées par le lecteur.";
    [self.view addSubview:note];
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

- (void)close:(id)sender
{
    [self dismissViewControllerAnimated:YES completion:nil];
}

- (BOOL)textFieldShouldReturn:(UITextField *)textField
{
    [textField resignFirstResponder];
    [self saveTapped:nil];
    return YES;
}

- (void)saveTapped:(id)sender
{
    if (self.testing) {
        return;
    }

    [self.serverField resignFirstResponder];
    NSString *server = [RetroTVClient normalizedServerURL:self.serverField.text];
    self.serverField.text = server;
    self.testing = YES;
    self.saveButton.enabled = NO;
    self.statusLabel.textColor = [UIColor colorWithRed:0.72 green:0.76 blue:0.82 alpha:1.0];
    self.statusLabel.text = @"Test en cours…";

    [RetroTVClient testServerURL:server completion:^(BOOL ok, NSString *message) {
        self.testing = NO;
        self.saveButton.enabled = YES;

        if (ok) {
            [RetroTVClient setServerURL:server];
            self.statusLabel.textColor = [UIColor colorWithRed:0.40 green:0.82 blue:0.48 alpha:1.0];
            self.statusLabel.text = @"Serveur enregistré.";
            [self performSelector:@selector(close:) withObject:nil afterDelay:0.7];
        } else {
            self.statusLabel.textColor = [UIColor colorWithRed:0.95 green:0.38 blue:0.36 alpha:1.0];
            self.statusLabel.text = message;
        }
    }];
}

@end
