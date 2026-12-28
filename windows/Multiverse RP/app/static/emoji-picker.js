// Maintain the Linux copy. Run node tools/check_ui_modules.cjs --sync to refresh the Windows copy.
// Emoji UI lives outside the saved story; no effect on messages until Send.
function setupMultiverseEmojiPicker(){
    const input=document.getElementById('user-input');
    const toggle=document.getElementById('emoji-button');
    const picker=document.getElementById('emoji-picker');
    const search=document.getElementById('emoji-search');
    const tabs=document.getElementById('emoji-categories');
    const results=document.getElementById('emoji-results');
    const groups=[
        ['Smileys','😀 😃 😄 😁 😆 😅 😂 🤣 😊 🙂 🙃 😉 😍 🥰 😘 😋 😎 🤩 🥳 😏 😒 😔 😢 😭 😤 😡 🤯 😳 🥺 😬 🫠 🤔 🤗 🤭 🫣 🤫 😴 🤒 🤢 🤮 😈 👻 💀 🤖 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 ❤️‍🔥 💕 💖 💗 💘'],
        ['Gestures','👍 👎 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👋 🤚 🖐️ ✋ 🖖 👏 🙌 👐 🤲 🙏 💪 🫶 🫰 🖕 ☝️ 👆 👇 👉 👈 ✊ 👊 🤛 🤜 🤝'],
        ['People','👶 🧒 👦 👧 🧑 👨 👩 👴 👵 👮 🕵️ 👩‍⚕️ 👨‍⚕️ 👩‍💻 👨‍💻 🧙 🧛 🧝 🧟 🧞 🧜 🧚 🦸 🦹 🥷 👑 💃 🕺 👫 👭 👬 🫂'],
        ['Animals','🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦉 🐺 🐗 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🦎 🐙 🐬 🦈 🐳 🦖 🐉'],
        ['Food','🍎 🍏 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥑 🍆 🥦 🥕 🌶️ 🍞 🥐 🥨 🧀 🍔 🍟 🍕 🌮 🌯 🍜 🍣 🍩 🍪 🎂 🍫 🍿 ☕ 🍵'],
        ['Travel','🚗 🚕 🚌 🚑 🚒 🚓 🏎️ 🚲 🛵 🏍️ 🚂 🚆 ✈️ 🚀 🛸 🚢 ⛵ 🏠 🏡 🏰 🏯 🗼 🏝️ 🏖️ 🏜️ 🏔️ 🌋 🌍 🌎 🌏 🌙 ⭐ 🌟 🌞 🌧️ ⛈️ ❄️ 🔥'],
        ['Activities','⚽ 🏀 🏈 ⚾ 🎾 🏐 🎱 🏓 🥊 🏆 🥇 🎮 🕹️ 🎲 ♟️ 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎸 🎻 📷 📸 📚 ✍️ 💻 📱 🎁 🎉 🎊'],
        ['Symbols','✅ ❌ ❗ ❓ ‼️ ⁉️ 💯 💢 💬 🗯️ 💤 💥 💫 ✨ 💦 🕳️ 🔔 🔕 🔒 🔓 🔑 ⚠️ ⛔ 🚫 ♻️ 🔥 ⭐ 🔥 💎 💰 💡 🕯️ 🗡️ ⚔️ 🛡️ 🏹']
    ];
    const icons=['🕘','😀','👍','🧑','🐱','🍕','✈️','🎮','💯'];
    const categories=[['Recent',''],...groups];
    let category=1;
    let recent=[];
    try{const stored=JSON.parse(localStorage.getItem('multiverse-emoji-recent')||'[]');if(Array.isArray(stored))recent=stored.filter(x=>typeof x==='string').slice(0,28);}catch(e){}
    const entries=groups.map(([name,items])=>[name,items.split(' ')]);
    function close(){picker.classList.add('hidden');toggle.setAttribute('aria-expanded','false');}
    function render(){
        tabs.replaceChildren();results.replaceChildren();
        categories.forEach(([name],i)=>{
            const b=document.createElement('button');b.type='button';b.textContent=icons[i];b.title=name;b.setAttribute('aria-label',name);b.setAttribute('aria-pressed',String(i===category));
            b.addEventListener('click',()=>{category=i;search.value='';render();});tabs.appendChild(b);
        });
        const q=search.value.trim().toLowerCase();
        let options;
        if(q){
            options=[];
            const keywordMap={love:'❤️ 🥰 😍 💕 💖 🫶',laugh:'😂 🤣 😆 😅',sad:'😢 😭 😔 💔',angry:'😡 😤 💢',happy:'😀 😁 😊 🥳',kiss:'😘 💋',wink:'😉',hug:'🤗 🫂',heart:'❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💕 💖',music:'🎵 🎶 🎸 🎤 🎧',cat:'🐱',dog:'🐶',fire:'🔥',yes:'✅ 👍',no:'❌ 👎',thumb:'👍 👎',cry:'😭 😢',thinking:'🤔',smile:'😊 🙂 😀',eye:'👀',star:'⭐ 🌟 ✨',party:'🥳 🎉 🎊',sleep:'😴 💤',food:'🍕 🍔 🍟',coffee:'☕'};
            for(const [word,emojis] of Object.entries(keywordMap))if(word.includes(q)||q.includes(word))options.push(...emojis.split(' '));
            for(const [name,items] of entries)if(name.toLowerCase().includes(q))options.push(...items);
            options=[...new Set(options)];
        }else options=category===0?recent:entries[category-1][1];
        if(!options.length){const empty=document.createElement('div');empty.id='emoji-empty';empty.textContent=q?'No matching emojis':'Your recently used emojis will appear here.';results.appendChild(empty);return;}
        options.forEach(emoji=>{
            const b=document.createElement('button');b.type='button';b.textContent=emoji;b.title='Insert '+emoji;b.setAttribute('aria-label','Insert '+emoji);
            b.addEventListener('click',()=>{
                const start=input.selectionStart??input.value.length,end=input.selectionEnd??start;
                input.setRangeText(emoji,start,end,'end');input.dispatchEvent(new Event('input',{bubbles:true}));
                recent=[emoji,...recent.filter(x=>x!==emoji)].slice(0,28);
                try{localStorage.setItem('multiverse-emoji-recent',JSON.stringify(recent));}catch(e){}
                close();input.focus();
            });results.appendChild(b);
        });
    }
    toggle.addEventListener('click',()=>{
        const opening=picker.classList.contains('hidden');
        if(!opening){close();return;}
        picker.classList.remove('hidden');toggle.setAttribute('aria-expanded','true');render();search.focus();
    });
    search.addEventListener('input',render);
    document.addEventListener('pointerdown',e=>{if(!picker.contains(e.target)&&!toggle.contains(e.target))close();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!picker.classList.contains('hidden')){close();input.focus();}});
}
