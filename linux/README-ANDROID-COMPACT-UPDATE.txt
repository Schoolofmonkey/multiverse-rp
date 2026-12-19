MULTIVERSE RP | LINUX / DIETPI | ANDROID COMPACT CONTROLS
2026-11-28

Full Linux deployment archive with offline BGE model and the latest mobile/Android web layout.
Based on the uploaded current Linux release (port 5003) and the Android frontend files.
Only two deployable frontend files differ from the previous Linux ZIP:
  multiverse-rp/index.html
  multiverse-rp/static/android-compact-controls-v1.css (NEW)

Updating an existing DellServer with WinSCP:
  1. Backup the currently working /var/www/html/index.html.
  2. Copy multiverse-rp/index.html to /var/www/html/index.html.
  3. Copy multiverse-rp/static/android-compact-controls-v1.css
     to /var/www/html/static/android-compact-controls-v1.css.
  4. Reload the Android companion app. For desktop browsers, Ctrl+F5.

DO NOT copy the whole ZIP over the live website or overwrite the private
/var/lib/multiverse-rp/, /var/www/html/char/, stories, keys, or Gallery data.
No backend/service restart needed for this two-file frontend update.

The compact style is guarded by the companion app's injected
#multiverse-android-app-settings element; ordinary web users are unaffected.
The separate Android APK is NOT part of this archive.

A fresh installation still needs Python dependencies even though the BGE
model weights are bundled. Follow the main Linux installation documentation.
