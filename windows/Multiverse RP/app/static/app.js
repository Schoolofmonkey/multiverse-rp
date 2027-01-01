        // === Connection and persistence configuration. No passwords are hardcoded. ===
        const DEFAULT_CONFIG = {
            provider: '', baseUrl: '', model: '',
            saveUrl: 'http://127.0.0.1:5003', maxContext: 128000,
            memoryPercent: 30, recentKeep: 12, batchSize: 6,
            autoSummaries: true, rememberKey: false
        };
        const localStore=(()=>{try{return window.localStorage}catch(_){return null}})();
        const sessionStore=(()=>{try{return window.sessionStorage}catch(_){return null}})();
        const safeGet = (store, key) => { try { return store.getItem(key); } catch (_) { return null; } };
        const safeSet = (store, key, val) => { try { store.setItem(key, val); return true; } catch (_) { return false; } };
        function loadConfig() {
            let saved = {};
            try { saved = JSON.parse(safeGet(localStore, 'multiverse_connection_v2') || '{}'); } catch (_) {}
            const cfg = {...DEFAULT_CONFIG, ...saved,saveUrl:window.location.origin};
            cfg.apiKey = safeGet(sessionStore, 'multiverse_api_key') || (cfg.rememberKey ? safeGet(localStore, 'multiverse_remembered_api_key') : '') || '';
            return cfg;
        }
        let config = loadConfig();
        const providerField=document.getElementById('cfg-provider');
        const providerGroups=new Map();
        for(const [id,provider] of Object.entries(PORTABLE_PROVIDER_PRESETS)){
            if(!providerGroups.has(provider.group)){
                const group=document.createElement('optgroup');
                group.label=provider.group;
                providerGroups.set(provider.group,group);
                providerField.appendChild(group);
            }
            const option=document.createElement('option');
            option.value=id;
            option.textContent=provider.label;
            providerGroups.get(provider.group).appendChild(option);
        }
        let credentialUrl='';
        function renderProviderHelp(){
            const preset=PORTABLE_PROVIDER_PRESETS[providerField.value];
            const help=document.getElementById('cfg-provider-help');
            const base=document.getElementById('cfg-base');
            base.placeholder=preset?.placeholder||'';
            help.replaceChildren();
            if(!preset)return;
            const hint=preset.hint||(preset.kind==='local'
                ?'Start the local server, then browse or enter its model ID.'
                :'Enter your provider key, then browse or enter a model ID.');
            help.append(hint);
            if(preset.docs){
                const link=document.createElement('a');
                link.href=preset.docs;
                link.target='_blank';link.rel='noopener noreferrer';
                link.textContent='Setup guide';
                help.append(' ',link);
            }
        }
        let state = {
            characters: {}, threads: [], persona: { name: 'User', desc: '', avatar: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg==' },
            globalNotes: '', globalNoteTabs: [{id:'default',title:'Notes 1',body:''}], activeCharId: null, activeThreadId: null, pendingCharData: null, editingCharId: null,
            maxTokens: 512
        };
        let generatingThread = null;
        let summarisingThreadId = null;
        let lastUsage = null;
        const genId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
        const estimateTokens = s => Math.ceil(String(s || '').length / 3.5) + 5;
        const msgTokens = m => estimateTokens(m.content || m.text || '') + 6;
        const activeThread = () => state.threads.find(t => t.id === state.activeThreadId);
        const setStatus = (message, cls = '') => { const e = document.getElementById('connection-status'); if(e) { e.textContent = message; e.className = 'text-xs '+cls; } };
        const setMemoryStatus = (message) => { const e = document.getElementById('memory-status'); if(e) e.textContent = message; };
        const setUsage = (message) => { const e = document.getElementById('usage-status'); if(e) e.textContent = message; };
        const escHtml = s => String(s ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
        const safeUrl = s => String(s || '').startsWith('data:image/') || /^https?:\/\//i.test(s || '') ? s : 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg==';
        let editCharAvatar = null;
        let editSceneReference='';
        function syncIds() { state.threads.forEach(t => { if(!Array.isArray(t.history)) t.history=[]; t.history.forEach(m => { if(!m.mid) m.mid = genId(); }); if(!Array.isArray(t.memorySummaries)) t.memorySummaries=[]; }); }
        function appSnapshot() { return { characters: state.characters, threads: state.threads, persona: state.persona, maxTokens: state.maxTokens, globalNotes: state.globalNotes, globalNoteTabs: state.globalNoteTabs }; }
        function applySnapshot(data) {
            if(!data || !Array.isArray(data.threads) || typeof data.characters !== 'object' || !data.characters) throw Error('Invalid saved data');
            state.characters=data.characters; state.threads=data.threads; state.persona=data.persona || state.persona;
            window.multiverseVoice?.applySharedSettings(state.persona.voiceSettings);
            state.maxTokens=Number(data.maxTokens) || 512;
            state.globalNotes=typeof data.globalNotes==='string'?data.globalNotes:'';
            // Import old single-note snapshots without losing any existing writing.
            state.globalNoteTabs=Array.isArray(data.globalNoteTabs) && data.globalNoteTabs.length
                ? data.globalNoteTabs.filter(n=>n && typeof n==='object').slice(0,100).map((n,i)=>({id:typeof n.id==='string' && n.id?n.id:genId(),title:typeof n.title==='string' && n.title.trim()?n.title.slice(0,80):'Notes '+(i+1),body:typeof n.body==='string'?n.body:''}))
                : [{id:'default',title:'Notes 1',body:state.globalNotes}];
            if(!state.globalNoteTabs.length)state.globalNoteTabs=[{id:'default',title:'Notes 1',body:state.globalNotes}];
            syncIds();
        }
        // portable /save is the primary store. IndexedDB is a large, offline-safe recovery copy.
        // Never write the whole application state to localStorage (normally ~5 MiB quota).
        const DB_NAME='multiverse-rp-recovery-v3';
        const DB_TABLE='snapshots';
        const PORTABLE_RECOVERY_STORE_KEY='multiverse_portable_recovery_store_v1';
        const defaultPersonaAvatar=state.persona.avatar;
        let recoveryKey='portable-unassigned';
        let storyStoreId=null;
        let storyWritesReady=false,portableRevision=undefined,pendingPortableSave=null;
        let storyLoadComplete=false;
        let recoveryNeedsConfirmation=false;
        let recoveryWarningShown=false;
        const storageStatus=(msg, warning=false)=>{
            const el=document.getElementById('storage-status');
            if(el){el.textContent=msg;el.title=msg;el.className='text-[10px] '+(warning?'status-warning':'status-good');}
            if(warning) console.warn('[Multiverse storage]',msg);
        };
        function openRecoveryDb(){
            return new Promise((resolve,reject)=>{
                if(!window.indexedDB){reject(Error('IndexedDB unavailable'));return;}
                let req;
                try{req=indexedDB.open(DB_NAME,1);}catch(e){reject(e);return;}
                req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(DB_TABLE))req.result.createObjectStore(DB_TABLE);};
                req.onsuccess=()=>resolve(req.result);
                req.onerror=()=>reject(req.error||Error('Unable to open recovery database'));
                req.onblocked=()=>reject(Error('Recovery database is blocked by another tab'));
            });
        }
        async function recoveryRead(key='latest'){
            const db=await openRecoveryDb();
            try{return await new Promise((resolve,reject)=>{
                const tx=db.transaction(DB_TABLE,'readonly');const req=tx.objectStore(DB_TABLE).get(key);
                req.onsuccess=()=>resolve(req.result||null);
                req.onerror=()=>reject(req.error||Error('Recovery read failed'));
                tx.onerror=()=>reject(tx.error||Error('Recovery transaction failed'));
            });}finally{db.close();}
        }
        async function recoveryWrite(value,key='latest'){
            const db=await openRecoveryDb();
            try{return await new Promise((resolve,reject)=>{
                const tx=db.transaction(DB_TABLE,'readwrite');tx.objectStore(DB_TABLE).put(value,key);
                tx.oncomplete=()=>resolve(true);
                tx.onerror=()=>reject(tx.error||Error('Recovery write failed'));
                tx.onabort=()=>reject(tx.error||Error('Recovery write aborted'));
            });}finally{db.close();}
        }
        function validSnapshot(obj){
            return !!(obj&&Array.isArray(obj.threads)&&obj.characters&&typeof obj.characters==='object'&&!Array.isArray(obj.characters));
        }
        function hasSnapshotData(snapshot){
            return !!(validSnapshot(snapshot) && (snapshot.threads.length || Object.keys(snapshot.characters).length ||
                snapshot.globalNotes?.trim?.() || (Array.isArray(snapshot.globalNoteTabs) &&
                    (snapshot.globalNoteTabs.length>1 || snapshot.globalNoteTabs.some(n=>n?.body?.trim?.() || n?.title && n.title!=='Notes 1'))) ||
                snapshot.persona?.desc || (snapshot.persona?.name && snapshot.persona.name!=='User') ||
                (snapshot.persona?.avatar && snapshot.persona.avatar!==defaultPersonaAvatar) ||
                (snapshot.maxTokens && Number(snapshot.maxTokens)!==512)));
        }
        function validStoryStoreId(value){return typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);}
        async function migrateOldCache(){
            // One-time copy of the old (quota-heavy) localStorage backup into IndexedDB.
            // Keep a separate 'legacy' entry even if portable contains different/newer data.
            const old=safeGet(localStore,'multiverse_data_backup_v2');
            if(!old)return;
            try{
                const parsed=JSON.parse(old);
                if(!validSnapshot(parsed))return;
                const existing=await recoveryRead('legacy');
                if(!existing)await recoveryWrite({savedAt:new Date().toISOString(),snapshot:parsed,dirty:false},'legacy');
                // Only free up localStorage AFTER the old data is safely copied.
                localStore.removeItem('multiverse_data_backup_v2');
            }catch(e){console.warn('Legacy cache migration incomplete. Original local cache retained.',e);}
        }
        async function portableFetch(path,options={},wait=7000){
            const controller=new AbortController();
            const timeout=setTimeout(()=>controller.abort(),wait);
            try{return await fetch(path,{...options,signal:controller.signal,redirect:'error',cache:'no-store'});}
            finally{clearTimeout(timeout);}
        }
        async function verifyPortableStore(){
            if(!storyStoreId)return false;
            const response=await portableFetch('/load',{method:'HEAD'});
            if(response.headers.get('X-Story-Store')!==storyStoreId)return false;
            if(response.status===404){portableRevision=null;return true;}
            if(!response.ok)return false;
            portableRevision=response.headers.get('ETag')||undefined;
            return portableRevision!==undefined;
        }
        async function markPortableRecoverySynced(record,key){
            const db=await openRecoveryDb();
            try{await new Promise((resolve,reject)=>{
                const tx=db.transaction(DB_TABLE,'readwrite'),store=tx.objectStore(DB_TABLE);
                const get=store.get(key);
                get.onsuccess=()=>{
                    const current=get.result;
                    if(current?.dirty&&current.writeId===record.writeId&&current.savedAt===record.savedAt){
                        store.put({...record,dirty:false},key);
                    }
                };
                tx.oncomplete=resolve;
                tx.onerror=()=>reject(tx.error||Error('Recovery update failed'));
                tx.onabort=()=>reject(tx.error||Error('Recovery update aborted'));
            });}finally{db.close();}
        }
        async function sendToPortable(bodyText,baseRevision){
            if(!storyWritesReady||!storyStoreId||baseRevision===undefined){
                throw Error('The portable story store needs to be loaded before saving');
            }
            const headers={'Content-Type':'application/json','X-Story-Store':storyStoreId};
            if(baseRevision===null)headers['If-None-Match']='*';
            else headers['If-Match']=baseRevision;
            for(let attempt=0;attempt<2;attempt++){
                let response;
                try{response=await portableFetch('/save',{method:'POST',headers,body:bodyText},30000);}
                catch(error){if(attempt===1)throw error;}
                if(response?.ok){
                    const revision=response.headers.get('ETag');
                    if(revision){portableRevision=revision;return;}
                }else if(response?.status===412){
                    // A lost response can make a successful save look like a conflict.
                    const verified=await portableFetch('/load');
                    const revision=verified.headers.get('ETag');
                    if(verified.ok&&revision&&verified.headers.get('X-Story-Store')===storyStoreId&&
                        await verified.text()===bodyText){portableRevision=revision;return;}
                    if(!verified.ok&&verified.status!==404)throw Error('Could not verify the last portable save');
                    storyWritesReady=false;recoveryNeedsConfirmation=true;
                    throw Error('The portable stories changed. Export a backup before reloading.');
                }else if(response?.status===409){
                    storyWritesReady=false;recoveryNeedsConfirmation=true;
                    throw Error('The portable story store changed. Reload before saving.');
                }else if(response&&response.status<500&&response.status!==408&&response.status!==429){
                    throw Error('Portable save HTTP '+response.status);
                }
                if(attempt===0)await new Promise(resolve=>setTimeout(resolve,500));
                else throw Error('Could not confirm the portable save');
            }
        }
        async function persistSnapshot(snapshot,bodyText){
            const baseRevision=portableRevision;
            const record={savedAt:new Date().toISOString(),writeId:genId(),dirty:true,snapshot,
                requiresConfirmation:recoveryNeedsConfirmation,baseRevision};
            const key=recoveryKey;
            pendingPortableSave=null;
            let recovered=false;
            try{await recoveryWrite(record,key);recovered=true;}catch(e){console.warn('Local IndexedDB recovery unavailable:',e);}
            try{
                await sendToPortable(bodyText,baseRevision);
                if(recovered){try{await markPortableRecoverySynced(record,key);}catch(e){console.warn('Could not mark recovery copy synced:',e);}}
                storageStatus('Saved to portable server');
                return true;
            }catch(e){
                if(recovered){
                    if(storyWritesReady)pendingPortableSave=record;
                    storageStatus('Saved in browser recovery only. '+e.message+' Export a backup.',true);
                    return false;
                }
                storageStatus('NOT SAVED — portable and browser recovery unavailable. EXPORT BACKUP NOW.',true);
                if(!recoveryWarningShown){recoveryWarningShown=true;alert('Saving failed on both portable and browser storage. Your current data is still open. Please click Export backup NOW. Do not close the tab.');}
                return false;
            }
        }
        function resumePortableSave(){
            if(storyWritesReady&&pendingPortableSave&&!saveInFlight)saveState();
        }
        window.addEventListener('online',resumePortableSave);

        // ---- Coalescing save pipeline -------------------------------------------------------
        // Contract (unchanged): saveState() returns a promise that resolves to true/false ONLY after a
        // real save that includes every change made before the call.
        // Optimization: while one save is in flight, all further callers share ONE follow-up save
        // instead of each queueing its own full-state upload. The follow-up serializes the state when
        // it *starts*, so it always carries the newest data.
        let saveInFlight=null,saveWaiters=null;
        function saveState(){
            if(!storyLoadComplete)return Promise.resolve(false);
            if(!saveInFlight){
                saveInFlight=runSave();
                return saveInFlight;
            }
            if(!saveWaiters){
                saveWaiters=saveInFlight.catch(()=>{}).then(()=>{
                    saveWaiters=null;
                    saveInFlight=runSave();
                    return saveInFlight;
                });
            }
            return saveWaiters;
        }
        async function runSave(){
            try{
                // One serialization. JSON.parse(JSON.stringify()) used to clone the whole app state,
                // then the clone was stringified again for the upload. The string is already an
                // immutable snapshot, so a second pass is unnecessary.
                const bodyText=JSON.stringify(appSnapshot());
                const snapshot=JSON.parse(bodyText);
                return await persistSnapshot(snapshot,bodyText);
            }catch(e){
                console.warn('Save failed',e);
                return false;
            }finally{
                // Release the slot only if no follow-up has been chained onto it.
                if(!saveWaiters)saveInFlight=null;
            }
        }
        async function loadStateFromCloud(){
            const serverFetch=(async()=>{
                const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),7000);
                try{
                    const res=await fetch('/load',{signal:controller.signal,redirect:'error',cache:'no-store'});
                    const storeId=res.headers.get('X-Story-Store');
                    if(!validStoryStoreId(storeId))throw Error('Missing portable story store identifier');
                    if(res.status===404 && (await res.json()).missing===true)return {server:null,storeId,missing:true,revision:null};
                    if(!res.ok)throw Error('portable load HTTP '+res.status);
                    const obj=await res.json();
                    if(!validSnapshot(obj))throw Error('portable returned an invalid story snapshot');
                    const revision=res.headers.get('ETag');
                    if(!revision)throw Error('Missing portable story revision');
                    return {server:obj,storeId,revision};
                }catch(e){console.warn('portable save server unavailable:',e);return {serverError:e};}
                finally{clearTimeout(timeout);}
            })();
            await migrateOldCache();
            const {server,storeId,missing,serverError,revision}=await serverFetch;
            const lastStore=safeGet(localStore,PORTABLE_RECOVERY_STORE_KEY);
            const existingStore=validStoryStoreId(lastStore)?lastStore:null;
            const recoveryStore=storeId||existingStore;
            storyStoreId=storeId||null;
            portableRevision=revision;
            recoveryKey=recoveryStore?'portable-'+recoveryStore:'portable-unassigned';
            if(storeId)safeSet(localStore,PORTABLE_RECOVERY_STORE_KEY,storeId);
            const readRecovery=async key=>{
                try{
                    const record=await recoveryRead(key);
                    return validSnapshot(record?.snapshot)?record:null;
                }catch(e){console.warn('Browser recovery inaccessible:',e);return null;}
            };
            const matched=await readRecovery(recoveryKey);
            let fallback=matched;
            if(!fallback && !existingStore){
                fallback=await readRecovery('portable-unassigned')||await readRecovery('latest')||await readRecovery('legacy');
            }
            if(matched?.dirty&&server&&JSON.stringify(matched.snapshot)===JSON.stringify(server)){
                await markPortableRecoverySynced(matched,recoveryKey);
                fallback=null;
            }
            const changedRecovery=!!(fallback?.dirty&&revision!==undefined&&revision!==fallback.baseRevision);
            const resuming=matched===fallback&&fallback?.dirty&&'baseRevision' in fallback&&
                revision!==undefined&&revision===fallback.baseRevision&&!fallback.requiresConfirmation;
            const protectsRecovery=!resuming&&hasSnapshotData(fallback?.snapshot)&&!hasSnapshotData(server);
            recoveryNeedsConfirmation=!!(protectsRecovery||changedRecovery||fallback?.requiresConfirmation||
                (fallback?.dirty&&(matched!==fallback||(!hasSnapshotData(fallback.snapshot)&&hasSnapshotData(server)))));
            storyLoadComplete=true;
            storyWritesReady=!!(server||missing)&&!recoveryNeedsConfirmation;
            if(fallback?.dirty||recoveryNeedsConfirmation){
                applySnapshot(fallback.snapshot);
                if(storyStoreId && matched!==fallback){
                    try{await recoveryWrite({...fallback,requiresConfirmation:true},recoveryKey);}
                    catch(e){console.warn('Could not preserve the portable recovery association',e);}
                }
                if(storyWritesReady&&resuming){
                    pendingPortableSave=fallback;
                    resumePortableSave();
                }
                storageStatus(storyWritesReady?
                    'Recovered unsynced browser changes for this portable installation.':
                    'Browser recovery preserved. Export a backup; use Import backup to explicitly restore it to this portable installation.',true);
                return true;
            }
            if(server){
                applySnapshot(server);
                try{await recoveryWrite({savedAt:new Date().toISOString(),dirty:false,snapshot:server},recoveryKey);}catch(e){console.warn('Could not update IndexedDB recovery copy',e);}
                storageStatus('Loaded from portable server');
                return true;
            }
            if(fallback&&validSnapshot(fallback.snapshot)){
                applySnapshot(fallback.snapshot);
                storageStatus('portable unavailable — loaded browser recovery. Export a backup.',true);
                return true;
            }
            storageStatus(serverError?'portable unavailable; NO saved data loaded. Check server before editing.':'No previous story data found.',!!serverError);
            return false;
        }
        async function downloadLegacyRecovery(){
            try{
                const old=await recoveryRead('legacy');
                if(!old||!validSnapshot(old.snapshot)){alert('No old browser cache was found. Use Export backup for the current data.');return;}
                const blob=new Blob([JSON.stringify({format:'multiverse-backup-v2',savedAt:new Date().toISOString(),state:old.snapshot},null,2)],{type:'application/json'});
                const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;
                a.download='multiverse-old-browser-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
                storageStatus('Downloaded archived browser data. portable remains unchanged.');
            }catch(e){alert('Unable to download old browser cache: '+e.message);}
        }
        const {
            closeMissingLibraryDetail, closeCharacterHome, storyActivityTime, storiesByRecency,
            recentStoryForCharacter, openCharacterDefault, showCharacterHome, homeMake, characterImage,
            storyCastLabel, storyListDetails, renderCharacterHome
        }=createMultiverseCharacterLibrary({
            state, storyCast, setMobileView, createNewThread, selectThread, activeThread, pickerPortrait:char=>pickerPortrait(char),
            openCharModal, isGenerating:()=>!!generatingThread, fallbackPortrait:()=>pickerFallbackPortrait,
            closeStoryQuickMenu:()=>closeStoryQuickMenu(), closeStoryHistory:()=>closeStoryHistory(),
            galleryToggleRail:(...args)=>galleryToggleRail(...args)
        });

        async function initApp() {
            await loadStateFromCloud();
            loadPersonaUI(); renderLibrary(); renderThreads();
            loadSettingsUI(); refreshUsage();renderLore();
            // Load existing data, but never open the previous chat automatically.
            showCharacterHome();
        }
        function providerBase(value,chatPath='/chat/completions'){
            const raw=String(value||'').trim().replace(/\/+$/,'');
            if(!raw)throw Error('Enter an API base URL');
            const base=raw.endsWith(chatPath)?raw.slice(0,-chatPath.length):raw;
            const url=new URL(base);
            if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||
                /[\\\s]/.test(base))throw Error('Use an HTTP or HTTPS API URL without credentials, a query, or a fragment');
            return {base,url};
        }
        function requestProvider(provider,baseUrl,apiKey,action,{scope='all',payload,signal}={}){
            const preset=PORTABLE_PROVIDER_PRESETS[provider];
            if(!preset)throw Error('Choose an AI provider first');
            if(action==='models'&&preset.manualModels)throw Error('Enter a Model ID from this provider’s setup guide');
            const chatPath=preset.chatPath||'/chat/completions';
            const {base,url}=providerBase(baseUrl,chatPath);
            const localProxy=preset.kind==='local'&&url.protocol==='http:'&&
                ['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&url.pathname.replace(/\/+$/,'')==='/v1'&&url.port;
            const relay=preset.kind==='cloud'||localProxy;
            const headers={};
            if(apiKey)headers.Authorization='Bearer '+apiKey;
            if(relay){
                headers['X-Multiverse-Provider']='1';
                headers['Content-Type']='application/json';
                return fetch('/api/providers/'+action,{method:'POST',headers,signal,
                    body:JSON.stringify({provider,baseUrl:base,scope,payload}),redirect:'error'});
            }
            if(payload)headers['Content-Type']='application/json';
            return fetch(base+(action==='models'?'/models':chatPath),
                {method:payload?'POST':'GET',headers,signal,body:payload?JSON.stringify(payload):undefined,redirect:'error'});
        }
        const {cleanReplyEnd, completionContent, completionReasoning, readReplyStream, splitStoryReply, storyMessageText} = MULTIVERSE_REPLY_PARSER;
        const {
            SAMPLING_DEFS, MODEL_PRESETS, suggestedPreset, validReasoningEffort,
            freshSampler, samplerStorageKey, normalizeSamplingValue, samplerWithPreset,
            isNanoGPTConnection, buildModelPayload
        }=MULTIVERSE_SAMPLING_RULES;
        function usesNanoGPT(connection=config){return isNanoGPTConnection(connection);}
        function modelPayload(messages,stream,maxTokens=state.maxTokens,{roleplay=false,connection=config,thread}={}){
            return buildModelPayload(messages,stream,maxTokens,{
                roleplay, connection, thread, sampler:samplerForCurrentModel(connection),
                localProvider:PORTABLE_PROVIDER_PRESETS[connection.provider]?.kind==='local'
            });
        }
        function saveConfig() {
            const {apiKey,...nonSecret}=config;
            safeSet(localStore,'multiverse_connection_v2',JSON.stringify(nonSecret));
            safeSet(sessionStore,'multiverse_api_key',apiKey);
            if(config.rememberKey) safeSet(localStore,'multiverse_remembered_api_key',apiKey);
            else {try{localStore?.removeItem('multiverse_remembered_api_key')}catch(_){}}
        }
        function loadSettingsUI(){
            const fields={provider:'cfg-provider',baseUrl:'cfg-base',model:'cfg-model',apiKey:'cfg-key',saveUrl:'cfg-save-url',maxContext:'cfg-context',memoryPercent:'cfg-mem-budget',recentKeep:'cfg-recent',batchSize:'cfg-batch',autoSummaries:'cfg-summary',rememberKey:'cfg-remember'};
            Object.entries(fields).forEach(([k,id]) => {const e=document.getElementById(id);if(e){if(e.type==='checkbox')e.checked=!!config[k];else e.value=config[k];}});
            document.getElementById('sampling-max-output').value=state.maxTokens;
            credentialUrl=config.baseUrl;
            renderProviderHelp();
            modelFavourites?.render();
            renderStoryModel();
        }
        function readSettingsUI(){
            const v=(id)=>document.getElementById(id).value.trim();
            const n=(id, min,max) => {const x=Number(v(id));if(!Number.isInteger(x)||x<min||x>max)throw Error(`${id}: use a number from ${min} to ${max}`);return x;};
            const next={...config,provider:v('cfg-provider'),baseUrl:v('cfg-base'),model:v('cfg-model'),apiKey:v('cfg-key'),saveUrl:window.location.origin,maxContext:n('cfg-context',4096,1000000),memoryPercent:n('cfg-mem-budget',0,60),recentKeep:n('cfg-recent',4,80),batchSize:n('cfg-batch',2,12),autoSummaries:document.getElementById('cfg-summary').checked,rememberKey:document.getElementById('cfg-remember').checked};
            if(next.maxContext<=state.maxTokens+1024)throw Error('Context must exceed the Sampling response limit by more than 1024 tokens');
            if(next.baseUrl)providerBase(next.baseUrl,PORTABLE_PROVIDER_PRESETS[next.provider]?.chatPath);
            credentialUrl=next.baseUrl;
            config=next;saveConfig();
            renderStoryModel();
            refreshUsage();return true;
        }
        async function postChat(messages,stream=false,maxTokens=state.maxTokens,signal,options={}) {
            const connection=options.connection||storyChatConnection(options.thread);
            const provider=PORTABLE_PROVIDER_PRESETS[connection.provider];
            if(provider&&!provider.modelOptional&&!connection.model.trim())throw Error('Select or enter a Model ID');
            if(provider?.kind==='cloud'&&!connection.apiKey)throw Error('Enter the provider API key or access token');
            const response=await requestProvider(connection.provider,connection.baseUrl,connection.apiKey,'chat',
                {payload:modelPayload(messages,stream,maxTokens,{...options,connection}),signal});
            if(!response.ok) {const details=(await response.text()).slice(0,350);throw Error(`API HTTP ${response.status}: ${details}`);}
            return response;
        }
        async function testChatApi() {
            try {readSettingsUI();setStatus('Testing a short request…');
                const res=await postChat([{role:'user',content:'Reply with OK'}],false,64);
                const data=await res.json();
                const reply=completionContent(data.choices?.[0]?.message?.content);
                if(!reply.trim())throw Error('The model returned no visible text');
                setStatus('Connected. Model replied: '+reply.slice(0,70),'status-good');
            } catch(e) {setStatus('Test failed: '+e.message+'. Check key, model and browser CORS.', 'status-warning');}
        }
        const modelPicker=createMultiverseModelPicker({
            getChatPath:provider=>typeof appProviderPresets==='undefined'?'/chat/completions':appProviderPresets[provider]?.chatPath||'/chat/completions',
            getSavedModel:()=>config.model,
            requestModels:requestModelCatalog,
            read:key=>safeGet(localStore,key),write:(key,value)=>safeSet(localStore,key,value),
            setStatus,saveShared:syncSharedModelPreferences
        });
        const {modelFavourites,modelFavouritesScope,closeModelPicker,fetchModels}=modelPicker;
        function storyModelChoice(thread){
            const choice=thread?.storyModel;
            if(!Array.isArray(choice)||choice.length!==2)return undefined;
            const [provider,id]=choice;
            if(typeof provider!=='string'||!/^[a-z0-9_-]{1,48}$/i.test(provider)||typeof id!=='string'||
                !id.trim()||id.length>256||/[\u0000-\u001f\u007f]/.test(id))return undefined;
            return [provider,id.trim()];
        }
        function storyChatConnection(thread){
            const choice=storyModelChoice(thread);
            if(!choice)return config;
            const [provider,model]=choice;
            if(provider!==config.provider){
                const name=storyModelProviderLabel(provider);
                throw Error('This story uses '+model+' on '+name+'. Select that provider in AI / API or change the chat model in Story settings.');
            }
            return {...config,model};
        }
        function storyModelProviderLabel(provider){
            const select=document.getElementById('cfg-provider');
            return Array.from(select.options).find(option=>option.value===provider)?.textContent||provider;
        }
        function favouritesForSavedConnection(){
            return modelFavourites?.listFor(modelFavouritesScope(config.provider,config.baseUrl))||[];
        }
        function fillStoryModelPicker(select,thread){
            const defaultOption=new Option('Use app default','');
            defaultOption.title=config.model||'Uses the model in AI / API';
            select.replaceChildren(defaultOption);
            for(const item of favouritesForSavedConnection()){
                const option=new Option(item.name,JSON.stringify([config.provider,item.id]));
                option.title=item.id;
                select.add(option);
            }
            const selected=storyModelChoice(thread);
            if(!selected)return;
            const value=JSON.stringify(selected);
            if(!Array.from(select.options).some(option=>option.value===value)){
                const [provider,id]=selected;
                const label=provider===config.provider?id:`${id} (${storyModelProviderLabel(provider)})`;
                select.add(new Option(label,value));
            }
            select.value=value;
        }
        function selectedStoryModel(select){
            return select.value?storyModelChoice({storyModel:JSON.parse(select.value)}):undefined;
        }
        function renderStoryModel(){
            const label=document.getElementById('story-model-label');
            const choice=storyModelChoice(activeThread());
            label.hidden=!choice;
            if(!choice)return;
            const [provider,id]=choice;
            const favourite=provider===config.provider?favouritesForSavedConnection().find(item=>item.id===id):null;
            label.textContent=favourite?.name||id;
            label.title=id+' · '+storyModelProviderLabel(provider);
        }
        async function requestModelCatalog(provider,base,key,chosenScope,controller){
            const timeout=setTimeout(()=>controller.abort(),16000);
            let response;
            try{response=await requestProvider(provider,base,key,'models',{scope:chosenScope,signal:controller.signal});}
            finally{clearTimeout(timeout);}
            return response;
        }
        function refreshUsage(estimate=0){
            const shown=estimate ? `Input ~${estimate.toLocaleString()} tokens` : 'Context not calculated';
            const actual=lastUsage ? ` · last API usage ${lastUsage.prompt_tokens||'?'} in / ${lastUsage.completion_tokens||'?'} out` : '';
            setUsage(shown+actual);
        }
        function loadPersonaUI() { 
            document.getElementById('user-name').value = state.persona.name; 
            document.getElementById('user-desc').value = state.persona.desc; 
            const physical=document.getElementById('persona-physical-description');
            if(physical)physical.value=state.persona.appearance||'';
            window.comfySyncPersonaReference?.();
            document.getElementById('user-avatar-preview').src = state.persona.avatar || "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg=="; 
        }

        document.getElementById('save-persona').onclick = async () => { 
            state.persona.name = document.getElementById('user-name').value || "User"; 
            state.persona.desc = document.getElementById('user-desc').value; 
            const physical=document.getElementById('persona-physical-description');
            if(physical)state.persona.appearance=physical.value.trim();
            await saveState(); alert("Persona Saved!"); 
        };

        document.getElementById('user-avatar-input').onchange = async (e) => { 
            const file = e.target.files[0]; if(!file) return; 
            const reader = new FileReader(); 
            reader.onload = async (ev) => { 
                state.persona.avatar = ev.target.result; 
                document.getElementById('user-avatar-preview').src = ev.target.result; 
                await saveState(); 
            }; 
            reader.readAsDataURL(file); 
        };

        function togglePanel(id) {
            if(!document.getElementById('workspace-panel').classList.contains('hidden') && workspace.currentTab()===id) closeWorkspacePanel();
            else openWorkspaceTab(id);
        }

        // Author's Note controls are saved per story. Zero must remain zero.
        const STORY_REPLY_LANGUAGES=new Map([
            ['en','English'], ['en-AU','English (Australian)'], ['en-US','English (US)'],
            ['en-GB','English (UK)'], ['en-CA','English (Canadian)'], ['en-NZ','English (New Zealand)'],
            ['es','Spanish'], ['fr','French'], ['de','German'], ['it','Italian'],
            ['pt-BR','Portuguese (Brazilian)'], ['pt-PT','Portuguese (European)'], ['nl','Dutch'],
            ['pl','Polish'], ['ru','Russian'], ['uk','Ukrainian'], ['ar','Arabic'], ['hi','Hindi'],
            ['ja','Japanese'], ['ko','Korean'], ['zh-Hans','Chinese (Simplified)'], ['zh-Hant','Chinese (Traditional)']
        ]);
        function storyReplyLanguage(thread){
            return STORY_REPLY_LANGUAGES.has(thread?.replyLanguage)?thread.replyLanguage:'';
        }

        function authorNoteFrequency(thread){
            const raw=thread?.anFrequency;
            const value=raw==null?1:Number(raw);
            return Number.isInteger(value)&&value>=0&&value<=1000?value:1;
        }
        function authorNoteActive(thread){
            return thread?.authorNoteEnabled!==false && authorNoteFrequency(thread)>0;
        }
        function formatAuthorNoteStatus(freq,checked){
            if(!Number.isInteger(freq)||freq<0||freq>1000)return 'Enter a frequency from 0 to 1000';
            return (!checked||freq===0)?'Off':freq===1?'On · every reply':`On · every ${freq} replies`;
        }
        function refreshAuthorNoteControls(){
            const freq=Number(document.getElementById('an-frequency').value);
            const checked=document.getElementById('an-enabled').checked;
            document.getElementById('an-status').textContent=formatAuthorNoteStatus(freq,checked);
        }
        function refreshAuthorNoteModalControls(){
            const freq=Number(document.getElementById('author-note-modal-frequency').value);
            const checked=document.getElementById('author-note-modal-enabled').checked;
            document.getElementById('author-note-modal-status').textContent=formatAuthorNoteStatus(freq,checked);
        }
        function syncAuthorNoteModalFromThread(thread){
            document.getElementById('author-note-modal-text').value=thread?.authorNote||'';
            document.getElementById('author-note-modal-frequency').value=authorNoteFrequency(thread);
            document.getElementById('author-note-modal-enabled').checked=authorNoteActive(thread);
            document.getElementById('author-note-modal-save-status').textContent='';
            refreshAuthorNoteModalControls();
        }
        function syncAuthorNotePanelFromThread(thread){
            document.getElementById('author-note').value=thread?.authorNote||'';
            document.getElementById('an-frequency').value=authorNoteFrequency(thread);
            document.getElementById('an-enabled').checked=authorNoteActive(thread);
            refreshAuthorNoteControls();
        }
        async function saveStorySettings(thread,values,branch){
            const target=branch||thread;
            for(const [field,value] of Object.entries(values)){
                if(value===undefined)delete target[field];
                else target[field]=value;
            }
            if(branch)state.threads.push(branch);
            return saveState();
        }
        function makeCastBranch(thread){
            const stem=(thread.title||'Untitled story')+' (Multi-character)';
            const titles=new Set(state.threads.filter(story=>story.charId===thread.charId).map(story=>story.title));
            let title=stem;
            for(let number=2;titles.has(title);number++)title=stem+' '+number;
            const branchedAt=new Date().toISOString();
            // Message IDs are scoped to each story and keep copied summaries and pinned sources linked.
            return {...structuredClone(thread),id:'thr_'+genId(),title,updatedAt:branchedAt,lastOpenedAt:branchedAt};
        }
        async function saveAuthorNoteFromElements(textId,freqId,enabledId){
            const thread=activeThread();
            if(!thread){alert("Open a story before saving its Author's Note.");return false;}
            const freq=Number(document.getElementById(freqId).value);
            if(!Number.isInteger(freq)||freq<0||freq>1000){alert('Frequency must be a whole number from 0 to 1000.');return false;}
            const saved=await saveStorySettings(thread,{
                authorNote:document.getElementById(textId).value,
                anFrequency:freq,
                authorNoteEnabled:document.getElementById(enabledId).checked&&freq>0
            });
            if(activeThread()?.id===thread.id){
                syncAuthorNotePanelFromThread(activeThread());
                syncAuthorNoteModalFromThread(activeThread());
            }
            setStatus(saved ? "Author's Note saved to this story." : "Author's Note portable save could not be confirmed.", saved ? 'status-good' : 'status-warning');
            return saved;
        }
        const storyReplyLanguageSelect=document.getElementById('story-reply-language');
        for(const [code,label] of STORY_REPLY_LANGUAGES)storyReplyLanguageSelect.add(new Option(label,code));
        document.getElementById('an-enabled').addEventListener('change',refreshAuthorNoteControls);
        document.getElementById('an-frequency').addEventListener('input',refreshAuthorNoteControls);
        document.getElementById('author-note-modal-enabled').addEventListener('change',refreshAuthorNoteModalControls);
        document.getElementById('author-note-modal-frequency').addEventListener('input',refreshAuthorNoteModalControls);
        document.getElementById('save-an').onclick = ()=>saveAuthorNoteFromElements('author-note','an-frequency','an-enabled');

        function openCharModal(charId) { 
            const char = state.characters[charId]; state.editingCharId = charId; editCharAvatar = char.avatar || 'none';
            editSceneReference=char.sceneReferenceAvatar||'';
            document.getElementById('edit-name').value = char.name || ""; document.getElementById('edit-firstmes').value = char.firstMes || ""; document.getElementById('edit-main').value = char.mainPrompt || ""; document.getElementById('edit-personality').value = char.personality || ""; document.getElementById('edit-description').value = char.description || ""; document.getElementById('edit-scenario').value = char.scenario || ""; document.getElementById('edit-examples').value = char.examples || ""; document.getElementById('edit-cnote').value = char.charNote || ""; document.getElementById('edit-depth').value = char.noteDepth ?? 4; document.getElementById('edit-role').value = char.noteRole || "system"; document.getElementById('edit-post').value = char.postHistory || ""; 
            document.getElementById('edit-default-pins').value=storyPinnedFacts({pinnedFacts:char.defaultPinnedFacts}).join('\n');
            document.getElementById('edit-avatar-preview').src = safeUrl(editCharAvatar !== 'none' ? editCharAvatar : '');
            document.getElementById('edit-scene-reference-status').textContent='';
            renderSceneReferenceEditor();
            document.getElementById('char-modal').classList.remove('hidden');
            greetingLoadEditor(charId);
        }

        function closeCharModal() { greetingStopPreview(); document.getElementById('char-modal').classList.add('hidden'); state.editingCharId = null; editCharAvatar = null; editSceneReference=''; }

        function renderSceneReferenceEditor(){
            const preview=document.getElementById('edit-scene-reference-preview');
            preview.hidden=!editSceneReference;
            if(editSceneReference)preview.src=editSceneReference;
            else preview.removeAttribute('src');
            document.getElementById('edit-scene-reference-crop').disabled=!editCharAvatar||editCharAvatar==='none';
            document.getElementById('edit-scene-reference-remove').hidden=!editSceneReference;
        }

        function editedCharacter(character){
            const value=id=>document.getElementById('edit-'+id).value;
            return {...character,
                name:value('name'),firstMes:value('firstmes'),mainPrompt:value('main'),
                personality:value('personality'),description:value('description'),scenario:value('scenario'),
                examples:value('examples'),charNote:value('cnote'),noteDepth:parseInt(value('depth'),10)||0,
                noteRole:value('role'),postHistory:value('post'),avatar:editCharAvatar||character.avatar,
                sceneReferenceAvatar:editSceneReference,
                defaultPinnedFacts:pinnedFactLines(value('default-pins')).join('\n'),
                greetingVideoEnabled:document.getElementById('edit-greeting-enabled').checked
            };
        }

        document.getElementById('delete-char-modal').onclick=()=>deleteCharacter(state.editingCharId);
        document.getElementById('export-char-modal').onclick=()=>{
            const character=state.characters[state.editingCharId];
            if(!character)return;
            const card=editedCharacter(character);
            const name=card.name.trim();
            if(!name){alert('Enter a character name first.');return;}
            const data={
                name,description:card.description,personality:card.personality,scenario:card.scenario,
                first_mes:card.firstMes,mes_example:card.examples,system_prompt:card.mainPrompt,
                post_history_instructions:card.postHistory,creator_notes:card.creatorNotes||'',
                tags:card.tags||[],alternate_greetings:[],
                avatar:card.avatar&&card.avatar!=='none'?card.avatar:'',
                character_book:getCharBook(card),
                extensions:{depth_prompt:{prompt:card.charNote,depth:card.noteDepth,role:card.noteRole}}
            };
            if(card.sceneReferenceAvatar)data.extensions.multiverse_rp={scene_reference:card.sceneReferenceAvatar};
            const pins=storyPinnedFacts({pinnedFacts:card.defaultPinnedFacts});
            downloadCharacterCard(characterCardWithPins({spec:'chara_card_v2',spec_version:'2.0',data},pins),name);
        };
        document.getElementById('save-char-modal').onclick = async () => { 
            const id=state.editingCharId, character=state.characters[id];
            if(!character)return;
            Object.assign(character,editedCharacter(character));
            const saved=await saveState();
            closeCharModal();renderLibrary();renderThreads();if(state.activeCharId===id)selectCharacter(id);
            if(saved&&galleryConnected){
                try{await ensureCharacterMediaFolder(id);}
                catch(error){setStatus('Character saved. Could not create its media folder. '+error.message,'status-warning');}
            }
        };
function chatNearBottom(win){return win.scrollHeight-win.clientHeight-win.scrollTop<=160;}
function scrollToBottom(force=true) {
    const win = document.getElementById('chat-window');
    if(!win) return;
    // 'smooth' restarted its animation on every streamed token and visibly lagged behind the text.
    // Use an instant jump. When force=false (streaming), only follow if the reader is already near the
    // bottom, so scrolling up to re-read a long reply isn't fought by the incoming text.
    if(!force&&!chatNearBottom(win))return;
    win.scrollTop = win.scrollHeight;
}
        const {
            extractBook, getCharBook, validCharacterPin, characterRecordFromCard,
            characterCardWithPins, downloadCharacterCard, handleJsonImport, handleAvatarImport
        }=createMultiverseCharacterImport({
            state, genId, msgTokens, summaryHitOutputLimit, memoryTextFromReply, renderLibrary,
            storyPinnedFacts, openCharacterDefault, renderLore, setMobileView, openAvatarCropper,
            getMaxContext:()=>config.maxContext, postChat:(...args)=>postChat(...args), saveState:()=>saveState()
        });

        // Standalone SillyTavern World Info JSON: {entries:{"0":{keys,content,...},...}}
        // or a character_book object containing an entries array.
        async function importStandaloneLore(file) {
            if(!file)return;
            try {
                const char=state.characters[state.activeCharId];
                if(!char)throw Error('Select a character first.');
                const json=JSON.parse(await file.text());
                const incoming=extractBook(json.data?.character_book || json.character_book || json);
                if(!incoming.entries.length)throw Error('No lorebook entries found in this JSON file.');
                const current=getCharBook(char), merged=[...current.entries];
                let added=0;
                const signature=e=>JSON.stringify([e.comment||'',e.content||'',e.keys||e.key||[]]);
                const known=new Set(merged.map(signature));
                for(const entry of incoming.entries){const key=signature(entry);if(!known.has(key)){merged.push(entry);known.add(key);added++;}}
                char.characterBook={...current,name:current.name||incoming.name||'Imported Lorebook',entries:merged};
                await saveState();renderLore();
                alert(`Imported ${added} new lore entries (${incoming.entries.length-added} duplicates skipped). ${merged.length} total. All existing stories preserved.`);
            } catch(err){alert('Lorebook import failed: '+err.message);}
        }

        const {openCharacterPicker, refreshCharacterPicker, pickerPortrait, pickerFallbackPortrait}
            =createMultiverseCharacterPicker({
                state, safeUrl, homeMake, characterImage, openCharacterDefault, zoomAvatar, openCharModal,
                deleteCharacter, closeStoryQuickMenu:()=>closeStoryQuickMenu(), isGenerating:()=>!!generatingThread
            });
        function renderLibrary(){
            refreshCharacterPicker();
            if(document.body.classList.contains('character-home-open'))renderCharacterHome();
            closeMissingLibraryDetail();
        }

        function renderThreads(){
            renderStoryModel();
            const list=document.getElementById('thread-list');
            const groupList=document.getElementById('group-thread-list');
            const seen=new Set(),rows=document.createDocumentFragment(),groups=document.createDocumentFragment();
            for(const story of storiesByRecency()){
                const char=state.characters[story.charId];
                if(!char)continue;
                const cast=storyCastLabel(storyCast(story).length);
                if(!cast&&(seen.has(char.id)||!story.history?.some(message=>message.role==='user')))continue;
                if(!cast)seen.add(char.id);
                const name=cast?(story.title||char.name):(char.name||'Unnamed character');
                const row=homeMake('button','recent-character');row.type='button';
                if(cast)row.dataset.recentGroup=story.id;
                else row.dataset.recentCharacter=char.id;
                row.title=story.title||name;
                if(story.id===state.activeThreadId)row.setAttribute('aria-current','true');
                const label=homeMake('span','recent-character-label');
                label.append(homeMake('span','',name));
                if(cast)label.append(homeMake('small','recent-character-cast',cast));
                row.append(characterImage(char,'',true),label);
                row.addEventListener('click',()=>{
                    if(generatingThread)return;
                    selectThread(story.id);
                    if(window.innerWidth<=800)setMobileView('chat');
                });
                (cast?groups:rows).appendChild(row);
            }
            document.getElementById('recent-group-chats').hidden=!groups.childNodes.length;
            groupList.replaceChildren(groups);
            list.replaceChildren(rows);
            document.getElementById('recent-chats').hidden=!seen.size;
        }

        async function deleteThread(id) {
            const target=state.threads.find(t=>t.id===id);if(!target||target===generatingThread)return false;
            if(!confirm('Delete this entire story? Export a backup first.'))return false;
            state.threads=state.threads.filter(t=>t.id!==id);
            if(state.activeThreadId===id){
                state.activeThreadId=null;
                const next=recentStoryForCharacter(target.charId);
                if(next)selectThread(next.id);
                else{document.getElementById('selected-story-label').textContent='No stories yet';document.getElementById('story-context-text').textContent='Start a new story';displayChat();renderPinnedFactsEditor();}
            }
            await saveState();renderThreads();
            if(!document.getElementById('story-history-overlay').classList.contains('hidden'))renderStoryHistory();
            return true;
        }
        async function deleteCharacter(id) {
            const character=id&&state.characters[id];
            if(!character)return;
            const ownsStories=state.threads.some(story=>story.charId===id);
            const message='Delete '+(character.name||'this character')+' from the character library?';
            if(!confirm(message+(ownsStories?' Their stories will no longer appear in the library.':'')))return;
            if(state.editingCharId===id)closeCharModal();
            const activeStoryRemoved=activeThread()?.charId===id;
            delete state.characters[id];
            if(activeStoryRemoved)state.activeThreadId=null;
            if(state.activeCharId===id||activeStoryRemoved)selectCharacter(null);
            if(activeStoryRemoved){displayChat();renderPinnedFactsEditor();showCharacterHome();}
            const saved=await saveState();
            renderLibrary();
            renderThreads();
            if(!saved)setStatus('Could not confirm character deletion on the server.','status-warning');
        }
        function selectCharacter(id) { 
            state.activeCharId = id; if(!id) { document.getElementById('header-name').innerText = "Select Character"; document.getElementById('header-avatar').src = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg=='; } else { const char = state.characters[id]; document.getElementById('header-name').innerText = char.name; document.getElementById('header-avatar').src = char.avatar !== 'none' ? char.avatar : 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg=='; } 
            const portrait=document.getElementById('sidebar-character-portrait');
            const heroName=document.getElementById('sidebar-character-name');
            const selected=state.characters[id];
            portrait.src=selected && selected.avatar && selected.avatar!=='none'?safeUrl(selected.avatar):'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg==';
            heroName.textContent=selected?.name||'Select a character';
            renderLibrary(); renderLore();
            if((document.getElementById('gallery-panel') && workspace.currentTab()==='gallery-panel') || !document.getElementById('gallery-rail').classList.contains('hidden'))galleryRender();
            if(id && galleryConnected)expressionLoadPack(id).then(()=>{if(state.activeCharId===id){if(workspace.currentTab()==='expressions-panel')expressionRender();displayChat({preserveScroll:true});}}).catch(()=>{});
            else if(workspace.currentTab()==='expressions-panel')expressionRender();
        }

        function selectThread(id,{showGreeting=false,saveActivity=true}={}) {
            const thread=state.threads.find(t=>t.id===id);
            if(!thread||(thread.charId&&!state.characters[thread.charId]))return;
            if(id!==state.activeThreadId)window.multiverseVoice?.stop();
            closeEditorForStoryChange(id);
            state.activeThreadId=id;
            const alreadyFirst=storiesByRecency()[0]===thread;
            if(!alreadyFirst)thread.lastOpenedAt=new Date().toISOString();
            closeCharacterHome(); 
            if (thread.charId) selectCharacter(thread.charId); 
            syncAuthorNotePanelFromThread(thread); syncAuthorNoteModalFromThread(thread); 
            document.getElementById('selected-story-label').textContent=thread.title||'Your story';
            document.getElementById('story-context-text').textContent=thread.title||'Your story, uninterrupted';
            renderThreads(); displayChat({openAt:showGreeting?'start':'end'}); renderLore(); renderPinnedFactsEditor();
            if(saveActivity&&!alreadyFirst)return saveState();
        }

        const {chooseStoryStyle}=createMultiverseStoryStyle({
            state, homeMake, getPromptPresets:()=>PROMPT_PRESETS, fillStoryModelPicker, selectedStoryModel, renderCastOptions, selectedCastIds
        });
        let creatingStory=false;
        async function createNewThread(charId=state.activeCharId,group=false) {
            if(creatingStory||generatingThread)return;
            if(group&&Object.keys(state.characters).length<2)return alert('Add at least two characters to create a multi-character chat.');
            if(!group&&!state.characters[charId])return alert('Select a character first.');
            creatingStory=true;
            try{
                const setup=await chooseStoryStyle(charId,group);
                if(setup)await startStory(setup.charId,setup.preset,setup.castIds,setup.storyModel);
            }finally{
                creatingStory=false;
            }
        }
        async function startStory(charId,preset,castIds,storyModel) {
            const original=state.characters[charId];
            if(!original)return;
            const previousThread=activeThread(),previousCharacter=state.activeCharId;
            let hasGreeting=false;
            if(original.greetingVideoEnabled!==false){
                try {hasGreeting=(await greetingInfo(charId,true)).exists===true;}catch(err){console.warn('Optional greeting unavailable:',err.message);}
            }
            const char=state.characters[charId];
            if(!char)return;
            const createdAt=new Date().toISOString();
            const number=state.threads.filter(t=>t.charId===charId).length+1;
            const newT={id:'thr_'+genId(),charId,title:`${char.name} - Story ${number}`,createdAt,history:[],authorNote:'',anFrequency:1,authorNoteEnabled:true,lorebook:{},memorySummaries:[],greetingVideo:hasGreeting};
            if(preset)newT.promptPreset=preset;
            if(storyModel)newT.storyModel=storyModel;
            if(castIds?.length)newT.castIds=castIds;
            const defaultPins=storyPinnedFacts({pinnedFacts:char.defaultPinnedFacts});
            if(defaultPins.length)newT.pinnedFacts=defaultPins.join('\n');
            if(char.firstMes)newT.history.push({role:'assistant',text:openingStoryGreeting(char,storyMessageText),mid:genId()});
            state.threads.push(newT);
            if(state.activeCharId!==previousCharacter||activeThread()!==previousThread){
                renderThreads();
                if(document.body.classList.contains('character-home-open'))renderCharacterHome();
                await saveState();
                return;
            }
            selectThread(newT.id,{showGreeting:hasGreeting});
            if(window.innerWidth<=800)setMobileView('chat');
            await saveState();
        }

        const {
            closeStoryQuickMenu, openStoryHistory, closeStoryHistory, renderStoryHistory
        }=createMultiverseStoryNavigation({
            state, storyCast, storiesByRecency, homeMake, storyListDetails, selectThread, setMobileView,
            createNewThread, showCharacterHome, storyActivityTime, renderThreads, exportSingleStory,
            importSingleStory, deleteThread, saveState:()=>saveState()
        });

        function exportSingleStory(thread){
            const file=serializeStory(thread,state.characters[thread.charId]?.name||'');
            const blob=new Blob([file.text],{type:'application/json'});
            const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;
            a.download=file.filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2500);
        }
        async function importSingleStory(file){
            if(!file||!state.activeCharId)return;
            try{
                const parsed=parseStoryFile(await file.text(),file.name);
                const char=state.characters[state.activeCharId];
                const {imported,unmatched}=prepareStoryImport(parsed,file.name,char,state.activeCharId);
                const missing=unmatched.length?'\nCast cards to import separately: '+unmatched.join(', ')+'. Their past dialogue stays in the story.':'';
                if(!confirm('Import '+imported.history.length+' messages as a new story for '+char.name+'? Existing stories will not be replaced.'+missing))return;
                state.threads.push(imported);await saveState();selectThread(imported.id);closeStoryHistory();
                if(window.innerWidth<=800)setMobileView('chat');
            }catch(e){alert('Story import failed: '+e.message);}
        }
        document.getElementById('story-history-backups').onclick=()=>document.getElementById('story-history-backup-menu').classList.toggle('hidden');
        document.getElementById('story-history-export-backup').onclick=()=>{document.getElementById('story-history-backup-menu').classList.add('hidden');exportBackup();};
        document.getElementById('story-history-import-backup').onclick=()=>{document.getElementById('story-history-backup-menu').classList.add('hidden');document.getElementById('backup-file').click();};
        document.getElementById('story-history-download-legacy').onclick=()=>{document.getElementById('story-history-backup-menu').classList.add('hidden');downloadLegacyRecovery();};

        function zoomAvatar(src) { 
            document.getElementById('zoomed-avatar').src = src; 
            document.getElementById('avatar-overlay').style.display = 'flex'; 
        }

        const {applyRichText, copyMessage} = createMultiverseChatFormat({compactParagraphs: false});

        const {
            storyMediaClearObjectURLs, storyMediaRender, storyMediaBlob
        }=createMultiverseStoryMedia({
            state, characterMediaName, deleteMessage, zoomAvatar, galleryDb:()=>galleryDb(),
            galleryFetch:(...args)=>galleryFetch(...args)
        });

        const storyPeople=createStoryPeople({
            activeThread, storyMessageText, takeSceneHeader:text=>takeSceneHeader(text),
            fingerprint:m=>memoryCheckpointHash([m]), busy:()=>!!generatingThread,
            connection:t=>storyChatConnection(t), maxContext:()=>config.maxContext,
            postChat:(...args)=>postChat(...args), replyText:data=>splitStoryReply(memoryTextFromReply(data)).text,
            completionReasoning:MULTIVERSE_REPLY_PARSER.completionReasoning,
            saveState:()=>saveState()
        });
        const {
            createChatBubble, paintChatMessageContent, renderChatMessage, displayChat, appendChatMessage,
            closeEditorForStoryChange
        }=createMultiverseChatView({
            state, activeThread, homeMake, safeUrl, setStatus, chatNearBottom, updateSendButtonMode,
            splitStoryReply, cleanReplyEnd, storyMessageText, applyRichText, copyMessage, zoomAvatar,
            prepareSceneHistory:MULTIVERSE_SCENE_CLOCK.prepareSceneHistory,
            sceneMessageText:MULTIVERSE_SCENE_CLOCK.sceneMessageText, combineReasoning:MULTIVERSE_REPLY_PARSER.combineReasoning,
            renderCastReply, castPartsText, storyCast, readCastParts, storyMediaRender, storyMediaClearObjectURLs,
            regenerateLast, changeReplyVersion, deleteMessage, renderMemoryPanel,
            isGenerating:()=>!!generatingThread, saveState:()=>saveState(),
            displaySceneClock:text=>displaySceneClock(text), takeSceneHeader:text=>takeSceneHeader(text),
            expressionApplyToImage:(...args)=>expressionApplyToImage(...args),
            greetingInsertCard:(...args)=>greetingInsertCard(...args),
            rememberableMessage:m=>rememberableMessage(m),
            configureRememberButton:(...args)=>configureRememberButton(...args),
            flagRememberedFacts:(t,m)=>{flagRememberedFacts(t,m);storyPeople.invalidate(t,m);},
            invalidateRollingMemory:(...args)=>invalidateRollingMemory(...args),
            refreshRememberButton:(...args)=>refreshRememberButton(...args),
            onRememberMessage:button=>onRememberMessage(button), refreshPeople:()=>storyPeople.refresh()
        });

        // Deleting a dialogue turn rewinds the story from that point forward.
        // Gallery's own "Remove from story" action still removes only its embed.
        async function deleteMessage(index,{mediaOnly=false}={}) {
            if(generatingThread)return;
            const thread=activeThread();
            if(!thread || index<0 || index>=thread.history.length)return;
            const removed=mediaOnly?[thread.history[index]]:thread.history.slice(index);
            if(!mediaOnly && removed.length>1 &&
                !confirm('Delete this message and all '+(removed.length-1)+' later story entries? This also resets any affected rolling memory.'))return;
            if(mediaOnly)thread.history.splice(index,1);
            else thread.history.splice(index);
            flagRememberedFacts(thread,removed);
            storyPeople.invalidate(thread,removed);
            // A rolling summary may contain later events that must not survive rewinding.
            const affected=removed.find(m=>memoryCoverage(thread).has(m.mid));
            if(affected)invalidateRollingMemory(thread,affected.mid);
            await saveState();displayChat();renderMemoryPanel();
        }

        async function regenerateLast(mid) {
            const thread=activeThread();
            const reply=thread?.history.at(-1);
            if(generatingThread||reply?.role!=='assistant'||(mid!==undefined&&reply.mid!==mid))return;
            const userText=thread.history.findLast(message=>message.role==='user')?.text||'';
            await runStream(thread,userText,{reply,regenerate:true});
        }

        function invalidateChangedReply(thread,reply,previousText){
            if(reply.text!==previousText)flagRememberedFacts(thread,[reply]);
            storyPeople.invalidate(thread,[reply]);
            invalidateRollingMemory(thread,reply.mid);
        }

        function changeReplyVersion(mid,step){
            const thread=activeThread();
            const reply=thread?.history.at(-1);
            if(generatingThread||reply?.role!=='assistant'||reply.mid!==mid)return false;
            const {selected,alternatives}=MULTIVERSE_REPLY_VERSIONS.read(reply);
            const index=selected+step;
            if(index===alternatives.length+1&&step===1){
                regenerateLast(mid);
                return false;
            }
            const previousText=reply.text;
            if(!MULTIVERSE_REPLY_VERSIONS.select(reply,index))return false;
            thread.updatedAt=new Date().toISOString();
            invalidateChangedReply(thread,reply,previousText);
            MULTIVERSE_SCENE_CLOCK.prepareSceneHistory(thread.history);
            saveState();
            finalizeStreamedMessage(thread,reply);
            storyPeople.refresh();
            renderPinnedFactsEditor();
            renderMemoryPanel();
            renderThreads();
            return true;
        }

        const {
            updatePlayerDraftButton, playerDraftOutputLimit, draftPlayerReply
        }=createMultiversePlayerDraft({
            state, activeThread, storyChatConnection, buildMessages, msgTokens, memoryTextFromReply, updateSendButtonMode,
            isGenerating:()=>!!generatingThread, addSemanticRecall:(...args)=>addSemanticRecall(...args),
            postChat:(...args)=>postChat(...args)
        });

        function resizeComposerInput(){
            if(CSS.supports('field-sizing','content'))return;
            const input=document.getElementById('user-input');
            const scrollTop=input.scrollTop;
            input.style.height='auto';
            input.style.height=(input.scrollHeight+input.offsetHeight-input.clientHeight)+'px';
            input.scrollTop=scrollTop;
        }

        function isImageChatCommand(text){
            return /^\/sd(?:\s|$)/i.test(text);
        }

        function updateSendButtonMode(){
            resizeComposerInput();
            updatePlayerDraftButton();
            const button=document.getElementById('send-btn');
            const textBackButton=document.getElementById('text-back-btn');
            const draft=document.getElementById('user-input').value.trim();
            const thread=activeThread();
            if(textBackButton)textBackButton.disabled=!thread||Boolean(generatingThread)||!draft||isImageChatCommand(draft);
            if(generatingThread || !button)return;
            const lastDialogue=thread?.history.filter(m=>m.role==='user'||m.role==='assistant').at(-1);
            const canContinue=!draft && lastDialogue?.role==='assistant';
            button.textContent='▶';
            button.title=canContinue?'Continue the story in a new character reply':'Send your message';
            button.setAttribute('aria-label',button.title);
        }
        async function sendMessage({asText=false}={}) {
            const input=document.getElementById('user-input');
            const draft=input.value.trim();
            const thread=activeThread();if(!thread||generatingThread)return;
            if(!draft){
                if(!asText)await continueLastResponse();
                return;
            }
            if(isImageChatCommand(draft)){
                if(asText)return;
                input.value='';
                updateSendButtonMode();
                comfyChatCommand(draft);
                return;
            }
            const text=asText?'*I text back*\n\n'+draft:draft;
            const entry={role:'user',text,mid:genId()};thread.history.push(entry);
            thread.updatedAt=new Date().toISOString();
            renderThreads();
            input.value='';appendChatMessage();
            await runStream(thread,text);
        }

        async function continueLastResponse(){
            if(generatingThread)return;
            const thread=activeThread();if(!thread)return;
            const lastTurn=thread.history.filter(m=>m.role==='user'||m.role==='assistant').at(-1);
            if(!lastTurn||lastTurn.role!=='assistant')return;
            const lastUser=[...thread.history].reverse().find(m=>m.role==='user');
            await runStream(thread,lastUser?.text||'',{continuation:true});
        }

        function renderLore() {
            // Imported lorebook belongs to the CHARACTER and works across all its stories.
            // Auto-Remember memories belong only to the active STORY.
            const char=state.characters[state.activeCharId];
            const book=getCharBook(char);
            const title=document.getElementById('character-book-status');
            const charList=document.getElementById('character-lore-list');charList.replaceChildren();
            const enabled=book.entries.filter(e=>e.enabled!==false).length;
            title.textContent=char ? `${book.name||char.name+' lorebook'} — ${book.entries.length} entries (${enabled} enabled)` : 'Select a character to inspect its imported lorebook.';
            if(latestLoreDiagnostics)showLoreDiagnostics(latestLoreDiagnostics);
            if(!book.entries.length){
                const empty=document.createElement('p');empty.className='text-xs text-slate-500 italic';
                empty.textContent=char?'No character lorebook stored. Re-import the original character JSON to restore its embedded lorebook, or import a standalone lorebook.':'No character selected.';
                charList.appendChild(empty);
            }
            book.entries.forEach((entry,index)=>{
                const wrap=document.createElement('details');wrap.className='bg-slate-900 border border-slate-800 p-2 rounded-lg text-xs';
                const summary=document.createElement('summary');summary.className='cursor-pointer text-emerald-300 flex items-center justify-between gap-3';
                const label=document.createElement('span');
                const keys=Array.isArray(entry.keys)?entry.keys:typeof entry.key==='string'?entry.key.split(',').map(k=>k.trim()).filter(Boolean):[];
                label.textContent=(entry.comment||'Lore entry '+(index+1))+(entry.constant?' · ALWAYS':' · '+(keys.slice(0,4).join(', ')||'No keys'));
                const toggle=document.createElement('input');toggle.type='checkbox';toggle.checked=entry.enabled!==false;toggle.title='Enable/disable this lorebook entry';
                toggle.onclick=e=>e.stopPropagation();
                toggle.onchange=async()=>{entry.enabled=toggle.checked;const stored=state.characters[state.activeCharId];stored.characterBook=book;await saveState();renderLore();};
                summary.append(label,toggle);wrap.appendChild(summary);
                const content=document.createElement('div');content.className='text-slate-300 whitespace-pre-wrap mt-2';
                const info=document.createElement('p');info.className='text-slate-500 mb-2';info.textContent='Keys: '+(keys.join(', ')||'(none)')+' | Constant: '+!!entry.constant+' | Selective: '+!!entry.selective;
                const body=document.createElement('p');body.textContent=entry.content||'(No content)';content.append(info,body);wrap.appendChild(content);charList.appendChild(wrap);
            });
            const list=document.getElementById('lore-list');list.replaceChildren();
            const thread=activeThread();if(!thread)return;
            const lore=thread.lorebook||{};
            if(!Object.keys(lore).length){const p=document.createElement('p');p.className='text-xs text-slate-500 italic';p.textContent='No story memories yet.';list.appendChild(p);return;}
            for(const [key,value] of Object.entries(lore)){
                const item=document.createElement('div');item.className='flex items-center justify-between p-2 bg-slate-900 border border-slate-800 rounded text-[10px] min-w-[200px]';
                const label=document.createElement('span');label.className='text-emerald-400 font-bold';label.textContent=key+':';
                const content=document.createElement('span');content.className='text-slate-400 flex-grow px-2 truncate';content.textContent=String(value);
                const del=document.createElement('button');del.className='text-red-500 ml-2';del.textContent='×';
                del.onclick=async()=>{delete lore[key];await saveState();renderLore();};item.append(label,content,del);list.appendChild(item);
            }
        }

        // === Qvink-inspired summarisation, written independently (not copied from Qvink). ===
        // Full transcripts are never discarded when excluded from the model prompt.
        function tokenWords(text){return new Set((String(text||'').toLowerCase().match(/[a-z0-9]{3,}/g)||[]).filter(w=>!new Set(['the','and','you','for','with','this','that','was','are','but','not','have','from','about','what','your','they','been','were']).has(w)));}
        const {
            ensureSummaries, summarySourceSpans, longestSummarySpan, memoryCoverage, pendingMemoryExchanges,
            memoryCheckpointSourceCount, memoryCheckpointList, memoryCheckpointPrefix, memoryCheckpointHash,
            recordMemoryCheckpoint, invalidateRollingMemory, MEMORY_CHECKPOINT_MAX
        }=createMultiverseMemoryCheckpoints({genId});
        // Support standard OpenAI-compatible text as well as content-part arrays.
        function memoryTextFromReply(data){
            const choice=data?.choices?.[0];
            const msg=choice?.message||{};
            const contents=[msg.content,choice?.text,data?.output_text];
            for(const value of contents){
                if(typeof value==='string' && value.trim())return value.trim();
                if(Array.isArray(value)){
                    const text=value.map(part=>typeof part==='string'?part:
                        (typeof part?.text==='string'?part.text:
                         typeof part?.text?.value==='string'?part.text.value:
                         typeof part?.content==='string'?part.content:'')).filter(Boolean).join('\n').trim();
                    if(text)return text;
                }
            }
            return '';
        }
        // Portable uses its existing authenticated :5003 settings store. No backend changes.
        const MEMORY_SUMMARY_OUTPUT_KEY='multiverse_memory_summary_output_tokens_v1'; // old browser preference, migration/fallback only
        const MEMORY_SUMMARY_SERVER_KEY='__multiverse_memory_summary_v1';
        const validMemorySummaryLimit=value=>Number.isInteger(Number(value))&&Number(value)>=1024&&Number(value)<=24576&&(Number(value)-1024)%256===0;
        let memorySummaryOutputTokens=validMemorySummaryLimit(safeGet(localStore,MEMORY_SUMMARY_OUTPUT_KEY))
            ? Number(safeGet(localStore,MEMORY_SUMMARY_OUTPUT_KEY)) : 8192;
        function memorySummaryOutputLimit(){return memorySummaryOutputTokens;}
        function applyMemorySummaryOutputLimit(value,storeBrowserFallback=true){
            if(!validMemorySummaryLimit(value))return false;
            memorySummaryOutputTokens=Number(value);
            // Keep browser recovery for offline use, but The portable settings file is authoritative when connected.
            if(storeBrowserFallback)safeSet(localStore,MEMORY_SUMMARY_OUTPUT_KEY,String(memorySummaryOutputTokens));
            const slider=document.getElementById('memory-summary-output-limit');
            const output=document.getElementById('memory-summary-output-value');
            if(slider)slider.value=String(memorySummaryOutputTokens);
            if(output)output.textContent=memorySummaryOutputTokens.toLocaleString()+' tokens';
            return true;
        }
        function eligibleSummaryChunk(thread){return pendingMemoryExchanges(thread)[0]||[];}
        const summaryActivityByStory = new WeakMap();
        function renderSummaryActivity(thread){
            const log=document.getElementById('memory-summary-activity');
            if(!log)return;
            const entries=thread&&summaryActivityByStory.get(thread);
            log.textContent=entries?.length
                ? entries.map(entry=>`${entry.time}  ${entry.message}`).join('\n')
                : 'No summary activity for this story in this tab yet.';
        }
        function recordSummaryActivity(thread,message){
            const entries=summaryActivityByStory.get(thread)||[];
            entries.unshift({time:new Date().toLocaleTimeString(),message});
            entries.length=Math.min(entries.length,12);
            summaryActivityByStory.set(thread,entries);
            if(activeThread()===thread)renderSummaryActivity(thread);
        }
        const SUMMARY_COMPACT_EVERY=10;
        const SUMMARY_COMPACT_MIN_TOKENS=4000;
        const autoCompactionAttempts=new WeakMap();
        const MAX_ROLLING_SUMMARY_INPUT=24000;
        const MEMORY_REQUEST_CONTEXT_RESERVE=1024;
        function rollingSummaryInputBudget(){
            return Math.min(MAX_ROLLING_SUMMARY_INPUT,Math.floor((config.maxContext-MEMORY_REQUEST_CONTEXT_RESERVE)*0.6));
        }
        function memoryExchangeText(batch){
            return batch.map(message=>message.role.toUpperCase()+': '+storyMessageText(message)).join('\n\n');
        }
        function summaryHitOutputLimit(choice){
            const limitReasons=['length','max_tokens','max_output_tokens'];
            return [choice?.finish_reason,choice?.native_finish_reason]
                .some(reason=>typeof reason==='string'&&limitReasons.includes(reason.toLowerCase()));
        }
        function summaryExchangeCount(thread,summary){
            const ids=summary.sourceIds;
            if(!Array.isArray(ids)||!ids.length)return 0;
            const prefix=memoryCheckpointPrefix(thread,ids.length);
            return prefix&&ids.every((id,index)=>id===prefix.sourceIds[index])?prefix.exchangeCount:0;
        }
        function automaticCompactionDue(thread,summaries){
            if(thread.autoCompactSummary!==true||!config.autoSummaries||summaries.length!==1)return false;
            const summary=summaries[0], lastAttempt=autoCompactionAttempts.get(thread);
            const longest=longestSummarySpan(summary);
            if(lastAttempt?.summary===summary||!longest||summary.enabled===false||
                estimateTokens(summary.text.slice(longest.start,longest.end))<SUMMARY_COMPACT_MIN_TOKENS)return false;
            const covered=summaryExchangeCount(thread,summary);
            const compacted=Number.isSafeInteger(summary.compactedThrough)?summary.compactedThrough:0;
            const attempted=lastAttempt?.covered<=covered?lastAttempt.covered:0;
            if(covered-Math.max(compacted,attempted)<SUMMARY_COMPACT_EVERY)return false;
            autoCompactionAttempts.set(thread,{summary,covered});
            return true;
        }
        const COMPACTION_SECTION_CHARS=7000;
        const COMPACTION_SECTION_ATTEMPTS=4;
        function splitSummaryForCompaction(text){
            // Keep each separator with its original section. Untouched sections
            // join back to the exact original text.
            const sections=[];
            let start=0;
            while(text.length-start>COMPACTION_SECTION_CHARS){
                const end=start+COMPACTION_SECTION_CHARS;
                const window=text.slice(start,end);
                const paragraph=window.lastIndexOf('\n\n');
                const line=window.lastIndexOf('\n');
                const sentence=[...window.matchAll(/[.!?][ \t]+/g)].at(-1);
                const minimum=COMPACTION_SECTION_CHARS/2;
                let length;
                if(paragraph>=minimum)length=paragraph+2;
                else if(line>=minimum)length=line+1;
                else if(sentence?.index>=minimum)length=sentence.index+sentence[0].length;
                else{
                    const boundary=/\n|[.!?][ \t]+/.exec(text.slice(end));
                    if(!boundary)break;
                    length=COMPACTION_SECTION_CHARS+boundary.index+boundary[0].length;
                }
                sections.push(text.slice(start,start+length));
                start+=length;
            }
            sections.push(text.slice(start));
            return sections;
        }
        function usableCompactionSize(thread,originalTokens){
            const pending=eligibleSummaryChunk(thread);
            const pendingTokens=pending.length?estimateTokens(memoryExchangeText(pending)):0;
            const roomForSummary=rollingSummaryInputBudget()-pendingTokens;
            const canUnblock=pendingTokens>0&&roomForSummary>5&&originalTokens>roomForSummary;
            const reduction=Math.min(256,Math.ceil(originalTokens*0.05));
            return Math.min(originalTokens-reduction,canUnblock?roomForSummary:Infinity);
        }
        async function compressMemoryText(thread,text,targetCharacters,maxCharacters){
            const instructions='Shorten this roleplay continuity record or section. Keep its headings, chronology, facts, relationships, decisions, promises, open conflicts, scene state, and who knows or believes what. Preserve names, dates, quantities, and uncertainty. Remove repetition and incidental wording. Keep all distinct continuity details. Reply directly with only the rewritten text. Aim for '+targetCharacters+' characters or fewer. The maximum is '+maxCharacters+' characters.';
            const messages=[{role:'system',content:instructions},{role:'user',content:text}];
            const available=config.maxContext-MEMORY_REQUEST_CONTEXT_RESERVE-messages.reduce((sum,message)=>sum+estimateTokens(message.content),0);
            const outputLimit=Math.min(memorySummaryOutputLimit(),available);
            if(outputLimit<1024)return {issue:'needs more room in the model context'};
            let data;
            try{
                const response=await postChat(messages,false,outputLimit,undefined,{thread});
                data=await response.json();
            }catch(_){return {issue:'request failed'};}
            const choice=data?.choices?.[0], compacted=memoryTextFromReply(data);
            if(summaryHitOutputLimit(choice)||data?.usage?.completion_tokens>=outputLimit){
                return {issue:'hit the output limit'};
            }
            if(choice?.message?.refusal||!compacted||!['stop','end_turn','eos'].includes(String(choice?.finish_reason||'').toLowerCase())){
                return {issue:'returned no confirmed complete text'};
            }
            return {text:compacted,usage:data?.usage};
        }
        async function compactStoredSummary(thread,automatic=false){
            const summaries=ensureSummaries(thread);
            const summary=summaries[0], savedText=summary?.text;
            const report=message=>{
                recordSummaryActivity(thread,message);
                if(activeThread()===thread)setMemoryStatus(message);
            };
            if(summaries.length!==1||typeof savedText!=='string'||!savedText.trim()){
                report('Compaction needs a single saved rolling summary.');
                return;
            }
            const spans=summarySourceSpans(summary);
            const targetSpan=longestSummarySpan(summary);
            const original=savedText.slice(targetSpan.start,targetSpan.end);
            const stillCurrent=()=>state.threads.includes(thread)&&ensureSummaries(thread).length===1&&
                ensureSummaries(thread)[0]===summary&&summary.text===savedText&&
                (!automatic||(thread.autoCompactSummary===true&&config.autoSummaries));
            const discard=()=>recordSummaryActivity(thread,'Discarded compaction because the story memory or settings changed.');
            const originalTokens=estimateTokens(original), maximum=usableCompactionSize(thread,originalTokens);
            const target=Math.min(10000,Math.floor(originalTokens*0.7),maximum);
            const maxCharacters=Math.floor((maximum-5)*3.5);
            if(maxCharacters<1){
                report('The saved summary is already too short to compact.');
                return;
            }
            if(originalTokens>=SUMMARY_COMPACT_MIN_TOKENS&&maximum<originalTokens*0.15){
                report('The pending exchange leaves too little room for a safe compaction. The saved summary was kept.');
                return;
            }
            const trigger=automatic?'Automatic compaction':'Compaction';
            let compacted, usage;
            if(original.length<=COMPACTION_SECTION_CHARS){
                report(`${trigger} started: ~${originalTokens.toLocaleString()} tokens, targeting ~${target.toLocaleString()} or fewer.`);
                const result=await compressMemoryText(thread,original,Math.max(1,Math.floor((target-5)*3.5)),maxCharacters);
                if(!stillCurrent()){discard();return;}
                if(result.issue){report(`Compaction ${result.issue}. The saved summary was kept.`);return;}
                compacted=result.text;
                usage=result.usage;
            }else{
                const sections=splitSummaryForCompaction(original);
                const candidates=sections.map((text,index)=>({text:text.trim(),index}))
                    .filter(({text})=>text.length>=500&&text.length<=COMPACTION_SECTION_CHARS)
                    .sort((a,b)=>b.text.length-a.text.length)
                    .slice(0,COMPACTION_SECTION_ATTEMPTS);
                if(!candidates.length){
                    report('The summary has no suitable section breaks for compacting safely. The saved summary was kept.');
                    return;
                }
                report(`${trigger} started: ~${originalTokens.toLocaleString()} tokens. Working in sections.`);
                const goal=Math.max(target,maximum-768);
                let failures=0,changed=0;
                for(const {text,index} of candidates){
                    const label=`Compaction section ${index+1} of ${sections.length}`;
                    report(`${label} started.`);
                    const result=await compressMemoryText(thread,text,Math.floor(text.length*0.6),Math.floor(text.length*0.95));
                    if(!stillCurrent()){discard();return;}
                    const issue=result.issue||(result.text.length<text.length*0.15?'returned too little text':
                        result.text.length>text.length*0.95?'returned too much text':'');
                    if(issue){
                        report(`${label} ${issue}. That section was kept as written.`);
                        if(++failures>=2)break;
                        continue;
                    }
                    sections[index]=sections[index].replace(text,()=>result.text);
                    usage=result.usage||usage;
                    changed++;
                    if(estimateTokens(sections.join(''))<=goal)break;
                }
                if(!changed){report('No section could be compacted safely. The saved summary was kept.');return;}
                compacted=sections.join('');
            }
            const compactedTokens=estimateTokens(compacted);
            const currentMaximum=usableCompactionSize(thread,originalTokens);
            if(compactedTokens>currentMaximum){
                report(`Compaction returned ~${compactedTokens.toLocaleString()} tokens. Up to ~${currentMaximum.toLocaleString()} would fit. The saved summary was kept.`);
                return;
            }
            const change=compacted.length-original.length;
            const combined=savedText.slice(0,targetSpan.start)+compacted+savedText.slice(targetSpan.end);
            const sourceSpans=spans.map(span=>span.start===targetSpan.start?{...span,end:span.end+change}:
                span.start>targetSpan.start?{...span,start:span.start+change,end:span.end+change}:span);
            thread.memorySummaries=[{...summary,text:combined,sourceSpans,updatedAt:new Date().toISOString(),
                compactedThrough:summaryExchangeCount(thread,summary)}];
            if(usage)lastUsage=usage;
            const stored=await saveState();
            if(activeThread()===thread)renderMemoryPanel();
            report(`${stored?'Compacted summary saved':'Compacted summary updated here. Story save unconfirmed'} (~${estimateTokens(savedText).toLocaleString()} to ~${estimateTokens(combined).toLocaleString()} tokens).`);
        }
        const SUMMARY_BACKUP_FORMAT='multiverse-summary-backup-v1';
        const MAX_SUMMARY_FILE_BYTES=1024*1024;
        function sameSummaryCoverage(summary,sourceIds){
            return Array.isArray(summary?.sourceIds)&&summary.sourceIds.length===sourceIds.length&&
                summary.sourceIds.every((id,i)=>id===sourceIds[i]);
        }
        function summaryBackupPrefix(thread,summary){
            if(typeof summary?.id!=='string'||!summary.id||!Array.isArray(summary.sourceIds)||
                summary.sourceIds.length<1||typeof summary.text!=='string'||!summary.text.trim())return null;
            const prefix=memoryCheckpointPrefix(thread,summary.sourceIds.length);
            return prefix&&sameSummaryCoverage(summary,prefix.sourceIds)?prefix:null;
        }
        function backupActiveSummary(){
            const thread=activeThread();
            if(!thread)return;
            const summaries=ensureSummaries(thread), summary=summaries[0];
            const prefix=summaries.length===1?summaryBackupPrefix(thread,summary):null;
            if(!prefix){
                setMemoryStatus('A backup needs one saved summary that matches the covered dialogue.');
                return;
            }
            const backup={format:SUMMARY_BACKUP_FORMAT,exportedAt:new Date().toISOString(),
                storyId:thread.id,characterId:thread.charId,prefixHash:memoryCheckpointHash(prefix.messages),summary};
            const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
            if(blob.size>MAX_SUMMARY_FILE_BYTES){
                setMemoryStatus('This summary is too large for a summary-only backup. Use Export in Story History.');
                return;
            }
            const name=(thread.title||'story').replace(/[^a-z0-9 _-]/gi,'').trim().slice(0,80)||'story';
            const url=URL.createObjectURL(blob);
            const link=document.createElement('a');
            link.href=url;
            link.download=name+' - summary backup.json';
            link.click();
            setTimeout(()=>URL.revokeObjectURL(url),2500);
        }
        async function applySummaryRecoveryFile(file){
            const thread=activeThread();
            if(!thread||!file)return;
            const report=message=>{
                recordSummaryActivity(thread,message);
                if(activeThread()===thread)setMemoryStatus(message);
            };
            if(file.size>MAX_SUMMARY_FILE_BYTES){report('The summary file is too large.');return;}
            let recovery;
            try{recovery=JSON.parse((await file.text()).replace(/^\uFEFF/,''));}
            catch(_){report('Could not read the summary JSON.');return;}
            if(activeThread()!==thread||!state.threads.includes(thread)){
                report('The selected story changed while the file was being read.');return;
            }
            if(summarisingThreadId||generatingThread){report('Wait for the current reply or memory job to finish.');return;}
            const isBackup=recovery?.format===SUMMARY_BACKUP_FORMAT;
            if(!isBackup&&(recovery?.format!=='multiverse-summary-recovery-v1'||!Array.isArray(recovery.sourceIds)||
                typeof recovery.original!=='string'||typeof recovery.replacement!=='string')){
                report('Choose a Multiverse RP summary backup or recovery file.');return;
            }
            if(recovery.storyId!==thread.id||recovery.characterId!==thread.charId){
                report('This summary file belongs to a different story.');return;
            }
            const summaries=ensureSummaries(thread), current=summaries[0];
            let nextSummary, prompt;
            const title=thread.title||'this story';
            if(isBackup){
                const backup=recovery.summary;
                const prefix=summaryBackupPrefix(thread,backup);
                if(!prefix||memoryCheckpointHash(prefix.messages)!==recovery.prefixHash){
                    report('The covered dialogue has changed since this backup was made.');return;
                }
                if(summaries.length&&(summaries.length!==1||current?.id!==backup.id||
                    !sameSummaryCoverage(current,backup.sourceIds))){
                    report('The current summary covers a different set of messages. The backup was kept on disk.');return;
                }
                const backedUpAt=typeof backup.createdAt==='string'?backup.createdAt:new Date().toISOString();
                nextSummary={id:backup.id,sourceIds:[...backup.sourceIds],text:backup.text,
                    enabled:backup.enabled!==false,createdAt:backedUpAt,sourceSpans:summarySourceSpans(backup),
                    compactedThrough:Number.isSafeInteger(backup.compactedThrough)&&
                        backup.compactedThrough>=0&&backup.compactedThrough<=prefix.exchangeCount?backup.compactedThrough:0};
                const pending=eligibleSummaryChunk(thread);
                const input=estimateTokens(nextSummary.text)+(pending.length?estimateTokens(memoryExchangeText(pending)):0);
                const budgetNote=input>rollingSummaryInputBudget()&&nextSummary.enabled?
                    '\n\nThis summary may exceed the input budget for the next backfill.':'';
                prompt=`Restore the backed-up rolling summary to "${title}"?${budgetNote}`;
            }else{
                if(summaries.length!==1||current?.id!==recovery.summaryId||current?.text!==recovery.original||
                    !sameSummaryCoverage(current,recovery.sourceIds)){
                    report('The stored rolling summary has changed since this recovery file was prepared.');return;
                }
                const replacement=recovery.replacement.trim();
                const before=estimateTokens(current.text), after=estimateTokens(replacement);
                if(!replacement||after>usableCompactionSize(thread,before)){
                    report('The replacement is empty or too large for the pending exchange.');return;
                }
                nextSummary={...current,text:replacement,sourceSpans:undefined,compactedThrough:summaryExchangeCount(thread,current)};
                prompt=`Apply the shorter rolling summary to "${title}"?\n\n`+
                    `Estimated size: ${before.toLocaleString()} → ${after.toLocaleString()} tokens.`;
            }
            if(!confirm(prompt+'\n\nKeeps the original messages and existing recovery checkpoints. No model request.'))return;
            summarisingThreadId=thread.id;
            try{
                thread.memorySummaries=[{...nextSummary,updatedAt:new Date().toISOString()}];
                const saved=await saveState();
                if(activeThread()===thread)renderMemoryPanel();
                if(isBackup)report(saved?'Summary backup restored.':'Summary backup restored here. Story save unconfirmed.');
                else report(saved?`Recovered summary saved (~${estimateTokens(current.text).toLocaleString()} to ~${estimateTokens(nextSummary.text).toLocaleString()} tokens).`:
                    'Recovered summary applied here. Story save unconfirmed.');
            }finally{summarisingThreadId=null;refreshUsage();}
        }
        async function compactActiveSummary(){
            const thread=activeThread();
            if(!thread)return;
            if(summarisingThreadId){
                const message='Compaction is waiting for the current summary job to finish. Try again once it finishes.';
                recordSummaryActivity(thread,message);
                setMemoryStatus(message);
                return;
            }
            summarisingThreadId=thread.id;
            try{await compactStoredSummary(thread);}
            finally{summarisingThreadId=null;refreshUsage();}
        }
        const SUMMARY_NOTE_MAX_CHARS=2800;
        const pausedSummaryExchange=new WeakMap();
        const EXCHANGE_MEMORY_HEADING='[EXCHANGE NOTE]';

        function storeExchangeMemory(thread,previous,batch,note){
            // Keep earlier text verbatim. Legacy records with mixed reply settings
            // stay separate so a disabled summary does not get re-enabled.
            const firstEnabled=previous[0]?.enabled!==false;
            const combine=previous.every(memory=>(memory.enabled!==false)===firstEnabled);
            const last=previous.at(-1);
            const carried=combine?previous:last?.exchangeNotes===true&&last.enabled!==false?[last]:[];
            const retained=combine?[]:previous.slice(0,previous.length-carried.length);
            const prior=carried[0], now=new Date().toISOString();
            if(!previous.length)thread.memoryCheckpoints=[];
            else if(previous.length===1&&!memoryCheckpointList(thread).length)recordMemoryCheckpoint(thread,previous[0],true);
            const coverage=new Set([...carried.flatMap(summary=>summary.sourceIds||[]),...batch.map(message=>message.mid)]);
            const sections=[], sourceSpans=[];
            let length=0;
            for(const memory of carried){
                if(!memory.text)continue;
                const offset=length+(sections.length?2:0);
                for(const span of summarySourceSpans(memory)){
                    sourceSpans.push({...span,start:span.start+offset,end:span.end+offset});
                }
                sections.push(memory.text);
                length=offset+memory.text.length;
            }
            const entry=EXCHANGE_MEMORY_HEADING+'\n'+note;
            const start=length+(sections.length?2:0);
            sourceSpans.push({start,end:start+entry.length,sourceIds:batch.map(message=>message.mid),exchange:true});
            sections.push(entry);
            const updated={...prior,id:prior?.id||genId(),sourceIds:[...coverage],exchangeNotes:true,
                sourceSpans,text:sections.join('\n\n'),enabled:prior?.enabled!==false,
                createdAt:prior?.createdAt||now,updatedAt:now};
            thread.memorySummaries=[...retained,updated];
            if(!retained.length)recordMemoryCheckpoint(thread,updated);
        }
        async function summariseOlder(thread,manual=false){
            if(!thread)return;
            const trigger=manual?'Backfill':'Automatic update';
            if(!manual&&!config.autoSummaries)return;
            if(summarisingThreadId){
                recordSummaryActivity(thread,`${trigger} skipped: a summary job is already running.`);
                return;
            }
            summarisingThreadId=thread.id;
            try{
                let count=0,triedCompaction=false;
                const maxToProcess=manual?1:3;
                while(state.threads.includes(thread)&&(manual||config.autoSummaries)){
                    const pending=pendingMemoryExchanges(thread), batch=pending[0];
                    const previous=ensureSummaries(thread).slice();
                    if(!manual&&count&&!triedCompaction&&automaticCompactionDue(thread,previous)){
                        triedCompaction=true;
                        await compactStoredSummary(thread,true);
                        continue;
                    }
                    if(count>=maxToProcess)break;
                    if(!batch){
                        if(manual)recordSummaryActivity(thread,'Backfill: no exchanges waiting.');
                        if(manual&&activeThread()===thread)renderMemoryPanel();
                        break;
                    }
                    const captured=batch.map(m=>m.text);
                    const source=memoryExchangeText(batch);
                    const paused=pausedSummaryExchange.get(thread);
                    if(!manual&&paused?.mid===batch[0].mid&&paused.source===source)break;
                    const instructions='Write one concise continuity note about only the supplied completed exchange. State material developments, new established facts, promises, decisions, relationship changes, and who learned or believes what. Preserve uncertainty, names and numbers. Include explicit corrections as corrections. Avoid dialogue transcripts, prior story recaps, minor blocking, or invented details. If nothing of consequence changed, say so briefly. Return only the note, preferably a few bullets and at most '+SUMMARY_NOTE_MAX_CHARS+' characters.';
                    const simulation=presetById(thread)?.trackContinuity===true;
                    const pinText=simulation?thread.pinnedFacts:undefined;
                    const trackingInstructions=simulation?
                        ' Record material changes to the scene, commitments, relationships, and who learned or believes what. Separate events from plans, sarcasm, and allegations. Use pinned facts as reference for ambiguous dates, ages, and relationships.' +
                        ' Record a player-character action, reaction, or decision as fact only if the USER message states or confirms it. Assistant narration, dialogue, and headers alone do not confirm a player action. Omit unconfirmed player actions and any scene movement that depends on them.' +
                        ' For a disclosure, separate when it was said from the period it describes. Record what the listener learned in this exchange. An assistant’s interpretation cannot establish an earlier disclosure, when another person first knew, or a longer shared history. Attribute uncertain interpretations to the character or omit them. Include only developments or corrections from this exchange.':
                        '';
                    const memoryMessages=[{role:'system',content:instructions+trackingInstructions},{role:'user',content:source}];
                    const budget=rollingSummaryInputBudget();
                    let estimatedInput=memoryMessages.reduce((total,message)=>total+msgTokens(message),0);
                    if(simulation){
                        const pins=pinnedFactsMessage(pinnedFactLines(pinText),budget-estimatedInput);
                        if(pins){
                            memoryMessages.splice(1,0,pins.message);
                            estimatedInput+=pins.tokens;
                        }
                    }
                    if(estimatedInput>budget){
                        recordSummaryActivity(thread,`Exchange input exceeds the memory budget (~${estimatedInput.toLocaleString()} / ${budget.toLocaleString()} tokens). Exchange still pending.`);
                        if(activeThread()===thread)setMemoryStatus('Rolling summary paused. This exchange exceeds the memory input budget.');
                        break;
                    }
                    const outputLimit=Math.min(memorySummaryOutputLimit(),
                        config.maxContext-MEMORY_REQUEST_CONTEXT_RESERVE-estimatedInput);
                    if(activeThread()===thread)setMemoryStatus('Summarising one exchange…');
                    recordSummaryActivity(thread,`${trigger} started: ${pending.length} waiting, ~${estimatedInput.toLocaleString()} input tokens, ${outputLimit.toLocaleString()} output cap.`);
                    let failure='The memory request failed. Exchange still pending.';
                    try{
                        const response=await postChat(memoryMessages,false,outputLimit,undefined,{thread});
                        const data=await response.json();
                        const choice=data?.choices?.[0], note=memoryTextFromReply(data);
                        if(summaryHitOutputLimit(choice)){
                            pausedSummaryExchange.set(thread,{mid:batch[0].mid,source});
                            failure=`Output limit hit (${outputLimit.toLocaleString()} tokens). Exchange still pending. Use Backfill to retry.`;
                            throw Error('The model hit the summary output limit');
                        }
                        const finish=String(choice?.finish_reason||'').toLowerCase();
                        if(choice?.message?.refusal||!note||(finish&&!['stop','eos','end_turn'].includes(finish))){
                            failure='The model returned no complete continuity note. Exchange still pending.';
                            throw Error('The model returned no complete continuity note');
                        }
                        if(note.length>SUMMARY_NOTE_MAX_CHARS){
                            pausedSummaryExchange.set(thread,{mid:batch[0].mid,source});
                            failure='The continuity note exceeded its saved size limit. Exchange still pending. Use Backfill to retry.';
                            throw Error('The continuity note was too long');
                        }
                        if(!state.threads.includes(thread))break;
                        const current=ensureSummaries(thread);
                        if(!batch.every((m,i)=>thread.history.includes(m)&&m.text===captured[i])||
                            current.length!==previous.length||!previous.every((m,i)=>current[i]===m)||
                            simulation!==(presetById(thread)?.trackContinuity===true)||
                            (simulation&&thread.pinnedFacts!==pinText)||(!manual&&!config.autoSummaries)){
                            recordSummaryActivity(thread,'Discarded a stale result because the dialogue, context or summary changed.');
                            break;
                        }
                        storeExchangeMemory(thread,previous,batch,note);
                        pausedSummaryExchange.delete(thread);
                        if(data?.usage)lastUsage=data.usage;
                        const stored=await saveState();
                        const output=data?.usage?.completion_tokens;
                        const usage=Number.isInteger(output)&&output>=0?` Reported output: ${output.toLocaleString()} tokens.`:'';
                        recordSummaryActivity(thread,(stored?'Summary saved.':'Summary updated here. Server save unconfirmed.')+
                            ` Added a ~${estimateTokens(note).toLocaleString()}-token exchange note.`+usage);
                        if(activeThread()===thread){
                            renderMemoryPanel();
                            if(!stored)setMemoryStatus('Rolling summary updated here. Check the story save status.');
                        }
                        count++;
                    }catch(e){
                        console.error('Story memory:',e);
                        recordSummaryActivity(thread,failure);
                        if(activeThread()===thread)setMemoryStatus(failure);
                        break;
                    }
                }
            }finally{summarisingThreadId=null;refreshUsage();}
        }
        const {
            storyRememberedFacts, rememberableMessage, rememberedSource, rememberedSourceHash,
            rememberedNeedsReview, activeRememberedFacts, flagRememberedFacts, configureRememberButton,
            refreshRememberButton, onRememberMessage, renderRememberedFacts
        }=createMultiverseRememberedFacts({
            state, maxContext:()=>config.maxContext, activeThread, memoryCheckpointHash, memoryTextFromReply,
            storyMessageText, storyPinnedFacts, pinnedFactLines, msgTokens, homeMake, openWorkspaceTab,
            renderPinnedFactsEditor, postChat:(...args)=>postChat(...args), saveState:()=>saveState()
        });

        const pinnedFactDrafts=new WeakMap();
        const pinnedFactSaves=new WeakSet();
        let pinnedFactsEditorStory=null;

        function pinnedFactLines(text){
            return typeof text==='string'?text.split(/\r\n?|\n/).map(line=>line.trim()).filter(Boolean):[];
        }
        function storyPinnedFacts(thread){
            return pinnedFactLines(thread?.pinnedFacts);
        }
        function renderPinnedFactsEditor(){
            const input=document.getElementById('pinned-facts-input');
            if(!input)return;
            const thread=activeThread()||null;
            const facts=storyPinnedFacts(thread);
            if(pinnedFactsEditorStory!==thread){
                pinnedFactsEditorStory=thread;
                const draft=thread?pinnedFactDrafts.get(thread):undefined;
                input.value=draft??facts.join('\n');
                document.getElementById('pinned-facts-status').textContent=draft!==undefined?'Unsaved changes.':'';
            }
            input.disabled=!thread;
            document.getElementById('pinned-facts-save').disabled=!thread||pinnedFactSaves.has(thread);
            const remembered=renderRememberedFacts(thread);
            document.getElementById('pinned-facts-count').textContent=thread?` · ${facts.length+remembered} saved`:'';
            document.getElementById('pinned-facts-story').textContent=thread?(thread.title||'Selected story'):'Select a story to add facts.';
        }
        function setupPinnedFactsEditor(){
            const form=document.getElementById('pinned-facts-form');
            if(!form)return;
            const input=document.getElementById('pinned-facts-input');
            const status=document.getElementById('pinned-facts-status');
            input.addEventListener('input',()=>{
                const thread=activeThread();
                if(!thread||thread!==pinnedFactsEditorStory)return;
                if(input.value===storyPinnedFacts(thread).join('\n')){
                    pinnedFactDrafts.delete(thread);
                    status.textContent='';
                }else{
                    pinnedFactDrafts.set(thread,input.value);
                    if(status.textContent!=='Unsaved changes.')status.textContent='Unsaved changes.';
                }
            });
            form.addEventListener('submit',async event=>{
                event.preventDefault();
                const thread=activeThread();
                if(!thread||thread!==pinnedFactsEditorStory||pinnedFactSaves.has(thread))return;
                const facts=pinnedFactLines(input.value);
                const value=facts.join('\n');
                thread.pinnedFacts=value;
                pinnedFactDrafts.delete(thread);
                pinnedFactSaves.add(thread);
                input.value=value;
                renderPinnedFactsEditor();
                status.textContent='Saving pinned facts…';
                let saved=false;
                try{saved=await saveState();}
                finally{
                    pinnedFactSaves.delete(thread);
                    if(activeThread()===thread&&pinnedFactsEditorStory===thread){
                        renderPinnedFactsEditor();
                        if(!pinnedFactDrafts.has(thread))status.textContent=saved?'Pinned facts saved.':'Check the main save status for this story.';
                    }
                }
            });
            renderPinnedFactsEditor();
        }

        function renderMemoryPanel(){
            renderPinnedFactsEditor();
            const thread=activeThread(),list=document.getElementById('memory-list');
            renderSummaryActivity(thread);
            const autoCompact=document.getElementById('memory-auto-compact');
            if(autoCompact){
                autoCompact.checked=thread?.autoCompactSummary===true;
                autoCompact.disabled=!thread;
            }
            const compact=document.getElementById('memory-compact');
            if(compact)compact.disabled=!thread||ensureSummaries(thread).length!==1;
            const recover=document.getElementById('memory-recover-summary');
            if(recover)recover.disabled=!thread;
            const backup=document.getElementById('memory-backup-summary');
            if(backup)backup.disabled=!thread||ensureSummaries(thread).length!==1;
            if(!list)return;
            list.replaceChildren();
            const diagnostics=document.getElementById('memory-summary-diagnostics');
            if(diagnostics)diagnostics.textContent='';
            if(!thread){setMemoryStatus('Select a story to view its memory.');return;}
            const summaries=ensureSummaries(thread);
            const pending=pendingMemoryExchanges(thread).length;
            const summaryStatus=pending?`${pending} ${pending===1?'exchange':'exchanges'} waiting for a background summary.`:
                (summaries.length?'Rolling summary is up to date.':'No completed exchanges yet.');
            setMemoryStatus(config.autoSummaries?summaryStatus:`Automatic summaries are off. ${summaryStatus}`);
            if(diagnostics){
                const dialogue=thread.history.filter(m=>m.role==='user'||m.role==='assistant').length;
                const embeds=thread.history.length-dialogue;
                const checkpoints=memoryCheckpointList(thread).length;
                const legacy=summaries.length>1?` · ${summaries.length} older summary records awaiting consolidation`:'';
                diagnostics.textContent=`${dialogue} original messages · ${embeds} Gallery embeds · ${checkpoints} recovery checkpoints${legacy}`;
            }
            if(!summaries.length){
                const empty=document.createElement('p');
                empty.className='setting-note';
                empty.textContent='A rolling summary will appear here after the first memory update.';
                list.appendChild(empty);
                return;
            }
            summaries.forEach((s,i)=>{
                const card=document.createElement('div');card.className='p-3 bg-slate-900 border border-slate-800 rounded-lg';
                const top=document.createElement('div');top.className='flex justify-between items-center mb-2';
                const label=document.createElement('label');label.className='text-xs text-cyan-300';
                const cb=document.createElement('input');cb.type='checkbox';cb.checked=s.enabled!==false;cb.className='mr-2';cb.onchange=async()=>{s.enabled=cb.checked;await saveState();};
                label.appendChild(cb);label.appendChild(document.createTextNode(summaries.length>1?`Use summary ${i+1} in replies`:'Use summary in replies'));
                const del=document.createElement('button');del.textContent='Reset memory';del.className='text-xs text-red-400 hover:text-red-300';
                del.onclick=async()=>{if(!confirm('Delete the rolling memory? Original messages are kept; backfill can recreate it.'))return;thread.memorySummaries=[];thread.memoryCheckpoints=[];await saveState();renderMemoryPanel();};
                top.append(label,del);
                const txt=document.createElement('p');txt.textContent=s.text;txt.className='text-xs text-slate-300 whitespace-pre-wrap leading-relaxed';
                card.append(top,txt);list.appendChild(card);
            });
        }
        let latestLoreDiagnostics=null;
        function showLoreDiagnostics(diag){
            latestLoreDiagnostics=diag;
            const el=document.getElementById('lore-activation-diagnostics');if(!el)return;
            if(!diag){el.textContent='Lore activation details appear after the next reply.';return;}
            const top=diag.included.map(x=>x.name+' ('+x.reason+')').join(', ');
            const skipped=diag.skipped.map(x=>x.name).join(', ');
            const pins=diag.pinnedFacts;
            el.textContent=`Last request: ${diag.included.length}/${diag.total} entries included · ~${diag.tokens}/${diag.budget} lore tokens · scanned ${diag.scanMessages} messages${diag.usedMemory?' + rolling memory':''}.\nActivated: ${top||'(none)'}${skipped?'\nSkipped for budget: '+skipped:''}${pins?`\nPinned facts: ${pins.count}/${pins.total} included · ~${pins.tokens} tokens`:''}`;
        }
        const {
            PROMPT_PRESETS, presetById, pinnedFactsMessage, activatedCharacterLore,
            assembleMessages, storyTurnInstruction, semanticRecallBudget, insertSemanticRecall
        }=createMultiversePromptContext({
            estimateTokens, msgTokens, storyMessageText, storyCast, storyCastPrompt, castTurnReminder,
            getCharBook, activatedCastLore, ensureSummaries, summarySourceSpans, splitSummaryForCompaction,
            EXCHANGE_MEMORY_HEADING, storyPinnedFacts, activeRememberedFacts,
            replyLanguageForStory: thread=>STORY_REPLY_LANGUAGES.get(storyReplyLanguage(thread)),
            authorNoteActive, authorNoteFrequency
        });

        const {serializeStory,parseStoryFile,prepareStoryImport}=createMultiverseStoryFiles({
            genId, castStoryReferences, castImportMap, importedCastParts, rememberableMessage,
            authorNoteFrequency, storyReplyLanguage, presetById, storyModelChoice, validReasoningEffort, storyPinnedFacts,
            summarySourceSpans, memoryCheckpointList, memoryCheckpointSourceCount, memoryCheckpointPrefix,
            memoryCheckpointHash, sameSummaryCoverage, MEMORY_CHECKPOINT_MAX,
            storyRememberedFacts, rememberedSource, rememberedNeedsReview, rememberedSourceHash
        });

        function buildMessages(thread,char,lastText,reservedTokens=0,includePins=true,playerDraft=false){
            const request=assembleMessages(thread,char,lastText,{
                persona:state.persona, maxContext:config.maxContext,
                maxOutput:playerDraft?playerDraftOutputLimit():state.maxTokens,
                memoryPercent:config.memoryPercent, cacheFriendly:usesNanoGPT(),
                reservedTokens, includePins, playerDraft
            });
            showLoreDiagnostics(request.loreDiagnostics);
            return request;
        }
        async function autoRemember(){
            const thread=activeThread();if(!thread)return;
            const btn=document.getElementById('auto-mem-btn');btn.disabled=true;btn.textContent='Extracting…';
            try {
                const excerpt=thread.history.filter(m=>m.role==='user'||m.role==='assistant').slice(-15).map(m=>`${m.role}: ${storyMessageText(m)}`).join('\n');
                const response=await postChat([{role:'system',content:'Extract only established long-term facts relevant to story continuity as a flat JSON object of short key/value strings. Never invent facts. If none, return {}. No markdown.'},{role:'user',content:excerpt}],false,500,undefined,{thread});
                const data=await response.json();const raw=String(data.choices?.[0]?.message?.content||'{}');
                const candidate=raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1);
                const parsed=JSON.parse(candidate);
                if(!parsed||Array.isArray(parsed)||typeof parsed!=='object')throw Error('No valid JSON facts');
                const lore={...thread.lorebook};for(const [key,value] of Object.entries(parsed))if(typeof value==='string'&&key.length<120&&value.length<800)lore[key]=value;
                thread.lorebook=lore;await saveState();renderLore();
            } catch(e){alert('Memory extraction failed: '+e.message);}finally{btn.disabled=false;btn.textContent='Auto-Remember';}
        }
        const {
            displaySceneClock, narratedSceneLocation, narratedSceneWeather,
            openingStoryGreeting, playerSceneTime,
            sceneClockStalled, sceneDayNumber, sceneFromHistory,
            sceneReplyText, statedSceneDate, takeSceneHeader
        }=MULTIVERSE_SCENE_CLOCK;
        async function runStream(thread,text,{reply,regenerate=false,continuation=reply?.continuation===true}={}){
            if(generatingThread)return;
            storyPeople.cancel();
            generatingThread=thread;
            updateSendButtonMode();
            const sendButton=document.getElementById('send-btn');
            const char=state.characters[thread.charId];
            const win=document.getElementById('chat-window');
            // An older request may finish after the reader opens another story.
            const replyActivityAt=reply||continuation?new Date().toISOString():null;
            sendButton.disabled=true;
            sendButton.title=continuation?'Continuing reply…':'Generating reply…';
            sendButton.setAttribute('aria-label',sendButton.title);
            // Only sending text adds a user message that needs saving before generation.
            const pendingSave=reply||continuation?null:saveState();
            const originalText=reply?.text||'';
            const cast=storyCast(thread);
            const pendingUser=reply||continuation?null:thread.history.at(-1);
            let content,group;
            let completed=false,failedReasoning='';
            let streamPainting=true; // set false on finish/error so a queued animation frame can't repaint over the final state
            try{
                const connection=storyChatConnection(thread);
                const promptThread=regenerate?{...thread,history:thread.history.slice(0,-1)}:thread;
                if(regenerate)invalidateRollingMemory(promptThread,reply.mid);
                const lastDialogue=promptThread.history.findLastIndex(message=>message.role==='user'||message.role==='assistant');
                const priorHistory=!continuation&&promptThread.history[lastDialogue]?.role==='user'
                    ?promptThread.history.slice(0,lastDialogue):promptThread.history;
                MULTIVERSE_SCENE_CLOCK.prepareSceneHistory(priorHistory);
                const previousScene=sceneFromHistory(priorHistory,char?.scenario||'',storyMessageText);
                if(!previousScene.date||sceneDayNumber(previousScene.date)){
                    previousScene.date=statedSceneDate(takeSceneHeader(promptThread.history[0]?.text||'').body)||
                        statedSceneDate(char?.scenario||'')||previousScene.date||
                        (previousScene.time||previousScene.location?'Day 1':undefined);
                }
                const timeCue=continuation?{}:playerSceneTime(text,previousScene);
                if(priorHistory!==promptThread.history){
                    previousScene.location=timeCue.location||narratedSceneLocation(text)||previousScene.location;
                    previousScene.weather=timeCue.weather||narratedSceneWeather(text)||previousScene.weather;
                }
                const clockStalled=sceneClockStalled(priorHistory,previousScene,storyMessageText);
                const transient=storyTurnInstruction(previousScene,timeCue,cast,continuation);
                const precedingReply=continuation?promptThread.history.findLast(m=>m.role==='assistant'):null;
                const reservedTokens=msgTokens(transient);
                const request=buildMessages(promptThread,char,text,reservedTokens);
                if(activeThread()===thread){
                    if(reply){
                        group=win.querySelector(`.msg-group[data-message-id="${CSS.escape(reply.mid)}"]`);
                        content=group?.querySelector('.chat-message-content');
                    }else{
                        content=homeMake('div','chat-message-content');
                        group=homeMake('div','msg-group flex flex-col gap-2 items-start');
                        group.append(content);
                        win.append(group);
                    }
                    if(content){
                        const pending={role:'assistant',text:'…',castParts:cast.length>1?[{text:'…'}]:undefined};
                        paintChatMessageContent(content,thread,pending);
                        scrollToBottom();
                    }
                }
                await Promise.all([pendingSave,addSemanticRecall(request,promptThread,text,reply?.mid,Boolean(continuation))]);
                request.messages.push(transient);
                request.estimated+=reservedTokens;
                if(activeThread()===thread)refreshUsage(request.estimated);
                if(!state.threads.includes(thread))return;
                const doStream = samplerForCurrentModel(connection).stream !== false;
                const response=await postChat(request.messages,doStream,state.maxTokens,undefined,{roleplay:true,connection,thread:promptThread});
                if(doStream && !response.body)throw Error('API did not provide a stream');
                let accumulated='',reasoningText='',streamComplete=false,finishReason=null,streamError=null;
                // Render at most once per animation frame. Previously every token tore down and rebuilt the
                // whole bubble from the full text (O(n^2) over a reply). Text is never dropped: deltas
                // accumulate immediately and flushStreamRender() paints the latest text.
                let renderQueued=false;
                function replyContent(text){
                    const result=sceneReplyText(text,previousScene,timeCue,clockStalled);
                    if(cast.length<2||!result.body.trim())return result;
                    const parts=readCastParts(result.body,cast);
                    if(!parts.length){
                        const last=precedingReply?.castParts?.at(-1);
                        const speaker=cast.find(card=>card.id===last?.charId);
                        if(!speaker)return {...result,parts:[{text:result.body}]};
                        parts.push({charId:speaker.id,name:speaker.name,text:result.body});
                    }
                    const body=castPartsText(parts);
                    return {text:result.text.slice(0,-result.body.length)+body,body,parts};
                }
                function flushStreamRender(force){
                    // The frame callback and the timer both target the same batch; the loser finds nothing queued.
                    // (The end-of-stream call passes force=true to paint the final text unconditionally.)
                    if(!renderQueued&&force!==true)return;
                    renderQueued=false;
                    if(!streamPainting||!content?.isConnected||activeThread()!==thread)return;
                    const follow=chatNearBottom(win);
                    const partialHeader=/^\s*\*{0,3}\[\s*(?:🕰️?|⏰|🕒)?[^\]\r\n]*$/u;
                    const parsed=splitStoryReply(accumulated,force!==true);
                    if(force!==true&&!reasoningText&&!parsed.reasoning&&/\br1\b/i.test(connection.model||'')&&
                        !takeSceneHeader(parsed.text).fields.time)return;
                    const reasoning=MULTIVERSE_REPLY_PARSER.combineReasoning(reasoningText,parsed.reasoning);
                    const hasReply=parsed.text.trim()&&!partialHeader.test(parsed.text)&&!/^\s*\*{0,3}$/.test(parsed.text);
                    if(!hasReply&&!reasoning)return;
                    const result=hasReply?replyContent(parsed.text):{text:'…',parts:cast.length>1?[{text:'…'}]:undefined};
                    paintChatMessageContent(content,thread,{role:'assistant',text:result.text,reasoning,castParts:result.parts});
                    if(follow)scrollToBottom();
                }
                function scheduleStreamRender(){
                    if(renderQueued)return;
                    renderQueued=true;
                    // Normally paint on the next animation frame (smoothest, never more than once per frame).
                    // But browsers PAUSE requestAnimationFrame in background tabs / hidden windows, which would
                    // freeze the visible reply until the tab is focused again. A timer is the safety net: whichever
                    // fires first paints, and flushStreamRender() is idempotent (renderQueued guards a double paint).
                    requestAnimationFrame(flushStreamRender);
                    setTimeout(flushStreamRender,60);
                }
                function consumePacket(packet){
                    if(packet?.error)throw Error(JSON.stringify(packet.error));
                    if(packet?.usage)lastUsage=packet.usage;
                    const choice=packet?.choices?.[0];
                    if(choice?.finish_reason)finishReason=choice.finish_reason;
                    const output=completionContent(choice?.delta?.content??choice?.message?.content);
                    const thinking=completionReasoning(choice?.delta)||completionReasoning(choice?.message);
                    accumulated+=output;
                    reasoningText+=thinking;
                    if(doStream&&(output||thinking))scheduleStreamRender();
                }
                if(doStream){
                    try{
                        streamComplete=await readReplyStream(response.body,consumePacket);
                    }catch(error){
                        if(!splitStoryReply(accumulated).text.trim()||regenerate)throw error;
                        streamError=error;
                    }
                }else{
                    lastUsage=null;
                    consumePacket(await response.json());
                }
                flushStreamRender(true);
                const parsed=splitStoryReply(accumulated);
                const reasoning=MULTIVERSE_REPLY_PARSER.combineReasoning(reasoningText,parsed.reasoning);
                const result=replyContent(parsed.text);
                if(!result.body.trim()){
                    failedReasoning=reasoning;
                    throw Error(finishReason==='length'?
                        'The model reached the output limit before writing a story reply. '+(usesNanoGPT(connection)?
                            'Lower reasoning effort in Story settings or increase Max Response Length under Sampling.':
                            'Increase Max Response Length under Sampling.'):
                        reasoning?'The model returned only Thinking. Retry to get a story reply':'The model returned no story reply');
                }
                const missingEnd=doStream&&!streamComplete&&!finishReason;
                if(regenerate&&missingEnd&&usesNanoGPT(connection))throw Error('The stream ended before the replacement reply finished');
                const streamWarning=finishReason==='length'?'Reply reached its output limit. Use Continue to finish it.':
                    (streamError||missingEnd)?'Reply may have been cut off. Use Continue to finish it.':'';
                const replyNotice=streamWarning;
                if(streamError)console.warn('Reply stream interrupted:',streamError);
                if(!state.threads.includes(thread))return;
                if(reply){
                    MULTIVERSE_REPLY_VERSIONS.add(reply,{
                        text:result.text,reasoning:reasoning||undefined,castParts:result.parts?.length?result.parts:undefined
                    });
                    thread.updatedAt=replyActivityAt;
                    invalidateChangedReply(thread,reply,originalText);
                }else{
                    const message={role:'assistant',text:result.text,mid:genId()};
                    if(reasoning)message.reasoning=reasoning;
                    if(continuation){message.continuation=true;thread.updatedAt=replyActivityAt;}
                    if(result.parts?.length)message.castParts=result.parts;
                    thread.history.push(message);
                }
                streamPainting=false;
                await saveState();completed=!streamWarning;
                // Swap in the finished message without rebuilding the whole conversation.
                finalizeStreamedMessage(thread,reply,group);
                if(activeThread()===thread){
                    if(replyNotice){
                        const message=reply||thread.history.at(-1);
                        const finished=win.querySelector(`.msg-group[data-message-id="${CSS.escape(message.mid)}"] .chat-message-content`);
                        if(finished){
                            const follow=chatNearBottom(win);
                            const notice=document.createElement('p');
                            notice.className='setting-note status-warning';
                            notice.setAttribute('role','status');
                            notice.textContent=replyNotice;
                            finished.after(notice);
                            if(follow)scrollToBottom();
                        }
                        setStatus(replyNotice,'status-warning');
                    }
                    refreshUsage(request.estimated);
                    if(reply)renderPinnedFactsEditor();
                    if(reply||continuation)renderThreads();
                }
            }catch(e){
                streamPainting=false;
                if(activeThread()===thread){
                    if(reply){
                        if(content?.isConnected)paintChatMessageContent(content,thread,reply);
                        alert('Regeneration failed: '+e.message+'. The original reply was kept.');
                    }else if(continuation){
                        group?.remove();
                        alert('Continue failed: '+e.message+'. The previous reply was kept.');
                    }else if(group?.parentElement===win){
                        const failure='Request failed: '+e.message+' (your message is in this story).';
                        paintChatMessageContent(content,thread,{role:'assistant',text:failure,reasoning:failedReasoning,castParts:cast.length>1?[{text:failure}]:undefined});
                        if(pendingUser?.role==='user'){
                            const retry=document.createElement('button');
                            retry.type='button';retry.className='setting-btn secondary';retry.textContent='Retry reply';
                            retry.onclick=()=>{
                                if(generatingThread||activeThread()!==thread||thread.history.at(-1)!==pendingUser)return;
                                group.remove();
                                runStream(thread,text);
                            };
                            group.appendChild(retry);
                        }
                    }else alert(e.message);
                }
                console.error(e);
            }
            finally{streamPainting=false;generatingThread=null;sendButton.disabled=false;updateSendButtonMode();}
            if(thread===activeThread())storyPeople.refresh(completed?thread:null);
            if(completed&&!reply)window.multiverseVoice?.onReply(thread,thread.history.at(-1));
            if(completed&&config.autoSummaries)summariseOlder(thread).catch(e=>console.error(e));
        }
        // Replace the temporary streaming bubble with the fully rendered saved message (avatar, actions,
        // expression image) -- touching only that message. Any unexpected DOM state falls back to a full
        // rebuild, so correctness never depends on the shortcut.
        function finalizeStreamedMessage(thread,reply,streamGroup){
            if(activeThread()!==thread)return;
            const win=document.getElementById('chat-window');
            const follow=chatNearBottom(win);
            try{
                if(reply){
                    // The reply changed in place: re-render just that entry at its existing position.
                    const idx=thread.history.indexOf(reply);
                    const groups=Array.from(win.children).filter(c=>c.classList.contains('msg-group'));
                    const old=groups[idx];
                    if(idx<0||!old||groups.length!==thread.history.length)return displayChat({preserveScroll:true});
                    const stage=document.createElement('div');
                    renderChatMessage(stage,thread,reply,idx);
                    const thinking=stage.querySelector('.chat-reasoning');
                    if(thinking)thinking.open=old.querySelector('.chat-reasoning')?.open===true;
                    old.replaceWith(stage.firstElementChild);
                }else{
                    if(!streamGroup||streamGroup.parentElement!==win)return displayChat({preserveScroll:true});
                    const groups=Array.from(win.children).filter(c=>c.classList.contains('msg-group'));
                    // Streaming placeholder + prior messages must equal the saved history exactly.
                    if(groups.length!==thread.history.length||groups[groups.length-1]!==streamGroup)return displayChat({preserveScroll:true});
                    const last=thread.history.length-1,stage=document.createElement('div');
                    renderChatMessage(stage,thread,thread.history[last],last);
                    const thinking=stage.querySelector('.chat-reasoning');
                    if(thinking)thinking.open=streamGroup.querySelector('.chat-reasoning')?.open===true;
                    streamGroup.replaceWith(stage.firstElementChild);
                }
                if(follow)scrollToBottom();
                updateSendButtonMode();
            }catch(e){
                console.warn('Incremental render failed; rebuilding chat',e);
                displayChat({preserveScroll:true});
            }
        }
        function exportBackup(){
            const data={format:'multiverse-backup-v2',savedAt:new Date().toISOString(),state:appSnapshot(),config:{...config,apiKey:undefined}};
            const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);
            const a=document.createElement('a');a.href=url;a.download='multiverse-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }
        async function importBackup(file){if(!file)return;
            try{const parsed=JSON.parse(await file.text());const candidate=parsed.format==='multiverse-backup-v2'?parsed.state:parsed;
                if(!validSnapshot(candidate))throw Error('Not a valid Multiverse backup');
                if(!storyLoadComplete)throw Error('Wait for the portable story store to finish loading.');
                if(!confirm('Apply this backup to the current portable installation? It will replace the characters, stories and chat history. Export any data you want to keep first.'))return;
                if(!await verifyPortableStore())throw Error('The portable story store is unavailable or changed. Reload the page.');
                storyWritesReady=true;recoveryNeedsConfirmation=false;
                applySnapshot(candidate);const saved=await saveState();loadPersonaUI();renderLibrary();renderThreads();
                const firstStory=state.threads.find(thread=>!thread.charId||state.characters[thread.charId]);
                state.activeThreadId=firstStory?.id||null;state.activeCharId=firstStory?.charId||null;
                if(state.activeThreadId)selectThread(state.activeThreadId);else{displayChat();renderPinnedFactsEditor();}
                alert(saved?'Backup saved to this portable installation.':'Backup loaded. See the storage status before closing this page.');
            }catch(e){alert('Import failed: '+e.message);}
        }

        document.getElementById('json-import').onchange=handleJsonImport;
        document.getElementById('avatar-import').onchange=handleAvatarImport;
        document.getElementById('edit-avatar-change-btn').onclick=()=>document.getElementById('edit-avatar-input').click();
        document.getElementById('edit-avatar-recrop-btn').onclick=async ()=>{ if(!editCharAvatar||editCharAvatar==='none')return alert('This character does not have a portrait yet. Choose a portrait first.'); await openAvatarCropper(editCharAvatar,(cropped)=>{ editCharAvatar=cropped; document.getElementById('edit-avatar-preview').src=safeUrl(cropped); },{title:'Re-crop character portrait',mode:'portrait45'}); };
        document.getElementById('edit-avatar-input').onchange=(e)=>{ const file=e.target.files?.[0]; if(!file)return; const reader=new FileReader(); reader.onload=async (ev)=>{ await openAvatarCropper(ev.target.result,(cropped)=>{ editCharAvatar=cropped; document.getElementById('edit-avatar-preview').src=safeUrl(cropped); renderSceneReferenceEditor(); },{title:'Crop character portrait',mode:'portrait45'}); }; reader.readAsDataURL(file); e.target.value=''; };
        document.getElementById('edit-scene-reference-crop').onclick=async event=>{
            const id=state.editingCharId;
            if(!state.characters[id]||!editCharAvatar||editCharAvatar==='none')return;
            const button=event.currentTarget, status=document.getElementById('edit-scene-reference-status');
            button.disabled=true;
            try{
                const avatar=await comfyAvatarBase64({avatar:editCharAvatar});
                if(state.editingCharId!==id)return;
                await openAvatarCropper(avatar,crop=>{
                    if(state.editingCharId!==id)return;
                    editSceneReference=crop;
                    renderSceneReferenceEditor();
                    status.textContent='Face crop ready. Select Save Changes.';
                },{title:'Crop scene face reference',mode:'square',maxZoom:500,zoom:2,panY:0.6});
            }catch(error){
                if(state.editingCharId===id)status.textContent='Could not open crop: '+error.message;
            }finally{
                if(state.editingCharId===id)renderSceneReferenceEditor();
            }
        };
        document.getElementById('edit-scene-reference-remove').onclick=()=>{
            editSceneReference='';
            renderSceneReferenceEditor();
            document.getElementById('edit-scene-reference-status').textContent='Profile picture selected for scene images. Select Save Changes.';
        };

        setupMultiverseEmojiPicker();

        setupMultiverseNoteDialogs({
            state, genId, activeThread, syncAuthorNoteModalFromThread, saveAuthorNoteFromElements,
            saveState:()=>saveState(), saveFailureMessage:()=>'Could not confirm the save. Check the settings or try again.'
        });
        setupMultiverseStorySettings({
            activeThread, selectedStoryModel, usesNanoGPT, updateReasoningEffortOptions, storyCast, selectedCastIds,
            PROMPT_PRESETS, presetById, storyReplyLanguage, fillStoryModelPicker, renderCastOptions, makeCastBranch,
            validReasoningEffort, selectThread, renderThreads, setStatus, renderStoryModel, saveStorySettings,
            getConfig:()=>config, isGenerating:thread=>generatingThread===thread
        });
        (()=>{
            const menu=document.getElementById('composer-options');
            const summary=menu.querySelector('summary');
            function closeMenu(){
                if(!menu.open)return;
                const restoreFocus=menu.contains(document.activeElement);
                menu.open=false;
                if(restoreFocus)summary.focus();
            }
            menu.addEventListener('click',event=>{if(event.target.closest('button'))closeMenu();});
            document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))menu.open=false;});
            document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMenu();});

            if(!CSS.supports('field-sizing','content')){
                const input=document.getElementById('user-input');
                if(typeof ResizeObserver==='function'){
                    let previousWidth;
                    new ResizeObserver(([entry])=>{
                        const {width}=entry.contentRect;
                        if(width===previousWidth)return;
                        previousWidth=width;
                        resizeComposerInput();
                    }).observe(input.parentElement);
                }else window.addEventListener('resize',resizeComposerInput);
            }
        })();
        document.getElementById('user-input').addEventListener('input',updateSendButtonMode);
        document.getElementById('send-btn').onclick=()=>sendMessage();
        document.getElementById('text-back-btn').onclick=()=>sendMessage({asText:true});
        document.getElementById('composer-player-draft').onclick=draftPlayerReply;
        document.getElementById('new-thread-btn').onclick=()=>createNewThread();
        document.getElementById('auto-mem-btn').onclick=autoRemember;
        document.getElementById('import-lore-btn').onclick=()=>document.getElementById('lore-import-file').click();
        document.getElementById('lore-import-file').onchange=async e=>{await importStandaloneLore(e.target.files[0]);e.target.value='';};
        setupPinnedFactsEditor();
        document.getElementById('memory-backfill').onclick=()=>summariseOlder(activeThread(),true);
        document.getElementById('memory-compact')?.addEventListener('click',compactActiveSummary);
        document.getElementById('memory-backup-summary')?.addEventListener('click',backupActiveSummary);
        const summaryRecoveryInput=document.getElementById('memory-recovery-file');
        document.getElementById('memory-recover-summary')?.addEventListener('click',()=>summaryRecoveryInput?.click());
        summaryRecoveryInput?.addEventListener('change',event=>{
            const file=event.target.files[0];
            event.target.value='';
            void applySummaryRecoveryFile(file);
        });
        document.getElementById('memory-auto-compact')?.addEventListener('change',async event=>{
            const thread=activeThread();
            if(!thread)return;
            thread.autoCompactSummary=event.target.checked;
            if(!await saveState()&&activeThread()===thread)setMemoryStatus('Compaction setting updated here. Story save unconfirmed.');
        });
        const memoryOutputSlider=document.getElementById('memory-summary-output-limit');
        const memoryOutputValue=document.getElementById('memory-summary-output-value');
        if(memoryOutputSlider&&memoryOutputValue){
            const syncStatus=document.getElementById('memory-summary-output-status');
            applyMemorySummaryOutputLimit(memorySummaryOutputLimit(),false);
            // Dragging changes only the local draft; one server save when released.
            memoryOutputSlider.addEventListener('input',()=>{
                applyMemorySummaryOutputLimit(memoryOutputSlider.value);
                if(syncStatus)syncStatus.textContent='Not yet synced — release the slider to save to Windows Portable.';
            });
            memoryOutputSlider.addEventListener('change',async()=>{
                applyMemorySummaryOutputLimit(memoryOutputSlider.value);
                if(!galleryConnected){
                    if(syncStatus)syncStatus.textContent='Saved in this browser. Start/reconnect Windows Portable to sync it.';
                    return;
                }
                memoryOutputSlider.disabled=true;
                if(syncStatus)syncStatus.textContent='Saving memory limit to Windows Portable…';
                try{
                    await saveServerConnectionSettings();
                    if(syncStatus)syncStatus.textContent='Saved to Windows Portable settings.';
                }catch(e){
                    if(syncStatus)syncStatus.textContent='Windows Portable sync failed: '+e.message+'. Value kept in this browser.';
                }finally{memoryOutputSlider.disabled=false;}
            });
        }
        document.getElementById('cfg-save').onclick=async()=>{
            try{
                readSettingsUI(); await saveState();
                if(galleryConnected){
                    await saveServerConnectionSettings();
                    setStatus('AI settings saved to browser and portable.','status-good');
                }else{
                    setStatus('Saved locally. Connect the gallery service to save API settings to portable.','status-warning');
                    document.getElementById('cfg-server-status').textContent='Not connected to port 5003; settings were not saved on portable.';
                }
            }catch(e){setStatus('Settings: '+e.message,'status-warning');document.getElementById('cfg-server-status').textContent='Save failed: '+e.message;}
        };
        document.getElementById('cfg-server-load').onclick=async()=>{
            try{await loadServerConnectionSettings();}
            catch(e){document.getElementById('cfg-server-status').textContent='Could not restore from portable: '+e.message;}
        };
        providerField.onchange=()=>{
            const preset=PORTABLE_PROVIDER_PRESETS[providerField.value];
            const sameProvider=providerField.value===config.provider;
            const base=document.getElementById('cfg-base');
            base.value=sameProvider?config.baseUrl:(preset?.url||'');
            document.getElementById('cfg-model').value=sameProvider?config.model:'';
            document.getElementById('cfg-key').value=sameProvider?config.apiKey:'';
            credentialUrl=base.value;
            closeModelPicker();
            document.getElementById('model-options').replaceChildren();
            document.getElementById('model-picker-scope').value='included';
            renderProviderHelp();
        };
        document.getElementById('cfg-base').addEventListener('change',event=>{
            const newUrl=event.target.value.trim().replace(/\/+$/,'');
            if(credentialUrl.trim().replace(/\/+$/,'')!==newUrl){
                document.getElementById('cfg-key').value='';
                document.getElementById('model-options').replaceChildren();
                closeModelPicker();
            }
            credentialUrl=newUrl;
        });
        modelPicker.bindControls();
        document.getElementById('cfg-test').onclick=testChatApi;
        document.getElementById('export-backup').onclick=exportBackup;
        document.getElementById('download-legacy').onclick=downloadLegacyRecovery;
        document.getElementById('import-backup').onclick=()=>document.getElementById('backup-file').click();
        document.getElementById('backup-file').onchange=e=>importBackup(e.target.files[0]);
        document.getElementById('clear-thread-btn').onclick=async()=>{
            const thread=activeThread();if(!thread||thread===generatingThread)return;
            if(!confirm('Permanently clear this story history and its summaries? Export a backup first.'))return;
            flagRememberedFacts(thread,thread.history);
            thread.history=[];delete thread.people;thread.memorySummaries=[];thread.memoryCheckpoints=[];await saveState();displayChat();renderMemoryPanel();
        };
        document.getElementById('user-input').onkeypress=e=>{if(window.innerWidth>800 && e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendMessage();}};

        const workspace=createMultiverseWorkspaceNavigation({
            activeThread, openStoryHistory, openCharacterPicker, closeCharacterHome,
            onOpenPanel(id){
                if(id==='memory-panel'){renderMemoryPanel();vectorStatusRefresh();}
                if(id==='ai-panel' && document.getElementById('cfg-provider').value==='nano' && modelPicker.isInitialRequest())fetchModels();
                if(id==='sampling-panel')loadSamplingUI();
                if(id==='appearance-panel')loadAppearanceUI();
                if(id==='voice-panel')window.multiverseVoice?.loadSettings();
                if(id==='gallery-panel')galleryRender();
                if(id==='expressions-panel')expressionRender();
            }
        });
        function setMobileView(view){workspace.setMobileView(view);}
        function openWorkspaceTab(id){workspace.openWorkspaceTab(id);}
        function closeWorkspacePanel(){workspace.closeWorkspacePanel();}
        const {loadAppearanceUI}=createMultiverseAppearance({
            read:key=>safeGet(localStore,key),write:(key,value)=>safeSet(localStore,key,value)
        });

        function updateReasoningEffortOptions(select,model,value){
            for(const option of select.options){
                const unsupported=option.value!==''&&!validReasoningEffort(option.value,model);
                option.disabled=unsupported;
                option.hidden=unsupported;
            }
            select.value=validReasoningEffort(value,model)||'';
        }
        const rpReasoningSelect=document.getElementById('sampling-reasoning-effort');
        const showThinking=document.getElementById('sampling-show-thinking');
        const SHOW_THINKING_KEY='multiverse_show_thinking';
        function applyThinkingVisibility(){
            document.documentElement.classList.toggle('hide-chat-thinking',!showThinking.checked);
            if(!showThinking.checked){
                for(const panel of document.querySelectorAll('details.chat-reasoning[open]'))panel.open=false;
            }
        }
        showThinking.checked=safeGet(localStore,SHOW_THINKING_KEY)!=='false';
        applyThinkingVisibility();
        showThinking.addEventListener('change',async()=>{
            const desired=showThinking.checked;
            const previous=safeGet(localStore,SHOW_THINKING_KEY)!=='false';
            showThinking.disabled=true;
            try{
                if(!await syncSharedModelPreferences({showThinking:desired})){
                    safeSet(localStore,SHOW_THINKING_KEY,String(desired));
                    applyThinkingVisibility();
                }
            }catch(_){
                showThinking.checked=previous;
                applyThinkingVisibility();
                document.getElementById('sampling-status').textContent='Could not sync Show thinking. Reconnect and try again.';
            }finally{
                showThinking.disabled=false;
            }
        });
        let sharedPreferencesQueue=Promise.resolve(), unsupportedPreferencesServer=null;
        function syncSharedModelPreferences(change){
            const server=galleryCfg.url;
            const sync=async()=>{
                if(server!==galleryCfg.url||!galleryConnected||server===unsupportedPreferencesServer)return false;
                const options=change?{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(change)}:{};
                let data;
                try{
                    data=await galleryFetch('/api/settings/preferences',{...options,readJSON:true},6000);
                }catch(error){
                    if(error.status!==404&&error.status!==501)throw error;
                    unsupportedPreferencesServer=server;
                    return false;
                }
                if(server!==galleryCfg.url)return false;
                const preferences=data.preferences;
                if(!preferences||typeof preferences!=='object')throw Error('Invalid shared preferences');
                if(Array.isArray(preferences.favourites)&&modelFavourites?.replaceFavourites(preferences.favourites)){
                    renderStoryModel();
                }
                if(typeof preferences.showThinking==='boolean'){
                    showThinking.checked=preferences.showThinking;
                    safeSet(localStore,SHOW_THINKING_KEY,String(preferences.showThinking));
                    applyThinkingVisibility();
                }
                return true;
            };
            const result=sharedPreferencesQueue.then(sync);
            sharedPreferencesQueue=result.catch(()=>{});
            return result;
        }
        let refreshingSharedModelPreferences=false;
        async function refreshSharedModelPreferences(){
            if(document.visibilityState!=='visible'||refreshingSharedModelPreferences)return;
            refreshingSharedModelPreferences=true;
            try{await syncSharedModelPreferences();}catch(_){}
            finally{refreshingSharedModelPreferences=false;}
        }
        window.addEventListener('focus',refreshSharedModelPreferences);
        document.addEventListener('visibilitychange',refreshSharedModelPreferences);
        setInterval(refreshSharedModelPreferences,20000);
        const rpCachingCheckbox=document.getElementById('sampling-prompt-caching');
        const SAMPLER_STORAGE_KEY='multiverse_sampler_by_model_v1';
        let samplerMap={};try{samplerMap=JSON.parse(safeGet(localStore,SAMPLER_STORAGE_KEY)||'{}')}catch(_){samplerMap={}}
        const samplerKey=(provider=config.provider,model=config.model,base=config.baseUrl)=>samplerStorageKey(provider,model,base);
        function samplerForCurrentModel(connection=config){return samplerMap[samplerKey(connection.provider,connection.model,connection.baseUrl)]||freshSampler()}
        function saveSamplerConfig(){safeSet(localStore,SAMPLER_STORAGE_KEY,JSON.stringify(samplerMap));}
        const {
            loadSamplingUI
        }=createMultiverseSamplingUi({
            state, SAMPLING_DEFS, normalizeSamplingValue, samplerForCurrentModel, samplerKey, saveSamplerConfig,
            rpReasoningSelect, usesNanoGPT, updateReasoningEffortOptions, rpCachingCheckbox, MODEL_PRESETS,
            samplerWithPreset, refreshUsage, validReasoningEffort, suggestedPreset, hostLabel:'portable',
            getConfig:()=>config, getSamplerMap:()=>samplerMap, saveState:()=>saveState(),
            isConnected:()=>galleryConnected, saveServerConnectionSettings:()=>saveServerConnectionSettings()
        });

