// Maintain the Linux copy. Run node tools/check_ui_features.cjs --sync to refresh Windows.
function createMultiverseStoryNavigation({
    state, storyCast, storiesByRecency, homeMake, storyListDetails, selectThread, setMobileView,
    createNewThread, showCharacterHome, storyActivityTime, renderThreads, exportSingleStory,
    importSingleStory, deleteThread, saveState
}){
    const storyQuickMenu=document.getElementById('story-quick-menu');
    const storyHistoryOverlay=document.getElementById('story-history-overlay');
    const storyHistorySearch=document.getElementById('story-history-search');
    function closeStoryQuickMenu(){storyQuickMenu.classList.add('hidden');document.getElementById('story-switcher-btn').setAttribute('aria-expanded','false');}
    function positionStoryQuickMenu(){
        const b=document.getElementById('story-switcher-btn').getBoundingClientRect();
        const w=Math.min(370,window.innerWidth-24);
        storyQuickMenu.style.left=Math.max(12,Math.min(window.innerWidth-w-12,b.left))+'px';
        storyQuickMenu.style.top=Math.min(window.innerHeight-120,b.bottom+8)+'px';
    }
    function storyOption(label,detail,callback,kind=''){
        const btn=document.createElement('button');btn.type='button';if(kind)btn.className=kind;
        const strong=document.createElement('span');strong.textContent=label;btn.appendChild(strong);
        if(detail){const d=document.createElement('small');d.textContent=detail;btn.appendChild(d);}
        btn.addEventListener('click',()=>{closeStoryQuickMenu();callback();});
        return btn;
    }
    function toggleStoryQuickMenu(){
        if(!storyQuickMenu.classList.contains('hidden'))return closeStoryQuickMenu();
        const char=state.characters[state.activeCharId];
        if(!char)return;
        storyQuickMenu.replaceChildren();
        const caption=document.createElement('p');caption.className='quick-caption';caption.textContent=char.name+' · Saved stories';storyQuickMenu.appendChild(caption);
        const solo=[],groups=[];
        for(const thread of storiesByRecency(char.id)){
            (storyCast(thread).length>1?groups:solo).push(thread);
        }
        for(const [label,stories] of [['Solo chats',solo],['Multi-character chats',groups]]){
            if(!stories.length)continue;
            storyQuickMenu.append(homeMake('p','quick-caption',label));
            for(const thread of stories.slice(0,12)){
                const detail=storyListDetails(thread,(thread.history||[]).length+' messages');
                const option=storyOption(thread.title||'Untitled story',detail,()=>{selectThread(thread.id);if(window.innerWidth<=800)setMobileView('chat')},thread.id===state.activeThreadId?'active':'');
                storyQuickMenu.append(option);
            }
        }
        storyQuickMenu.appendChild(storyOption('＋ New solo chat','',()=>createNewThread(),'quick-command'));
        if(Object.keys(state.characters).length>1){
            storyQuickMenu.appendChild(storyOption('＋ New multi-character chat','',()=>createNewThread(char.id,true),'quick-command'));
        }
        storyQuickMenu.appendChild(storyOption('▤ Chat History…','Search, rename, export or delete stories',()=>openStoryHistory(),'quick-command'));
        positionStoryQuickMenu();storyQuickMenu.classList.remove('hidden');
        document.getElementById('story-switcher-btn').setAttribute('aria-expanded','true');
    }
    function openStoryHistory(){
        if(!state.activeCharId||!state.characters[state.activeCharId]){showCharacterHome();return;}
        closeStoryQuickMenu();storyHistorySearch.value='';
        document.getElementById('story-history-character').textContent=state.characters[state.activeCharId].name;
        document.getElementById('story-history-backup-menu').classList.add('hidden');
        storyHistoryOverlay.classList.remove('hidden');
        renderStoryHistory();
        document.getElementById('story-history-list').scrollTop=0;
        if(window.innerWidth>800)storyHistorySearch.focus();
    }
    function closeStoryHistory(){storyHistoryOverlay.classList.add('hidden');}
    function storyPrettyDate(thread){
        const time=storyActivityTime(thread);
        return time?new Date(time).toLocaleString():'Saved story';
    }
    function storyExcerpt(thread){
        const history=Array.isArray(thread.history)?thread.history:[];
        const last=history.at(-1);
        if(last?.role==='media')return 'Scene media: '+String(last.media?.name||'Gallery file');
        const text=String(last?.text||last?.content||'');
        return text.replace(/\s+/g,' ').trim().slice(0,240)||'No messages yet';
    }
    function renderStoryHistory(){
        const list=document.getElementById('story-history-list');list.replaceChildren();
        const search=storyHistorySearch.value.trim().toLowerCase();
        const stories=storiesByRecency(state.activeCharId);
        const matching=stories.filter(t=>!search||String(t.title||'').toLowerCase().includes(search)||(t.history||[]).some(m=>String(m.text||m.content||'').toLowerCase().includes(search)));
        if(!matching.length){const empty=document.createElement('p');empty.className='story-history-empty';empty.textContent=search?'No matching stories.':'No stories yet. Choose New Story to begin.';list.appendChild(empty);return;}
        for(const thread of matching){
            const row=document.createElement('article');row.className='story-history-row'+(thread.id===state.activeThreadId?' is-active':'');
            const main=document.createElement('button');main.className='story-history-main';main.type='button';main.title='Open this story';
            const title=document.createElement('strong');title.textContent=thread.title||'Untitled story';
            const date=document.createElement('time');date.textContent=storyListDetails(thread,storyPrettyDate(thread)+' · '+(thread.history||[]).length+' messages');
            const preview=document.createElement('span');preview.className='story-history-preview';preview.textContent=storyExcerpt(thread);
            main.append(title,date,preview);main.addEventListener('click',()=>{selectThread(thread.id);closeStoryHistory();if(window.innerWidth<=800)setMobileView('chat');});
            const actions=document.createElement('div');actions.className='story-history-row-actions';
            const rename=document.createElement('button');rename.type='button';rename.textContent='Rename';rename.title='Rename story';rename.onclick=async()=>{
                const title=prompt('Rename story:',thread.title||'');if(!title||!title.trim()||title.trim()===thread.title)return;
                thread.title=title.trim();if(thread.id===state.activeThreadId){document.getElementById('selected-story-label').textContent=thread.title;document.getElementById('story-context-text').textContent=thread.title;}
                await saveState();renderThreads();renderStoryHistory();
            };
            const download=document.createElement('button');download.type='button';download.textContent='Export';download.title='Export this one story';download.onclick=()=>exportSingleStory(thread);
            const del=document.createElement('button');del.type='button';del.textContent='Delete';del.className='story-history-danger';del.title='Permanently delete story';del.onclick=()=>deleteThread(thread.id);
            actions.append(rename,download,del);row.append(main,actions);list.appendChild(row);
        }
    }
    document.getElementById('story-switcher-btn').addEventListener('click',toggleStoryQuickMenu);
    document.getElementById('story-history-close').addEventListener('click',closeStoryHistory);
    storyHistoryOverlay.addEventListener('click',e=>{if(e.target===storyHistoryOverlay)closeStoryHistory();});
    document.addEventListener('click',e=>{if(!storyQuickMenu.contains(e.target)&&!document.getElementById('story-switcher-btn').contains(e.target))closeStoryQuickMenu();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeStoryQuickMenu();closeStoryHistory();}});
    window.addEventListener('resize',()=>{if(!storyQuickMenu.classList.contains('hidden'))positionStoryQuickMenu();});
    storyHistorySearch.addEventListener('input',renderStoryHistory);
    document.getElementById('story-history-new').onclick=async()=>{closeStoryHistory();await createNewThread();};
    document.getElementById('story-history-import').onclick=()=>document.getElementById('story-import-file').click();
    document.getElementById('story-import-file').onchange=async e=>{await importSingleStory(e.target.files?.[0]);e.target.value='';};

    return {
        closeStoryQuickMenu, openStoryHistory, closeStoryHistory, renderStoryHistory
    };
}
