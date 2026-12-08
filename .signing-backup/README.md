# Release signing backup

`camanime-release.jks` here is a byte-for-byte copy of
`mobile/camanime_app/android/app/camanime-release.jks`, the key that signs every
CamAnime APK from build 45 onward.

Never replace or regenerate it: Android only installs an update signed with the
same certificate, so losing this key means every existing install must be
uninstalled before it can update.

See [`docs/SIGNING.md`](../docs/SIGNING.md) for credentials, verification
commands and the one-time migration for debug-signed installs.
