const fs = require("node:fs");
const path = require("node:path");

// Expo evaluates this file during prebuild/EAS builds. Provider credentials are
// supplied by the build environment; no private keys belong in this repository.
module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_API_KEY;
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON_FILE || "./google-services.json";
  const hasGoogleServicesFile = fs.existsSync(path.resolve(process.cwd(), googleServicesFile));

  const mapPluginOptions = {};
  if (androidGoogleMapsApiKey) mapPluginOptions.androidGoogleMapsApiKey = androidGoogleMapsApiKey;
  if (iosGoogleMapsApiKey) mapPluginOptions.iosGoogleMapsApiKey = iosGoogleMapsApiKey;

  const googleSignInPlugin = hasGoogleServicesFile
    ? ["react-native-nitro-google-signin", { androidGoogleServicesFile: googleServicesFile }]
    : "react-native-nitro-google-signin";

  return {
    ...config,
    android: {
      ...(config.android ?? {}),
      ...(hasGoogleServicesFile ? { googleServicesFile } : {}),
    },
    plugins: [
      ...(config.plugins ?? []),
      googleSignInPlugin,
      ["react-native-maps", mapPluginOptions],
    ],
  };
};
