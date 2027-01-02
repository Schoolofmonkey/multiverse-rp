# Multiverse RP v64.12

## Scene clock

- Opening cues such as **8 months later**, **two weeks later**, and **a year later** advance the current story date. Month and year jumps handle short months and leap days.
- A time skip starts a fresh clock for the new scene. If the player gives a time, the clock uses it. Otherwise, the scene can supply its own time.
- Existing replies that carried an old date through a time skip display the corrected clock while keeping the original saved text and reply versions.
- Midnight rollover still advances the scene by one day, including after a time skip.

## Downloads and upgrades

- **Linux Complete** includes the frontend and backend. Update the web files together and follow the included install guide.
- **Windows Portable** includes the frontend and local server. Close the old server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. Update the server and reload the desktop app to use the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.11

## Saved reply versions

- **Regenerate** adds a new version of the latest reply and saves the previous one.
- Use **‹** and **›** to switch between saved versions without calling the model. Press **›** on the newest version to generate another.
- The selected version is used for the next prompt, story memory, and the People panel. Each version keeps its own Thinking and cast dialogue where available.
- Versions are stored with the story and included in story exports. Failed regenerations leave the saved versions available.

## Downloads and upgrades

- **Linux Complete** includes the frontend and backend. Update the web files together and follow the included install guide.
- **Windows Portable** includes the frontend and local server. Close the old server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. Update the server and reload the desktop app to use the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.10

- **Character Creator** keeps the narration point of view from the opening when drafting other fields. Dialogue-only openings fall back to examples, and long openings leave room for those examples.
- **Semantic recall and People** preserve literal reasoning tags in dialogue and Markdown code. Recall excludes model reasoning from assistant turns while keeping the player's text.
- **Story sync** sends the current revision when a client reconnects, including changes made while nobody was connected.
- **Provider relays** handle JSON replies that begin with keepalive whitespace.
- **Linux restore** detects an enabled Nginx installation even when it is stopped and can retain the existing Gallery service unit.

## Downloads and upgrades

- **Linux Complete** includes the frontend and backend. Update the web files together and follow the included install guide.
- **Windows Portable** includes the frontend and local server. Close the old server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. Update the server and reload the desktop app to use the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.9

## Chat, memory and character creation

- The scene clock carries late-night replies across midnight into the early morning.
- The character creator keeps an opener's narration point of view ahead of example dialogue and shares the prompt budget between the remaining fields.
- Semantic recall removes model reasoning while preserving literal tags inside quoted dialogue and Markdown code. Shared tests check the JavaScript reply parser and Python recall indexer against the same examples.
- The People panel recognises additional reasoning-only response formats and keeps source references consistent when importing a story.

## Server and restore

- Windows Portable restricts access to its local story and Gallery endpoints to its own origin.
- Linux Gallery loads its configured trusted LAN origin on startup. The restore helper can retain an existing Gallery service unit and supports Nginx installations.
- Provider relays recognise streaming replies from endpoints that send unexpected content types.

## Downloads and upgrades

- **Linux Complete** includes the frontend and backend. Update the web files together and follow the included install guide.
- **Windows Portable** includes the frontend and local server. Close the old server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. The launcher is unchanged. Update the server and reload the app to use the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.8

## People in a story

- Open **People** to see who has appeared in the story, follow links to their mentions, and edit descriptions or merge aliases. Highlighted names in chat show a short description on hover or tap.
- **Update now** fills missing descriptions using the story’s model. Automatic updates can be turned off in the panel. Model updates use additional tokens.
- People notes and source links travel with story exports. Manual notes remain available if dialogue indexing fails.

## Scene clock and Thinking

- The clock follows sunrise across midnight and picks up explicit times in player narration. Older replies with stale headers can display the recovered timeline. Editing an earlier reply refreshes affected clocks.
- Model planning stays in **Thinking**. A planning-only response can be retried, and ordinary narration can appear while the reply streams.

## Downloads and upgrades

- **Linux Complete** includes the updated frontend. Update `index.html` and the entire `static` directory together using the install guide in the ZIP.
- **Windows Portable** includes the updated frontend and local server. Close the old server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. The launcher is unchanged. Update the server and reload the app to use the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.7

