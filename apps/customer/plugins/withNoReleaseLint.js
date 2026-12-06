// Stripe's React Native package lists an optional "push provisioning" library (adding issued cards to Google Pay)
// that depends on com.google.android.gms:play-services-tapandpay, which Google does not publish publicly. We don't
// use that feature (it's for card issuers), but release builds trip over it twice:
//  1. the release "lint vital" check tries to download it -> skip that release-only check;
//  2. R8 (code shrinking) can't find its classes -> tell R8 they are intentionally absent.
// The app itself and normal compiling are unaffected.
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const MARK = '// eze: skip release lint (stripe tapandpay)';
const RULES_MARK = '# eze: stripe push provisioning is not included';
const RULES = `\n${RULES_MARK}\n-dontwarn com.stripe.android.pushProvisioning.**\n`;

module.exports = function withNoReleaseLint(config) {
  config = withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /\nandroid\s*\{/,
        `\nandroid {\n    ${MARK}\n    lint {\n        checkReleaseBuilds false\n        abortOnError false\n    }`,
      );
    }
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!current.includes(RULES_MARK)) fs.writeFileSync(file, current + RULES);
      return cfg;
    },
  ]);
};
