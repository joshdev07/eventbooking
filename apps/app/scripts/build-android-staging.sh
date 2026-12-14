#!/bin/sh
# Staging preview APK, built on this machine without EAS (docs/staging-render.md, section 6).
# Needs: Android SDK (ANDROID_HOME), JDK 17-21, and the signing properties file outside the repo
# (default: a folder "eventpass-signing" next to the repo folder).
set -eu
cd "$(dirname "$0")/.."
APP_DIR=$(pwd)

export APP_DOMAIN=event-pass-staging.vercel.app
export EXPO_PUBLIC_API_URL=https://event-pass-staging.vercel.app
export APP_NAME="Event Pass"
export APP_SCHEME=eventpass
export EXPO_PUBLIC_APP_SCHEME=eventpass
export EXPO_PUBLIC_EVENT_SLUG=open-house-2027
export NODE_ENV=production
export EVENTPASS_SIGNING_PROPS="${EVENTPASS_SIGNING_PROPS:-$APP_DIR/../../../eventpass-signing/staging-signing.properties}"

if [ ! -f "$EVENTPASS_SIGNING_PROPS" ]; then
  echo "Signing properties not found: $EVENTPASS_SIGNING_PROPS" >&2
  exit 1
fi

# EVENTPASS_CLEAN=1 regenerates android/ from scratch; otherwise earlier native build output is reused.
if [ "${EVENTPASS_CLEAN:-0}" = 1 ]; then
  npx expo prebuild --platform android --clean --no-install
else
  npx expo prebuild --platform android --no-install
fi
cd android
# Windows: the native build has object paths over 260 characters. CMake 3.22 (the default) ships
# ninja 1.10, which cannot handle them; use a newer CMake whose ninja is 1.12 or later, if installed.
CMAKE_DIR="${EVENTPASS_CMAKE_DIR:-${ANDROID_HOME:-}/cmake/3.31.0}"
if [ -n "${ANDROID_HOME:-}" ] && [ -d "$CMAKE_DIR" ]; then
  touch local.properties
  grep -v "^cmake.dir=" local.properties > local.properties.tmp || true
  echo "cmake.dir=$(echo "$CMAKE_DIR" | sed 's#\\#/#g')" >> local.properties.tmp
  mv local.properties.tmp local.properties
fi
# Real phones only (64- and 32-bit ARM); emulator x86 builds are left out to save build time.
# Few parallel jobs: the C++ compiler runs out of memory on 16 GB machines otherwise.
./gradlew --stop >/dev/null 2>&1 || true
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a --no-parallel --max-workers="${EVENTPASS_GRADLE_WORKERS:-1}"
mkdir -p "$APP_DIR/dist-apk"
cp app/build/outputs/apk/release/app-release.apk "$APP_DIR/dist-apk/event-pass-staging.apk"
echo "APK: $APP_DIR/dist-apk/event-pass-staging.apk"
