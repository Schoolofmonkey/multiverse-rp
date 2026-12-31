// Maintain the Linux copy. Run node tools/check_dialogs.cjs --sync to refresh Windows.
function setupMultiverseNoteDialogs({
    state, genId, activeThread, syncAuthorNoteModalFromThread, saveAuthorNoteFromElements, saveState, saveFailureMessage
}){
    // Global note tabs live in the application snapshot, outside every character/story.
    // No note text is ever added to prompt-building, lorebook activation or summaries.
    const modal=document.getElementById('global-notes-modal');
    const input=document.getElementById('global-notes-text');
    const status=document.getElementById('global-notes-status');
    const tabs=document.getElementById('global-notes-tabs');
    const addToAuthorNote=document.getElementById('global-notes-add-to-author-note');
    let draft=[], activeId=null;
    function refreshAddToAuthorNote(){
        addToAuthorNote.disabled=!activeThread()||!input.value.trim();
    }
    const newNote=(title='New note')=>({id:genId(),title,body:''});
    const active=()=>draft.find(n=>n.id===activeId);
    function capture(){const note=active();if(note)note.body=input.value;}
    function showTab(id){
        capture();activeId=id;
        const note=active(); if(!note)return;
        input.value=note.body;
        input.setAttribute('aria-label','Note: '+note.title);
        drawTabs();
        refreshAddToAuthorNote();
    }
    function drawTabs(){
        tabs.replaceChildren();
        for(const note of draft){
            const button=document.createElement('button');button.type='button';button.role='tab';
            button.textContent=note.title;button.title=note.title;
            button.setAttribute('aria-selected',String(note.id===activeId));
            button.addEventListener('click',()=>showTab(note.id));tabs.appendChild(button);
        }
        const add=document.createElement('button');add.type='button';add.className='notes-add-tab';
        add.textContent='＋';add.title='Add a new note';add.setAttribute('aria-label','Add new note');
        add.addEventListener('click',()=>{
            if(draft.length>=100){status.textContent='Maximum 100 notes';return;}
            const note=newNote('Note '+(draft.length+1));draft.push(note);showTab(note.id);input.focus();status.textContent='Unsaved changes';
        });tabs.appendChild(add);
    }
    function close(){modal.classList.add('hidden');}
    const authorNoteModal=document.getElementById('author-note-modal');
    const authorNoteInput=document.getElementById('author-note-modal-text');
    const authorNoteSave=document.getElementById('author-note-modal-save');
    const authorNoteStatus=document.getElementById('author-note-modal-save-status');

    let noteCopyStory=null;
    function closeAuthorNoteModal(){
        authorNoteModal.classList.add('hidden');
        if(!noteCopyStory)return;
        noteCopyStory=null;
        modal.classList.remove('hidden');
        refreshAddToAuthorNote();
        (addToAuthorNote.disabled ? input : addToAuthorNote).focus();
    }
    function openAuthorNoteModal(thread){
        syncAuthorNoteModalFromThread(thread);
        authorNoteModal.classList.remove('hidden');
        authorNoteInput.focus();
    }
    document.getElementById('composer-author-note').addEventListener('click',()=>{
        const thread=activeThread();
        if(!thread){alert('Open a story before editing its Author\'s Note.');return;}
        openAuthorNoteModal(thread);
    });
    addToAuthorNote.addEventListener('click',()=>{
        const thread=activeThread();
        const noteText=input.value.trim();
        if(!thread||!noteText)return;

        noteCopyStory=thread;
        close();
        openAuthorNoteModal(thread);
        const existing=authorNoteInput.value.trimEnd();
        if(`\n\n${existing.trimStart()}\n\n`.includes(`\n\n${noteText}\n\n`)){
            authorNoteStatus.textContent="This text is already in the Author's Note.";
        }else{
            authorNoteInput.value=existing ? `${existing}\n\n${noteText}` : noteText;
            authorNoteStatus.textContent="Review the added text, then save this story's Author's Note.";
        }
        authorNoteInput.setSelectionRange(authorNoteInput.value.length,authorNoteInput.value.length);
    });
    document.getElementById('composer-global-notes').addEventListener('click',()=>{
        draft=JSON.parse(JSON.stringify(state.globalNoteTabs || []));
        if(!draft.length)draft=[newNote('Notes 1')];
        activeId=draft[0].id;input.value=draft[0].body||'';
        status.textContent='';
        drawTabs();
        refreshAddToAuthorNote();
        modal.classList.remove('hidden');
        input.focus();
    });
    document.getElementById('global-notes-rename').addEventListener('click',()=>{
        const note=active();if(!note)return;
        const name=prompt('Name this note:',note.title);
        if(name===null)return;
        if(!name.trim()){status.textContent='Please enter a title';return;}
        note.title=name.trim().slice(0,80);drawTabs();input.setAttribute('aria-label','Note: '+note.title);status.textContent='Unsaved changes';
    });
    document.getElementById('global-notes-delete').addEventListener('click',()=>{
        const note=active();if(!note)return;
        if(!confirm('Delete the note "'+note.title+'"? This will remove its text when you save.'))return;
        draft=draft.filter(n=>n.id!==note.id);
        if(!draft.length)draft=[newNote('Notes 1')];
        activeId=null;showTab(draft[0].id);status.textContent='Unsaved changes';
    });
    input.addEventListener('input',()=>{
        status.textContent='Unsaved changes';
        refreshAddToAuthorNote();
    });
    document.getElementById('global-notes-close').addEventListener('click',close);
    document.getElementById('global-notes-cancel').addEventListener('click',close);
    modal.addEventListener('click',e=>{if(e.target===modal)close();});
    document.getElementById('global-notes-save').addEventListener('click',async()=>{
        capture();
        state.globalNoteTabs=JSON.parse(JSON.stringify(draft));
        // Legacy field stays empty; note bodies are only in globalNoteTabs going forward.
        state.globalNotes='';
        status.textContent='Saving…';
        const saved=await saveState();
        status.textContent=saved?'Saved to server':'Could not confirm server save. Browser recovery may have a copy.';
        if(saved)close();
    });
    document.getElementById('author-note-modal-close').addEventListener('click',closeAuthorNoteModal);
    document.getElementById('author-note-modal-cancel').addEventListener('click',closeAuthorNoteModal);
    authorNoteModal.addEventListener('click',e=>{if(e.target===authorNoteModal)closeAuthorNoteModal();});
    authorNoteSave.addEventListener('click',async()=>{
        if(noteCopyStory&&activeThread()!==noteCopyStory){
            closeAuthorNoteModal();
            status.textContent="The active story changed. Choose Add to Author’s Note again.";
            return;
        }
        authorNoteSave.disabled=true;
        try{
            const saved=await saveAuthorNoteFromElements('author-note-modal-text','author-note-modal-frequency','author-note-modal-enabled');
            if(saved)closeAuthorNoteModal();
            else authorNoteStatus.textContent=saveFailureMessage();
        }finally{
            authorNoteSave.disabled=false;
        }
    });
}
