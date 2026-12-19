MULTIVERSE RP | WINDOWS PORTABLE | ANDROID COMPACT CONTROLS
2026-11-28

Full Windows Portable port-5003 release with offline BGE model, the NanoGPT
model picker, and memory summariser slider. Preserves Windows-specific
backend, startup scripts, storage paths and settings from the prior build.
Only two deployable files changed:
  Multiverse RP/app/index.html
  Multiverse RP/app/static/android-compact-controls-v1.css (NEW)

Updating your Windows Portable installation:
  1. Close the application and back up your current app/index.html.
  2. Copy app/index.html and app/static/android-compact-controls-v1.css
     to the matching paths in your installed Multiverse RP folder.
  3. Keep Data/, runtime/ and offline-model/ exactly as they are.
  4. Restart Start Multiverse RP.bat.

The extra CSS is active only when the Android companion adds its own
#multiverse-android-app-settings element, so ordinary desktop Portable use
is not altered. The Android APK is separate and NOT included in this ZIP.
