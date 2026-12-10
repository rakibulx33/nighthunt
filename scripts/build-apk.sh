#!/usr/bin/env bash
# Builds dist/NightHunt.apk with plain SDK tools (no Gradle).
# Needs: openjdk, aapt2, d8, apksigner (pkg install) and an android.jar (ANDROID_JAR).
set -euo pipefail
cd "$(dirname "$0")/.."
ANDROID_JAR="${ANDROID_JAR:-$HOME/android-sdk/android.jar}"
KEY="${KEYSTORE:-$HOME/.night-hunt.keystore}"
OUT=android/build
rm -rf "$OUT"; mkdir -p "$OUT/classes" "$OUT/assets"

node scripts/build-client.mjs
cp dist/index.html dist/app.js dist/style.css "$OUT/assets/"
aapt2 compile --dir android/res -o "$OUT/res.zip"
aapt2 link -I "$ANDROID_JAR" --manifest android/AndroidManifest.xml -A "$OUT/assets" -o "$OUT/base.apk" "$OUT/res.zip"
javac -nowarn -Xlint:-options -source 11 -target 11 -classpath "$ANDROID_JAR" -d "$OUT/classes" android/src/app/nighthunt/*.java 2>&1 | { command grep -v -e '^Note:' || true; }
d8 --release --min-api 26 --lib "$ANDROID_JAR" --output "$OUT" "$OUT"/classes/app/nighthunt/*.class
python3 - "$OUT" <<'PY'
import sys, zipfile
out = sys.argv[1]
# Add the code, with uncompressed entries aligned to 4 bytes (what zipalign does).
with zipfile.ZipFile(out + '/base.apk') as src, zipfile.ZipFile(out + '/aligned.apk', 'w') as dst:
    items = [(i.filename, src.read(i), i.compress_type) for i in src.infolist()] + [('classes.dex', open(out + '/classes.dex', 'rb').read(), zipfile.ZIP_DEFLATED)]
    for name, data, comp in items:
        zi = zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0)); zi.compress_type = comp
        if comp == zipfile.ZIP_STORED:
            pad = -(dst.fp.tell() + 30 + len(name.encode())) % 4
            zi.extra = b'\0' * pad
        dst.writestr(zi, data)
PY
# One personal key, kept outside the project: updates install only over an APK signed with the same key.
if [ ! -f "$KEY" ]; then
  keytool -genkeypair -keystore "$KEY" -storepass nighthunt -keypass nighthunt -alias nighthunt -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Night Hunt" >/dev/null 2>&1
fi
apksigner sign --ks "$KEY" --ks-pass pass:nighthunt --key-pass pass:nighthunt --out dist/NightHunt.apk "$OUT/aligned.apk"
apksigner verify --verbose dist/NightHunt.apk | sed -n '1,5p'
ls -la dist/NightHunt.apk
