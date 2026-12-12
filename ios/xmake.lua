-- RetroTV iOS 6 client.
-- Requires Xmake 2.3.3 (the 3.x line no longer exposes iOS armv7).
-- Build on macOS with Xcode + iPhoneOS 6.1 SDK:
--   xmake f -p iphoneos -a armv7 --target_minver=6.0 --xcode_sdkver=6.1
--   xmake
--   xmake package

add_rules("mode.debug", "mode.release")

target("RetroTV")
    add_rules("xcode.application")
    add_files("RetroTV/*.m")
    add_files("RetroTV/Info.plist")
    add_installfiles("RetroTV/Resources/*.png")
    add_frameworks("UIKit", "Foundation", "MediaPlayer", "QuartzCore")
    add_mflags("-fobjc-arc")
    add_values("xcode.bundle_identifier", "cloud.tigrou.retrotv")
