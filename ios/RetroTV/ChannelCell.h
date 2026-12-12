#import <UIKit/UIKit.h>

@interface ChannelCell : UITableViewCell

@property (nonatomic, strong) NSDictionary *channel;
@property (nonatomic, copy) NSString *artURLString;

- (void)configureWithChannel:(NSDictionary *)channel;

@end
