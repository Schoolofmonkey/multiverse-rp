// Derived from visible dialogue. A source fingerprint excludes the ID so native imports can remap it.
function createPeopleIndex({storyMessageText,takeSceneHeader,fingerprint}){
    const cache=new WeakMap();
    const ignore=new Set(('A An The And Or So But Nor If When Then While As This That These Those Its It I He His Her Hers She My Me We Our You Your Yours Us They Their Them Who Whom Why Would What Where Which How Now There Here Not Yes No Did Do Does Had Have Has Can Could Should Shall Will May Might Been Is Are Was Were Am Be Let Just Only Still Get Send Got Up Off About By Into In At Of Out On From To For With Without Under Over Across After Before Behind Beside Between Outside Inside Beyond Down Near Back Good Goodnight Goodbye Hey Hi Hello Oh Ah Aye Okay Ok Well Come Go Look Listen Guess Right Wait Even Every All Both Someone Somebody Nobody Everyone Everything Nothing Anybody Anyone Most Half First Next Last Once One Two Three Four Five Six Seven Eight Nine Ten Day Night Morning Evening Today Tomorrow Yesterday Very More Some Tell Men Women Mother Father Brother Sister Grandmother Grandfather King Queen Lord Lady Doctor Mr Mrs Ms Miss Sir Captain Old Yet Too Through Like Please Though Whether Because Until Again Sure Fuck Stop Sit Take Make Never Maybe Anyway Thank Thanks Really Sorry Don Doesn Didn Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April June July August September October November December North South East West').split(' '));
    const personAction=/^\s+(?:says?|said|asks?|asked|repl(?:ies|ied)|mutters?|steps?|walks?|watches|looks?|stands?|sits?|turns?|nods?|smiles?|laughs?|grins?|shrugs?|blinks?|leans?|folds?|whispers?|raises?|reaches?|speaks?|spoke|stares?|frowns?|glances?|shakes?|takes?|crosses|pulls?|calls?|straightens?|picks?|huffs?|snorts?|pauses?|listens?)\b/i;
    const personRole=/^(?:,?\s+(?:(?:a|an|the|my|your|his|her|our|their|is|was|who|old|young)\s+){0,3})(?:friend|brother|sister|father|mother|son|daughter|wife|husband|cousin|partner|neighbour|neighbor|boss|guard|healer|cook|maid|captain|doctor|nurse|man|woman|boy|girl|teacher|bartender|driver|merchant|blacksmith|king|queen|chief|uncle|aunt)\b/i;
    const intro=/(?:\b(?:i['’]m|i am|name is|name['’]s|called|meet|this is|that['’]s|that one['’]s|named|son of|daughter of|friend|brother|sister|father|mother|uncle|aunt|cousin|grandmother|grandfather|captain|doctor|lord|lady|dr\.|mr\.|mrs\.|ms\.))\s+$/i;
    const key=name=>name.normalize('NFC').replaceAll('’',"'").toLowerCase();
    const token=/(?<![\p{L}\p{M}\d_])\p{Lu}[\p{L}\p{M}]*(?:[-'’][\p{L}\p{M}]+)*(?![\p{L}\p{M}\d_])/gu;
    function snippet(text,start,end){
        const prev=text.slice(Math.max(0,start-80),start).split(/(?:[.!?]\s+|\n)/).pop();
        const rest=text.slice(end,end+150).split(/\n|(?<=[.!?])\s+/);
        const next=rest[0].length<25&&rest[1]?' '+rest[1]:'';
        const line=(prev+text.slice(start,end)+rest[0]+next).trim().replace(/^["“]|["”]$/g,'');
        return (prev.length===80?'…':'')+(line.length>180?line.slice(0,177).replace(/\s+\S*$/,'')+'…':line);
    }
    // Keep exact, attributable excerpts. A family word elsewhere in the same
    // message (e.g. “I spoke to Tom. My sister ...”) is not a link to Tom.
    const properName="\\p{Lu}[\\p{L}\\p{M}'’-]*";
    const named=properName+'(?: '+properName+')?';
    const kinship=new RegExp('(?:^|[.!?\\n“"]\\s*)(?<phrase>(?<subject>'+named+' (?:is|was) )'+
        named+"['’]s (?:older |younger |eldest |little |big |best |childhood )?"+
        '(?<role>sister|brother|mother|father|daughter|son|aunt|uncle|niece|nephew|wife|husband|cousin|friend|partner|grandmother|grandfather))(?=[,.!;”"\\n]|$)','gu');
    function scan(m){
        const old=cache.get(m);
        if(old?.raw===m.text&&old.role===m.role)return old;
        const text=takeSceneHeader(storyMessageText(m)).body.replace(/<think\b[^>]*>[\s\S]*?(?:<\/think>|$)/gi,'')
            .replace(/[*_]/g,'').replace(/[ \t]+/g,' ').normalize('NFC');
        const hits=new Map(),ties=new Map();
        for(const match of text.matchAll(kinship)){
            const {phrase,subject,role}=match.groups;
            if(ignore.has(subject.split(' ')[0]))continue;
            const start=match.index+match[0].length-phrase.length;
            const other=start+subject.length;
            const tie={context:phrase,relation:role};
            ties.set(start,tie);
            ties.set(other,tie);
        }
        let prevEnd=-1;
        for(const match of text.matchAll(token)){
            const name=match[0].replace(/['’]s$/u,'');
            const start=match.index,end=start+name.length;
            if(name.length<2||name.length>48||ignore.has(name)||!/\p{Ll}/u.test(name)||/['’](m|ve|d|re|ll|t)$/i.test(name))continue;
            const left=text.slice(Math.max(0,start-46),start),right=text.slice(end,end+108);
            const surname=start===prevEnd+1&&text[prevEnd]===' '&&!intro.test(left);
            prevEnd=end;
            const full=right.match(/^ (\p{Lu}[\p{Ll}\p{M}-]+)\b/u);
            const role=/^(?:, (?:the|a|an|his|her|my|our|their|your)\b| (?:is|was) )/i.test(right)&&personRole.test(right)
                ||/^(?: \p{Lu}[\p{L}-]+)?[.,] (?:He|She|They)['’](?:s|re) [^.!?]{1,38}\b(?:friend|sister|brother|mother|father|wife|husband)\b/u.test(right)
                ||/^ \p{Lu}[\p{L}-]+, (?:son|daughter|sister|brother) of /u.test(right);
            const introduced=intro.test(left)||/^:\s/.test(right);
            const action=personAction.test(right);
            const description=/^ (?:is|was) (?:a|the|an) /.test(right);
            const tie=ties.get(start);
            const score=tie?12:role?10:introduced?9:description?8:full?6:action?5:/^['’]s\b/.test(right)?3:1;
            const id=key(name),oldHit=hits.get(id);
            if(oldHit&&oldHit.score>=score)continue;
            hits.set(id,{id,name,score,surname,action,relation:tie?.relation,context:tie?.context||snippet(text,start,end),
                location:/\b(?:in|from|at|outside|near|toward|into|around|through|of)\s+$/i.test(left),
                inside:!!left.trim()&&!/[.!?\n:"“]\s*$/.test(left),mid:m.mid});
        }
        const result={raw:m.text,role:m.role,text,hits,stamp:fingerprint({...m,mid:'',text})};
        cache.set(m,result);
        return result;
    }
    function rows(value){return Array.isArray(value)?value.filter(v=>typeof v?.name==='string'&&v.name.trim()&&v.name.length<=80):[];}
    function pattern(names){
        const terms=Array.from(names).sort((a,b)=>b.length-a.length)
            .map(x=>x.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&').replace(/['’]/g,"['’]"));
        return terms.length?new RegExp('(?<![\\p{L}\\p{M}\\d_])(?:'+terms.join('|')+')(?![\\p{L}\\p{M}\\d_])','giu'):null;
    }
    function build(thread){
        const groups=new Map(),aliases=new Map(),byId=new Map(),messages=[];
        for(const row of rows(thread.people?.edits)){
            const id=key(row.name);
            const names=[row.name,...(Array.isArray(row.aliases)?row.aliases:[]).filter(x=>typeof x==='string'&&x.trim()&&x.length<=80)];
            for(const name of names)aliases.set(key(name),id);
            groups.set(id,{id,name:row.name,names,edit:row,hits:[]});
        }
        const manual=pattern(aliases.keys());
        for(const [index,m] of thread.history.entries()){
            if(!m.mid||!['assistant','user'].includes(m.role)||typeof m.text!=='string'||!m.text)continue;
            const data=scan(m);
            const msg={mid:m.mid,index,role:m.role,text:data.text,stamp:data.stamp,hits:manual?new Map(data.hits):data.hits};
            if(manual)for(const match of msg.text.matchAll(manual)){
                const id=key(match[0]);
                if(!msg.hits.has(id))msg.hits.set(id,{id,name:match[0],score:1,mid:m.mid,context:snippet(msg.text,match.index,match.index+match[0].length)});
            }
            byId.set(m.mid,msg);messages.push(msg);
            for(const hit of msg.hits.values()){
                const id=aliases.get(hit.id)||hit.id;
                if(!groups.has(id))groups.set(id,{id,name:hit.name,names:[hit.name],hits:[]});
                const hits=groups.get(id).hits;
                if(hits.at(-1)?.mid===m.mid){
                    if(hits.at(-1).score>=hit.score)continue;
                    hits.pop();
                }
                hits.push(hit);
            }
        }
        const cards=[],lookup=new Map();
        const summaries=new Map();
        for(const s of rows(thread.people?.summaries)){
            const msg=byId.get(s.mid);
            if(!msg||msg.stamp!==s.stamp||typeof s.note!=='string'||!pattern([s.name]).test(msg.text))continue;
            const id=aliases.get(key(s.name))||key(s.name);
            summaries.set(id,s);
            if(!groups.has(id))groups.set(id,{id,name:s.name,names:[s.name],hits:[]});
            const p=groups.get(id);
            if(!p.hits.length)p.hits.push({id,name:s.name,score:1,mid:s.mid,context:msg.text.slice(0,150)});
        }
        for(const p of groups.values()){
            const best=p.hits.reduce((a,b)=>!a||b.score>a.score?b:a,null);
            if(!p.edit&&!summaries.has(p.id)){
                if(!best||p.hits.every(h=>h.surname))continue;
                const signalled=best.score>=8||p.hits.some(h=>h.action);
                const recurring=p.hits.length>=2&&p.hits.some(h=>h.inside)&&
                    (p.hits.some(h=>h.score===3)||p.hits.some(h=>!h.inside));
                if(!signalled&&(!recurring||p.hits.filter(h=>h.location).length>=2))continue;
            }
            p.best=best;
            const s=summaries.get(p.id);
            p.note=typeof p.edit?.note==='string'&&p.edit.note.trim()?p.edit.note.slice(0,320):'';
            p.summary=!p.note&&s?s.note.slice(0,240):'';
            p.relationship=p.summary&&best?.relation&&!key(p.summary).includes(best.relation)?best:null;
            p.description=p.note||p.summary||best?.context||'Added to this story';
            p.source=p.summary?s.mid:best?.mid;
            p.latest=byId.get(p.hits.at(-1)?.mid)?.index??-1;
            cards.push(p);
            if(!p.edit?.hidden)for(const name of p.names)lookup.set(key(name),p);
        }
        cards.sort((a,b)=>b.latest-a.latest||a.name.localeCompare(b.name));
        return {cards,lookup,byId,messages};
    }
    return {build,key,rows,pattern};
}
