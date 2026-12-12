#!/bin/sh
# Build the RetroTV iOS 6 IPA with Xmake.
# Must run on macOS with Xcode and the iPhoneOS 6.1 SDK installed.

set -eu

cd "$(dirname "$0")"

if [ "$(uname -s)" != "Darwin" ]; then
    echo "Erreur : l'IPA iOS 6 doit être construit sur macOS avec Xcode." >&2
    echo "Xmake est l'outil de build, mais la compilation Apple (clang/xcrun/codesign)" >&2
    echo "et la signature ne fonctionnent pas sous Windows ni Linux." >&2
    exit 1
fi

command -v xmake >/dev/null 2>&1 || {
    echo "Erreur : xmake n'est pas installé. https://xmake.io" >&2
    exit 1
}

XMAKE_VERSION="$(xmake --version | head -n 1)"
case "$XMAKE_VERSION" in
    *"v2.3."*) ;;
    *)
        echo "Erreur : Xmake 2.3.3 est requis pour iOS armv7 et les options Apple." >&2
        echo "Version détectée : $XMAKE_VERSION" >&2
        echo "Télécharge Xmake 2.3.3 : https://github.com/xmake-io/xmake/releases/tag/v2.3.3" >&2
        exit 1
        ;;
 esac

SDK="${IOS_SDK:-6.1}"
MINVER="${IOS_MIN:-6.0}"
ARCH="${IOS_ARCH:-armv7}"

echo "Xmake: $XMAKE_VERSION"
echo "Cible: iphoneos $ARCH, SDK $SDK, minimum iOS $MINVER"

set -- f -p iphoneos -a "$ARCH" --target_minver="$MINVER" --xcode_sdkver="$SDK" -y

if [ -n "${CODESIGN_IDENTITY:-}" ]; then
    set -- "$@" --xcode_codesign_identity="$CODESIGN_IDENTITY"
fi
if [ -n "${MOBILE_PROVISION:-}" ]; then
    set -- "$@" --xcode_mobile_provision="$MOBILE_PROVISION"
fi
if [ -n "${BUNDLE_ID:-}" ]; then
    set -- "$@" --xcode_bundle_identifier="$BUNDLE_ID"
fi

xmake "$@"
xmake -y
xmake package

IPA="build/iphoneos/release/$ARCH/RetroTV.ipa"
if [ -f "$IPA" ]; then
    echo ""
    echo "IPA : $(pwd)/$IPA"
else
    echo "Le paquet IPA est introuvable. Vérifie la sortie de xmake package." >&2
    exit 1
fi
