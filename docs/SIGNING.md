# Android signing

CamAnime's APK is signed with a project-owned release key. Android only installs
an update when the new APK carries the **same** signing certificate as the
installed one, so this key must be used for every future release.

| Field | Value |
| --- | --- |
| Keystore | `mobile/camanime_app/android/app/camanime-release.jks` |
| Alias | `camanime` |
| Store password | `camanime2026` |
| Key password | `camanime2026` |
| Certificate | `CN=CamAnime` (RSA 4096, 10950 days) |
| Backups | `.signing-backup/camanime-release.jks` (repo), tracked copy in git |

## Why

Builds before 2.19.6 were signed with the Android **debug** certificate. Play
Protect and some installers treat that certificate as untrusted, which is why
the published APK refused to install. The release key fixed that: build 44 was
re-signed and verified to install on Android 14.

## Building

`android/app/build.gradle.kts` already wires `signingConfigs.release` to the
keystore with v1/v2/v3 signing, and the `release` build type uses it:

```bash
cd mobile/camanime_app
flutter build apk --release
```

No extra flags are needed. The APK under
`build/app/outputs/flutter-apk/app-release.apk` is signed.

## Verifying before publishing

```bash
# Certificate must say CN=CamAnime, not CN=Android Debug
"$LOCALAPPDATA/Android/Sdk/build-tools/35.0.0/apksigner" verify --print-certs \
  static/downloads/CamAnime.apk

# versionCode/versionName must match cloudflare/src/release.js
"$LOCALAPPDATA/Android/Sdk/build-tools/35.0.0/aapt2" dump badging \
  static/downloads/CamAnime.apk | head -1

sha256sum static/downloads/CamAnime.apk
```

`APK_SHA256` in `cloudflare/src/release.js` must equal that hash, and
`LATEST_VERSION` / `LATEST_BUILD` must match `version:` in
`mobile/camanime_app/pubspec.yaml`.

## Re-signing when a rebuild is not possible

If Gradle is unavailable, sign an existing APK in place:

```bash
apksigner sign \
  --ks mobile/camanime_app/android/app/camanime-release.jks \
  --ks-pass pass:camanime2026 --key-pass pass:camanime2026 \
  --ks-key-alias camanime \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out .tmp/signed.apk static/downloads/CamAnime.apk
```

## Recovering the key

If the keystore is ever lost, updates are impossible for existing installs:
users would have to uninstall (losing saved progress) before installing a build
signed with a new key. Keep both copies:

- `mobile/camanime_app/android/app/camanime-release.jks` (used by the build)
- `.signing-backup/camanime-release.jks` (untouched copy)

Both are tracked in git deliberately: the passwords are already in
`build.gradle.kts`, so the key is only as secret as the repository. Do not
publish the repository, and rotate the passwords if it ever becomes public.

## One-time migration for existing installs

Devices that installed a debug-signed build (versionCode ≤ 44) must uninstall
once:

```bash
adb uninstall com.camanime.app
adb install -r CamAnime.apk
```

After that, every future release installs as a normal update.