## Frontend maintenance and reply handling

- Moved 18 features into shared modules for Windows and Linux. These cover memory checkpoints and remembered facts, semantic recall, gallery and scene media, character management, story navigation and settings, player drafts, and chat rendering and editing.
- Updated reply handling for providers that send a JSON response when streaming is enabled. Quoted thinking tags and ordinary narration such as “I need to respond” are handled separately from model reasoning.
- Verified streaming, regeneration, editing, scene clocks and legacy story exports. The browser checks used synthetic stories and mocked model replies.

## Downloads and upgrades

- **Linux Complete** includes the full frontend. Update `index.html` and the entire `static` directory together using the install guide in the ZIP.
- **Windows Portable** includes the updated frontend and local server. Close the old server, extract the new ZIP into a fresh folder and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. Update the server and reload the app to get the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.6

## Frontend maintenance

- The scene clock, reply parsing, chat formatting and Copy, prompt assembly, portrait cropping, sampling, story import/export, and several interface controls now live in separate scripts.
- Literal `<think>` tags in dialogue and code stay in the visible reply. Model reasoning still appears under **Thinking**.
- Before-and-after checks covered provider request bodies, older story exports and their cast and memory links, cropped images, clipboard formats, and saved interface preferences.

## Downloads and upgrades

- **Linux Complete** includes the full frontend. Update `index.html` and the entire `static` directory together, following the install guide in the ZIP.
- **Windows Portable** includes the updated frontend and local server. Close the old server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop** connects to an existing server. Update that server and reload the app to get the new frontend. The Android companion also loads the frontend from your server.

---

# Multiverse RP v64.5

## Chat and story settings

- Pick a favourite model when starting a story or change it in **Story settings**. Each story remembers its own choice.
- NanoGPT stories can set their own **Reasoning effort**. Tencent Hy4 Flash offers Off and High, the two settings its endpoint accepts.
- Model favourites and **Show thinking** sync across devices connected to the same Gallery server. Upgrade the frontend and Gallery service together to use this feature.
- Tap the phone icon beside Send to send your message as a text in the story.
- Story prompts distinguish visible actions from private thoughts in narration. Characters can react to what they can observe and make uncertain guesses about the rest. How consistently that works depends on the model.

## Scene clock and images

- An undated greeting starts at **Day 1**. The story can establish a calendar date later, and an explicit opening date still carries through. The scene clock handles midnight, time skips, and dawn more reliably.
- Use `/sd scene` for the people actually present in the scene. Use `/sd scene user` to explicitly include your player persona. The second image reference uses your scene portrait or chat portrait and requires a compatible ComfyUI workflow.

## Downloads and upgrades

- **Linux Complete** includes the updated frontend, Gallery service, and ComfyUI bridge. Follow the package install guide and restart the Gallery service after updating the server files.
- **Windows Portable** includes the same features. Close the portable server, extract the new ZIP into a fresh folder, and copy your existing `Data` folder before launching.
- **Windows Desktop and Android** load the frontend from your server. Update that server and reload the app.

---

# Multiverse RP v64.4

## Thinking replies

- Multiverse now recognises more untagged planning before a scene header. The reply and the next turn use the scene time that follows the planning. Existing chats benefit when reopened.
- The collapsed **Thinking** panel handles split tags, multiple blocks and replies that arrive with only a closing tag. When a closing tag is missing, Multiverse checks for a complete dated scene after generation finishes.
- DeepSeek R1 replies that start with unidentified text may take longer to appear while Multiverse waits for a clear boundary. Your provider, prompt and sampling settings stay the same.
- Recognised planning stays out of the conversation sent back to the model and out of requests to extract remembered facts.
- DeepSeek end markers are removed from story replies, including saved turns and markers that arrive across multiple streaming updates.
- When a model continues past the end marker, Multiverse keeps the first reply and discards the extra generated turns. It also recognises echoed scene instructions, moves introductory scene recaps before a repeated header into **Thinking**, and removes stray timestamps at the end of a reply.
- **Sampling → Show thinking** controls the collapsed panel for all chats on this device. The panel appears only when a reply includes readable thinking text. Multiverse also recognises additional structured thinking blocks.

