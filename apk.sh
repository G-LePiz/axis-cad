set -eu
umask 077
VERSION=$(python3 -c 'import xml.etree.ElementTree as E;print(E.parse("AndroidManifest.xml").getroot().attrib["{http://schemas.android.com/apk/res/android}versionName"])')
APK="../../shared/AXIS-CAD-${VERSION}.apk"
T=${TOOLS:-../sdk/android-15}
J=${ANDROID_JAR:-../sdk/android-37.0/android.jar}
mkdir -p ../../shared out
WORK=$(mktemp -d out/apk.XXXXXXXX)
mkdir -p "$WORK/assets" "$WORK/classes"
cp ../../FieldCAD.html "$WORK"/assets/index.html
cp viewer-LICENSES.txt COPYING pretendard-LICENSE shx-LICENSE acad-LICENSE "$WORK"/assets/
java -jar "${ECJ:-../sdk/ecj.jar}" -nowarn -1.8 -proc:none -classpath "$J" -d "$WORK"/classes Main.java EditorDialogs.java CopyCheck.java ReleaseNotice.java UpdateFile.java UpdateFlow.java SkpPreparation.java
"$T/d8" --min-api 31 --lib "$J" --output "$WORK" "$WORK"/classes/local/fieldcad/editor/*.class
"$T/aapt2" compile --dir res -o "$WORK"/res.zip
"$T/aapt2" link -I "$J" --manifest AndroidManifest.xml -A "$WORK"/assets -o "$WORK"/base.apk "$WORK"/res.zip
(cd "$WORK" && zip -q base.apk classes.dex)
"$T/zipalign" -f 4 "$WORK"/base.apk "$WORK"/align.apk
if [ "${1:-}" = --unsigned ]; then
  cp "$WORK/align.apk" out/unsigned.apk
  exit 0
fi
: "${AXIS_STORE_PASS:?Set the local signing password}"
"$T/apksigner" sign --ks "${AXIS_KEYSTORE:-../sdk/dev.jks}" --ks-pass env:AXIS_STORE_PASS --out "$APK" "$WORK/align.apk"
"$T/apksigner" verify --verbose --print-certs "$APK"
