/**
 * Release builds made on our own machine (no EAS) are signed with our own key, read from a
 * properties file outside the repo: EVENTPASS_SIGNING_PROPS=path/to/staging-signing.properties
 * (storeFile, storePassword, keyAlias, keyPassword). Without it, release falls back to the debug
 * key, as in a fresh Expo project. The key's SHA-256 goes into ANDROID_SHA256_FINGERPRINTS on the
 * API so Android App Links open in the app. EAS builds ignore this (EAS signs with its own key).
 */
// Expo config plugins are loaded as CommonJS.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// event-pass: release signing';

function addSigning(gradle) {
  if (gradle.includes(MARK)) return gradle;
  const loader = `${MARK}
def eventPassSigning = new Properties()
def eventPassSigningPath = System.getenv('EVENTPASS_SIGNING_PROPS')
if (eventPassSigningPath && new File(eventPassSigningPath).exists()) {
    new File(eventPassSigningPath).withInputStream { eventPassSigning.load(it) }
}

android {`;
  const withLoader = gradle.replace(/^android \{/m, loader);
  const withConfig = withLoader.replace(
    /signingConfigs \{\n/,
    `signingConfigs {
        release {
            if (eventPassSigning['storeFile']) {
                storeFile new File(eventPassSigning['storeFile'])
                storePassword eventPassSigning['storePassword']
                keyAlias eventPassSigning['keyAlias']
                keyPassword eventPassSigning['keyPassword']
            }
        }
`,
  );
  // The release build type, not the release signing config added above.
  const releaseBlock = /(buildTypes \{[\s\S]*?\n\s*release \{[\s\S]*?)signingConfig signingConfigs\.debug/;
  const withRelease = withConfig.replace(
    releaseBlock,
    "$1signingConfig eventPassSigning['storeFile'] ? signingConfigs.release : signingConfigs.debug",
  );
  if (withLoader === gradle || withConfig === withLoader || withRelease === withConfig) {
    throw new Error('withReleaseSigning: android/app/build.gradle did not have the expected layout');
  }
  return withRelease;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.language !== 'groovy') throw new Error('withReleaseSigning: expected a Groovy build.gradle');
    c.modResults.contents = addSigning(c.modResults.contents);
    return c;
  });
};
