TARGET = iphone:clang:10.3:6.0
ARCHS = armv7
TARGET_CODESIGN_FLAGS = -S -Hsha1
PACKAGE_FORMAT = ipa
FINALPACKAGE = 1
INSTALL_TARGET_PROCESSES = RetroTV

include $(THEOS)/makefiles/common.mk

APPLICATION_NAME = RetroTV

RetroTV_FILES = $(wildcard ../RetroTV/*.m)
RetroTV_FRAMEWORKS = UIKit Foundation MediaPlayer QuartzCore
RetroTV_CFLAGS = -fobjc-arc -I../RetroTV
RetroTV_LDFLAGS = -Wl,-undefined,dynamic_lookup
RetroTV_INSTALL_PATH = /Applications

include $(THEOS_MAKE_PATH)/application.mk
