function createStoryPeople(options){
    const {activeThread,saveState,busy}=options;
    const index=createPeopleIndex(options);
    const chat=document.getElementById('chat-window');
    const bar=document.getElementById('story-context-bar');
    const make=(tag,cls,text)=>{
        const el=document.createElement(tag);
        if(cls)el.className=cls;
        if(text!==undefined)el.textContent=text;
        return el;
    };
    const button=(text,fn,cls)=>{
        const b=make('button',cls,text);
        b.type='button';b.onclick=fn;
        return b;
    };
    const trigger=button('People',()=>panel.open?close():open(),'people-trigger');
    trigger.hidden=true;
    trigger.setAttribute('aria-controls','people-panel');
    trigger.setAttribute('aria-expanded','false');
    bar.append(trigger);
    const panel=make('dialog','people-panel');
    panel.id='people-panel';
    panel.setAttribute('aria-label','People in this story');
    const head=make('header'),heading=make('strong','','People'),dismiss=button('×',close,'people-close');
    dismiss.setAttribute('aria-label','Close People');
    head.append(heading,button('+ Add',()=>edit()),dismiss);
    const tools=make('div','people-tools'),search=make('input');
    search.type='search';search.placeholder='Find a name or role';search.setAttribute('aria-label',search.placeholder);
    let selectedPerson=null;
    search.oninput=()=>{selectedPerson=null;render();};
    const controls=make('div','people-controls'),auto=make('input'),label=make('label'),scan=button('Update now',()=>{
        if(model.running()){model.cancel();status.textContent='Update cancelled.';render();return;}
        if(busy()){status.textContent='Wait for the story reply to finish.';return;}
        void model.update(thread,roster,true);
    });
    auto.type='checkbox';
    auto.onchange=()=>{
        if(!auto.checked)model.cancel();
        persist({auto:auto.checked});
    };
    label.append(auto,' Auto with story model');
    controls.append(label,scan);
    const status=make('p','people-status');
    status.setAttribute('role','status');
    tools.append(search,controls,make('small','','Auto checks recent dialogue every three replies. Update now fills missing descriptions in groups of four. Each request uses extra tokens.'),status);
    const list=make('div','people-list'),editor=make('form','people-editor');
    editor.hidden=true;
    panel.append(head,tools,list,editor);
    const tip=make('div','people-tip');
    tip.id='people-tip';tip.hidden=true;tip.setAttribute('role','tooltip');
    document.body.append(panel,tip);
    let thread=null,roster=null,anchor=null,locked=false,timer;
    const model=createPeopleModel({...options,index,onChange(message){
        if(message!==undefined)status.textContent=message;
        if(!model.running())refresh();
        else render();
    }});
    const rendered=new WeakMap();
    function decorate(){
        const matcher=index.pattern(roster.lookup.keys());
        const signature=JSON.stringify([...roster.lookup.keys()].sort());
        for(const bubble of chat.querySelectorAll('.msg-group .message-bubble')){
            const group=bubble.closest('.msg-group');
            if(!roster.byId.has(group.dataset.messageId))continue;
            const last=rendered.get(bubble);
            if(last?.signature===signature&&last.first===bubble.firstChild)continue;
            for(const mark of bubble.querySelectorAll('.people-name'))mark.replaceWith(mark.textContent);
            bubble.normalize();
            if(matcher){
                const walker=document.createTreeWalker(bubble,NodeFilter.SHOW_TEXT);
                const nodes=[];
                while(walker.nextNode()){
                    const node=walker.currentNode;
                    if(!node.parentElement.closest('button,a,.cast-speaker,code,textarea'))nodes.push(node);
                }
                for(const node of nodes){
                    const text=node.data;
                    let from=0,fragment;
                    for(const m of text.matchAll(matcher)){
                        const card=roster.lookup.get(index.key(m[0]));
                        if(!card||(!card.edit&&m[0]!==card.name&&m[0]===m[0].toLowerCase()))continue;
                        if(!fragment)fragment=document.createDocumentFragment();
                        const mark=make('span','people-name',m[0]);
                        mark.tabIndex=0;
                        mark.setAttribute('role','button');
                        mark.dataset.person=index.key(m[0]);
                        fragment.append(text.slice(from,m.index),mark);
                        from=m.index+m[0].length;
                    }
                    if(fragment){fragment.append(text.slice(from));node.replaceWith(fragment);}
                }
            }
            rendered.set(bubble,{signature,first:bubble.firstChild});
        }
    }
    const indexError='Dialogue could not be indexed. You can still add or edit people.';
    function refresh(done){
        try{
            const current=activeThread();
            if(thread!==current){
                model.cancel();close();thread=current;status.textContent='';search.value='';
            }
            hideTip();
            trigger.hidden=!thread;
            if(!thread){roster=null;return;}
            try{
                roster=index.build(thread);
                if(status.textContent===indexError)status.textContent='';
            }catch(error){
                // Preserve manual notes and disable automatic requests while
                // the dialogue is unavailable.
                console.warn('People dialogue indexing failed',error);
                roster=index.build({history:[],people:{edits:thread.people?.edits}});
                status.textContent=indexError;
                done=null;
            }
            const count=roster.cards.filter(p=>!p.edit?.hidden).length;
            trigger.textContent='People · '+count;
            heading.textContent='People · '+count;
            decorate();render();
            if(done===thread)model.completed(thread,roster);
        }catch(error){console.warn('People panel unavailable',error);}
    }
    function showTip(el,pin=false){
        if(panel.open||!el)return;
        const p=roster?.lookup.get(el.dataset.person);
        if(!p)return;
        hideTip();
        anchor=el;locked=pin;
        tip.replaceChildren(make('strong','',p.name));
        if(p.relationship)tip.append(make('p','',p.relationship.context),make('small','','Story excerpt · #'+(roster.byId.get(p.relationship.mid).index+1)));
        tip.append(make('p','',p.description),make('small','',sourceLabel(p)+' · '+p.hits.length+(p.hits.length===1?' mention':' mentions')));
        if(pin)tip.append(button('View in People',()=>open(p)));
        el.setAttribute('aria-describedby',tip.id);
        tip.hidden=false;
        const r=el.getBoundingClientRect();
        tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,r.left))+'px';
        const top=r.top-tip.offsetHeight-9;
        tip.style.top=Math.max(8,top>=8?top:Math.min(innerHeight-tip.offsetHeight-8,r.bottom+9))+'px';
    }
    function hideTip(){
        clearTimeout(timer);
        anchor?.removeAttribute('aria-describedby');
        anchor=null;locked=false;tip.hidden=true;
    }
    const nameAt=e=>e.target.closest?.('.people-name');
    chat.addEventListener('pointerover',e=>{
        const el=nameAt(e);
        if(!locked&&el&&e.pointerType!=='touch')showTip(el);
    });
    chat.addEventListener('focusin',e=>{if(nameAt(e))showTip(nameAt(e));});
    for(const event of ['pointerout','focusout'])chat.addEventListener(event,e=>{
        if(!locked&&anchor&&nameAt(e)===anchor)timer=setTimeout(hideTip,160);
    });
    tip.onpointerenter=()=>clearTimeout(timer);
    tip.onpointerleave=()=>{if(!locked)hideTip();};
    chat.addEventListener('click',e=>{
        const el=nameAt(e);
        if(el&&window.getSelection()?.isCollapsed)showTip(el,true);
    });
    chat.addEventListener('keydown',e=>{
        if(nameAt(e)&&[' ','Enter'].includes(e.key)){e.preventDefault();showTip(nameAt(e),true);}
    });
    document.addEventListener('pointerdown',e=>{
        if(!tip.contains(e.target)&&!nameAt(e))hideTip();
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTip();});
    chat.addEventListener('scroll',hideTip,{passive:true});
    window.addEventListener('resize',hideTip);
    function close(){
        hideTip();
        if(panel.open)panel.close();
        trigger.setAttribute('aria-expanded','false');
        editor.hidden=true;editor.replaceChildren();tools.hidden=list.hidden=false;
    }
    panel.oncancel=e=>{e.preventDefault();close();};
    panel.onclick=e=>{
        if(e.target!==panel)return;
        const r=panel.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
    };
    function open(p){
        if(!thread||thread!==activeThread())return;
        hideTip();selectedPerson=p?.id||null;search.value=p?.name||'';
        panel.showModal();trigger.setAttribute('aria-expanded','true');render();
        dismiss.focus({preventScroll:true});
    }
    function jump(mid){
        const group=Array.from(chat.children).find(el=>el.dataset.messageId===mid);
        if(!group)return;
        close();
        chat.dispatchEvent(new Event('people-jump'));
        group.scrollIntoView({block:'center',behavior:'instant'});
        group.classList.add('people-target');
        setTimeout(()=>group.classList.remove('people-target'),1800);
    }
    function sourceLabel(p){
        return p.note?'Your note':p.summary?'Story model':'Story excerpt';
    }
    function render(){
        if(!panel.open||!roster||!editor.hidden)return;
        auto.checked=thread.people?.auto!==false;
        scan.textContent=model.running()?'Cancel update':'Update now';
        scan.disabled=!roster.messages.length;
        const q=index.key(search.value.trim());
        const fragment=document.createDocumentFragment();
        const hidden=make('details');
        let n=0,h=0;
        for(const p of roster.cards){
            if(selectedPerson?p.id!==selectedPerson:q&&!index.key([...p.names,p.description,p.relationship?.context].join(' ')).includes(q))continue;
            const row=make('article'),line=make('div','people-row');
            line.append(make('strong','',p.name),button('Edit',()=>edit(p)));
            row.append(line);
            if(p.names.length>1)row.append(make('small','','Also '+p.names.slice(1).join(', ')));
            if(p.relationship){
                const {context,mid}=p.relationship;
                row.append(make('p','',context),button('Story excerpt #'+(roster.byId.get(mid).index+1),()=>jump(mid)));
            }
            row.append(make('p','',p.description));
            const foot=make('footer');
            foot.append(make('small','',sourceLabel(p)));
            for(const [mid,text] of [[p.source,'Source'],[p.hits.at(-1)?.mid,'Latest']]){
                const msg=roster.byId.get(mid);
                if(msg&&(text==='Source'||p.source!==mid))foot.append(button(text+' #'+(msg.index+1),()=>jump(mid)));
            }
            row.append(foot);
            if(p.edit?.hidden){hidden.append(row);h++;}
            else{fragment.append(row);n++;}
        }
        if(!n)fragment.append(make('p','people-empty',q?'No matches.':'Names will appear as people enter the story. You can also add someone by hand.'));
        if(h){hidden.prepend(make('summary','','Hidden · '+h));fragment.append(hidden);}
        list.replaceChildren(fragment);
    }
    async function persist(change){
        const t=thread;
        if(!t||t!==activeThread())return;
        t.people={...t.people,...change};
        status.textContent='';
        refresh();
        if(!await saveState()&&t===thread)status.textContent='Save could not be confirmed.';
    }
    function edit(p){
        model.cancel();
        editor.replaceChildren();editor.hidden=false;tools.hidden=list.hidden=true;
        function field(title,value,limit,multiline=false){
            const l=make('label','',title),input=make(multiline?'textarea':'input');
            input.maxLength=limit;input.value=value;
            l.append(input);editor.append(l);return input;
        }
        const name=field('Name',p?.name||'',80);
        name.required=true;
        const aliases=field('Other spellings or nicknames, comma separated',p?.names.slice(1).join(', ')||'',320);
        const note=field('Who they are',p?.note||'',320,true);
        note.placeholder=p?.description||'A short description';
        editor.append(make('small','','Your notes take priority. Leave this blank to use the story description.'));
        const hidden=make('input'),l=make('label');
        hidden.type='checkbox';hidden.checked=!!p?.edit?.hidden;
        l.append(hidden,' Hide from People and chat highlights');
        const actions=make('footer'),submit=make('button','people-save','Save'),error=make('p','people-status');
        submit.type='submit';
        function back(){editor.hidden=true;tools.hidden=list.hidden=false;render();}
        actions.append(button('Cancel',back),submit);
        editor.append(l,error,actions);
        editor.onsubmit=e=>{
            e.preventDefault();
            const canonical=name.value.trim();
            if(!canonical){error.textContent='Enter a name.';return;}
            const other=aliases.value.split(',').map(x=>x.trim()).filter(Boolean);
            if(other.some(x=>x.length>80)){error.textContent='Keep each alias under 81 characters.';return;}
            if(p&&index.key(canonical)!==p.id)other.push(p.name);
            const merged=new Map([[index.key(canonical),canonical]]);
            for(const n of other)merged.set(index.key(n),n);
            const conflicts=roster.cards.filter(c=>c!==p&&c.names.some(n=>merged.has(index.key(n))));
            if(conflicts.length&&!confirm('Merge '+conflicts.map(c=>c.name).join(', ')+' into '+canonical+'? This keeps the note in this form.'))return;
            for(const c of conflicts)for(const n of c.names)merged.set(index.key(n),n);
            const edits=index.rows(thread.people?.edits).filter(row=>!merged.has(index.key(row.name)));
            edits.push({name:canonical,aliases:[...merged.values()].slice(1),note:note.value.trim(),hidden:hidden.checked});
            selectedPerson=null;search.value='';back();persist({edits});
        };
        name.focus();
    }
    function invalidate(t,changed){
        if(t===thread)model.cancel();
        if(!t.people)return;
        const removed=new Set(changed.map(m=>m.mid));
        t.people={...t.people,summaries:index.rows(t.people.summaries).filter(s=>!removed.has(s.mid))};
        if(removed.has(t.people.through)){delete t.people.through;delete t.people.stamp;}
    }
    return {refresh,cancel:model.cancel,invalidate};
}
