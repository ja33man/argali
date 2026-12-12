Android app in Kotlin with Jetpack Compose (Material 3), single `app` module.
- Package: `__PACKAGE__`; sources in `app/src/main/java/__PACKAGE_PATH__/`, JVM unit tests (JUnit 4; `kotlin.test` assertions are also available) in `app/src/test/java/__PACKAGE_PATH__/`. Do not edit the Gradle files to add test libraries.
- Entry point: `MainActivity.kt` (`setContent { ... }`); `minSdk` 26, `targetSdk` 36.
- Build files (`build.gradle.kts`, `app/build.gradle.kts`, `gradle/libs.versions.toml`) already work: do not change plugin or library versions.
- Test: `./gradlew testDebugUnitTest`; build APK: `./gradlew assembleDebug` (output `app/build/outputs/apk/debug/app-debug.apk`).
- Use these stack commands: test_command `./gradlew testDebugUnitTest`, run_command `./gradlew assembleDebug`, deploy_command `./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk` (adb installs on the one device named by ANDROID_SERIAL; `./gradlew installDebug` would install on every connected device).
- Start on the device: `adb shell am start -W -n __PACKAGE__/.MainActivity`; read the screen: `adb shell uiautomator dump` then `adb shell cat /sdcard/window_dump.xml`; tap: `adb shell input tap X Y`.
- No instrumented tests: there is no `androidTest` setup. Test logic with JVM unit tests; the UI is checked on the device with uiautomator after install.
- Give important Compose elements a `Modifier.testTag(...)` or a text/contentDescription so they can be found on screen.
- Keep game/business logic in plain Kotlin classes (no Android imports) so it can be unit tested on the JVM.
