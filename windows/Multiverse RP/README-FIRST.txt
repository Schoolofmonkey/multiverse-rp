MULTIVERSE RP — WINDOWS PORTABLE (64-bit Windows 10/11)
=======================================================

CURRENT RELEASE
v63z adds the Character Library, a style picker for new stories, separate
Story settings, automatic scene headers and improved /sd scene prompts.
See CHANGELOG.md for the full rundown and upgrade instructions.

UPGRADE AN EXISTING PORTABLE INSTALLATION
Close Multiverse RP and back up Data. Extract the complete release into a
new folder, then copy your existing Data folder to it. Keep your previous
installation until the new one loads. You may copy your existing runtime
folder into the new installation to avoid downloading Python again.
From public v63g, see CHANGELOG.md for the four frontend paths you can update in place.

GETTING STARTED
1. Extract the whole ZIP to a regular writable folder, e.g. Documents\Multiverse RP.
   Do not launch the BAT from inside the ZIP. No admin rights needed.
2. Double-click "Start Multiverse RP.bat".
3. On the first launch only, the launcher downloads the official Python
   3.13.11 Windows embeddable runtime from python.org. It is unpacked into
   the local runtime\ folder. It DOES NOT install Python system-wide.
4. The app opens automatically at http://127.0.0.1:5003 in your browser.
5. Open AI / API, choose your provider, enter its key if required, then
   browse or enter a Model ID. Test chat API sends a short request.
   Press Save settings to keep your setup.
6. Keep the command window open while using the app. Closing it stops the app.
   Your stories and media remain in Data\.

AI PROVIDERS
- Named cloud and localhost presets use the existing portable server at
  127.0.0.1:5003. The cloud request goes to the selected provider.
- For a different server, choose Custom (OpenAI-compatible) and enter the
  base URL. The server needs to allow browser requests from this app.
- Vertex AI needs the project-specific OpenAPI base URL and a Google OAuth
  access token. Replace the token when it expires. The setup guide in the
  app gives the URL format. Perplexity uses its Sonar compatibility route.
- NovelAI uses its Persistent API token and a chat-capable model ID.
  DreamGen is the legacy API preset; availability depends on the account.
- AnonRouter needs a key with OpenAI compatibility mode enabled.
- Local presets expect the model server to be running separately. Edit the
  preset URL if you use a different local port. Leave the key blank if the
  local server does not require one. A LAN endpoint must allow browser access.
- If Browse models is unavailable for a provider, enter its model ID manually.

COMFYUI
Open Image Generation, enter the URL of your own ComfyUI server, then import
your API-format workflow JSON and choose Save connection & workflow.
The image bridge uses an ETN_LoadImageBase64 avatar node and workflow
placeholders %char_avatar%, %prompt%, %width%, %height%, and %seed%.
The setup stores your address and workflow in Data\image_generation_settings.json.

AFTER FIRST SETUP
- Run from anywhere on the PC, or move the entire folder to another Windows PC.
- To use without internet, make sure the target folder includes runtime\.
- The app and galleries work offline; a remote AI provider still needs internet.
  Fully offline AI needs a separate, running local model endpoint.
- The app only listens on 127.0.0.1 (this PC), so phones cannot connect
  to this Windows instance unless a separate LAN mode is built.

MAKING A FULLY OFFLINE ZIP TO SHARE
1. On one internet-connected Windows PC, run "Setup Runtime.bat" once.
2. Double-click "Build OFFLINE shareable ZIP.bat".
3. Send the resulting Multiverse-RP-Windows-Portable-OFFLINE.zip.
   It contains the runtime. Users can simply extract and launch; no download.
   The release intentionally excludes all personal Data\ and your API keys.

IF INTERNET IS NOT AVAILABLE ON THE FIRST PC
Download this official zip elsewhere:
https://www.python.org/ftp/python/3.13.11/python-3.13.11-embed-amd64.zip
Place it in the folder beside "Setup Runtime.bat" and run the setup.

WHERE YOUR DATA GOES
Data\stories.json              Chat histories, characters, persona, settings
Data\stories.previous.json     Previous story snapshot (rollback)
Data\char\                     Character media, expressions, greeting MP4s
Data\connection_settings.json  Your chosen AI connection + API key if enabled
Data\image_generation_settings.json  Your ComfyUI URL and workflow
Data\story-store-id.txt        Identifies this portable installation to open tabs
No copies of the original developer's characters, personal keys or photos
are included. Never distribute your personal Data folder to other users.


SCENE IMAGES AND VIDEOS FROM THE GALLERY
- During a story, open Gallery, select an existing JPG/PNG/WebP/GIF or MP4,
  then click "+ Insert in Story" in the gallery preview.
- The image/video appears at that point in the story, with playback controls
  for MP4. No autoplay, and the ordinary RP conversation remains intact.
- The story saves a reference only; no duplicate video is stored in stories.json.
- Removing an embed only removes it from that story, not from your Gallery.
- Keep the corresponding character's Data\char files backed up: deleting a
  Gallery original will make its existing scene embeds unavailable.
- Scene embeds are visual items. Describe the scene in your chat message if
  you want the AI to respond to what the image or video depicts.

BACKUPS AND UPDATES
Back up the whole Data\ folder with the portable app closed. Data\ contains
your stories, rolling memories, characters, lorebooks, media and settings.
To update, extract the complete release to a new writable folder and copy
your Data\ folder into it before first launch. Preserve the Data\ folder
in your previous installation until the new copy loads your existing stories.
The Windows pack is separate from any existing Linux installation.

The browser treats the new port as a different origin. Browser-only preferences
and emergency recovery from the previous address stay with that address. If
the old page is still open and contains unsynced edits, save its Export backup
JSON. In the updated app, Import backup asks before replacing the local story
snapshot. Use it only for a backup you want to apply to this Data folder.
Use the same backup/import workflow if the app reports that it loaded browser
recovery and is waiting for confirmation to write to the portable store.

IMPORTANT FIRST-PASS LIMITATIONS
- The launcher fetches the Windows embeddable runtime once unless already present.
- If Windows reports port 5003 is already in use, close the other local portable instance before starting this one.
- Browser storage may still hold an emergency recovery copy; the primary
  story state and media are stored in Data\ by the portable server.
- If you rely on server-side settings and reset your browser, the settings
  restore from Data\connection_settings.json after the app reconnects.

OpenAI, NanoGPT and any local AI models are NOT bundled or endorsed.


OPTIMIZED FRONTEND UPDATE (2026-11-27)
--------------------------------------
The frontend is now in app/index.html plus app/static/ (all four static files are required).
The gallery server is upgraded with optional thumbnail generation (requires Pillow),
HTTP Range for videos, media caching and compressed JSON. Without Pillow, images still work.
The CSS class active:scale-95 was restored for the send-button press effect.
Your story files and character media remain in Data/; do not delete Data/ during upgrades.
One Windows portable server on http://127.0.0.1:5003 serves the app, saves,
loads, Gallery, and optional Semantic Recall. It stores and reads stories
only from this installation's Data folder.
