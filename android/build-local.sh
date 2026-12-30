#!/bin/bash
# Build manual COMPLETO (sem Gradle: o daemon nao conversa neste ambiente).
# v1.4.1 mesclava so 8 AARs e fechava com "bug" por falta de classes
# transitivas (androidx.core/fragment/loader/activity/lifecycle...).
# Aqui: todas as transitivas + recursos + manifesto mesclado das AARs.
# Projeto Gradle ao lado e o caminho oficial fora daqui.
set -e
export JAVA_HOME="${JAVA_HOME:-$HOME/workspace/tools/jdk17}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/workspace/tools/android-sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
cd "$(dirname "$0")"
BT="$ANDROID_HOME/build-tools/34.0.0"; JAR="$ANDROID_HOME/platforms/android-34/android.jar"
mkdir -p libs2
G=https://dl.google.com/dl/android/maven2; M=https://repo.maven.apache.org/maven2
dl(){ [ -f "libs2/$2" ] || curl -sfL -o "libs2/$2" "$1"; }
while read -r g a v p; do dl "$G/$(echo "$g"|tr . /)/$a/$v/$a-$v.$p" "$a-$v.$p"; done <<'DEPS'
androidx.activity activity 1.5.1 aar
androidx.annotation annotation-experimental 1.1.0 aar
androidx.arch.core core-common 2.1.0 jar
androidx.arch.core core-runtime 2.1.0 aar
androidx.collection collection 1.1.0 jar
androidx.concurrent concurrent-futures 1.0.0 jar
androidx.core core 1.8.0 aar
androidx.core core-ktx 1.2.0 aar
androidx.credentials credentials 1.3.0 aar
androidx.credentials credentials-play-services-auth 1.3.0 aar
androidx.customview customview 1.0.0 aar
androidx.fragment fragment 1.5.7 aar
androidx.lifecycle lifecycle-common 2.5.1 jar
androidx.lifecycle lifecycle-common-java8 2.5.1 jar
androidx.lifecycle lifecycle-livedata-core 2.5.1 aar
androidx.lifecycle lifecycle-runtime 2.5.1 aar
androidx.lifecycle lifecycle-viewmodel 2.5.1 aar
androidx.lifecycle lifecycle-viewmodel-savedstate 2.5.1 aar
androidx.loader loader 1.1.0 aar
androidx.savedstate savedstate 1.2.0 aar
androidx.tracing tracing 1.0.0 aar
androidx.versionedparcelable versionedparcelable 1.1.1 aar
androidx.viewpager viewpager 1.0.0 aar
com.google.android.gms play-services-auth 21.2.0 aar
com.google.android.gms play-services-auth-api-phone 18.0.2 aar
com.google.android.gms play-services-auth-base 18.0.10 aar
com.google.android.gms play-services-base 18.5.0 aar
com.google.android.gms play-services-basement 18.4.0 aar
com.google.android.gms play-services-fido 21.0.0 aar
com.google.android.gms play-services-tasks 18.2.0 aar
com.google.android.libraries.identity.googleid googleid 1.1.1 aar
DEPS
dl $M/org/jetbrains/kotlin/kotlin-stdlib/1.9.24/kotlin-stdlib-1.9.24.jar kotlin-stdlib-1.9.24.jar
dl $M/org/jetbrains/kotlin/kotlin-stdlib-jdk7/1.9.24/kotlin-stdlib-jdk7-1.9.24.jar kotlin-stdlib-jdk7-1.9.24.jar
dl $M/org/jetbrains/kotlin/kotlin-stdlib-jdk8/1.9.24/kotlin-stdlib-jdk8-1.9.24.jar kotlin-stdlib-jdk8-1.9.24.jar
dl $M/org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.7.3/kotlinx-coroutines-core-jvm-1.7.3.jar kotlinx-coroutines-core-jvm-1.7.3.jar
dl $M/org/jetbrains/kotlinx/kotlinx-coroutines-android/1.7.3/kotlinx-coroutines-android-1.7.3.jar kotlinx-coroutines-android-1.7.3.jar
dl $M/org/jetbrains/annotations/13.0/annotations-13.0.jar annotations-13.0.jar
dl $G/androidx/annotation/annotation/1.8.2/annotation-1.8.2.jar annotation-1.8.2.jar
dl $M/com/google/guava/listenablefuture/1.0/listenablefuture-1.0.jar listenablefuture-1.0.jar
rm -rf build && mkdir -p build/classes build/dex build/aar build/gen
for a in libs2/*.aar; do n=$(basename "$a" .aar); mkdir -p "build/aar/$n"; (cd "build/aar/$n" && unzip -qo "../../../$a"); done
python3 - <<'PY'
import glob, xml.etree.ElementTree as ET
AND='{http://schemas.android.com/apk/res/android}'
ET.register_namespace('android','http://schemas.android.com/apk/res/android')
app=ET.parse('app/src/main/AndroidManifest.xml'); root=app.getroot()
root.set('package','br.pablo.musicaspads'); application=root.find('application'); seen=set()
for f in sorted(glob.glob('build/aar/*/AndroidManifest.xml')):
    for child in ET.parse(f).getroot():
        if child.tag=='uses-permission' and child.get(AND+'name') not in seen:
            seen.add(child.get(AND+'name')); root.insert(0,child)
        elif child.tag=='application':
            for k,v in child.attrib.items():
                if k not in application.attrib: application.set(k,v)
            for el in child:
                for k in list(el.attrib):
                    if k.startswith('{http://schemas.android.com/tools}'): del el.attrib[k]
                application.append(el)
