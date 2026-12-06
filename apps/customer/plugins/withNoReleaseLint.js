// Stripe's React Native package lists an optional Google Pay "push provisioning" library that depends on
// com.google.android.gms:play-services-tapandpay, which Google does not publish on its public Maven repository.
// The release "lint vital" check tries to download it and the Android build fails. We don't use that feature
// (it's for issuing cards), so skip the release-only lint check. Normal compiling and the app are unaffected.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// eze: skip release lint (stripe tapandpay)';

module.exports = function withNoReleaseLint(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /\nandroid\s*\{/,
        `\nandroid {\n    ${MARK}\n    lint {\n        checkReleaseBuilds false\n        abortOnError false\n    }`,
      );
    }
    return cfg;
  });
};
