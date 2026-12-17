// Expo evaluates this file during prebuild/EAS builds. Keys are supplied by the build environment.
module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  const iosGoogleMapsApiKey = process.env.GOOGLE_MAPS_IOS_API_KEY;
  const mapPluginOptions = {};
  if (androidGoogleMapsApiKey) mapPluginOptions.androidGoogleMapsApiKey = androidGoogleMapsApiKey;
  if (iosGoogleMapsApiKey) mapPluginOptions.iosGoogleMapsApiKey = iosGoogleMapsApiKey;

  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ["react-native-maps", mapPluginOptions],
    ],
  };
};
