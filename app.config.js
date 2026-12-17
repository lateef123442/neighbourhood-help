const fs = require("node:fs");
const path = require("node:path");

// Provider app files are supplied by the local build or protected CI secrets.
module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_API_KEY;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON_FILE || "./google-services.json";
  const iosGoogleServicesFile = process.env.GOOGLE_IOS_SERVICES_FILE || "./GoogleService-Info.plist";
  const hasAndroidGoogleServices = fs.existsSync(path.resolve(process.cwd(), googleServicesFile));
  const hasIosGoogleServices = fs.existsSync(path.resolve(process.cwd(), iosGoogleServicesFile));
  const iosUrlScheme = process.env.GOOGLE_IOS_URL_SCHEME?.trim();

  const mapPluginOptions = {};
  if (androidGoogleMapsApiKey) mapPluginOptions.androidGoogleMapsApiKey = androidGoogleMapsApiKey;
  if (iosGoogleMapsApiKey) mapPluginOptions.iosGoogleMapsApiKey = iosGoogleMapsApiKey;

  // Nitro's Expo plugin insists on iOS URL-scheme/config even for an Android-only
  // build. For this Android-only integration, the explicit Web client ID is passed
  // at runtime and Expo's built-in android.googleServicesFile config handles FCM.
  // Add the Nitro plugin only once the complete cross-platform Firebase/iOS config
  // exists, or when a real iOS reversed client ID is provided.
  const googleSignInPlugins = [];
  if (hasAndroidGoogleServices && hasIosGoogleServices) {
    googleSignInPlugins.push("react-native-nitro-google-signin");
  } else if (iosUrlScheme) {
    googleSignInPlugins.push(["react-native-nitro-google-signin", {
      iosUrlScheme,
      ...(hasAndroidGoogleServices ? { androidGoogleServicesFile: googleServicesFile } : {}),
    }]);
  }

  return {
    ...config,
    android: {
      ...(config.android ?? {}),
      ...(hasAndroidGoogleServices ? { googleServicesFile } : {}),
    },
    ios: {
      ...(config.ios ?? {}),
      ...(hasIosGoogleServices ? { googleServicesFile: iosGoogleServicesFile } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      ...googleSignInPlugins,
      ["react-native-maps", mapPluginOptions],
    ],
  };
};
