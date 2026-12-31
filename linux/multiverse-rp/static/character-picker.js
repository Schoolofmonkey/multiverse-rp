// Maintain the Linux copy. Run node tools/check_dialogs.cjs --sync to refresh Windows.
function createMultiverseCharacterPicker({
    state, safeUrl, homeMake, characterImage, openCharacterDefault, zoomAvatar, openCharModal,
    deleteCharacter, closeStoryQuickMenu, isGenerating
}){
    const characterPicker=document.getElementById('character-picker');
    const pickerList=document.getElementById('character-picker-list');
    const pickerSearch=document.getElementById('character-picker-search');
    const pickerManage=document.getElementById('character-picker-manage');
    const pickerActions=document.getElementById('character-picker-actions');
    const pickerSelection=document.getElementById('character-picker-selection');
    const pickerZoom=document.getElementById('character-picker-zoom');
    const pickerEdit=document.getElementById('character-picker-edit');
    const pickerDelete=document.getElementById('character-picker-delete');
    const pickerFallbackPortrait=document.getElementById('sidebar-character-portrait').getAttribute('src');
    let pickerManagedId=null;

    function pickerPortrait(char){
        return (char.avatar && char.avatar!=='none' && safeUrl(char.avatar)) || pickerFallbackPortrait;
    }
    function openCharacterPicker(){
        if(characterPicker.open)return;
        closeStoryQuickMenu();
        pickerSearch.value='';
        pickerManage.setAttribute('aria-pressed','false');
        pickerManagedId=null;
        renderCharacterPicker();
        pickerList.scrollTop=0;
        characterPicker.showModal();
    }
    function renderCharacterPicker(){
        const managing=pickerManage.getAttribute('aria-pressed')==='true';
        const query=pickerSearch.value.trim().toLocaleLowerCase();
        const characters=Object.values(state.characters);
        const matches=characters.filter(char=>String(char.name||'').toLocaleLowerCase().includes(query))
            .sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
        if(!matches.some(char=>char.id===pickerManagedId))pickerManagedId=null;
        const target=pickerManagedId && state.characters[pickerManagedId];
        pickerManage.disabled=characters.length===0;
        pickerActions.hidden=!managing;
        pickerSelection.textContent=target?(target.name||'Unnamed character'):'Choose a character to manage';
        for(const button of [pickerZoom,pickerEdit,pickerDelete])button.disabled=!target;

        const focusedId=document.activeElement?.dataset.pickerCharacter;
        const tiles=document.createDocumentFragment();
        let focusedTile=null;
        for(const char of matches){
            const name=char.name||'Unnamed character';
            const tile=homeMake('button','picker-character');
            tile.type='button';
            tile.dataset.pickerCharacter=char.id;
            tile.setAttribute('aria-label',name);
            tile.setAttribute('aria-pressed',String(char.id===(managing?pickerManagedId:state.activeCharId)));
            const img=characterImage(char,'',true);
            const label=homeMake('span','picker-character-name',name);
            label.setAttribute('aria-hidden','true');
            tile.append(img,label);
            tile.addEventListener('click',()=>{
                if(managing){pickerManagedId=char.id;renderCharacterPicker();return;}
                if(isGenerating())return;
                characterPicker.close();
                openCharacterDefault(char.id);
            });
            if(char.id===focusedId)focusedTile=tile;
            tiles.appendChild(tile);
        }
        if(!matches.length){
            const empty=homeMake('p','picker-empty',query?'No characters match your search.':'No characters yet. Import a character to start.');
            empty.setAttribute('role','status');
            tiles.appendChild(empty);
        }
        pickerList.replaceChildren(tiles);
        if(focusedId)(focusedTile||pickerSearch).focus({preventScroll:true});
    }
    document.getElementById('sidebar-character-picker').addEventListener('click',openCharacterPicker);
    document.getElementById('character-picker-close').addEventListener('click',()=>characterPicker.close());
    characterPicker.addEventListener('click',event=>{
        if(event.target===characterPicker)characterPicker.close();
    });
    pickerSearch.addEventListener('input',()=>{renderCharacterPicker();pickerList.scrollTop=0;});
    pickerManage.addEventListener('click',()=>{
        const managing=pickerManage.getAttribute('aria-pressed')!=='true';
        pickerManage.setAttribute('aria-pressed',String(managing));
        pickerManagedId=managing?state.activeCharId:null;
        renderCharacterPicker();
    });
    document.getElementById('character-picker-import').addEventListener('click',()=>{
        characterPicker.close();
        document.getElementById('json-import').click();
    });
    pickerZoom.addEventListener('click',()=>{
        const char=state.characters[pickerManagedId];if(!char)return;
        characterPicker.close();
        zoomAvatar(pickerPortrait(char));
    });
    pickerEdit.addEventListener('click',()=>{
        const id=pickerManagedId;if(!state.characters[id])return;
        characterPicker.close();
        openCharModal(id);
    });
    pickerDelete.addEventListener('click',()=>{
        if(state.characters[pickerManagedId])deleteCharacter(pickerManagedId);
    });


    function refreshCharacterPicker(){
        if(characterPicker.open)renderCharacterPicker();
    }

    return {openCharacterPicker, refreshCharacterPicker, pickerPortrait, pickerFallbackPortrait};
}
