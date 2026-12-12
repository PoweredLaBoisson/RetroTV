# RetroTV

RetroTV transforme un serveur personnel en régie de télévision. Vous créez des
chaînes, vous ajoutez des films, des séries ou une météo, et le serveur calcule
le programme en direct selon l'heure. Le récepteur web, l'application iOS 6,
l'APK Android TV et VLC peuvent regarder la même chaîne au même moment.

Le serveur est écrit en Node.js, sans dépendance npm. Le code source de
l'application iOS 6 et de l'APK Android TV est inclus dans ce dépôt.

## Sommaire

- [Fonctions](#fonctions)
- [Démarrage rapide](#démarrage-rapide)
- [Docker](#docker)
- [Configuration](#configuration)
- [Récepteur web](#récepteur-web)
- [Régie](#régie)
- [Jellyfin](#jellyfin)
- [iOS 6 et HLS](#ios-6-et-hls)
- [Android TV](#android-tv)
- [Structure du projet](#structure-du-projet)
- [Sécurité](#sécurité)
- [Licence](#licence)

## Fonctions

- Chaînes personnalisées avec numéro, nom, catégorie et couleur.
- Deux modes de diffusion :
  - grille horaire : chaque programme a une heure et des jours ;
  - file ordonnée : les programmes tournent en boucle depuis une date de
    départ.
- Programmes avec titre, durée, jours, affiche et média optionnel.
- Mires automatiques quand un programme n'a pas de média.
- Upload de vidéos MP4, MKV, WebM, MOV, AVI, TS, MPG, FLV, WMV, 3GP et OGV
  (4 Go par défaut).
- Lecture HLS pour iOS 6 : les MKV et H.265 sont transcodés à la demande en
  H.264/AAC, en 480p, 720p ou 1080p.
- Son des MKV dans le navigateur : AC3, E-AC3, DTS et TrueHD sont réencodés en
  AAC. La vidéo H.264 est copiée sans réencodage.
- Coupures de publicité par chaîne, avec reprise au même endroit.
- Filtre cathodique optionnel : scanlines, vignettage et dérive des couleurs.
- Chaîne météo WeatherStar 4000, avec écran virtuel Xvfb, Chromium et ffmpeg
  dans Docker.
- Logo de chaîne déplaçable et redimensionnable, position conservée sur le web
  et sur iOS.
- Connexion Jellyfin par clé API ou par utilisateur et mot de passe.
- Import des films et des épisodes de séries Jellyfin dans la file d'une
  chaîne.
- Playlist M3U pour OBS Studio et VLC, avec transcodage H.264/AAC.
- Encodage AMD optionnel avec `h264_amf` sur Windows ou `h264_vaapi` sur Linux.
- Récepteur navigable aux flèches, aux chiffres et avec la touche Entrée.
- APK Android TV avec lanceur Leanback et télécommande D-pad.

## Démarrage rapide

Prérequis : Node.js 18 ou plus récent.

```bash
cd retrotv
node server.js
```

Le récepteur répond sur `http://127.0.0.1:8099`. La régie est sur
`http://127.0.0.1:8099/studio`. Depuis un autre appareil du réseau, utilisez
l'adresse IP du serveur à la place de `127.0.0.1`.

Par défaut, le serveur écoute sur toutes les interfaces (`HOST=0.0.0.0`). Sous
Windows, `start.bat` lance le serveur sur le réseau local et affiche les deux
adresses. Pour le limiter à la machine locale :

```bash
HOST=127.0.0.1 npm start
```

Les données sont stockées dans `data/` :

- `db.json` : chaînes, programmes, médias et réglages ;
- `media/` : vidéos téléversées ;
- `art/` : vignettes et logos.

Sauvegardez ce dossier pour conserver la configuration. Il n'est pas versionné
dans Git.

## Docker

```bash
docker compose up -d --build
```

Le fichier `docker-compose.yml` configure :

- l'image `retrotv:1.5` ;
- le port `8099` ;
- une mémoire partagée de 512 Mo pour Chromium ;
- le montage `./data:/data` ;
- la variable `TZ=Europe/Paris` ;
- le contrôle de santé `GET /api/health`.

La section `devices` passe `/dev/dri` pour l'encodage VAAPI. Si le serveur n'a
pas de GPU AMD, retirez cette section : le HLS utilisera libx264.

Sans Docker Compose :

```bash
docker build -t retrotv:1.5 .
docker run -d --name retrotv --shm-size=512m -p 8099:8099 \
  -v "$PWD/data:/data" retrotv:1.5
```

## Configuration

Les variables utiles sont lues dans l'environnement. Le serveur ne charge pas
automatiquement de fichier `.env`. Définissez-les dans le shell ou dans le
service qui lance Node.js.

| Variable | Valeur par défaut | Rôle |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Interface d'écoute |
| `PORT` | `8099` | Port HTTP |
| `DATA_DIR` | `./data` | Dossier des données |
| `TZ` | `Europe/Paris` | Fuseau de la grille |
| `WEATHERSTAR_ENABLED` | `1` | Active l'écran météo virtuel |
| `MAX_UPLOAD_BYTES` | `4294967296` | Taille maximale d'un upload |

Le récepteur et la régie n'ont pas d'authentification. Gardez RetroTV sur un
réseau de confiance et ne l'exposez pas directement sur Internet.

## Récepteur web

La grille affiche 20 chaînes par page, en 5 x 4. Les vignettes montrent l'image
du programme en cours lorsqu'elle existe.

| Touche | Action |
| --- | --- |
| Flèches | Naviguer dans la grille |
| Entrée | Regarder la chaîne |
| Chiffres | Taper le numéro d'une chaîne |
| Échap | Fermer le lecteur |
| F | Plein écran |
| Espace | Lecture ou pause |
| Flèche gauche et droite | Reculer ou avancer de 10 secondes |

Le lecteur accepte un lien direct :

- `/?channel=400` ouvre la chaîne météo ;
- `/?tv=1` active l'habillage Android TV.

Le mode file ordonnée enchaîne automatiquement le média suivant à la fin du
média. Le mode grille passe au programme suivant à l'heure de fin prévue.

## Régie

### Chaînes

Créez une chaîne avec un numéro, un nom, une catégorie, une couleur et un type
TV ou météo. Choisissez le mode de diffusion et envoyez une vignette 16:9. Sans
image, un placeholder neutre est affiché.

Chaque chaîne peut recevoir un logo JPEG, PNG, WebP ou GIF. La position et la
taille du logo sont conservées dans le lecteur web et dans l'application iOS.
Le format des programmes peut être automatique ou 4:3 exclusif.

### Programmes

Sélectionnez une chaîne, puis ajoutez un titre, une heure, une durée, les jours
et un média optionnel. Sans média, une mire est diffusée.

- En mode grille, l'heure de début et la durée déterminent le direct.
- En mode file, l'heure est ignorée et les programmes tournent en boucle.
- Les boutons de déplacement réordonnent la file.
- Le bouton Image ajoute une affiche au programme.
- Le format 4:3 de la chaîne s'applique aussi aux mires.

### Médias

Téléversez un fichier vidéo dans l'onglet Médias. La durée est lue dans le
fichier, avec ffmpeg pour les conteneurs non MP4. Le flux direct utilise les
requêtes HTTP Range pour permettre la reprise et le déplacement.

Le récepteur web lit directement les MP4, MOV et WebM lisibles. Pour les MKV,
AVI, TS et les fichiers dont la piste audio est en AC3, E-AC3, DTS ou TrueHD, il
passe par `/api/play/<id>`. Le serveur renvoie un MP4 fragmenté : la vidéo H.264
est copiée telle quelle et le son est réencodé en AAC stéréo. Le codec est lu à
l'import, puis les anciens fichiers téléversés sont analysés au démarrage du
serveur. Les éléments Jellyfin reçoivent leurs codecs lors de l'import.

L'application iOS et VLC utilisent le flux HLS ou le transcodage H.264/AAC.

### Coupures de publicité

1. Téléversez les spots dans Médias.
2. Ouvrez la chaîne TV dans Chaînes.
3. Activez les coupures, réglez l'intervalle et cochez les spots.
4. Enregistrez.

Le récepteur web et l'application iOS jouent le spot, puis reprennent le
programme au même endroit. La playlist VLC reçoit les mêmes coupures avec une
entrée `[PUB]`.

### MétéoStar

L'onglet MétéoStar permet de chercher une ville et de générer un permalink
ws4kp. Ce permalink sert de ville globale. Chaque chaîne météo peut aussi avoir
son propre permalink.

Le lecteur propose une musique générée dans le navigateur avec Web Audio. Les
ambiances disponibles sont WeatherStar douce, piano, jazz et cristal.

Le format 4:3 est le défaut. Le lecteur centre l'image météo avec des bandes
noires sur un écran 16:9.

### OBS et VLC

L'onglet OBS / VLC fournit une playlist ordonnée :

1. Choisissez la chaîne TV.
2. Téléversez une vidéo ou ajoutez un média existant.
3. Ordonnez la playlist et supprimez les éléments inutiles.
4. Cliquez sur Playlist VLC pour télécharger le fichier M3U.
5. Dans OBS, ajoutez une source VLC Media Source et utilisez l'URL ou le fichier
   M3U.

La playlist VLC passe par `/api/transcode/:id` et convertit chaque média en
H.264 Main 720p avec AAC stéréo. Le mode `?encode=direct` sert le fichier
d'origine.

## Jellyfin

Dans Médias, onglet Jellyfin, renseignez l'URL du serveur, puis une clé API ou
un utilisateur et un mot de passe. RetroTV teste la connexion, importe les
métadonnées et relaie le flux vidéo avec les droits du compte.

L'onglet Programmes propose aussi les séries Jellyfin. Choisissez une série,
cochez les épisodes et ajoutez-les à la file de la chaîne.

Jellyfin 12.4 refuse l'ancien en-tête `X-Emby-Token`. RetroTV envoie
`Authorization: MediaBrowser Token=...` et conserve l'ancien en-tête pour les
versions antérieures.

Les identifiants restent sur le serveur. Ils ne sont jamais renvoyés au
navigateur.

## iOS 6 et HLS

Les chaînes TV passent par :

```text
/api/hls/<media-id>/index.m3u8?offset=0&quality=720p&crt=1
```

Le serveur transcode les MKV et H.265 en H.264 Main, en 480p, 720p ou 1080p,
avec AAC et des segments de 2 secondes. Ce format est compatible avec iOS 6.

Pour ces fichiers, le récepteur web n'utilise pas HLS : il reçoit un MP4
fragmenté de `/api/play/<media-id>?offset=0&quality=720p`. Le conteneur et le
son AC3, E-AC3 ou DTS sont ainsi lus par Chrome, Firefox et Edge. Si la copie
vidéo échoue, le récepteur redemande une fois le flux avec `video=transcode`.
Les MP4, MOV et WebM lisibles restent en lecture directe.

Le récepteur web, sur le réseau local, lit le fichier d'origine et applique le
filtre cathodique en CSS. L'application iOS et l'écran météo utilisent le flux
HLS. Le GPU AMD `h264_vaapi` est utilisé si `/dev/dri` est disponible. Sinon,
le serveur utilise libx264. Un seul flux est lancé par média et il s'arrête
après deux minutes sans client.

Le code de l'application iOS 6 est dans `ios/RetroTV`. L'IPA final est produit
avec Xmake et Xcode 4.6.3, avec le SDK iPhoneOS 6.1. Voir `ios/README.md`.

L'application affiche une météo native simplifiée. Le rendu JavaScript complet
de ws4kp ne fonctionne pas sur iOS 6.

## Android TV

L'APK est une WebView plein écran en paysage, avec :

- un lanceur Leanback et une bannière 320 x 180 ;
- un écran d'adresse testé avec `/api/state` ;
- l'habillage `?tv=1` ;
- la navigation D-pad ;
- le retour qui ferme le lecteur.

Le code source est dans `android/`. Voir `android/README.md` pour compiler avec
`aapt2`, `javac`, `d8`, `zipalign` et `apksigner`.

La clé `retrotv.keystore` est une clé de développement. Elle n'est pas
versionnée dans Git. Gardez-la séparément pour signer les mises à jour.

## Structure du projet

```text
retrotv/
+-- server.js              Serveur HTTP, fichiers statiques, proxy ws4kp
+-- start.bat              Lancement Windows sur le réseau local
+-- package.json           Métadonnées Node.js
+-- Dockerfile             Image de production
+-- docker-compose.yml     Déploiement Docker
+-- src/
|   +-- api.js             Routes REST, uploads, M3U, géocodage
|   +-- ads.js             Calcul des coupures de publicité
|   +-- art.js             Ancienne route de vignette SVG
|   +-- encoder.js         Détection ffmpeg, AMD et transcodage
|   +-- jellyfin.js        Client Jellyfin
|   +-- live.js            Transcodage HLS à la demande
|   +-- media.js           Durée MP4, codecs, flux Range, flux Jellyfin
|   +-- playback.js        MP4 fragmenté avec son AAC pour le web
|   +-- multipart.js       Parseur multipart
|   +-- quality.js         Qualités vidéo
|   +-- schedule.js        Calcul du direct
|   +-- seed.js            Chaîne WeatherStar initiale
|   +-- store.js           Base JSON et migrations
|   +-- weatherstar.js     Écran virtuel Xvfb, Chromium, ffmpeg
|   +-- ws4kp.js           Proxy, traduction et mise en page ws4kp
+-- public/                Récepteur, régie, assets
+-- android/               Projet Android TV
+-- ios/                   Projet iOS 6 et projet Theos
+-- tools/                 Scripts de génération d'images et d'APK
+-- data/                  Données locales, non versionnées
```

Les fichiers générés ne sont pas versionnés :

- `data/` ;
- `RetroTV.apk` et le dossier `android/build/` ;
- `ios/RetroTV-iOS6.ipa` et `ios/theos/packages/` ;
- `android/retrotv.keystore` ;
- les logs.

## Sécurité

- RetroTV n'a pas d'authentification. Utilisez-le sur un réseau de confiance.
- Les uploads sont limités à 4 Go par défaut.
- Le fuseau de la grille suit la variable `TZ`.
- Jellyfin doit être joignable depuis le serveur RetroTV.
- L'encodage AMD dépend du pilote, de ffmpeg et du GPU.
- OBS et VLC ne sont pas fournis. RetroTV produit la playlist, pas le logiciel.

## Licence

RetroTV est publié sous licence MIT. Voir `LICENSE`.

La météo utilise [ws4kp-international](https://github.com/mwood77/ws4kp-international),
sous licence MIT.
