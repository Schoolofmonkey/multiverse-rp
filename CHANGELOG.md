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
