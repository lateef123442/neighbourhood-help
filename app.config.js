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

  // Register the Nitro Google Sign-In config plugin whenever a platform has
  // Google configuration. Android can be configured independently of iOS.
  // Passing androidGoogleServicesFile applies Google's Gradle plugin and creates
  // the native resources required by the Android Credential Manager integration.
  const googleSignInPlugins = [];
  if (hasAndroidGoogleServices || hasIosGoogleServices || iosUrlScheme) {
    googleSignInPlugins.push(["react-native-nitro-google-signin", {
      ...(hasAndroidGoogleServices ? { androidGoogleServicesFile: googleServicesFile } : {}),
      ...(hasIosGoogleServices ? { iosGoogleServicesFile: iosGoogleServicesFile } : {}),
      ...(iosUrlScheme ? { iosUrlScheme } : {}),
    }]);
  }

  // This app does not define native Kotlin/Swift files inline. Remove the
  // feature flag entirely: even an empty watchedDirectories array enables
  // Expo's experimental inline-module Gradle task.
  const experiments = { ...(config.experiments ?? {}) };
  delete experiments.inlineModules;

  return {
    ...config,
    name: "Neighbourhood Help",
    icon: "./assets/icon.png",
    splash: {
      ...(config.splash ?? {}),
      image: "./assets/icon.png",
      resizeMode: "contain",
      backgroundColor: "#F5F8F5",
    },
    experiments,
    android: {
      ...(config.android ?? {}),
      icon: "./assets/icon.png",
      versionCode: Number(process.env.ANDROID_VERSION_CODE || 2),
      adaptiveIcon: {
        ...(config.android?.adaptiveIcon ?? {}),
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#0B5B45",
      },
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