## Downloads and upgrades

- **Linux Complete** includes the frontend fix. For v64.3, copy `index.html` and `static/app.js` from the package’s `multiverse-rp` folder into your web root, then reload the app.
- **Windows Portable** includes the same fix. Close the server, extract the ZIP into a new folder and copy your current `Data` folder into it before launching.
- **Windows Desktop** uses the frontend on your server. Update the Linux or Portable server and reload the app. The desktop executable is unchanged.
- **Source** includes both updated frontends.

---

# Multiverse RP v64.3

## Thinking model fixes

- Recognizes more types of untagged model planning, including replies that describe the player at the start and print the scene header after the planning. Existing replies display recognized planning under **Thinking**, using the final reply’s timestamp for the scene.
- Reads text from structured reasoning details when the provider sends them in place of its usual reasoning field. When a new generation produces reasoning without a final reply, the error card still lets you open that reasoning before retrying.

## Downloads and upgrades

- **Linux Complete** includes the updated frontend. From v64.2, copy `index.html` and `static/app.js` from the package’s `multiverse-rp` folder into the web root, then reload the app.
- **Windows Portable** includes the updated frontend. Close the old server, extract the new ZIP to a fresh folder, and copy your existing `Data` folder into it before launching.
- **Windows Desktop** loads the frontend from the server it connects to. Reload the app after updating your Linux or Portable server.
- **Source** includes both frontend updates.

---

# Multiverse RP v64.2

## Thinking model replies

- Replies with model reasoning now have a collapsed **Thinking** section. Open it to read the model’s planning while keeping the story bubble focused on the final reply.
- Multiverse separates reasoning sent in its own API field or wrapped in thinking tags. It also recognizes untagged planning followed by a scene header, as seen with some DeepSeek R1 Distill routes. Recognized planning in older replies appears in the same section.
- The final reply supplies the scene timestamp, speaker bubbles, and text for future chat turns. New reasoning is saved separately and travels with the story in JSON exports. If the model reaches the output limit before writing a reply, Multiverse reports the problem and keeps the existing conversation.

## Downloads and upgrades

- **Linux Complete** includes the updated frontend. On an existing v64.1 installation, copy `index.html` and `static/app.js` from the package’s `multiverse-rp` folder into the web root, then reload the app.
- **Windows Portable** includes the updated frontend. Close the old server, extract the new ZIP to a fresh folder, and copy your existing `Data` folder into it before launching.
- **Windows Desktop** connects to the updated Linux or Portable server and uses its frontend. If you already have the app, reload after updating the server it connects to.
- **Source** includes the updated frontend for both platforms.

---

# Multiverse RP v64.1

## Fixes

- **Linux full restore** installs the frontend assets and provider relay files required by the trusted release. An older backup still supplies your stories, gallery, and saved site configuration. When the trusted release is missing a required asset, restore stops before replacing the existing installation.
- **ComfyUI jobs** use the same lock to check the job count, prune finished jobs, and register new requests. This applies to Linux and Windows Portable.
- **Release checks** now catch differences between the Linux model picker and the server’s provider catalog before packaging.

## Downloads and upgrades

- **Linux Complete** includes the updated restore tool and Gallery bridge. For an existing v64 installation, copy `multiverse_full_backup.py` and `multiverse_comfy_bridge.py` into the Multiverse web root, then restart `multiverse-gallery.service`. Use the v64.1 release or updated installation when restoring a backup.
- **Windows Portable** includes the updated local server. Close the old server, extract the new ZIP to a fresh folder, and copy your existing `Data` folder into it before launching.
- **Windows Desktop** is the same WebView2 app shipped with v64. If you already use it, update the Linux or Portable server it connects to.
- **Source** includes the fixes for both platforms and the provider catalog check.

---

# Multiverse RP v64

This update adds multi-character stories and an AI-assisted character creator. It also includes the Windows desktop app and expands the ComfyUI tools for portraits, scenes, expressions, and video greetings.