app.write('build/AndroidManifest.xml',encoding='utf-8',xml_declaration=True)
pkgs=[ET.parse(f).getroot().get('package') for f in sorted(glob.glob('build/aar/*/AndroidManifest.xml'))]
open('build/extra-packages.txt','w').write(':'.join(p for p in pkgs if p))
print('pacotes R:',len(pkgs))
PY
"$BT/aapt2" compile --dir app/src/main/res -o build/res-app.zip
RES="build/res-app.zip"
for d in build/aar/*/res; do
  if [ -d "$d" ] && [ -n "$(ls -A "$d")" ]; then n=$(basename "$(dirname "$d")"); "$BT/aapt2" compile --dir "$d" -o "build/res-$n.zip"; RES="$RES build/res-$n.zip"; fi
done
"$BT/aapt2" link -o build/unsigned.apk -I "$JAR" --manifest build/AndroidManifest.xml \
  --version-code 23 --version-name 1.22 -A app/src/main/assets --min-sdk-version 26 --target-sdk-version 34 \
  --java build/gen --extra-packages "$(cat build/extra-packages.txt)" $RES
CP="$JAR"; for j in build/aar/*/classes.jar libs2/*.jar; do CP="$CP:$j"; done
javac -encoding UTF-8 -source 17 -target 17 -cp "$CP" -d build/classes $(find app/src/main/java build/gen -name '*.java')
(cd build/classes && zip -qr ../app-classes.jar .)
INPUTS="build/app-classes.jar"; for j in build/aar/*/classes.jar libs2/*.jar; do INPUTS="$INPUTS $j"; done
"$BT/d8" --lib "$JAR" --min-api 26 --output build/dex $INPUTS
cd build && for f in dex/*.dex; do cp "$f" "$(basename "$f")"; zip -q unsigned.apk "$(basename "$f")"; rm "$(basename "$f")"; done && cd ..
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk
"$BT/apksigner" sign --ks musicaspads.keystore --ks-pass pass:musicaspads --key-pass pass:musicaspads --out musicas-e-pads.apk build/aligned.apk
"$BT/apksigner" verify --print-certs musicas-e-pads.apk | head -3
"$BT/aapt2" dump badging musicas-e-pads.apk | head -5
unzip -l musicas-e-pads.apk | grep -E 'classes.*dex'
