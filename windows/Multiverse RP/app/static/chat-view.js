// Maintain the Linux copy. Run node tools/check_chat_modules.cjs --sync to refresh Windows.
function createMultiverseChatView({
    state, activeThread, homeMake, safeUrl, setStatus, chatNearBottom, updateSendButtonMode,
    splitStoryReply, cleanReplyEnd, storyMessageText, applyRichText, copyMessage, zoomAvatar,
    prepareSceneHistory, sceneMessageText, combineReasoning,
    renderCastReply, castPartsText, storyCast, readCastParts, storyMediaRender, storyMediaClearObjectURLs,
    regenerateLast, changeReplyVersion, deleteMessage, renderMemoryPanel, refreshPeople=()=>{},
    isGenerating, saveState, displaySceneClock, takeSceneHeader, expressionApplyToImage, greetingInsertCard,
    rememberableMessage, configureRememberButton, flagRememberedFacts, invalidateRollingMemory,
    refreshRememberButton, onRememberMessage
}){
    // Placeholder portrait (shared constant: it used to be duplicated inline in every rendered message).
    const PORTRAIT_PLACEHOLDER = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiB2aWV3Qm94PSIwIDAgMTgwIDE4MCI+PGRlZnM+PGxpbmVhckdyYWRpZW50IGlkPSJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+PHN0b3Agc3RvcC1jb2xvcj0iIzIyMzc1ZCIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iIzQxNWI5OCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxyZWN0IHdpZHRoPSIxODAiIGhlaWdodD0iMTgwIiByeD0iMjgiIGZpbGw9InVybCgjZykiLz48Y2lyY2xlIGN4PSI5MCIgY3k9IjczIiByPSIyOSIgZmlsbD0iI2FiYzBlOSIgb3BhY2l0eT0iLjgiLz48cGF0aCBkPSJNMjggMTY0IFEzMCAxMTAgOTAgMTEwIFExNTAgMTEwIDE1MiAxNjQiIGZpbGw9IiNhYmMwZTkiIG9wYWNpdHk9Ii41NSIvPjwvc3ZnPg==';
    // Build the DOM for ONE history entry. Used by both the full rebuild and the incremental append.
    // Action buttons carry data-action; a single delegated listener on #chat-window handles them, so no
    // per-message closures capture an array index that goes stale after a delete.
    function createChatBubble(isUser){
        return homeMake('div',`message-bubble p-4 rounded-2xl shadow-sm ${isUser ? 'bg-blue-600 text-white rounded-tr-none' : 'bg-slate-900 border border-slate-800 text-slate-200 rounded-tl-none'}`);
    }
    function paintChatMessageContent(host,thread,m){
        const parsed=m.role==='assistant'?splitStoryReply(sceneMessageText(m)):{text:m.text,reasoning:''};
        const reasoning=m.role==='assistant'&&combineReasoning(typeof m.reasoning==='string'?m.reasoning:'',parsed.reasoning);
        const text=m.role==='assistant'?displaySceneClock(parsed.text)||(reasoning?'No story reply. Regenerate to try again.':''):parsed.text;
        let thinking=host.querySelector(':scope > .chat-reasoning');
        if(reasoning){
            if(!thinking){
                thinking=homeMake('details','chat-reasoning');
                const summary=homeMake('summary');
                summary.textContent='Thinking';
                thinking.append(summary,homeMake('div','chat-reasoning-text'));
                host.prepend(thinking);
            }
            thinking.lastElementChild.textContent=reasoning;
        }else if(thinking){
            thinking.remove();
            thinking=null;
        }
        if(m.role==='assistant'&&m.castParts?.length){
            host.replaceChildren();
            const castParts=m.castParts.map(part=>({...part,text:cleanReplyEnd(part.text||'')}));
            renderCastReply(host,{...m,text,castParts});
            if(thinking)host.prepend(thinking);
            return;
        }
        const existing=host.querySelector('.chat-message-line:not(.cast-reply-part) > .message-bubble');
        if(existing){
            applyRichText(existing,text);
            return;
        }
        const isUser=m.role==='user';
        const line=homeMake('div','chat-message-line');
        const wrap=homeMake('div','chat-message-avatar-wrap');
        const img=homeMake('img','chat-message-avatar');
        img.alt=isUser?'Your portrait':'Character portrait';
        img.title='Enlarge portrait';
        img.decoding='async';
        img.dataset.action='zoom';
        const char=state.characters[thread.charId];
        const avatar=isUser?state.persona.avatar:char?.avatar;
        img.src=avatar&&avatar!=='none'?safeUrl(avatar):PORTRAIT_PLACEHOLDER;
        wrap.append(img);
        if(!isUser)expressionApplyToImage(img,char,m);
        const bubble=createChatBubble(isUser);
        bubble.dataset.messageId=m.mid||'';
        applyRichText(bubble,text);
        line.append(wrap,bubble);
        host.replaceChildren(line);
        if(thinking)host.prepend(thinking);
    }
    function renderChatMessage(win, thread, m, index) {
        if(m.role==='media' && m.media?.source==='gallery'){
            storyMediaRender(win,thread,m,index);
            return win.lastElementChild;
        }
        const isUser = m.role === 'user';
        const group = document.createElement('div'); group.className = `msg-group flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`;
        group.dataset.messageId=m.mid||'';
        const bubbleContainer = document.createElement('div'); bubbleContainer.className = `flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`;
        const content=homeMake('div','chat-message-content');
        paintChatMessageContent(content,thread,m);

        const actions = document.createElement('div'); actions.className = 'msg-actions flex flex-wrap items-center gap-3 mt-1';
        const copyBtn = homeMake('button', 'text-[10px] text-slate-500 hover:text-blue-400 transition');
        copyBtn.type = 'button';
        copyBtn.dataset.action = 'copy-message';
        copyBtn.textContent = 'Copy';
        copyBtn.setAttribute('aria-label', 'Copy message');
        actions.appendChild(copyBtn);
        const delBtn = document.createElement('button'); delBtn.className = "text-[10px] text-slate-500 hover:text-red-400 transition"; delBtn.innerText = "Delete"; delBtn.dataset.action = 'delete';
        actions.appendChild(delBtn);
        if(m.role === 'assistant') {
            const voiceBtn=homeMake('button','text-[10px] text-slate-500 hover:text-blue-400 transition');
            voiceBtn.type='button';voiceBtn.dataset.action='voice-play';voiceBtn.dataset.messageId=m.mid;
            voiceBtn.textContent='Play';
            voiceBtn.setAttribute('aria-label','Read this reply aloud');
            window.multiverseVoice?.updateReplyButton(voiceBtn);
            actions.appendChild(voiceBtn);
            actions.appendChild(renderReplyVersions(m));
            const editBtn=document.createElement('button');
            editBtn.type='button';
            editBtn.className='text-[10px] text-slate-500 hover:text-blue-400 transition';
            editBtn.textContent='Edit';
            editBtn.setAttribute('aria-label','Edit reply');
            editBtn.dataset.action='edit-reply';
            editBtn.dataset.messageId=m.mid;
            editBtn.style.minWidth='30px';
            editBtn.style.minHeight='24px';
            actions.appendChild(editBtn);
        }
        if(rememberableMessage(m)){
            const remember=homeMake('button','text-xs transition');
            remember.type='button';remember.dataset.action='remember-message';remember.dataset.messageId=m.mid;
            remember.style.minWidth='30px';remember.style.minHeight='24px';
            configureRememberButton(remember,thread,m);
            const feedback=homeMake('span','setting-note');feedback.dataset.rememberFeedback='';feedback.setAttribute('role','status');
            actions.append(remember,feedback);
        }

        bubbleContainer.append(content,actions);
        group.append(bubbleContainer);
        win.appendChild(group);
        return group;
    }

    function renderReplyVersions(message){
        const {selected,alternatives}=MULTIVERSE_REPLY_VERSIONS.read(message);
        const total=alternatives.length+1;
        const controls=homeMake('span','reply-version-controls');
        const button=(action,text,label)=>{
            const element=homeMake('button','text-[10px] text-slate-500 hover:text-blue-400 transition');
            element.type='button';
            element.dataset.action=action;
            element.dataset.messageId=message.mid;
            element.textContent=text;
            element.setAttribute('aria-label',label);
            return element;
        };
        const previous=button('reply-version-prev','‹','Previous reply version');
        previous.disabled=selected===0;
        const count=homeMake('span','reply-version-count');
        count.textContent=`${selected+1} / ${total}`;
        count.setAttribute('aria-live','polite');
        const next=button('reply-version-next','›',selected+1===total?'Generate another reply version':'Next reply version');
        controls.append(button('regenerate','Regenerate','Regenerate and keep previous versions'),previous,count,next);
        return controls;
    }
    // Index of a rendered entry = its position among #chat-window's message children. Computed at click
    // time, so it is always current even after earlier messages were deleted.
    function chatEntryIndex(win, el) {
        const entry = el.closest('.msg-group');
        if(!entry || entry.parentElement !== win) return -1;
        let n = 0;
        for(const child of win.children) {
            if(child === entry) return n;
            if(child.classList.contains('msg-group')) n++;
        }
        return -1;
    }
    const replyEditModal=document.getElementById('reply-edit-modal');
    const replyEditText=document.getElementById('reply-edit-text');
    const replyEditStatus=document.getElementById('reply-edit-status');
    let replyEdit=null;
    function closeReplyEditor(){
        if(!replyEdit)return;
        const {button}=replyEdit;
        replyEdit=null;
        replyEditText.value='';
        replyEditModal.classList.add('hidden');
        if(button.isConnected)button.focus({preventScroll:true});
    }
    function openReplyEditor(button){
        if(isGenerating()){
            setStatus('Wait for the current reply to finish before editing.','status-warning');
            return;
        }
        const thread=activeThread();
        const message=thread?.history.find(item=>item.mid===button.dataset.messageId&&item.role==='assistant');
        if(!message)return;

        if(message.castParts?.length){
            const {body}=takeSceneHeader(message.text);
            const opening=message.text.slice(0,message.text.length-body.length);
            replyEditText.value=opening+castPartsText(message.castParts,true);
        }else replyEditText.value=storyMessageText(message);
        replyEdit={thread,message,button,originalText:message.text,initialValue:replyEditText.value};
        replyEditStatus.textContent='';
        replyEditModal.classList.remove('hidden');
        replyEditText.focus();
    }
    async function saveReplyEdit(event){
        event.preventDefault();
        if(!replyEdit)return;
        const {thread,message,originalText,initialValue}=replyEdit;
        if(isGenerating()){
            replyEditStatus.textContent='Wait for the current reply to finish.';
            return;
        }
        if(activeThread()!==thread||!thread.history.includes(message)||message.text!==originalText){
            replyEditStatus.textContent='The story or reply changed. Reopen the editor to continue.';
            return;
        }
        const text=replyEditText.value;
        if(!text.trim()){
            replyEditStatus.textContent='Enter a reply before saving.';
            return;
        }
        closeReplyEditor();
        if(text===initialValue)return;

        const laterMessages=thread.history.slice(thread.history.indexOf(message)+1);
        const previousDisplay=laterMessages.map(sceneMessageText);
        const wasCast=Array.isArray(message.castParts)&&message.castParts.length;
        const oldReply=splitStoryReply(message.text);
        if(oldReply.reasoning)message.reasoning=combineReasoning(message.reasoning,oldReply.reasoning);
        message.text=text;
        if(!wasCast){
            // An edit to the prose should preserve the timestamp used to
            // recover the clock for the rest of this saved scene.
            const header=value=>value.slice(0,value.length-takeSceneHeader(value).body.length).trimEnd();
            const storedHeader=header(originalText),shownHeader=header(initialValue);
            if(storedHeader&&shownHeader&&shownHeader!==storedHeader&&header(text)===shownHeader){
                const {body}=takeSceneHeader(text);
                message.text=storedHeader+(body?'\n\n'+body:'');
            }
        }
        if(wasCast){
            const {body}=takeSceneHeader(text);
            const cards=storyCast(thread);
            for(const part of message.castParts){
                if(part.name&&!cards.some(card=>card.name===part.name))cards.push({id:part.charId,name:part.name});
            }
            const parts=readCastParts(body,cards);
            message.castParts=parts.length?parts:[{text:body}];
            if(parts.length)message.text=text.slice(0,text.length-body.length)+castPartsText(parts);
        }
        flagRememberedFacts(thread,[message]);
        invalidateRollingMemory(thread,message.mid);
        prepareSceneHistory(thread.history);
        const clockChanged=laterMessages.some((item,index)=>sceneMessageText(item)!==previousDisplay[index]);
        const bubble=document.querySelector(`#chat-window .message-bubble[data-message-id="${CSS.escape(message.mid)}"]`);
        const content=bubble?.closest('.chat-message-content');
        if(content&&!wasCast&&!clockChanged){
            paintChatMessageContent(content,thread,message);
            refreshRememberButton(thread,message.mid);
            refreshPeople();
        }else{
            displayChat({preserveScroll:true});
        }
        renderMemoryPanel();
        const savedText=message.text;
        const saved=await saveState();
        if(activeThread()===thread&&message.text===savedText){
            setStatus(saved?'Reply edit saved.':'Reply edited. Server save could not be confirmed.',saved?'status-good':'status-warning');
        }
    }
    document.getElementById('reply-edit-form').addEventListener('submit',saveReplyEdit);
    document.getElementById('reply-edit-close').addEventListener('click',closeReplyEditor);
    document.getElementById('reply-edit-cancel').addEventListener('click',closeReplyEditor);
    replyEditModal.addEventListener('click',e=>{if(e.target===replyEditModal)closeReplyEditor();});
    document.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&replyEdit){e.preventDefault();closeReplyEditor();}
    });

    let chatScrollVersion=0;
    let chatOpening=null;
    function setupChatDelegation() {
        const win = document.getElementById('chat-window');
        if(!win || win.dataset.delegated) return;
        win.dataset.delegated = '1';
        for(const event of ['wheel','touchstart','pointerdown','keydown','people-jump']){
            win.addEventListener(event,()=>{++chatScrollVersion;},{passive:true});
        }
        win.addEventListener('click', (e) => {
            const target = e.target.closest('[data-action]');
            if(!target || !win.contains(target)) return;
            const action = target.dataset.action;
            if(action === 'zoom') { zoomAvatar(target.src); return; }
            if(action === 'regenerate') { regenerateLast(target.dataset.messageId); return; }
            if(action === 'reply-version-prev'||action === 'reply-version-next'){
                if(changeReplyVersion(target.dataset.messageId,action==='reply-version-prev'?-1:1)&&!target.isConnected){
                    const group=win.querySelector(`.msg-group[data-message-id="${CSS.escape(target.dataset.messageId)}"]`);
                    const selector=`[data-action="${action}"]:not(:disabled)`;
                    (group?.querySelector(selector)||group?.querySelector('[data-action="reply-version-next"]'))?.focus({preventScroll:true});
                }
                return;
            }
            if(action === 'edit-reply') { openReplyEditor(target); return; }
            if(action === 'copy-message') {
                const message = activeThread()?.history[chatEntryIndex(win, target)];
                if (typeof message?.text === 'string' && message.text) {
                    copyMessage(target, storyMessageText(message), message.role);
                }
                return;
            }
            if(action === 'remember-message') { onRememberMessage(target); return; }
            if(action === 'voice-play') {
                const thread=activeThread();
                const message=thread?.history.find(message=>message.mid===target.dataset.messageId);
                if(message)window.multiverseVoice?.readReply(thread,{...message,text:storyMessageText(message)});
                return;
            }
            if(action === 'delete') {
                const index = chatEntryIndex(win, target);
                if(index >= 0) deleteMessage(index);
            }
        });
    }
    // Full rebuild: story switch, deletion, regeneration and expression changes.
    function displayChat({openAt,preserveScroll=false}={}) {
        const win=document.getElementById('chat-window');
        setupChatDelegation();
        if(!preserveScroll){++chatScrollVersion;chatOpening=null;}
        const previousTop=preserveScroll?win.scrollTop:0;
        const wasAtBottom=preserveScroll&&chatNearBottom(win);
        storyMediaClearObjectURLs();
        const thread=state.threads.find(t=>t.id===state.activeThreadId);
        if(!thread){win.replaceChildren();refreshPeople();return;}
        prepareSceneHistory(thread.history);
        const stage=document.createElement('div');
        thread.history.forEach((m,index)=>renderChatMessage(stage,thread,m,index));
        win.replaceChildren(...stage.childNodes);
        if(thread.greetingVideo)greetingInsertCard(win,thread);

        // A late expression-pack refresh must honour the original opening target,
        // unless the reader has interacted with the chat in the meantime.
        if(openAt)chatOpening={threadId:thread.id,position:openAt,version:chatScrollVersion};
        const opening=chatOpening?.threadId===thread.id && chatOpening.version===chatScrollVersion
            ? chatOpening.position : null;
        const top=opening==='start'?0:(opening==='end'||!preserveScroll||wasAtBottom?win.scrollHeight:previousTop);
        win.scrollTo({top,behavior:'instant'});
        if(opening==='end'||(!opening&&wasAtBottom)){
            const version=chatScrollVersion;
            const align=()=>{
                if(version!==chatScrollVersion || activeThread()!==thread)return;
                win.lastElementChild?.scrollIntoView({block:'end',behavior:'instant'});
                win.scrollTo({top:win.scrollHeight,behavior:'instant'});
            };
            requestAnimationFrame(()=>{align();requestAnimationFrame(align);});
            // Content-visibility and images can change the height after the first frames.
            setTimeout(align,250);
            setTimeout(align,900);
        }
        refreshPeople();
        updateSendButtonMode();
    }
    // Incremental path for the common turns (you sent a message / a reply finished): render only the
    // new tail entry instead of tearing down and rebuilding the entire conversation.
    // Falls back to a full rebuild whenever the DOM and history are not in the expected 1:1 state.
    function appendChatMessage() {
        const win = document.getElementById('chat-window');
        const thread = state.threads.find(t => t.id === state.activeThreadId);
        if(!thread) return displayChat();
        // Only .msg-group children correspond to history entries (the greeting card is a separate
        // prepended <section> and is intentionally not counted).
        const rendered = Array.from(win.children).filter(c => c.classList.contains('msg-group')).length;
        const expected = thread.history.length;
        if(rendered !== expected - 1) return displayChat();
        const wasNearBottom = win.scrollHeight - win.clientHeight - win.scrollTop < 200;
        renderChatMessage(win, thread, thread.history[expected - 1], expected - 1);
        if(wasNearBottom) win.scrollTop = win.scrollHeight;
        refreshPeople();
        updateSendButtonMode();
    }


    function closeEditorForStoryChange(id){
        if(replyEdit&&replyEdit.thread.id!==id)closeReplyEditor();
    }

    return {
        createChatBubble, paintChatMessageContent, renderChatMessage, displayChat, appendChatMessage,
        closeEditorForStoryChange
    };
}