// ---- Independent Character Gallery: IndexedDB offline + optional authenticated portable service ----
const GALLERY_CFG_KEY='multiverse_gallery_connection_v1';
const GALLERY_BUILT_IN_TOKEN='portable-local-only';
const galleryCfgDefault={url:window.location.origin,remember:false};
function loadGalleryConfig(){
    let saved={};try{saved=JSON.parse(safeGet(localStore,GALLERY_CFG_KEY)||'{}')}catch(_){saved={}}
    const cfg={...galleryCfgDefault,...saved,url:window.location.origin};
    cfg.token=GALLERY_BUILT_IN_TOKEN; // Always available, even after browser storage is cleared.
    return cfg;
}
let galleryCfg=loadGalleryConfig();
let galleryConnected=false;
function galleryUrl(path){return galleryCfg.url.replace(/\/+$/,'')+path;}
function galleryHeaders(extra={}){return {'X-Gallery-Token':galleryCfg.token,...extra};}
function characterMediaName(charId){
    const name=state.characters[charId]?.name?.normalize('NFC').trim();
    if(!name)throw Error('Select a named character first');
    const stem=name.replace(/[\x00-\x1f/\\<>:"|?*]/g,'').trim().replace(/[ .]+$/,'');
    if(stem&&name.replace(/[ .]+$/,'')===stem&&[...name].length<=100&&new TextEncoder().encode(stem).length<=255)return stem;
    const id=encodeURIComponent(charId).slice(0,64);
    const limit=Math.min(97-id.length,Math.floor((252-id.length)/4));
    const prefix=[...(stem||'Character')].slice(0,limit).join('').trim();
    return prefix+' ['+id+']';
}
function galleryCharacterPath(charId){return '/api/gallery/'+encodeURIComponent(characterMediaName(charId));}
async function ensureCharacterMediaFolder(charId){
    const character=characterMediaName(charId);
    return (await galleryFetch('/api/imagegen/character-folder',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({character})
    })).json();
}
async function galleryFetch(path,{readJSON=false,...options}={},timeoutMs=15000){
    const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),timeoutMs);
    try{
        const resp=await fetch(galleryUrl(path),{...options,headers:galleryHeaders(options.headers||{}),signal:ctl.signal});
        if(!resp.ok){let reason='';try{reason=(await resp.json()).error||''}catch(_){}const error=Error(reason||'HTTP '+resp.status);error.status=resp.status;throw error;}
        return readJSON?await resp.json():resp;
    }finally{clearTimeout(timeout)}
}
// Semantic recall is optional and never replaces rolling memory or the existing lorebook.
const {vectorStatusRefresh, vectorUISetup, addSemanticRecall}=createMultiverseSemanticRecall({
    portable:true, safeGet, safeSet, localStore, galleryFetch:(...args)=>galleryFetch(...args),
    activeThread, storyMessageText, semanticRecallBudget, insertSemanticRecall, showLoreDiagnostics
});

