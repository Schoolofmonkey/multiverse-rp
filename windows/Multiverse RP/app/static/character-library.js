// Maintain the Linux copy. Run node tools/check_ui_features.cjs --sync to refresh Windows.
function createMultiverseCharacterLibrary({
    state, storyCast, setMobileView, createNewThread, selectThread, activeThread, pickerPortrait,
    openCharModal, isGenerating, fallbackPortrait, closeStoryQuickMenu, closeStoryHistory, galleryToggleRail
}){
    // Character-first start and story chooser: only UI state, never saved in story JSON.
    const libraryDetail=document.getElementById('library-detail');
    let libraryDetailId=null,showingGroupLibrary=false;
    function closeCharacterHome(){
        if(libraryDetail.open)libraryDetail.close();
        const wasOpen=document.body.classList.contains('character-home-open');
        document.body.classList.remove('character-home-open');
        document.getElementById('character-home').classList.add('hidden');
        if(wasOpen && window.innerWidth<=800 && document.body.dataset.mobileView==='chat')setMobileView('chat');
    }
    function storyActivityTime(thread){
        return Math.max(0,Date.parse(thread.lastOpenedAt)||0,Date.parse(thread.updatedAt)||0,Date.parse(thread.createdAt)||0);
    }
    function storiesByRecency(charId){
        const stories=charId===undefined?state.threads.slice():state.threads.filter(thread=>thread.charId===charId);
        // Keep the stored array in its original order. Prefer newer insertion
        // for stories that have the same time or no usable legacy timestamp.
        return stories.reverse().sort((a,b)=>storyActivityTime(b)-storyActivityTime(a));
    }
    function recentStoryForCharacter(charId){
        return storiesByRecency(charId)[0]||null;
    }
    async function openCharacterDefault(id){
        if(!state.characters[id]||isGenerating())return;
        const previous=storiesByRecency(id).find(story=>storyCast(story).length<=1);
        if(!previous)return createNewThread(id);
        selectThread(previous.id);
        if(window.innerWidth<=800)setMobileView('chat');
    }
    function showCharacterHome(){
        document.body.classList.add('character-home-open');
        const home=document.getElementById('character-home');
        if(home.classList.contains('hidden'))document.getElementById('library-search').value='';
        home.classList.remove('hidden');
        document.getElementById('library-back').hidden=!activeThread();
        if(!activeThread()){
            document.getElementById('header-name').textContent='Multiverse RP';
            document.getElementById('selected-story-label').textContent='Choose a character to begin';
        }
        closeStoryQuickMenu();closeStoryHistory();
        if(typeof galleryToggleRail==='function')galleryToggleRail(false);
        showLibraryView(false);
        if(window.innerWidth<=800)setMobileView('chat');
        home.scrollTop=0;
    }
    function homeMake(tag,cls,text){
        const elem=document.createElement(tag);
        if(cls)elem.className=cls;
        if(text!==undefined)elem.textContent=text;
        return elem;
    }
    function characterTags(char){
        return Array.isArray(char.tags)?char.tags.filter(tag=>typeof tag==='string'&&tag.trim()):[];
    }
    function characterImage(char, className='', lazy=false){
        const image=homeMake('img',className);
        image.alt='';image.decoding='async';image.src=pickerPortrait(char);
        if(lazy)image.loading='lazy';
        image.addEventListener('error',()=>{image.src=fallbackPortrait();},{once:true});
        return image;
    }
    function storyCastLabel(size){
        return size>1?'Multi-character · Cast of '+size:'';
    }
    function storyListDetails(story,detail){
        return [storyCastLabel(storyCast(story).length),detail].filter(Boolean).join(' · ');
    }
    function showLibraryView(groups){
        showingGroupLibrary=groups;
        for(const name of ['characters','groups']){
            const button=document.getElementById('library-view-'+name);
            const selected=(name==='groups')===groups;
            button.setAttribute('aria-pressed',String(selected));
            button.classList.toggle('secondary',!selected);
        }
        document.getElementById('solo-library-panel').hidden=groups;
        document.getElementById('group-library-panel').hidden=!groups;
        renderCharacterHome();
        document.getElementById('character-home').scrollTop=0;
    }
    function renderGroupLibrary(){
        const list=document.getElementById('group-story-list');
        const cards=document.createDocumentFragment();
        for(const story of storiesByRecency()){
            const cast=storyCast(story);
            const lead=state.characters[story.charId];
            if(!lead||cast.length<2)continue;
            const button=libraryButton('',()=>{
                if(isGenerating())return;
                selectThread(story.id);
                if(window.innerWidth<=800)setMobileView('chat');
            });
            button.classList.add('group-story-row');
            button.dataset.groupStory=story.id;
            const text=homeMake('span','group-story-card-text');
            text.append(homeMake('strong','',story.title||'Untitled story'),
                homeMake('small','',cast.map(card=>card.name).join(', ')));
            button.append(characterImage(lead,'',true),text);
            cards.append(button);
        }
        if(!cards.childNodes.length)cards.append(homeMake('p','home-empty','No multi-character chats yet.'));
        list.replaceChildren(cards);
        document.getElementById('group-library-new').disabled=Object.keys(state.characters).length<2;
    }
    function libraryButton(text, handler, secondary=true){
        const button=homeMake('button',secondary?'setting-btn secondary':'setting-btn',text);
        button.type='button';button.addEventListener('click',handler);
        return button;
    }
    function renderCharacterHome(){
        if(showingGroupLibrary){renderGroupLibrary();return;}
        const grid=document.getElementById('home-character-grid');
        const query=document.getElementById('library-search').value.trim().toLocaleLowerCase();
        const sortByRecent=document.getElementById('library-sort').value==='recent';
        const activity=new Map();
        for(const thread of state.threads){
            if(storyCast(thread).length>1)continue;
            const previous=activity.get(thread.charId);
            activity.set(thread.charId,{count:(previous?.count||0)+1,
                time:Math.max(previous?.time||0,storyActivityTime(thread))});
        }
        const characters=Object.values(state.characters).filter(char=>
            [char.name||'',...characterTags(char)].some(value=>String(value).toLocaleLowerCase().includes(query))
        ).sort((a,b)=>
            (sortByRecent? (activity.get(b.id)?.time||0)-(activity.get(a.id)?.time||0):0)||
            String(a.name||'').localeCompare(String(b.name||'')));
        const cards=document.createDocumentFragment();
        if(!characters.length){
            cards.appendChild(homeMake('p','home-empty',query?'No characters match your search.':'No characters yet. Use Import JSON to add one.'));
        }
        for(const char of characters){
            const card=homeMake('article','home-character-card');card.dataset.libraryCharacter=char.id;
            const name=char.name||'Unnamed character';
            const open=homeMake('button','library-card-open');open.type='button';
            open.setAttribute('aria-label','View '+name);
            open.setAttribute('aria-haspopup','dialog');
            open.addEventListener('click',()=>openLibraryDetail(char.id));
            const text=homeMake('span','home-character-card-body');
            const count=activity.get(char.id)?.count||0;
            text.append(homeMake('span','home-character-card-title',name),
                homeMake('span','home-character-card-meta',count+' '+(count===1?'solo chat':'solo chats')));
            open.append(characterImage(char,'',true),text);
            const actions=homeMake('div','library-card-actions');
            const chat=libraryButton('Chat',()=>openCharacterDefault(char.id),false);
            chat.setAttribute('aria-label','Chat with '+name);
            chat.title='Open or start a solo chat';
            const edit=libraryButton('Edit',()=>openCharModal(char.id));
            edit.setAttribute('aria-label','Edit '+name);
            actions.append(chat,edit);
            card.append(open,actions);cards.appendChild(card);
        }
        grid.replaceChildren(cards);
    }
    function openLibraryDetail(id){
        const char=state.characters[id];if(!char)return;
        libraryDetailId=id;
        document.getElementById('library-detail-name').textContent=char.name||'Unnamed character';
        const content=document.getElementById('library-detail-content');
        const photo=homeMake('div');
        photo.appendChild(characterImage(char,'library-detail-portrait'));
        const tags=characterTags(char);
        if(tags.length){
            const badges=homeMake('div','library-detail-tags');
            tags.forEach(tag=>badges.appendChild(homeMake('span','library-detail-tag',tag)));
            photo.appendChild(badges);
        }
        const info=homeMake('div');
        const actions=homeMake('div','library-detail-actions');
        const stories=storiesByRecency(id).filter(story=>storyCast(story).length<=1);
        const next=()=>{
            if(isGenerating()||!state.characters[id])return;
            libraryDetail.close();
            openCharacterDefault(id);
        };
        const newStory=()=>{
            if(isGenerating()||!state.characters[id])return;
            libraryDetail.close();
            createNewThread(id);
        };
        if(stories.length)actions.appendChild(libraryButton('Continue',next,false));
        const newGroup=libraryButton('New multi-character chat',()=>{
            libraryDetail.close();createNewThread(id,true);
        });
        newGroup.disabled=Object.keys(state.characters).length<2;
        actions.append(libraryButton('New solo chat',newStory,stories.length>0),newGroup,
            libraryButton('Edit card',()=>{libraryDetail.close();if(state.characters[id])openCharModal(id);}));
        info.appendChild(actions);
        if(typeof char.description==='string'&&char.description.trim()){
            info.appendChild(homeMake('p','library-detail-description',char.description));
        }
        if(typeof char.creatorNotes==='string'&&char.creatorNotes.trim()){
            const notes=homeMake('details','library-detail-notes');
            notes.append(homeMake('summary','','Creator notes'),homeMake('p','',char.creatorNotes));
            info.appendChild(notes);
        }
        if(stories.length){
            const section=homeMake('section','library-detail-stories');
            section.appendChild(homeMake('h3','','Solo chats'));
            const list=homeMake('div','library-story-list');
            for(const story of stories){
                const button=libraryButton('',()=>{
                    if(isGenerating()||!state.threads.some(thread=>thread.id===story.id))return;
                    libraryDetail.close();selectThread(story.id);
                });
                const count=(story.history||[]).length;
                const detail=storyListDetails(story,count+' '+(count===1?'message':'messages'));
                button.append(homeMake('span','',story.title||'Untitled story'),homeMake('small','',detail));
                list.appendChild(button);
            }
            section.appendChild(list);info.appendChild(section);
        }
        content.replaceChildren(photo,info);
        content.scrollTop=0;
        if(!libraryDetail.open)libraryDetail.showModal();
        libraryDetail.scrollTop=0;
    }
    document.getElementById('topbar-character-home').addEventListener('click',showCharacterHome);
    document.getElementById('library-view-characters').onclick=()=>showLibraryView(false);
    document.getElementById('library-view-groups').onclick=()=>showLibraryView(true);
    document.getElementById('group-library-new').onclick=()=>createNewThread(state.activeCharId,true);
    document.querySelector('.studio-logo').addEventListener('click',showCharacterHome);
    document.getElementById('library-search').addEventListener('input',renderCharacterHome);
    document.getElementById('library-sort').addEventListener('change',renderCharacterHome);
    document.getElementById('library-back').addEventListener('click',()=>{
        closeCharacterHome();document.getElementById('topbar-character-home').focus();
    });
    document.getElementById('library-detail-close').addEventListener('click',()=>libraryDetail.close());
    libraryDetail.addEventListener('click',event=>{
        if(event.target===libraryDetail)libraryDetail.close();
    });

    function closeMissingLibraryDetail(){
        if(libraryDetail.open && !state.characters[libraryDetailId])libraryDetail.close();
    }

    return {
        closeMissingLibraryDetail, closeCharacterHome, storyActivityTime, storiesByRecency,
        recentStoryForCharacter, openCharacterDefault, showCharacterHome, homeMake, characterImage,
        storyCastLabel, storyListDetails, renderCharacterHome
    };
}