## Solo and multi-character chats

- **Characters** opens or starts solo chats. **Multi-character chats** lists group stories with their cast, and the sidebar gives solo and group chats separate entries.
- Start a group chat by choosing a lead character, the rest of the cast, and a story style. Cast members come from the character library.
- In a running solo chat, **Story settings → Cast → Create group branch** makes a second chat with the conversation, pinned facts, notes, and memory up to that point. Continue either story independently. Changes to the cast in an existing group apply to that group.
- Each labelled speaker has an individual bubble, name, and portrait. The scene header and reply controls appear once per turn. Send and Regenerate ask the model to give an introduced or addressed character a line or a visible reaction. Characters mentioned in passing can stay offscreen.
- Regenerate, Continue, editing, and story export preserve speaker attribution. When importing a group story, Multiverse matches cast members against local cards and retains the names in past dialogue.

## Creating and managing characters

- **Characters → Create character** drafts a card from a short brief using your connected model. Write a card manually or regenerate individual fields, including the **Main Prompt**. The creator remembers the last brief in the browser.
- Preview or reroll a portrait before saving. Import a text-to-image ComfyUI workflow for a fresh portrait, or supply a reference to use your identity-edit workflow.
- Edit and export SillyTavern v2 JSON cards from the profile editor. Exports include the portrait, Main Prompt, character lorebook, and character-specific default pins. Story pins are saved independently with the story.
- Delete a card from the profile editor. Stories owned by a deleted card are retained in storage.
- Generated cards get a Gallery folder. Names with quotes or other unsupported filename characters keep their display name and use a safe folder name.

## ComfyUI and media

- **Portraits** support a saved text-to-image workflow separate from the identity-edit workflow. Rerolls generate a fresh seed. The app verifies that a saved portrait workflow has been returned by the server.
- **Scene images** use each visible person’s established appearance and the current scene’s wardrobe. Choose **Crop scene reference** in the profile editor to save a separate face reference for `/sd scene`. The crop travels with the exported card. New AI cards put the opening outfit in the first message so it can change with the story.
- **Expressions** can be generated from a portrait or a cropped face reference. Select the starter set or choose from the full set, preview and reroll expressions individually, then download a ZIP or install the pack in Multiverse. Krea2 expression generation reduces reference strength so the expression has room to change.
- **Video greetings** support 5-, 10-, and 15-second previews using the included MiniMax H3 ComfyUI workflow template. Enter the exact spoken line and optional voice or accent direction. Save the preview as the greeting or download the MP4. The usual text opening stays in the chat.
- Portrait and scene workflows use your own ComfyUI setup. Video generation needs compatible MiniMax H3 models and nodes. Model weights for image generation and video greetings are supplied separately by the user.

## Story continuity and desktop

- Scene headers carry forward established time, date, location, and weather. The date can fall back to story information when the model leaves it out.
- The new **Windows Desktop** app uses WebView2 to open an existing Multiverse server. It has a dark window, zoom controls, and **Server → Hard refresh** (`Ctrl+Shift+R`) for loading fresh files while retaining local settings and recovery data. Windows Portable includes its own local server.

## Install or update

- **Linux Complete** supports Debian and DietPi. For a fresh install, follow `INSTALL-OFFLINE-MODEL-FIRST.txt`. To update an existing installation, copy the app files and updated Gallery bridge from `multiverse-rp/` into their matching locations, keeping your site configuration and data. Restart the Gallery service and reload the browser.
- **Windows Portable** runs on 64-bit Windows 10 and 11. Extract the ZIP and run `Start Multiverse RP.bat`. For an upgrade, close the old server, extract to a fresh folder, and copy over your existing `Data` folder. You can also bring over your existing runtime.
- **Windows Desktop** is a separate download for an existing Linux or Portable server. Extract the whole ZIP, run `Multiverse RP.exe`, and enter the server address. It requires Microsoft Edge WebView2 Runtime.
- **Source** includes the Linux server and frontend, the Windows Portable server and frontend, and the Windows desktop app source. Both complete editions include the optional Semantic Recall model.

---

