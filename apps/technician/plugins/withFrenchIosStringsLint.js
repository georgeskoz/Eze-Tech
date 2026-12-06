// The French iPhone permission messages (locales/fr.json, e.g. NSLocationWhenInUseUsageDescription) are also copied
// into Android's French strings. Android has no English copy of those iPhone-only keys, so the release check
// "ExtraTranslation" stops the build. They are harmless on Android, so that one check is turned off; every other
// release check still runs.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// eze: iPhone-only French strings are expected';

module.exports = function withFrenchIosStringsLint(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /\nandroid\s*\{/,
        `\nandroid {\n    ${MARK}\n    lint {\n        disable 'ExtraTranslation'\n    }`,
      );
    }
    return cfg;
  });
};
