(() => {
    'use strict';
    const storeKey = 'multiverse_voice_v1';
    const byId = id => document.getElementById(id);
    const page = byId('voice-panel');
    if (!page) return;
    const fields = Object.fromEntries([...page.querySelectorAll('[id^="voice-"]')].map(el => [el.id.slice(6), el]));
    const speech = window.speechSynthesis;
    const providers = ['system', 'local', 'hosted'];
    const speechProviders = ['local', 'hosted'];
    const emptyApi = { endpoint: '', model: '', voice: '' };
    const nanoSpeechModels = new Map([
        ['Kokoro-82m', { label: 'Kokoro 82M', voices: [
            'af_sarah', 'af_bella', 'af_jessica', 'af_nicole', 'af_nova', 'af_river', 'af_sky', 'am_michael',
            'am_adam', 'am_echo', 'bf_emma', 'bf_lily', 'bm_daniel', 'bm_george'
        ] }],
        ['elevenlabs/eleven-v4-turbo', { label: 'ElevenLabs v4 Turbo', voices: [
            'Aria', 'Sarah', 'Laura', 'Jessica', 'Lily', 'Matilda', 'Charlotte', 'Alice', 'Charlie', 'George',
            'Roger', 'Brian', 'Daniel', 'Eric'
        ] }],
        ['Minimax-Speech-2.8-Turbo', { label: 'MiniMax Speech 2.8 Turbo', voices: [
            'Calm_Woman', 'Lively_Girl', 'Wise_Woman', 'Friendly_Person', 'Lovely_Girl', 'Exuberant_Girl',
            'Deep_Voice_Man', 'Casual_Guy', 'Patient_Man', 'Elegant_Man'
        ] }],
    ]);
    const voicePickers = [
        { input: 'api-default', select: 'hosted-default-voice', fallback: 'Use server default', customLabel: 'Custom default voice ID' },
        { input: 'character-api', select: 'hosted-character-voice', fallback: 'Use default voice', customLabel: 'Custom character voice ID' },
    ];
    const customVoice = ':custom:';
    let saved;
    try { saved = JSON.parse(safeGet(localStore, storeKey) || '{}'); } catch (_) { saved = {}; }
    // The range input applies its bounds and step to any preference from browser storage.
    fields.speed.value = Number.isFinite(saved?.speed) ? saved.speed : fields.speed.defaultValue;
    const prefs = {
        provider: providers.includes(saved?.provider) ? saved.provider : 'system',
        mode: saved?.mode === 'dialogue' ? 'dialogue' : 'full', autoplay: saved?.autoplay === true,
        speed: fields.speed.valueAsNumber,
        system: typeof saved?.system === 'string' ? saved.system : '',
        local: { ...emptyApi, ...saved?.local }, hosted: { ...emptyApi, ...saved?.hosted },
        characters: new Map(Object.entries(saved?.characters || {})),
        hostedModels: new Map(Object.entries(saved?.hostedModels || {}).filter(([, models]) => Array.isArray(models))),
    };
    let current = null;

    function voiceKey(provider) {
        return storeKey + '_key_' + provider;
    }

    function savedApiKey(provider, endpoint) {
        const key = voiceKey(provider);
        return safeGet(sessionStore, key + '_endpoint') === endpoint ? safeGet(sessionStore, key) || '' : '';
    }

    // Match keys from earlier builds to their last saved browser endpoint.
    for (const provider of speechProviders) {
        const key = voiceKey(provider);
        if (safeGet(sessionStore, key) && !safeGet(sessionStore, key + '_endpoint')) {
            try {
                safeSet(sessionStore, key + '_endpoint', speechEndpoint(prefs[provider].endpoint, provider === 'hosted'));
            } catch (_) { /* An unresolved legacy key stays unused. */ }
        }
    }

    function apiPrefs(config) {
        return Object.fromEntries(Object.keys(emptyApi).map(key => [
            key, typeof config?.[key] === 'string' ? config[key] : '',
        ]));
    }

    function sharedSettings() {
        const characters = Object.create(null);
        for (const id of Object.keys(state.characters)) {
            const {local, hosted} = prefs.characters.get(id) || {};
            if (local || hosted) characters[id] = {local: local || '', hosted: hosted || ''};
        }
        const {provider, mode, autoplay, speed} = prefs;
        return {provider, mode, autoplay, speed, local: apiPrefs(prefs.local), hosted: apiPrefs(prefs.hosted), characters};
    }

    function applySharedSettings(shared) {
        if (!providers.includes(shared?.provider)) return;
        prefs.provider = shared.provider;
        prefs.mode = shared.mode === 'dialogue' ? 'dialogue' : 'full';
        prefs.autoplay = shared.autoplay === true;
        fields.speed.value = Number.isFinite(shared.speed) ? shared.speed : fields.speed.defaultValue;
        prefs.speed = fields.speed.valueAsNumber;
        for (const provider of speechProviders) prefs[provider] = apiPrefs(shared[provider]);
        for (const id of Object.keys(state.characters)) {
            const system = prefs.characters.get(id)?.system || '';
            const remote = shared.characters?.[id];
            const local = typeof remote?.local === 'string' ? remote.local : '';
            const hosted = typeof remote?.hosted === 'string' ? remote.hosted : '';
            if (system || local || hosted) prefs.characters.set(id, {system, local, hosted});
            else prefs.characters.delete(id);
        }
    }

    function voiceSelect(element, value, defaultLabel) {
        element.replaceChildren(new Option(defaultLabel, ''));
        for (const voice of speech?.getVoices() || []) element.add(new Option(`${voice.name} (${voice.lang})`, voice.voiceURI));
        if (value && !Array.from(element.options).some(option => option.value === value)) element.add(new Option(`${value} (unavailable)`, value));
        element.value = value;
    }

    function showProvider(provider) {
        const local = provider === 'local';
        const system = provider === 'system';
        const characterId = state.activeCharId;
        const name = state.characters[characterId]?.name;
        const override = prefs.characters.get(characterId)?.[provider] || '';
        fields.system.hidden = !system;
        fields.api.hidden = system;
        fields['character-name'].textContent = name || 'Select a character to assign a voice.';
        fields['character-system'].disabled = !name;
        fields['character-api'].disabled = !name;
        if (system) {
            voiceSelect(fields['system-default'], prefs.system, 'System default');
            voiceSelect(fields['character-system'], override, 'Use default voice');
        } else {
            const config = prefs[provider];
            fields.endpoint.value = config.endpoint;
            fields.endpoint.placeholder = local ? 'http://localhost:8005/v1' : 'https://api.nano-gpt.com/api/v1';
            fields.model.value = config.model;
            fields['api-default'].value = config.voice;
            fields['character-api'].value = override;
            fields.key.value = savedApiKey(provider, config.endpoint);
        }
        showHostedModels();
    }

    function showSpeed() {
        const speed = fields.speed.valueAsNumber.toFixed(2);
        fields['speed-value'].textContent = speed + '×';
        fields.speed.setAttribute('aria-valuetext', speed + ' times normal speed');
    }

    function loadSettings() {
        fields.provider.value = prefs.provider;
        fields.mode.value = prefs.mode;
        fields.autoplay.checked = prefs.autoplay;
        fields.speed.value = prefs.speed;
        showSpeed();
        showProvider(prefs.provider);
    }

    function speechEndpoint(value, hosted) {
        let url;
        try { url = new URL(value); } catch (_) { throw Error('Enter the speech server URL.'); }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
            throw Error('Use an HTTP or HTTPS URL without credentials or query parameters.');
        }
        if (hosted && url.protocol !== 'https:') throw Error('Hosted speech requires an HTTPS URL.');
        const path = url.pathname.replace(/\/+$/, '');
        if (!path.endsWith('/audio/speech')) url.pathname = (path || '/v1') + '/audio/speech';
        return url.href;
    }

    function hostedEndpointInForm() {
        if (fields.provider.value !== 'hosted') return null;
        try { return new URL(speechEndpoint(fields.endpoint.value.trim(), true)); }
        catch (_) { return null; }
    }

    function isNanoSpeech(endpoint) {
        return ['api.nano-gpt.com', 'nano-gpt.com'].includes(endpoint?.hostname);
    }

    function showHostedModels() {
        const hosted = fields.provider.value === 'hosted';
        const picker = fields['hosted-model'];
        picker.hidden = !hosted;
        fields['model-label'].htmlFor = hosted ? picker.id : fields.model.id;
        fields.model.hidden = false;
        if (!hosted) {
            fields.model.removeAttribute('aria-label');
            showHostedVoices(null);
            return;
        }
        fields.model.setAttribute('aria-label', 'Custom speech model ID');
        const endpoint = hostedEndpointInForm();
        const models = new Map(isNanoSpeech(endpoint) ? Array.from(nanoSpeechModels, ([id, preset]) => [id, preset.label]) : []);
        for (const id of prefs.hostedModels.get(endpoint?.href) || []) {
            if (typeof id === 'string' && id && !models.has(id)) models.set(id, id);
        }
        const configured = prefs.hosted.model;
        if (endpoint?.href === prefs.hosted.endpoint && configured && !models.has(configured)) {
            models.set(configured, configured);
        }
        picker.replaceChildren(new Option('Custom model ID…', ''), ...Array.from(models, ([id, label]) => new Option(label, id)));
        const model = fields.model.value.trim();
        if (models.has(model)) picker.value = model;
        fields.model.hidden = Boolean(picker.value);
        showHostedVoices(endpoint);
    }

    function showHostedVoices(endpoint) {
        const voices = isNanoSpeech(endpoint) ? nanoSpeechModels.get(fields.model.value.trim())?.voices : undefined;
        for (const { input, select, fallback, customLabel } of voicePickers) {
            const field = fields[input];
            const picker = fields[select];
            picker.hidden = !voices;
            picker.disabled = field.disabled;
            fields[input + '-label'].htmlFor = voices ? picker.id : field.id;
            field.hidden = false;
            if (!voices) {
                field.removeAttribute('aria-label');
                continue;
            }
            field.setAttribute('aria-label', customLabel);
            const voice = field.value.trim();
            picker.replaceChildren(new Option(fallback, ''), ...voices.map(id => new Option(id, id)), new Option('Custom voice ID…', customVoice));
            picker.value = voice && !voices.includes(voice) ? customVoice : voice;
            field.hidden = picker.value !== customVoice;
        }
    }

    function formSettings() {
        const provider = fields.provider.value;
        if (provider === 'system') return { provider, voice: fields['character-system'].value || fields['system-default'].value };
        const endpoint = speechEndpoint(fields.endpoint.value.trim(), provider === 'hosted');
        const model = fields.model.value.trim();
        if (!model) throw Error('Enter the speech model name.');
        return { provider, endpoint, model, voice: fields['character-api'].value.trim() || fields['api-default'].value.trim(), key: fields.key.value.trim() };
    }

    function savedSettings(characterId) {
        const provider = prefs.provider;
        const override = prefs.characters.get(characterId)?.[provider];
        if (provider === 'system') return { provider, voice: override || prefs.system };
        const config = prefs[provider];
        const endpoint = speechEndpoint(config.endpoint, provider === 'hosted');
        return { ...config, provider, endpoint, voice: override || config.voice, key: savedApiKey(provider, endpoint) };
    }

    async function saveSettings() {
        fields.save.disabled = true;
        try {
            const config = formSettings();
            const provider = config.provider;
            prefs.provider = provider;
            prefs.mode = fields.mode.value;
            prefs.autoplay = fields.autoplay.checked;
            prefs.speed = fields.speed.valueAsNumber;
            let override;
            if (provider === 'system') {
                prefs.system = fields['system-default'].value;
                override = fields['character-system'].value;
            } else {
                prefs[provider] = { endpoint: config.endpoint, model: config.model, voice: fields['api-default'].value.trim() };
                safeSet(sessionStore, voiceKey(provider), config.key);
                safeSet(sessionStore, voiceKey(provider) + '_endpoint', config.endpoint);
                override = fields['character-api'].value.trim();
                if (provider === 'hosted') {
                    const models = new Set(prefs.hostedModels.get(config.endpoint) || []);
                    models.add(config.model);
                    prefs.hostedModels.set(config.endpoint, [...models]);
                    showHostedModels();
                }
            }
            if (state.characters[state.activeCharId]) {
                const id = state.activeCharId;
                const voices = { ...prefs.characters.get(id) };
                if (override) voices[provider] = override;
                else delete voices[provider];
                if (Object.keys(voices).length) prefs.characters.set(id, voices);
                else prefs.characters.delete(id);
            }
            const stored = safeSet(localStore, storeKey, JSON.stringify({
                ...prefs, characters: Object.fromEntries(prefs.characters), hostedModels: Object.fromEntries(prefs.hostedModels)
            }));
            // Persona is round-tripped by older clients and covered by the story revision guard.
            state.persona.voiceSettings = sharedSettings();
            fields.status.textContent = 'Saving voice settings…';
            const synced = await saveState();
            fields.status.textContent = synced ? 'Voice settings saved to the Portable library.' :
                stored ? 'Voice settings saved in this browser. The Portable save is unconfirmed.' : 'The Portable server could not confirm the voice save.';
        } catch (error) { fields.status.textContent = error.message; }
        finally { fields.save.disabled = false; }
    }

    function spokenText(source, mode) {
        const holder = document.createElement('div');
        const body = source.replace(/^\s*\*?\[\s*(?:🕰|⏰)[^\]\n]*\]\*?\s*/u, '');
        applyRichText(holder, body);
        if (mode === 'full') return Array.from(holder.children, line => line.textContent).join('\n').trim();
        return Array.from(holder.children).flatMap(line => {
            const quoted = Array.from(line.querySelectorAll('.rp-spoken'), span => span.textContent.trim())
                .filter(text => text && text !== '"' && text !== '“' && text !== '”');
            if (quoted.length) return quoted;
            if (line.matches('.rp-dialogue,.rp-texting')) return [line.textContent.replace(/^\s*[^:\n]{1,38}:\s*/, '').trim()];
            return [];
        }).filter(Boolean).join('\n').trim();
    }

    function chunks(text, maximum, firstMaximum = maximum) {
        const parts = [];
        let remaining = text.trim();
        const take = limit => {
            const prefix = remaining.slice(0, limit);
            const sentence = [...prefix.matchAll(/[.!?](?:[”"])?\s/g)].at(-1);
            const line = prefix.lastIndexOf('\n');
            const boundary = Math.max(line, sentence ? sentence.index + sentence[0].length : 0);
            let end = boundary >= limit / 2 ? boundary : Math.max(prefix.lastIndexOf(' '), Math.floor(limit / 2));
            if (/[\uD800-\uDBFF]$/.test(remaining.slice(0, end))) end--;
            parts.push(remaining.slice(0, end).trim());
            remaining = remaining.slice(end).trimStart();
        };
        if (remaining.length > firstMaximum) take(firstMaximum);
        while (remaining.length > maximum) take(maximum);
        if (remaining) parts.push(remaining);
        return parts;
    }

    function updateReplyButton(button) {
        const active = current && !current.preview && current.messageId === button.dataset.messageId;
        const ready = active && current.resume;
        button.textContent = ready ? 'Play audio' : active ? 'Stop' : 'Play';
        button.setAttribute('aria-label', ready ? 'Play the generated audio' : active ? 'Stop reading this reply' : 'Read this reply aloud');
    }

    function indicate() {
        for (const button of document.querySelectorAll('[data-action="voice-play"]')) updateReplyButton(button);
        fields.test.textContent = current?.preview ? (current.resume ? 'Play sample' : 'Stop sample') : 'Test voice';
    }

    function stop() {
        if (!current) return;
        const job = current;
        current = null;
        job.controller.abort();
        if (job.system) speech?.cancel();
        const status = job.preview ? fields.status : byId('voice-playback-status');
        status.textContent = '';
        indicate();
    }

    function waitForPlayback(item, start, signal, cancel, onBlocked) {
        return new Promise((resolve, reject) => {
            const clear = () => {
                item.onend = item.onended = item.onerror = null;
                signal.removeEventListener('abort', abort);
            };
            const finish = error => { clear(); if (error) reject(error); else resolve(); };
            const abort = () => { clear(); cancel(); reject(signal.reason); };
            const tryPlayback = () => {
                const onFailure = error => {
                    if (signal.aborted) return;
                    if (onBlocked && error.name === 'NotAllowedError') onBlocked(tryPlayback);
                    else finish(error);
                };
                try { start()?.catch(onFailure); } catch (error) { onFailure(error); }
            };
            item.onend = item.onended = () => finish();
            item.onerror = () => finish(Error('Could not play the speech audio.'));
            if (signal.aborted) { abort(); return; }
            signal.addEventListener('abort', abort, { once: true });
            tryPlayback();
        });
    }

    async function play(config, text, { messageId, preview = false, language = '', segments } = {}) {
        stop();
        const status = preview ? fields.status : byId('voice-playback-status');
        const parts = (segments || [{config,text}]).filter(segment=>segment.text).flatMap(({config,text})=>{
            const local=config.provider==='local', system=config.provider==='system';
            // Keep each CustomVoice passage together for KoboldCpp.
            const passages=local&&config.model.toLowerCase()==='qwen3-tts'?
                [text]:chunks(text,local?450:system?220:2600,local?210:undefined);
            return passages.map(part=>({config,part,local,system}));
        });
        if (!parts.length) { status.textContent = 'This reply has no dialogue to read. Choose Full reply in Voice to hear the narration.'; return; }
        const job = { messageId, preview, system: false, controller: new AbortController() };
        current = job;
        const signal = job.controller.signal;
        const speed = preview ? fields.speed.valueAsNumber : prefs.speed;
        indicate();
        try {
            for (const [index,{config,part,local,system}] of parts.entries()) {
                if(signal.aborted)throw signal.reason;
                job.system=system;
                if (job.system) {
                    if(!speech||!window.SpeechSynthesisUtterance)throw Error('System speech is unavailable in this browser.');
                    const voice=speech.getVoices().find(item=>item.voiceURI===config.voice);
                    const utterance = new SpeechSynthesisUtterance(part);
                    utterance.rate = speed;
                    if (voice) utterance.voice = voice;
                    if (voice?.lang || language) utterance.lang = voice?.lang || language;
                    await waitForPlayback(utterance, () => speech.speak(utterance), signal, () => speech.cancel());
                } else {
                    const progress = parts.length > 1 ? ` · ${index + 1} of ${parts.length}` : '';
                    status.textContent = preview ? 'Generating sample…' : 'Generating speech' + progress + '…';
                    const headers = { 'Content-Type': 'application/json' };
                    if (config.key) headers.Authorization = 'Bearer ' + config.key;
                    const timer = setTimeout(() => job.controller.abort(Error('Speech server timed out.')), local ? 180000 : 90000);
                    let payload;
                    try {
                        const response = await fetch(config.endpoint, { method: 'POST', headers, credentials: 'omit', redirect: 'error', signal,
                            body: JSON.stringify({ model: config.model, input: part, voice: config.voice, response_format: 'wav' }) });
                        if (!response.ok) throw Error(`Speech server returned HTTP ${response.status}.`);
                        payload = await response.blob();
                    } finally { clearTimeout(timer); }
                    if (signal.aborted) throw signal.reason;
                    if (!payload.size || (payload.type && !/^(audio\/|application\/octet-stream)/i.test(payload.type))) throw Error('The speech server did not return audio.');
                    const url = URL.createObjectURL(payload);
                    try {
                        const audio = new Audio(url);
                        audio.playbackRate = speed;
                        audio.preservesPitch = true;
                        audio.onplaying = () => {
                            if (current === job) status.textContent = preview ? 'Playing sample…' : 'Playing speech' + progress + '…';
                        };
                        status.textContent = 'Starting audio…';
                        await waitForPlayback(audio, () => audio.play(), signal, () => audio.pause(), (retry) => {
                            job.resume = () => {
                                job.resume = null;
                                status.textContent = 'Starting audio…';
                                indicate();
                                retry();
                            };
                            status.textContent = preview ? 'Sample ready. Tap Play sample to listen.' : 'Audio ready. Tap Play audio under the reply.';
                            indicate();
                        });
                    } finally { URL.revokeObjectURL(url); }
                }
            }
            if (current === job) status.textContent = preview ? 'Sample played.' : '';
        } catch (error) {
            if (current === job) status.textContent = error.name === 'NotAllowedError' ? 'Your browser paused playback. Tap Play to listen.' :
                error instanceof TypeError && !job.system ? 'Could not reach the speech server. Check the URL and its browser-access settings.' : error.message;
        } finally {
            if (current === job) { current = null; indicate(); }
        }
    }

    function readReply(thread, message) {
        if (!thread || message?.role !== 'assistant') return;
        if (current && current.messageId === message.mid) {
            if (current.resume) current.resume();
            else stop();
            return;
        }
        try {
            const segments=Array.isArray(message.castParts)&&message.castParts.length?message.castParts.map(part=>({
                config:savedSettings(part.charId||thread.charId),text:spokenText(part.text,prefs.mode)
            })):undefined;
            void play(savedSettings(thread.charId), spokenText(message.text, prefs.mode), { messageId: message.mid, language: storyReplyLanguage(thread), segments });
        } catch (error) { byId('voice-playback-status').textContent = error.message; }
    }

    fields.provider.addEventListener('change', () => showProvider(fields.provider.value));
    fields.speed.addEventListener('input', showSpeed);
    fields.endpoint.addEventListener('input', showHostedModels);
    fields.model.addEventListener('change', () => showHostedVoices(hostedEndpointInForm()));
    fields['hosted-model'].addEventListener('change', event => {
        const model = event.target.value;
        fields.model.hidden = Boolean(model);
        if (model) {
            if (model !== fields.model.value) fields.status.textContent = 'Check the voice ID for the selected model.';
            fields.model.value = model;
        }
        else fields.model.focus();
        showHostedVoices(hostedEndpointInForm());
    });
    for (const { input, select } of voicePickers) {
        fields[select].addEventListener('change', event => {
            const field = fields[input];
            field.hidden = event.target.value !== customVoice;
            if (field.hidden) field.value = event.target.value;
            else field.focus();
        });
    }
    speech?.addEventListener('voiceschanged', () => {
        if (fields.provider.value !== 'system') return;
        voiceSelect(fields['system-default'], fields['system-default'].value, 'System default');
        voiceSelect(fields['character-system'], fields['character-system'].value, 'Use default voice');
    });
    fields.save.addEventListener('click', saveSettings);
    fields.test.addEventListener('click', () => {
        if (current?.preview) {
            if (current.resume) current.resume();
            else stop();
            return;
        }
        try { void play(formSettings(), 'This is how your story will sound.', { preview: true }); }
        catch (error) { fields.status.textContent = error.message; }
    });
    window.multiverseVoice = {
        stop, loadSettings, readReply, updateReplyButton, applySharedSettings,
        onReply(thread, message) { if (prefs.autoplay && !current && activeThread() === thread) readReply(thread, message); },
    };
    applySharedSettings(state.persona.voiceSettings);
    loadSettings();
})();
