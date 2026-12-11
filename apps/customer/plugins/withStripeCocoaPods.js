// The Stripe React Native package (0.81) gets the Stripe iOS SDK through Swift Package Manager by default,
// and that only works when the whole app is built as dynamic frameworks. Our app is built the normal
// (static) way, so `pod install` stops with "Resolving the Stripe iOS SDK through Swift Package Manager
// requires dynamic frameworks". Setting $StripeDisableSPM makes Stripe come from CocoaPods instead, the
// same way it worked before; it keeps every other React Native / Expo module as it is.
// Stripe marks this option as deprecated: when we upgrade Stripe, check it is still supported, or switch
// to "useFrameworks": "dynamic" (expo-build-properties) and test the build.
const { withPodfile } = require('expo/config-plugins');

const LINE = '$StripeDisableSPM = true # eze: Stripe iOS SDK through CocoaPods (static build)';

module.exports = function withStripeCocoaPods(config) {
  return withPodfile(config, (cfg) => {
    if (!cfg.modResults.contents.includes('$StripeDisableSPM')) {
      cfg.modResults.contents = `${LINE}\n${cfg.modResults.contents}`;
    }
    return cfg;
  });
};
