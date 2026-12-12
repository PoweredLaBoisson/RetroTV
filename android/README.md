# R.Net TV — APK Android

WebView plein écran, paysage, pour le récepteur RetroTV.

- Package : `cloud.tigrou.retrotv`
- Version : 1.2 (code 3)
- minSdk 23, targetSdk 34
- Lanceur Android TV (Leanback) et bannière 320 × 180
- APK signé : `RetroTV.apk`

## Utilisation

1. Installez `RetroTV.apk` (autorisez les sources inconnues si nécessaire).
2. Au premier lancement, l’adresse `http://192.168.1.100:8099` est déjà
   remplie. Appuyez sur **OK** pour la tester et vous connecter. L’APK vérifie
   `/api/state` avant d’enregistrer l’adresse.
3. Le récepteur s’affiche en plein écran avec l’habillage Android TV (`?tv=1`).
   Un appui long sur la page, ou la touche **Menu/Info**, rouvre l’adresse.

## Télécommande

| Touche | Action |
| --- | --- |
| Flèches | Naviguer dans la grille, régler le son ou avancer dans une vidéo |
| OK | Regarder la chaîne, valider un bouton, lecture / pause |
| Chiffres | Taper le numéro d’une chaîne |
| Retour | Fermer le lecteur, puis quitter |
| Retour maintenu | Rouvrir l’adresse du serveur |
| Lecture / Pause | Lecture / pause d’une vidéo, ou musique de la météo |
| Menu / Info | Rouvrir l’adresse du serveur |

Les textes du lecteur s’effacent après trois secondes ; une touche les fait
revenir. La météo est en 4:3 par défaut, avec le choix 4:3 ou 16:9 dans la
régie. Sur une chaîne météo, **Lecture / Pause** active ou coupe la musique.

Le téléphone et le serveur doivent être sur le même réseau. Le trafic HTTP en
clair est autorisé pour un serveur local ; n’exposez pas RetroTV sur Internet
sans authentification.

## Construire

Prérequis : JDK 17, Android SDK avec `build-tools` (aapt2, d8, zipalign,
apksigner) et une plateforme (`android.jar`). Le script produit la version
1.2 (code 3).

```bash
cd android
JAVA_HOME=/chemin/jdk-17 \
ANDROID_BUILD_TOOLS=/chemin/build-tools/34.0.0 \
ANDROID_PLATFORM=/chemin/platforms/android-34 \
./build.sh
```

Avec un SDK complet et `ANDROID_HOME` défini, `./build.sh` suffit.

La clé `retrotv.keystore` (alias `retrotv`, mot de passe `retrotv`) signe
l’APK. Gardez-la pour les mises à jour ; remplacez-la avant une diffusion
publique. Le logo R.Net est provisoire.
