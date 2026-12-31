// Maintain the Linux copy. Run node tools/check_dialogs.cjs --sync to refresh Windows.
function createMultiverseStoryStyle({
    state, homeMake, getPromptPresets, fillStoryModelPicker, selectedStoryModel, renderCastOptions, selectedCastIds
}){
    const newStoryDialog=document.getElementById('new-story-dialog');
    document.getElementById('new-story-cancel').onclick=()=>newStoryDialog.close();
    function chooseStoryStyle(charId,group){
        const modelSelect=document.getElementById('new-story-model');
        fillStoryModelPicker(modelSelect);
        document.getElementById('new-story-title').textContent=group?'New multi-character chat':'New solo chat with '+state.characters[charId].name;
        const styles=[{id:'',label:'Default',summary:'Straightforward replies guided by the character card.'},...Object.values(getPromptPresets())];
        const choices=styles.map(style=>{
            const option=homeMake('label','new-story-style');
            const radio=document.createElement('input');
            radio.type='radio';
            radio.name='story-style';
            radio.value=style.id;
            radio.checked=style.id==='';
            const caption=homeMake('span');
            caption.append(homeMake('strong','',style.label),homeMake('small','',style.summary));
            option.append(radio,caption);
            return option;
        });
        document.getElementById('new-story-styles').replaceChildren(...choices);
        const cast=document.getElementById('new-story-cast');
        const castField=document.getElementById('new-story-cast-details');
        const lead=document.getElementById('new-story-lead');
        const start=newStoryDialog.querySelector('[value="start"]');
        document.getElementById('new-story-lead-field').hidden=!group;
        castField.hidden=!group;
        castField.open=group;
        start.disabled=group;
        if(group){
            const cards=Object.values(state.characters).sort((a,b)=>a.name.localeCompare(b.name));
            lead.replaceChildren(...cards.map(card=>new Option(card.name,card.id)));
            if(state.characters[charId])lead.value=charId;
            lead.onchange=()=>{
                renderCastOptions(cast,lead.value);
                start.disabled=true;
            };
            cast.onchange=()=>{start.disabled=!selectedCastIds(cast)?.length;};
            lead.onchange();
        }else{
            cast.replaceChildren();
        }
        newStoryDialog.returnValue='';
        return new Promise(resolve=>{
            newStoryDialog.addEventListener('close',()=>{
                const selected=document.querySelector('#new-story-styles input:checked');
                const castIds=group?selectedCastIds(cast):undefined;
                resolve(newStoryDialog.returnValue==='start'&&selected&&(!group||castIds?.length)?
                    {charId:group?lead.value:charId,preset:selected.value,castIds,storyModel:selectedStoryModel(modelSelect)}:null);
            },{once:true});
            newStoryDialog.showModal();
        });
    }

    return {chooseStoryStyle};
}