# Multiverse RP v63z

A cumulative update for the public v63g release. The downloads include complete Linux and Windows Portable editions and the matching source for both.

## Characters and chats

- **Character Library** shows all imported characters, including cards without a chat. Search by name or tag and sort the library.
- **Chat** on a character card resumes the latest story, including a story that only has its opening greeting. It offers to start a story for a character without one. Character details provide Edit, New story, and access to saved stories.
- **Recent chats** in the sidebar show characters with active conversations, with the most recently used ones first. The active portrait also opens the character picker.
- **New stories** offer Default, Scene Style, and Story Simulation with a short description of each. Default is preselected. The choice saves with the individual story, and existing chats open directly.
- A **Gallery** shortcut next to the chat composer opens the same character gallery as the top controls. Multiverse also has a browser tab icon.

## Story settings and prompts

- **Author’s Note** now contains the custom text, its enable switch, and its reply frequency. Preset, response language, Narrative Pacing, and Intimate Scene Detail are under **Composer → ⋯ → Story settings**. The shared response token limit is under **Sampling**.
- **Story Simulation** includes Roleplay Fidelity. It follows the character cards for voice and behaviour, tracks who knows what and when they learned it, and leaves the player’s actions and choices to the player.
- **Narrative Pacing** replaces Short Conversational Replies. It is optional per story and aims for roughly 120–220 words when enabled, with room for longer scenes. With it off, Story Simulation lets connected events develop naturally.
- The response-language setting preserves the card’s dialect, expressions, and intentional language switches. Intimate Scene Detail applies to scenes already underway.
- The app looks for an exact copy of its built-in Narrative Pacing block in an enabled Author’s Note and sends it once when the checkbox is also on.

## Scene headers and continuity

- The scene header is automatic in Default, Scene Style, and Story Simulation. The app fills missing fields from the scene and carries them forward. When establishing a date and time, the model can use the story’s setting. If it supplies neither, the app can use noon on the story creation date.
- Clear cues for time skips and elapsed time update the clock, including crossing midnight. Regenerate starts from the scene before the replaced reply. Continue keeps the current reply’s header.
- Location can come from clear movement in the narration or from the opening scene’s named venue. This also recovers location from a header that omits the weather field.
- Outdoor conditions carry over into a car or building. The app can recover weather from narration and uses Clear when the story and model supply no conditions.

## Scene images

- **`/sd scene`** uses the character card, player persona, visual story pins, and recent narration to preserve visible people’s body type and features. The generated image prompt places those details with the correct person, alongside the scene composition. The active character’s avatar supplies the facial reference.
- **`/sd face`** remains the close-up shortcut. **`/sd <description>`** sends the supplied prompt directly. Image generation uses your configured ComfyUI workflow.

## Install or update

- **Linux Complete** is for Debian or DietPi with Apache and the Gallery service. For a fresh install, start with `INSTALL-OFFLINE-MODEL-FIRST.txt`. From public v63g, replace `index.html`, `static/app.js`, and `static/app-comfy.js`, and add `static/favicon.svg` from the package’s `multiverse-rp/` folder. Keep your configured `static/site-config.js`, Gallery media, and server data. Reload the browser after copying the files.
- **Windows Portable** is for 64-bit Windows 10 and 11. Extract the full ZIP and run `Start Multiverse RP.bat`. The first launch downloads the local Python runtime if needed. To upgrade, close Portable, extract the new build to a fresh folder, and copy your existing `Data` folder into it. You can also copy the existing `runtime` folder to avoid redownloading Python. Public v63g users can update in place by replacing `app/index.html`, `app/static/app.js`, and `app/static/app-comfy.js`, and adding `app/static/favicon.svg`.
- **Existing stories** keep their saved preset and Author’s Note text. Narrative Pacing starts off until explicitly enabled. Legacy Short Replies and Fidelity settings are retired. Saved replies keep their original headers until edited or regenerated.
- **GitHub source** contains the frontend, server, and setup scripts for both platforms. The two complete downloads include the optional Semantic Recall model. You supply your chat model or provider credentials and configure ComfyUI separately if you use it.
