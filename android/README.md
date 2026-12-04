# Multiverse RP for Android

This Android companion connects to your existing Multiverse RP website.
Stories, rolling memories, Gallery, Semantic Recall, and synced AI settings
use your existing Linux installation and its unified port-5003 service.
Android stores the website address and display preferences in the companion.

## Open and build in Android Studio

1. Extract the source ZIP. In Android Studio, choose **Open** and select the
   `android` folder containing `settings.gradle`.
2. Allow Gradle sync to finish. The project uses Android SDK 36, the included
   Gradle 9.3.1 wrapper, and Android Gradle Plugin 9.1.1. Use JDK 17 or newer
   supported by that Gradle version. The bundled JDK in Android Studio Rabbit 2
   works. Gradle may download dependencies on first sync.
3. Choose **Run** with your phone or emulator selected. To generate an APK
   instead, use **Build → Generate App Bundles or APKs → Generate APKs**. The
   debug build is under `app/build/outputs/apk/debug/app-debug.apk`.

Android 8.0 (API 26) or newer is supported by the project's minimum SDK.

## First launch

Tap **Connect to server** and enter the HTTPS website address you use to open
Multiverse RP in your Android browser. The app saves the address on your phone.
Use the frontend URL. Configure the Gallery connection and administrator
backup key in the Multiverse RP web interface.

Open Multiverse's **Settings → Android app settings** to change the address,
hide Android's system bars, or keep the screen awake. The same action is
available on the connection error screen. Android and your normal browser
each keep their own browser-local preferences.

To update an existing installation, open this project in Android Studio and run
it with the same signing key. Android retains the configured address, display
settings, and web storage. Version 1.2 bundles the compact chat composer and
bottom navigation in the Android app.

## Build for a trusted LAN server using HTTP

The source defaults to HTTPS. When the frontend uses HTTPS, services it calls
from the page must also use HTTPS. If your Multiverse RP installation only
serves HTTP on your trusted LAN, make these two changes before building.

1. In `app/src/main/java/com/multiverserp/companion/ServerAddress.java`, set
   `LAN_HOST` to the frontend hostname or IPv4 address, without the scheme,
   port, or path.
2. In `app/src/main/res/xml/network_security_config.xml`, add this block inside
   `network-security-config`, replacing `rp-host.lan` with the same host.
   Keep the existing `base-config`.

   ```xml
   <domain-config cleartextTrafficPermitted="true">
       <domain includeSubdomains="false">rp-host.lan</domain>
   </domain-config>
   ```

On first launch, enter the full HTTP URL for that host, including the port if
the frontend uses a custom one.

## Check on your phone

- Open an existing story and check that it reaches the latest message. Bring
  up the keyboard in portrait and landscape and verify the composer stays visible.
- Start a reply, briefly switch apps, then return and check the reply. Android
  can pause or terminate the app in the background under some conditions.
- Open a Gallery image and a video. Try picking a photo, importing a backup,
  and saving an export through Android's file picker.
