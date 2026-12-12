# RetroTV iOS 6 — build Theos/WSL

Ce dossier construit le client iOS 6 avec **Theos** dans **WSL Ubuntu**, sans Mac.
Le résultat est un IPA **armv7** signé en ad-hoc, pour un appareil iOS 6 jailbreaké
avec AppSync Unified.

## Résultat

```
../RetroTV-iOS6.ipa
packages/cloud.tigrou.retrotv_1.5.ipa
```

L'IPA contient `Payload/RetroTV.app`, un exécutable Mach-O armv7 et l'Info.plist iOS 6.
La version 1.5 lit les chaînes TV et l'écran WeatherStar en HLS (`/api/hls/...`
et `/api/weatherstar/live.m3u8`). Elle applique la qualité 480p/720p/1080p et le
filtre cathodique de chaque chaîne, affiche le logo à sa position libre et joue
les coupures de pub de la chaîne. Le serveur 1.5 doit tourner.

## Prérequis installés dans WSL

- Ubuntu (WSL1 ou WSL2), `git`, `curl`, `make`, `clang`, `zip`, `unzip`, `rsync`, `fakeroot`
- Theos dans `/opt/theos`
- Toolchain iOS Linux L1ghtmann dans `/opt/theos/toolchain/linux/iphone`
- SDK Theos `iPhoneOS10.3.sdk` (le dépôt Theos actuel ne fournit plus le SDK 6.1)
- `libtinfo5` et `libncurses5` (paquets Ubuntu focal) pour la toolchain non-Swift

Le projet compile avec l'API iOS 6.0 (`TARGET = iphone:clang:10.3:6.0`, `ARCHS = armv7`).

## Construire

```sh
export THEOS=/opt/theos
export PATH=$THEOS/toolchain/linux/iphone/bin:$PATH
cd /mnt/c/Users/powered/Desktop/LuaTigrou/retrotv/ios/theos
make clean
make package DEBUG=0 FINALPACKAGE=1
```

Le résultat est dans `packages/`.

## Installation

- **Appareil jailbreaké** : copier l'IPA sur l'appareil, l'installer avec AppSync Unified
  ou un installateur IPA compatible iOS 6.
- **Appareil non jailbreaké** : re-signer l'IPA avec un certificat Apple et un profil
  de provisionnement, puis l'installer avec un outil de sideloading.

L'IPA est signé en ad-hoc par `ldid` (`TARGET_CODESIGN_FLAGS = -S -Hsha1`) ; il n'a pas
de signature Apple.

## Limites

- Le serveur 1.5 doit tourner : il fournit le HLS H.264/AAC, les coupures pub
  et l'écran virtuel.
- Le serveur RetroTV doit être joignable en HTTP sur le réseau local.
- L'écran virtuel WeatherStar utilise Chromium, Xvfb et ffmpeg dans Docker ;
  il est désactivé sous Windows, où la météo simplifiée reste disponible.
- La compilation et l'installation n'ont pas été testées sur un iPhone réel.
