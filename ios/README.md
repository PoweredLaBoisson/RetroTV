# Client iOS 6 — R.Net TV

Client natif **iOS 6** pour le serveur RetroTV, construit avec **Xmake**.
Il affiche les chaînes du serveur, lit les programmes TV dans `MPMoviePlayerController`,
affiche une météo simplifiée pour la chaîne WeatherStar et permet de changer l'adresse du serveur.

L'application est en **Objective-C / UIKit**, sans storyboard, compatible **iOS 6.0** et **armv7**
(iPhone 4/4S/5, iPad 1/2/3, iPod touch 4/5).

## Ce que fait l'application

- Liste des chaînes lue sur `GET /api/state`, rafraîchie toutes les 30 secondes.
- Lecture des chaînes TV en HLS (`/api/hls/...`) dans le lecteur vidéo natif, avec
  les coupures de pub insérées par-dessus la lecture.
- Chaîne WeatherStar : météo actuelle simplifiée (Open-Meteo) à partir de la ville configurée
  dans le studio (`latLonQuery` / `latLon`).
- Réglages du serveur avec test de connexion et mémorisation dans `NSUserDefaults`.
- Interface sombre, orientation paysage, icônes et écrans de lancement iOS 6.

Le rendu animé complet de WeatherStar (`ws4kp`) utilise du JavaScript moderne : il **ne peut pas**
tourner sur iOS 6. L'écran météo natif est donc une version simplifiée, pas une copie de WeatherStar.
Les chaînes TV, elles, sont lues normalement.

## Construire l'IPA

### Prérequis

- Un **Mac** avec macOS.
- **Xcode 4.6.3** (ou une version qui contient le SDK **iPhoneOS 6.1**) et ses outils en ligne de commande.
- **Xmake 2.3.3** installé et présent dans le `PATH` (branche 2.3.x).
  Les versions 3.x ne proposent plus l'architecture iOS `armv7` ni les options Apple utilisées ici.
- Un certificat de développeur Apple et un profil de provisionnement, **ou** un appareil jailbreaké
  que vous savez signer/installer.

Xmake est l'outil de build, mais il appelle les outils Apple : `clang`, `xcrun`, `codesign`.
Il ne remplace donc ni macOS, ni Xcode, ni la signature Apple. Un IPA ne peut pas être produit
directement sous Windows ou Linux.

Xmake 2.3.3 est la version utilisée par ce projet : elle accepte `-a armv7`,
`--target_minver`, `--xcode_sdkver` et les options de signature. Téléchargement :
<https://github.com/xmake-io/xmake/releases/tag/v2.3.3>.

### Compilation

```sh
cd retrotv/ios
python3 make_icons.py

# Sans variables : Xmake détecte la signature disponible.
./build-ipa.sh
```

Avec une signature explicite :

```sh
CODESIGN_IDENTITY="iPhone Developer: Votre Nom (XXXXXXXXXX)" \
MOBILE_PROVISION="Profil RetroTV" \
BUNDLE_ID="cloud.tigrou.retrotv" \
./build-ipa.sh
```

Variables disponibles :

| Variable | Défaut | Rôle |
|---|---|---|
| `IOS_SDK` | `6.1` | Version du SDK iPhoneOS |
| `IOS_MIN` | `6.0` | Version minimale d'iOS |
| `IOS_ARCH` | `armv7` | Architecture |
| `CODESIGN_IDENTITY` | détection Xmake | Identité de signature |
| `MOBILE_PROVISION` | détection Xmake | Profil de provisionnement |
| `BUNDLE_ID` | `cloud.tigrou.retrotv` | Identifiant du bundle |

L'IPA est généré dans :

```
build/iphoneos/release/armv7/RetroTV.ipa
```

La commande Xmake équivalente est :

```sh
xmake f -p iphoneos -a armv7 --target_minver=6.0 --xcode_sdkver=6.1
xmake
xmake package
```

### Installation sur un appareil jailbreaké

Un appareil iOS 6 jailbreaké demande une signature acceptée par AppSync. Signez l'application
avec votre identité auto-signée ou utilisez `ldid` sur le `.app` avant de reconstruire l'IPA avec
`xmake package`. Cette étape dépend de votre jailbreak et n'est pas automatisée ici.

## Réglages dans l'application

L'adresse par défaut est `http://192.168.1.100:8099`. Elle se change avec **Réglages**.
Le téléphone et le serveur Unraid doivent être sur le même réseau Wi-Fi/LAN.

La ville de la météo vient du studio RetroTV : **Chaînes → Météo → Ville**.
Elle est lue depuis `ws4kpQuery` dans `/api/state`.

## Structure

```
ios/
  xmake.lua                 cible xcode.application
  build-ipa.sh              build + packaging sur macOS
  make_icons.py             icônes, lancements et vignette de secours
  RetroTV/
    Info.plist
    main.m
    AppDelegate.{h,m}
    RetroTVClient.{h,m}     API /api/state et flux
    ChannelListViewController.{h,m}
    ChannelCell.{h,m}
    SettingsViewController.{h,m}
    WeatherViewController.{h,m}
    RemoteImageLoader.{h,m}
    Resources/              PNG iOS 6 générés
```

## Limites connues

- Pas de rendu WeatherStar animé sur iOS 6.
- Pas de musique d'ambiance ni de contrôles du studio dans l'application.
- L'application ne gère pas l'authentification : le serveur doit être accessible sans mot de passe.
- L'IPA final exige un Mac, Xcode avec le SDK iOS 6.1 et une signature Apple.
