# Maravvi Fantasy for Android

A native app (Kotlin, Jetpack Compose) with its own screens. It gets its data from the API at https://fantasy.maravvi.com and does not
use Chrome or any other browser. The last data seen stays readable without a connection. App ID `com.maravvi.fantasy` (can never change
once it is on Google Play). Android 8 and later.

New scores, players and news appear by themselves. A new screen or design on the website needs a new app version.

- `com/maravvi/fantasy/`: the screens. `Game.kt` holds the squad and formation rules, which must match the server's.
- Sign-in services: the app shows those that the server has set up. WhatsApp is on the app's own screens. Facebook, X, Apple and
  Telegram open their own page in a secure browser tab, because they do not allow it inside an app.
- Google uses Android's account chooser, and its web page if that is not available. The chooser needs an Android OAuth client in the same Google Cloud project as the website's: package `com.maravvi.fantasy` and
  the SHA-1 of the signing key (`keytool -list -v -keystore fantasy-upload.jks`). After the Google Play upload, add one more for
  Play's app-signing key.
- `com/maravvi/core/`: network, navigation and design parts. Both apps hold the same copy, so change both together.
- Shared https://fantasy.maravvi.com links open in the app, because the site names the signing key at `/.well-known/assetlinks.json`
  (`src/server.js`). Google Play signs the app again with its own key: copy that key's SHA-256 from Play Console → App integrity →
  App signing, and set it as `ANDROID_CERT_SHA256` on Railway.

## Build

Needs Java 17+ and the Android SDK (platform 36), or just open this folder in Android Studio.

1. Put `fantasy-upload.jks` and `keystore.properties` in this folder. They are not in git. **Keep a safe copy.**
2. For an update, raise `versionCode` by 1 in `app/build.gradle`.
3. `./gradlew assembleRelease bundleRelease`

- `app/build/outputs/apk/release/app-release.apk`: install on a phone
- `app/build/outputs/bundle/release/app-release.aab`: upload to Google Play

To use a test server, add `-Pserver=http://10.0.2.2:3000` (the computer, seen from an Android emulator).
