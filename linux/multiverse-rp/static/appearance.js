// Maintain the Linux copy. Run node tools/check_ui_modules.cjs --sync to refresh the Windows copy.
function createMultiverseAppearance({read,write}){
    const UI_KEY='multiverse_studio_ui_v1';
    const UI_DEFAULT={theme:'midnight',portrait:'regular',width:'wide',font:'regular'};
    function readUiPrefs(){
        try{
            const saved=JSON.parse(read(UI_KEY)||'null');
            return saved&&typeof saved==='object'&&!Array.isArray(saved)?{...UI_DEFAULT,...saved}:null;
        }catch(_){return null;}
    }
    const initialUiPrefs=readUiPrefs();
    let uiPrefs=initialUiPrefs||{...UI_DEFAULT};
    const THEMES=[['oled','OLED Black','#000000','#85aaff'],['midnight','Midnight','#090f1c','#6696ff'],['graphite','Graphite','#1b1d21','#aab8ff'],['forest','Forest','#112323','#73dbc1'],['plum','Plum','#241b2f','#d6a4fb'],['light','Daylight','#f4f7ff','#396add']];
    function applyUiPrefs(persist=false){
        document.body.dataset.theme=uiPrefs.theme;
        document.body.dataset.portrait=uiPrefs.portrait;
        document.body.dataset.chatWidth=uiPrefs.width;
        document.body.dataset.font=uiPrefs.font;
        // Optional: set uiPrefs.reduceEffects=true (e.g. localStorage UI prefs) to drop backdrop blur on weak GPUs.
        document.body.classList.toggle('reduce-effects',uiPrefs.reduceEffects===true);
        if(persist)write(UI_KEY,JSON.stringify(uiPrefs));
    }
    function loadAppearanceUI(){
        const holder=document.getElementById('theme-options');holder.replaceChildren();
        for(const [id,name,background,accent] of THEMES){
            const btn=document.createElement('button');btn.type='button';btn.className='theme-choice';btn.setAttribute('aria-pressed',String(uiPrefs.theme===id));
            const swatch=document.createElement('span');swatch.className='swatch';swatch.style.background=`linear-gradient(140deg,${background} 55%,${accent} 55%)`;
            btn.appendChild(swatch);btn.appendChild(document.createTextNode(name));btn.onclick=()=>{uiPrefs.theme=id;applyUiPrefs(true);loadAppearanceUI();};holder.appendChild(btn);
        }
        document.getElementById('ui-portrait-size').value=uiPrefs.portrait;
        document.getElementById('ui-chat-width').value=uiPrefs.width;
        document.getElementById('ui-font-size').value=uiPrefs.font;
        loadRpTypographyUI();
        loadRpBubbleUI();
    }
    for(const [id,key] of [['ui-portrait-size','portrait'],['ui-chat-width','width'],['ui-font-size','font']]){
        document.getElementById(id).addEventListener('change',e=>{uiPrefs[key]=e.target.value;applyUiPrefs(true);});
    }
    applyUiPrefs();
    if(!initialUiPrefs)window.addEventListener('pageshow',()=>{
        const saved=readUiPrefs();
        if(saved){uiPrefs=saved;applyUiPrefs();}
    },{once:true});

    // Browser-only typography preferences: no changes to story persistence, prompt context or rich-text parser.
    const RP_TYPE_KEY='multiverse_story_typography_v1';
    const RP_UI_TYPE_ROLES=['toolbar','composer'];
    const RP_TYPE_ROLES=['narration','dialogue','quote','texting','user',...RP_UI_TYPE_ROLES];
    const RP_UI_TYPE_SCALES={small:0.9,regular:1,large:1.12,'extra-large':1.22};
    const RP_TYPE_FONTS={
        system:'system-ui,-apple-system,"Segoe UI",sans-serif',arial:'Arial,Helvetica,sans-serif',
        verdana:'Verdana,Geneva,sans-serif',trebuchet:'"Trebuchet MS",Arial,sans-serif',
        georgia:'Georgia,"Times New Roman",serif',times:'"Times New Roman",Times,serif',
        palatino:'Palatino,"Palatino Linotype",Georgia,serif',courier:'"Courier New",Courier,monospace'
    };
    function readRpTypePrefs(){
        try{const p=JSON.parse(read(RP_TYPE_KEY)||'{}');return p&&typeof p==='object'&&!Array.isArray(p)?p:{}}catch(_){return {}}
    }
    let rpTypePrefs=readRpTypePrefs();
    function rpThemeColour(role){
        const css=getComputedStyle(document.body);
        const val=name=>css.getPropertyValue(name).trim();
        return {narration:val('--muted')||'#a1aec3',dialogue:val('--ink')||'#f8fafc',
            quote:'#f5d99c',texting:val('--accent')||'#6696ff',user:'#ffffff',
            toolbar:val('--muted')||'#a1aec3',composer:val('--ink')||'#f8fafc'}[role];
    }
    function rpHexColour(colour){
        const c=document.createElement('span');c.style.color=colour;document.body.appendChild(c);
        const rgb=getComputedStyle(c).color.match(/\d+/g);c.remove();
        if(!rgb||rgb.length<3)return '#ffffff';
        return '#'+rgb.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
    }
    function applyRpTypography(){
        const root=document.body.style;
        for(const role of RP_TYPE_ROLES){
            const row=rpTypePrefs[role]||{};
            const font=RP_TYPE_FONTS[row.font];
            if(font)root.setProperty('--rp-font-'+role,font);
            else root.removeProperty('--rp-font-'+role);
            if(typeof row.colour==='string'&&/^#[0-9a-fA-F]{6}$/.test(row.colour))root.setProperty('--rp-colour-'+role,row.colour);
            else root.removeProperty('--rp-colour-'+role);
        }
        for(const role of RP_UI_TYPE_ROLES){
            const size=rpTypePrefs[role]?.size;
            if(Object.hasOwn(RP_UI_TYPE_SCALES,size))root.setProperty('--rp-scale-'+role,RP_UI_TYPE_SCALES[size]);
            else root.removeProperty('--rp-scale-'+role);
        }
        // User-side quotations have their own fallback for visibility on blue backgrounds.
        const q=rpTypePrefs.quote?.colour;
        if(typeof q==='string'&&/^#[0-9a-fA-F]{6}$/.test(q))root.setProperty('--rp-colour-quote-user',q);
        else root.removeProperty('--rp-colour-quote-user');
        write(RP_TYPE_KEY,JSON.stringify(rpTypePrefs));
    }
    function loadRpTypographyUI(){
        for(const role of RP_TYPE_ROLES){
            const row=rpTypePrefs[role]||{};
            document.getElementById('rp-type-font-'+role).value=RP_TYPE_FONTS[row.font]?row.font:'default';
            document.getElementById('rp-type-colour-'+role).value=rpHexColour(row.colour||rpThemeColour(role));
            document.getElementById('rp-type-theme-'+role).textContent=row.colour?'Reset colour':'Theme colour';
        }
        for(const role of RP_UI_TYPE_ROLES){
            const size=rpTypePrefs[role]?.size;
            document.getElementById('rp-type-size-'+role).value=Object.hasOwn(RP_UI_TYPE_SCALES,size)?size:'default';
        }
    }
    for(const role of RP_TYPE_ROLES){
        document.getElementById('rp-type-font-'+role).addEventListener('change',e=>{
            rpTypePrefs[role]={...(rpTypePrefs[role]||{}),font:e.target.value};applyRpTypography();
        });
        document.getElementById('rp-type-colour-'+role).addEventListener('input',e=>{
            rpTypePrefs[role]={...(rpTypePrefs[role]||{}),colour:e.target.value};applyRpTypography();loadRpTypographyUI();
        });
        document.getElementById('rp-type-theme-'+role).addEventListener('click',()=>{
            rpTypePrefs[role]={...(rpTypePrefs[role]||{}),colour:null};applyRpTypography();loadRpTypographyUI();
        });
    }
    for(const role of RP_UI_TYPE_ROLES){
        document.getElementById('rp-type-size-'+role).addEventListener('change',e=>{
            rpTypePrefs[role]={...(rpTypePrefs[role]||{}),size:e.target.value};applyRpTypography();
        });
    }
    document.getElementById('rp-type-reset').addEventListener('click',()=>{
        rpTypePrefs={};applyRpTypography();loadRpTypographyUI();
    });
    applyRpTypography();


    // Per-browser bubble appearance only. Story records, prompts and memory are untouched.
    const RP_BUBBLE_KEY='multiverse_chat_bubble_style_v1';
    const RP_BUBBLE_ROLES=['character','user'];
    const RP_BUBBLE_COLOURS=['bg','text','border'];
    const RP_BUBBLE_SELECTS=['shape','style','borderWidth','shadow','padding'];
    const RP_BUBBLE_VALID={
      shape:['theme','square','soft','rounded','pill'],
      style:['theme','flat','outlined','glass','gradient'],
      borderWidth:['theme','0','1','2','3'],
      shadow:['theme','none','soft','strong'],
      padding:['theme','compact','comfortable','spacious']
    };
    function readRpBubblePrefs(){
      try{const data=JSON.parse(read(RP_BUBBLE_KEY)||'{}');return data&&typeof data==='object'&&!Array.isArray(data)?data:{}}catch(_){return {}}
    }
    let rpBubblePrefs=readRpBubblePrefs();
    function rpBubbleTheme(role,key){
      const cs=getComputedStyle(document.body),get=k=>cs.getPropertyValue(k).trim();
      const defaults=role==='character'?{bg:get('--assistant'),text:get('--ink'),border:get('--stroke')}: {bg:get('--user'),text:'#ffffff',border:get('--user')};
      return defaults[key]||'#ffffff';
    }
    function rpBubbleSaved(role){
      const obj=rpBubblePrefs[role];return obj&&typeof obj==='object'&&!Array.isArray(obj)?obj:{};
    }
    function rpBubbleValidColor(s){return typeof s==='string'&&/^#[0-9a-fA-F]{6}$/.test(s)}
    function rpBubbleConfig(role){
      const row=rpBubbleSaved(role);
      const pick=k=>RP_BUBBLE_VALID[k].includes(String(row[k]))?String(row[k]):'theme';
      const bg=rpBubbleValidColor(row.bg)?row.bg:rpBubbleTheme(role,'bg');
      const text=rpBubbleValidColor(row.text)?row.text:rpBubbleTheme(role,'text');
      const border=rpBubbleValidColor(row.border)?row.border:rpBubbleTheme(role,'border');
      const shape=pick('shape'),style=pick('style'),shadow=pick('shadow'),padding=pick('padding'),thick=pick('borderWidth');
      const radius={theme:'17px',square:'0px',soft:'8px',rounded:'22px',pill:'35px'}[shape];
      const borderWidth=thick==='theme'?(role==='character'?'1px':'0px'):thick+'px';
      const pad={theme:['20px','23px'],compact:['10px','13px'],comfortable:['16px','19px'],spacious:['23px','29px']}[padding];
      const shadowValue={theme:'0 7px 20px var(--shadow)',none:'none',soft:'0 3px 10px var(--shadow)',strong:'0 12px 32px var(--shadow)'}[shadow];
      let image='none',finalBg=bg,blur='none',finalWidth=borderWidth;
      if(style==='outlined'){finalBg='transparent';finalWidth=thick==='theme'?'2px':borderWidth;}
      if(style==='glass'){finalBg=`color-mix(in srgb, ${bg} 55%, transparent)`;blur='blur(12px)';}
      if(style==='gradient'){image=`linear-gradient(145deg,color-mix(in srgb, ${bg} 75%, white),${bg})`;}
      const hasCustom=Object.values(row).some((v)=>v!=null&&v!==''&&v!=='theme');
      return {bg:finalBg,text,border,radius,image,blur,borderWidth:finalWidth,shadow:shadowValue,padding:pad[0]+' '+pad[1],padY:pad[0],padX:pad[1],hasCustom};
    }
    function applyRpBubbleStyles(){
      const style=document.body.style;
      for(const role of RP_BUBBLE_ROLES){
        const c=rpBubbleConfig(role),pre='--rp-'+role+'-';
        for(const [key,val] of Object.entries({bg:c.bg,text:c.text,border:c.border,radius:c.radius,image:c.image,blur:c.blur,'border-width':c.borderWidth,shadow:c.shadow,padding:c.padding,'pad-y':c.padY,'pad-x':c.padX}))style.setProperty(pre+key,val);
        document.body.setAttribute('data-rp-bubble-'+role,c.hasCustom?'on':'off');
        const demo=document.getElementById('rp-bubble-preview-'+role);
        if(demo){Object.assign(demo.style,{background:c.bg,backgroundImage:c.image,color:c.text,border:c.borderWidth+' solid '+c.border,borderRadius:c.radius,boxShadow:c.shadow,backdropFilter:c.blur,padding:c.padding});}
      }
      write(RP_BUBBLE_KEY,JSON.stringify(rpBubblePrefs));
    }
    function loadRpBubbleUI(){
      for(const role of RP_BUBBLE_ROLES){
        const row=rpBubbleSaved(role);
        for(const k of RP_BUBBLE_COLOURS){
          document.getElementById('rp-bubble-'+role+'-'+k).value=rpHexColour(rpBubbleValidColor(row[k])?row[k]:rpBubbleTheme(role,k));
          const reset=document.querySelector('[data-rp-bubble-reset="'+role+':'+k+'"]');
          reset.textContent=rpBubbleValidColor(row[k])?'Reset':'Theme';
        }
        for(const k of RP_BUBBLE_SELECTS)document.getElementById('rp-bubble-'+role+'-'+k).value=RP_BUBBLE_VALID[k].includes(String(row[k]))?String(row[k]):'theme';
      }
      applyRpBubbleStyles();
    }
    for(const role of RP_BUBBLE_ROLES){
      for(const key of RP_BUBBLE_COLOURS){
        document.getElementById('rp-bubble-'+role+'-'+key).addEventListener('input',e=>{
          rpBubblePrefs[role]={...rpBubbleSaved(role),[key]:e.target.value};applyRpBubbleStyles();
          document.querySelector('[data-rp-bubble-reset="'+role+':'+key+'"]').textContent='Reset';
        });
        document.querySelector('[data-rp-bubble-reset="'+role+':'+key+'"]').addEventListener('click',()=>{
          const row={...rpBubbleSaved(role)};delete row[key];rpBubblePrefs[role]=row;loadRpBubbleUI();
        });
      }
      for(const key of RP_BUBBLE_SELECTS){
        document.getElementById('rp-bubble-'+role+'-'+key).addEventListener('change',e=>{
          const row={...rpBubbleSaved(role)};
          if(e.target.value==='theme')delete row[key];else row[key]=e.target.value;
          rpBubblePrefs[role]=row;applyRpBubbleStyles();
        });
      }
    }
    document.getElementById('rp-bubble-reset-all').addEventListener('click',()=>{rpBubblePrefs={};loadRpBubbleUI();});
    applyRpBubbleStyles();

    return {loadAppearanceUI};
}
