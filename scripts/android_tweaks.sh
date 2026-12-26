#!/usr/bin/env bash
# Réglages Android après « cap add android » : paysage, micro, icônes, version
set -e
M=android/app/src/main/AndroidManifest.xml
sed -i 's|<activity|<activity android:screenOrientation="sensorLandscape"|' $M
sed -i 's|<uses-permission android:name="android.permission.INTERNET" />|<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.RECORD_AUDIO" />\n    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />|' $M
R=android/app/src/main/res
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  n=${d%%:*}; s=${d##*:}
  convert www/assets/img/icon-512.png -resize ${s}x${s} $R/mipmap-$n/ic_launcher.png
  convert www/assets/img/icon-512.png -resize ${s}x${s} $R/mipmap-$n/ic_launcher_round.png
  f=$((s*108/48)); convert www/assets/img/icon-512.png -resize $((f*2/3))x$((f*2/3)) -gravity center -background '#7c3aed' -extent ${f}x${f} $R/mipmap-$n/ic_launcher_foreground.png
done
rm -f $R/mipmap-anydpi-v26/ic_launcher*.xml || true
sed -i "s/versionCode 1/versionCode ${VERSION_CODE:-1}/; s/versionName \"1.0\"/versionName \"2.0.${VERSION_CODE:-1}\"/" android/app/build.gradle
grep -n "screenOrientation\|RECORD_AUDIO" $M
