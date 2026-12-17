# Native map setup

Neighbourhood Help already contains the native react-native-maps view and request-scoped location sharing. The operations website uses OpenStreetMap tiles and does not need a Google Maps key.

## Android release map key

1. In Google Cloud Console, create or choose the project used for Neighbourhood Help.
2. Enable Maps SDK for Android and create an API key.
3. Restrict the key to the Android application ID com.ahmedabdullateef.neighbourhoodhelp and the signing certificate SHA-1 fingerprints used for debug/internal and release builds.
4. Add the key as GOOGLE_MAPS_ANDROID_API_KEY in GitHub Actions repository secrets for the Android APK workflow, and in the EAS build environment if EAS is used.
5. Rebuild the Android native binary after configuring the key. Do not commit the key into app.json, app.config.js, or TypeScript source.

The dynamic app.config.js reads these variables during Expo prebuild and passes them into the react-native-maps config plugin. A build without the Android key can still compile, but the native Google map tiles will not be configured for a production Android release.

## iOS

Apple Maps is the default provider for react-native-maps on iOS and does not require a Google Maps key. Set GOOGLE_MAPS_IOS_API_KEY only if the app is deliberately configured to use Google Maps on iOS.

## Location privacy and routing

The mobile app requests foreground location permission and sends helper position updates only while the helper shares location for an assigned active service request. The website draws the recorded GPS trail plus the customer service-address marker. It does not silently track idle users, run background tracking, or invent road geometry between GPS points.
