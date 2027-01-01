const MULTIVERSE_REPLY_VERSIONS=(()=>{
    const fields=['text','reasoning','castParts','reasoningUnavailable','simState'];

    function read(message){
        const versions=message.replyVersions;
        if(versions&&Array.isArray(versions.alternatives)&&
            Number.isInteger(versions.selected)&&versions.selected>=0&&versions.selected<=versions.alternatives.length&&
            versions.alternatives.every(item=>typeof item?.text==='string'))return versions;
        return {selected:0,alternatives:[]};
    }

    function partsOf(message){
        const parts={};
        for(const field of fields){
            if(message[field]!==undefined)parts[field]=message[field];
        }
        return parts;
    }

    function ordered(message){
        const {selected,alternatives}=read(message);
        const replies=alternatives.slice();
        replies.splice(selected,0,partsOf(message));
        return replies;
    }

    // Keep the chosen version in the normal history fields so all existing
    // prompt, rendering and indexing paths see one reply with the same ID.
    function apply(message,selected,next,alternatives){
        for(const field of fields){
            if(next[field]===undefined)delete message[field];
            else message[field]=next[field];
        }
        message.replyVersions={selected,alternatives};
    }

    function add(message,next){
        const alternatives=ordered(message);
        apply(message,alternatives.length,next,alternatives);
    }

    function select(message,index){
        const {selected,alternatives}=read(message);
        if(!Number.isInteger(index)||index===selected||index<0||index>alternatives.length)return false;
        const replies=ordered(message);
        const [next]=replies.splice(index,1);
        apply(message,index,next,replies);
        return true;
    }

    function importVersions(message,mapping,importedCastParts){
        const {selected,alternatives}=read(message);
        if(!alternatives.length)return;
        return {selected,alternatives:alternatives.map(item=>{
            const variant={text:item.text};
            if(typeof item.reasoning==='string'&&item.reasoning.trim())variant.reasoning=item.reasoning;
            const parts=importedCastParts(item.castParts,mapping);
            if(parts.length)variant.castParts=parts;
            return variant;
        })};
    }

    return {read,add,select,importVersions};
})();
