# Multiverse RP

I built Multiverse RP because I wanted to keep a story going without having to explain the last six chapters every time I came back. If a character says “see you Saturday,” I want that to still mean something when Saturday rolls around.

It’s a self-hosted AI roleplay frontend with separate stories for each character, pinned facts, lorebooks, and rolling memory. Bring your own hosted AI provider or connect a compatible local model server.

## Download

[Download Multiverse RP](https://github.com/Schoolofmonkey/multiverse-rp/releases)

- **Windows Portable** — Extract the whole ZIP and run `Start Multiverse RP.bat`. First launch downloads a portable Python runtime if needed. The app opens in your browser and keeps its story library in the `Data` folder.
- **Windows Desktop** — Open your existing Multiverse server in a dedicated dark Windows app with zoom and hard refresh. Extract the ZIP and run `Multiverse RP.exe`. Requires WebView2 Runtime.
- **Linux Complete** — For a Debian or DietPi server. Follow the install guide in the ZIP, keep the full `static` folder together, and connect the frontend to your Gallery service.

Once the app is open, go to **AI / API**, connect your model, then create or import a character and start a story.

See the [changelog](CHANGELOG.md) for the v64 changes and upgrade instructions.

## What's in it

- **Character cards and memory.** Import SillyTavern cards, pin the facts that matter, and use lorebooks and rolling memory to carry longer stories.
- **Per-story presets.** Use **Default** for straightforward chat, **Scene Style** for scenes told through dialogue and action, or **Story Simulation** when you want characters and the wider world to take more initiative.
- **Chat tools.** Edit, copy, regenerate, continue a reply, or ask the model to draft your next message for you to review.
- **Voice and galleries.** Read full replies or dialogue with browser voices, a local speech server, or a hosted API. Set a voice per character if you like. ComfyUI is optional.

Your story library lives on your PC or Linux server. If you use a hosted AI or voice provider, it receives the content needed for the requests you send it.

## Feedback

This is a public preview. If something breaks, open an issue with the build, your OS, and what you were doing when it happened. If you're trying the story presets, I'm interested in where the model kept up and where it lost the plot.

## What Multiverse RP can do

### Characters and stories

- Create a character from scratch or import a SillyTavern JSON card. Edit the profile, choose and crop a portrait, and add an optional MP4 greeting.
- Draft a character with your connected AI model. Edit or export the result as a SillyTavern card, including its Main Prompt and default pins.
- Start solo and multi-character chats separately. Add a cast to an ongoing solo chat by branching it, then carry on in either version. Cast replies show each speaker in their own bubble with their portrait.
- Set up your own player persona. Keep multiple stories with the same character and switch between them without mixing up their histories.
- Import or export an individual story so you can move it to another installation or keep a copy.

### Memory and continuity

- Pin the facts you care about, like ages, dates, relationships, or who knows what. Character pins can carry into new stories, and each story can have its own pins.
- Review pinned facts when importing a card. You can write them yourself or ask your connected model to suggest some for you to approve.
- Use lorebooks to bring in relevant people, places, and background as they come up. The app shows which entries it included in the last request.
- Use rolling summaries to carry older exchanges forward. You can review, edit, back up, and restore a story’s summary.
- Set up optional **Semantic Recall** to retrieve relevant passages from older turns. The embedding model runs locally once its dependencies are installed.

### How the story plays

- **Default** lets the character card and your conversation lead.
- **Scene Style** plays the current scene through dialogue, gestures, and action.
- **Story Simulation** encourages characters to make plans, bring up shared history, and follow through on things that matter to them. It includes **Roleplay Fidelity** for character voice, boundaries, and continuity.
- All three presets show the scene time, date, location, and weather. Open **Story settings** for the preset, response language, and optional Narrative Pacing. Use **Author’s Note** for your own instructions and **Sampling** for the shared reply-token limit.
- Edit, copy with formatting, regenerate, or continue a reply. **Draft** puts a suggested player reply in your composer so you can change it before sending. A failed generation can be retried from your existing message.

### Voice, images, and the look of the chat

- Read the whole reply or just the dialogue. Use browser voices, a local speech server, or a hosted speech API. Pick a default voice, give individual characters their own, and adjust playback speed.
- Keep a gallery of images and videos for each character. Add gallery media directly to a story or use an image as the character’s portrait.
- Import expression packs and pick expressions yourself or let the app choose them using local text cues.
- Connect your own **ComfyUI** setup to generate portraits or scene images using your workflow.
- Change the theme, background, bubble styling, and typography. Dialogue, narration, text messages, and the composer can each have their own look.

### Models and controls

- Connect a hosted provider with your own API key or use a compatible local model server. Browse available models where the provider supports it, or enter the model ID yourself.
- Save sampling settings per model. Adjust the context size, memory budget, and maximum reply length. Provider-specific controls are available where supported.

### Where your stories live

- **Windows Portable** runs on your PC and keeps stories, settings, and media in its `Data` folder.
- **Linux Complete** keeps the story library on your server. Connect browsers on your network to the same library and use the included full backup and restore tools.
- Both editions include story export and recovery. The store checks save revisions to help prevent an older tab from overwriting a newer story.
- 
## Screenshots
<img width="2153" height="1662" alt="2026-12-28 21_44_12-Got NanoGPT subscription  What models to try_ _ r_SillyTavernAI - Helium" src="https://github.com/user-attachments/assets/55a9385e-152d-4c32-a71c-ae0e71cd04eb" />
<img width="2521" height="1825" alt="2026-12-19 18_35_56-Multiverse RP — Character Galleries - Helium" src="https://github.com/user-attachments/assets/353210ff-0e43-43ce-9301-00c98a703b66" />
<img width="2531" height="1485" alt="2026-12-19 18_34_38-Multiverse RP — Character Galleries - Helium" src="https://github.com/user-attachments/assets/703338a6-6791-4735-8a59-59c3c1d0739f" />
<img width="796" height="1956" alt="2026-12-19 18_35_46-Multiverse RP — Character Galleries - Helium" src="https://github.com/user-attachments/assets/082fe3ba-89b3-4d34-ac10-2c98033395a5" />
<img width="757" height="1842" alt="2026-12-19 18_35_01-Multiverse RP — Character Galleries - Helium" src="https://github.com/user-attachments/assets/b16eaadd-4519-40da-8899-c966c2d88acf" />
<img width="771" height="1828" alt="2026-12-19 18_34_47-Multiverse RP — Character Galleries - Helium" src="https://github.com/user-attachments/assets/82233b13-9065-44d3-b4a7-1438f0d823e2" />




