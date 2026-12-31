// Maintain the Linux copy. Run node tools/check_dialogs.cjs --sync to refresh Windows.
function createMultiverseWorkspaceNavigation({
    activeThread, openStoryHistory, openCharacterPicker, closeCharacterHome, onOpenPanel
}){
    // Adaptive layout: mobile navigation shares the exact same engine, state and stories.
    document.getElementById('mobile-purge-story').onclick=()=>document.getElementById('clear-thread-btn').click();
    const mobileViewport=window.matchMedia('(max-width:800px)');
    function adjustMobileInput(){
        document.getElementById('user-input').placeholder=mobileViewport.matches?'Write a message…':'Write a message… (Shift + Enter for a new line)';
    }
    mobileViewport.addEventListener?.('change',adjustMobileInput);
    adjustMobileInput();
    function setMobileView(view){
        if(!['chat','characters','stories'].includes(view))view='chat';
        document.body.dataset.mobileView=view;
        document.getElementById('sidebar').classList.remove('sidebar-open');
        document.querySelectorAll('[data-mobile-tab]').forEach(btn=>{
            const active=btn.dataset.mobileTab===(view==='chat' && document.body.classList.contains('character-home-open')?'characters':view);
            if(active)btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');
        });
    }
    document.querySelectorAll('[data-mobile-tab]').forEach(btn=>btn.addEventListener('click',()=>{
        if(btn.dataset.mobileTab==='settings'){
            openWorkspaceTab('ai-panel');
        }else if(btn.dataset.mobileTab==='stories'){
            closeWorkspacePanel();setMobileView('chat');openStoryHistory();
        }else if(btn.dataset.mobileTab==='characters'){
            closeWorkspacePanel();openCharacterPicker();
        }else{
            closeWorkspacePanel();
            if(btn.dataset.mobileTab==='chat' && activeThread())closeCharacterHome();
            setMobileView(btn.dataset.mobileTab);
        }
    }));
    setMobileView('chat');

    // Workspace tabs
    let activeWorkspaceTab = null;
    function openWorkspaceTab(id){
        if(!document.getElementById(id))return;
        activeWorkspaceTab=id;
        document.getElementById('settings-backdrop').classList.remove('hidden');
        document.getElementById('workspace-panel').classList.remove('hidden');
        document.querySelectorAll('.settings-section').forEach(el=>el.classList.toggle('hidden',el.id!==id));
        document.querySelectorAll('[data-panel-id]').forEach(el=>{
            const active=el.dataset.panelId===id;el.classList.toggle('active',active);el.setAttribute('aria-selected',String(active));
        });
        document.querySelectorAll('[data-open-tab]').forEach(el=>el.classList.toggle('active',el.dataset.openTab===id));
        onOpenPanel(id);
        document.getElementById('drawer-content').scrollTop=0;
    }
    function closeWorkspacePanel(){
        document.getElementById('settings-backdrop').classList.add('hidden');
        document.getElementById('workspace-panel').classList.add('hidden');
        activeWorkspaceTab=null;
        document.querySelectorAll('[data-open-tab]').forEach(el=>el.classList.remove('active'));
    }
    document.querySelectorAll('[data-open-tab]').forEach(el=>el.addEventListener('click',()=>openWorkspaceTab(el.dataset.openTab)));
    document.querySelectorAll('[data-panel-id]').forEach(el=>el.addEventListener('click',()=>openWorkspaceTab(el.dataset.panelId)));
    document.getElementById('open-settings').addEventListener('click',()=>openWorkspaceTab('ai-panel'));
    document.getElementById('close-workspace').addEventListener('click',closeWorkspacePanel);
    document.getElementById('settings-backdrop').addEventListener('click',closeWorkspacePanel);
    document.addEventListener('keydown',event=>{if(event.key==='Escape')closeWorkspacePanel();});
    document.getElementById('sidebar-toggle').addEventListener('click',openCharacterPicker);

    return {setMobileView, openWorkspaceTab, closeWorkspacePanel, currentTab:()=>activeWorkspaceTab};
}
