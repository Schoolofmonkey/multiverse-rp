# Multiverse RP

I built Multiverse RP because I wanted to keep a story going without having to explain the last six chapters every time I came back. If a character says “see you Saturday,” I want that to still mean something when Saturday rolls around.

It’s a self-hosted AI roleplay frontend with separate stories for each character, pinned facts, lorebooks, and rolling memory. Bring your own hosted AI provider or connect a compatible local model server.

## Download

[Get Multiverse RP from Releases](https://github.com/YOUR-USERNAME/multiverse-rp/releases)

- **Windows Portable** — Extract the whole ZIP and run `Start Multiverse RP.bat`. First launch downloads a portable Python runtime if needed. The app opens in your browser and keeps its story library in the `Data` folder.
- **Linux Complete** — For a Debian or DietPi server. Follow the install guide in the ZIP, keep the full `static` folder together, and connect the frontend to your Gallery service.

Once the app is open, go to **AI / API**, connect your model, then create or import a character and start a story.

## What's in it

- **Character cards and memory.** Import SillyTavern cards, pin the facts that matter, and use lorebooks and rolling memory to carry longer stories.
- **Per-story presets.** Use the default for straightforward chat, **Scene Style** for dialogue with a time and place header, or **Story Simulation** when you want characters and the wider world to take more initiative. **Roleplay Fidelity** works with either preset.
- **Chat tools.** Edit, copy, regenerate, continue a reply, or ask the model to draft your next message for you to review.
- **Voice and galleries.** Read full replies or dialogue with browser voices, a local speech server, or a hosted API. Set a voice per character if you like. ComfyUI is optional.

Your story library lives on your PC or Linux server. If you use a hosted AI or voice provider, it receives the content needed for the requests you send it.

## Feedback

This is a public preview. If something breaks, open an issue with the build, your OS, and what you were doing when it happened. If you're trying the story presets, I'm interested in where the model kept up and where it lost the plot.