const {
    greetingInfo, greetingStopPreview, greetingLoadEditor, greetingInsertCard, greetingUploadForCharacter
}=createMultiverseGreetingVideo({
    characterMediaName, state, activeThread, displayChat, serverLabel:'the portable server',
    galleryFetch:(...args)=>galleryFetch(...args), saveState:()=>saveState()
});

// The unified portable host serves stories, Gallery, and connection settings.
async function saveServerConnectionSettings(){
    if(!galleryCfg.token || !galleryCfg.url || !galleryConnected)throw Error('Connect to the gallery service first');
    const storeKey=document.getElementById('cfg-server-store-key').checked;
    // Store the global summariser limit in a reserved sampling record, which the
    // existing Windows portable settings endpoint already persists and validates.
    const samplingForServer={...samplerMap,[MEMORY_SUMMARY_SERVER_KEY]:{outputTokens:memorySummaryOutputLimit()}};
    const payload={config:{...config},maxTokens:state.maxTokens,sampling:samplingForServer,saveApiKey:storeKey};
    const data=await (await galleryFetch('/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})).json();
    if(!data.saved)throw Error('Server did not confirm the save');
    samplerMap[MEMORY_SUMMARY_SERVER_KEY]={outputTokens:memorySummaryOutputLimit()};
    saveSamplerConfig();
    document.getElementById('cfg-server-status').textContent='Saved to portable · '+(data.apiKeyStored?'API key included (private file)':'API key not stored')+'.';
    return data;
}
async function loadServerConnectionSettings(){
    if(!galleryCfg.token || !galleryCfg.url)throw Error('Connect to the gallery service first');
    const data=await (await galleryFetch('/api/settings')).json();
    if(!data.saved){
        document.getElementById('cfg-server-status').textContent='No server settings saved yet. Choose your API/model and press Save settings.';
        const memoryStatus=document.getElementById('memory-summary-output-status');
        if(memoryStatus)memoryStatus.textContent='Set the slider and release it to save to Windows Portable.';
        return false;
    }
    if(!data.config||typeof data.config!=='object')throw Error('Invalid settings from portable');
    // Preserve browser-only preferences and any browser API key if the server did not store one.
    const serverConfig=data.config;
    const sameConnection=serverConfig.provider===config.provider&&serverConfig.baseUrl===config.baseUrl;
    const browserKey=sameConnection?config.apiKey:'';
    config={...config,...serverConfig,saveUrl:window.location.origin,apiKey:serverConfig.apiKey||browserKey};
    if(Number.isInteger(data.maxTokens) && data.maxTokens>=128 && data.maxTokens<=32768)state.maxTokens=data.maxTokens;
    let legacyMemoryNeedsSync=false;
    const memoryStatus=document.getElementById('memory-summary-output-status');
    if(data.sampling && typeof data.sampling==='object' && !Array.isArray(data.sampling)){
        const savedLimit=data.sampling[MEMORY_SUMMARY_SERVER_KEY]?.outputTokens;
        if(validMemorySummaryLimit(savedLimit)){
            applyMemorySummaryOutputLimit(savedLimit);
            if(memoryStatus)memoryStatus.textContent='Loaded from Windows Portable settings.';
        }else{
            legacyMemoryNeedsSync=safeGet(localStore,MEMORY_SUMMARY_OUTPUT_KEY)!==null;
            if(memoryStatus)memoryStatus.textContent=legacyMemoryNeedsSync?'Migrating previous slider value to portable settings…':'Adjust slider to save this setting in portable settings.';
        }
        samplerMap=data.sampling;
        saveSamplerConfig();
    }
    document.getElementById('cfg-server-store-key').checked=!!data.apiKeyStored;
    saveConfig(); loadSettingsUI(); loadSamplingUI(); refreshUsage();
    document.getElementById('cfg-server-status').textContent='Restored from portable · '+(data.apiKeyStored?'API key restored':'API key not stored; enter it on this browser')+'.';
    if(legacyMemoryNeedsSync){
        try{
            await saveServerConnectionSettings();
            if(memoryStatus)memoryStatus.textContent='Previous slider value migrated to Windows Portable.';
        }catch(err){
            if(memoryStatus)memoryStatus.textContent='Could not migrate slider: '+err.message+'. It remains saved in this browser.';
        }
    }
    return true;
}
const {
    galleryDb, galleryNotice, galleryRender, galleryToggleRail, bindGalleryControls, bindGalleryRail
}=createMultiverseGallery({
    portable:true, state, activeThread, genId, isConnected:()=>galleryConnected,
    disconnect:()=>{galleryConnected=false;}, galleryTestConnection,
    galleryFetch:(...args)=>galleryFetch(...args), galleryCharacterPath, characterMediaName,
    saveState:()=>saveState(), displayChat, selectCharacter, openAvatarCropper, openWorkspaceTab
});

function gallerySaveConfig(){
    // The key is bundled in this HTML, so local browser storage isn't needed for it.
    safeSet(localStore,GALLERY_CFG_KEY,JSON.stringify({url:galleryCfg.url}));
    try{sessionStore?.removeItem('multiverse_gallery_token');localStore?.removeItem('multiverse_gallery_saved_token')}catch(_){}
}
function galleryLoadSettings(){
    document.getElementById('gallery-server-url').value=galleryCfg.url;
    document.getElementById('gallery-server-token').value=galleryCfg.token;
    document.getElementById('gallery-remember-token').checked=galleryCfg.remember;
}
async function galleryTestConnection(){
    galleryCfg.url=window.location.origin;
    galleryCfg.token=GALLERY_BUILT_IN_TOKEN;
    galleryCfg.remember=false;
    if(!/^https?:\/\//i.test(galleryCfg.url))return galleryNotice('Enter a valid http:// or https:// gallery URL');
    if(!galleryCfg.token)return galleryNotice('Enter the gallery access key printed by the portable service');
    gallerySaveConfig();galleryNotice('Connecting to portable gallery…');
    try{
        const info=await (await galleryFetch('/health')).json();
        if(!info.ok)throw Error('Unexpected gallery server response');
        galleryConnected=true;galleryNotice('Connected to the portable Gallery. Media is saved in Data/char on this PC.');
        document.dispatchEvent(new Event('multiverse-gallery-connected'));
        expressionResetRemoteCache();
        if(state.activeCharId)expressionLoadPack(state.activeCharId).then(()=>{if(state.activeCharId)displayChat({preserveScroll:true});}).catch(e=>console.warn('Expression pack unavailable',e));
        void syncSharedModelPreferences({initial:{
        favourites:modelFavourites?.getFavourites()||[],
        showThinking:safeGet(localStore,SHOW_THINKING_KEY)!=='false'
    }}).catch(()=>{});
    try{await loadServerConnectionSettings();}catch(settingsError){
            document.getElementById('cfg-server-status').textContent='Portable server settings unavailable: '+settingsError.message;
        }
    }catch(e){galleryConnected=false;galleryNotice('portable gallery unavailable: '+e.message+'. Browser-only images are not shared.');}
    await galleryRender();
}
function gallerySetup(){
    galleryLoadSettings();
    if(galleryCfg.url && galleryCfg.token)galleryTestConnection();
    bindGalleryControls();
}
bindGalleryRail();
const {
    expressionResetRemoteCache, expressionLoadPack, expressionApplyToImage, expressionRender,
    expressionMessage, expressionImportZip
}=createMultiverseCharacterExpressions({
    characterMediaName, state, displayChat, isConnected:()=>galleryConnected, hostLabel:'portable',
    serverLabel:'the portable server', galleryFetch:(...args)=>galleryFetch(...args),
    saveState:()=>saveState()
});


vectorUISetup();
initApp().then(()=>gallerySetup()).catch(e=>{
            console.error('Multiverse startup error',e);
            gallerySetup();
            setStatus('Could not load saved story: '+e.message,'status-warning');
        });
    
