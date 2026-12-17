#!/bin/bash
# Compila o APK localmente sem Gradle (aapt2 + javac + d8 + apksigner).
# Requer JDK 17 e Android SDK (platforms;android-34, build-tools;34.0.0).
set -e
export JAVA_HOME="${JAVA_HOME:-$HOME/workspace/tools/jdk17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/workspace/tools/android-sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
cd "$(dirname "$0")"
BT="$ANDROID_HOME/build-tools/34.0.0"; JAR="$ANDROID_HOME/platforms/android-34/android.jar"
rm -rf build && mkdir -p build/classes build/dex
"$BT/aapt2" compile --dir app/src/main/res -o build/res.zip
sed 's|<manifest |<manifest package="br.pablo.musicaspads" |' app/src/main/AndroidManifest.xml > build/AndroidManifest.xml
"$BT/aapt2" link -o build/unsigned.apk -I "$JAR" --manifest build/AndroidManifest.xml -A app/src/main/assets --version-code 20 --version-name 1.19 --min-sdk-version 26 --target-sdk-version 34 build/res.zip
javac -encoding UTF-8 -source 17 -target 17 -cp "$JAR" -d build/classes $(find app/src/main/java -name '*.java')
"$BT/d8" --lib "$JAR" --min-api 26 --output build/dex build/classes/br/pablo/musicaspads/*.class
cp build/dex/classes.dex build/classes.dex
(cd build && zip -q unsigned.apk classes.dex)
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk
"$BT/apksigner" sign --ks musicaspads.keystore --ks-pass pass:musicaspads --key-pass pass:musicaspads --out musicas-e-pads.apk build/aligned.apk
"$BT/apksigner" verify musicas-e-pads.apk
echo "APK pronto: $(pwd)/musicas-e-pads.apk"
