#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

need() {
  if [ ! -e "$1" ]; then
    echo "Manquant : $1" >&2
    exit 1
  fi
}

: "${JAVA_HOME:?Définissez JAVA_HOME (JDK 17).}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-$SDK/build-tools/34.0.0}"
PLATFORM="${ANDROID_PLATFORM:-$SDK/platforms/android-34}"

pick() {
  for candidate in "$@"; do
    if [ -f "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

AAPT2="$(pick "$BUILD_TOOLS/aapt2.exe" "$BUILD_TOOLS/aapt2")" || true
ZIPALIGN="$(pick "$BUILD_TOOLS/zipalign.exe" "$BUILD_TOOLS/zipalign")" || true
D8_JAR="$(pick "$BUILD_TOOLS/lib/d8.jar")" || true
APKSIGNER_JAR="$(pick "$BUILD_TOOLS/lib/apksigner.jar")" || true

need "$JAVA_HOME/bin/javac"
need "$PLATFORM/android.jar"
need "$AAPT2"
need "$ZIPALIGN"
need "$D8_JAR"
need "$APKSIGNER_JAR"

JAVA="$JAVA_HOME/bin/java"
JAVAC="$JAVA_HOME/bin/javac"
KEYTOOL="$JAVA_HOME/bin/keytool"
PYTHON="${PYTHON:-python}"
command -v "$PYTHON" >/dev/null 2>&1 || PYTHON=python3

echo "== Android $("$JAVA" -version 2>&1 | head -1) =="
rm -rf build
mkdir -p build/gen build/classes build/dex

echo "== ressources =="
"$AAPT2" compile --dir res -o build/res.zip
"$AAPT2" link \
  -o build/base.apk \
  -I "$PLATFORM/android.jar" \
  --manifest AndroidManifest.xml \
  --java build/gen \
  --min-sdk-version 23 \
  --target-sdk-version 34 \
  --version-code 3 \
  --version-name 1.2 \
  build/res.zip

echo "== java =="
find src build/gen -name '*.java' > build/sources.txt
"$JAVAC" --release 8 -classpath "$PLATFORM/android.jar" -d build/classes @build/sources.txt

echo "== dex =="
"$JAVA" -cp "$D8_JAR" com.android.tools.r8.D8 \
  --lib "$PLATFORM/android.jar" \
  --min-api 23 \
  --output build/dex \
  $(find build/classes -name '*.class')

echo "== assemblage =="
"$PYTHON" ../tools/zipadd.py build/base.apk build/unsigned.apk build/dex/classes.dex classes.dex
"$ZIPALIGN" -f 4 build/unsigned.apk build/aligned.apk

if [ ! -f retrotv.keystore ]; then
  echo "== clé de développement =="
  "$KEYTOOL" -genkeypair \
    -keystore retrotv.keystore \
    -alias retrotv \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass retrotv -keypass retrotv \
    -dname "CN=R.Net TV, O=RetroTV, C=FR"
fi

echo "== signature =="
"$JAVA" -jar "$APKSIGNER_JAR" sign \
  --ks retrotv.keystore \
  --ks-key-alias retrotv \
  --ks-pass pass:retrotv \
  --key-pass pass:retrotv \
  --out RetroTV.apk \
  build/aligned.apk

"$JAVA" -jar "$APKSIGNER_JAR" verify --print-certs RetroTV.apk | head -8
ls -lh RetroTV.apk
