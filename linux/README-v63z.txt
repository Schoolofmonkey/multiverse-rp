Multiverse RP v63z

Start with INSTALL-OFFLINE-MODEL-FIRST.txt and multiverse-rp/README.md. Set your Gallery URL and key during setup.

Create or import a character, open a story, and configure your model in AI / API.
Choose a story style when starting a new chat. Use More options in the
composer to open Story settings, Author's Note, or Draft reply.

Read replies aloud
Open Voice in the workspace settings. Use System voices, Local speech API, or
Hosted speech API. Pick Full reply or Dialogue only. Assign a default voice and,
with a character selected, an optional voice for that character. Save the settings,
then use Play or Stop below a reply. Automatic reading is optional.

For an API provider, enter the OpenAI-compatible speech server URL, model, and
voice. A base URL ending in /v1 or a full /v1/audio/speech URL both work. The
server must allow requests from the Multiverse browser origin. HTTPS pages may
block plain HTTP speech URLs. Hosted endpoints require HTTPS. Provider voice IDs
and supported models vary. For Qwen3-TTS VoiceDesign, use a compatible bridge and
a template ID or the voice description accepted by that bridge.

An entered speech API key stays in this browser session. The provider receives the text you play through its API.

This preview uses the same revision checks as v53. Update an older or custom
client before reusing an existing server. Preserve your story data and backups.

Copy is available below player messages and character replies. Voice includes
playback speed, hosted models and their voice presets. For optional local
speech without usage charges, open LOCAL-KOKORO.txt.

For Qwen CustomVoice in KoboldCpp, set the Local speech API model to
qwen3-tts. Multiverse sends the selected reply as one speech request.

To publish this browser's voice preferences to your story library, open
Voice and press Save voice settings once. The preferences are included
in full story backups. API keys stay in the browser session, and the
operating system voice selections stay in each browser.

See CHANGELOG.md for changes and upgrade steps.
