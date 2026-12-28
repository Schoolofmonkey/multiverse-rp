// Maintain the Linux copy. Run node tools/check_portrait_cropper.cjs --sync to refresh the Windows copy.
(() => {
    const AVATAR_CROP_MODES={square:{w:512,h:512,label:'Square 1:1'},portrait45:{w:640,h:800,label:'Portrait 4:5'},portrait34:{w:768,h:1024,label:'Portrait 3:4'}};
    const avatarCropState={source:'',img:null,mode:'portrait45',zoom:1,panX:0,panY:0,callback:null,title:'Crop character portrait',host:null};
    function avatarCropLayout(){
        const mode=AVATAR_CROP_MODES[avatarCropState.mode]||AVATAR_CROP_MODES.portrait45;
        const stage=document.getElementById('avatar-crop-stage');
        const wrap=document.querySelector('#avatar-crop-modal .crop-stage-wrap');
        const maxH=Math.max(230,window.innerHeight<600?260:Math.min(window.innerHeight*0.56,510));
        const maxW=Math.min(390,(wrap?.clientWidth||520)-32,maxH*mode.w/mode.h);
        const stageW=Math.max(135,maxW);
        const stageH=Math.round(stageW*(mode.h/mode.w));
        stage.style.width=stageW+'px';stage.style.height=stageH+'px';
        return {mode,stageW,stageH};
    }
    function avatarCropTransforms(){
        const {stageW,stageH}=avatarCropLayout();
        const img=avatarCropState.img; if(!img)return null;
        const base=Math.max(stageW/img.naturalWidth,stageH/img.naturalHeight);
        const scale=base*avatarCropState.zoom;
        const drawW=img.naturalWidth*scale, drawH=img.naturalHeight*scale;
        const maxPanX=Math.max(0,(drawW-stageW)/2), maxPanY=Math.max(0,(drawH-stageH)/2);
        const left=(stageW-drawW)/2 + avatarCropState.panX*maxPanX;
        const top=(stageH-drawH)/2 + avatarCropState.panY*maxPanY;
        return {stageW,stageH,drawW,drawH,left,top};
    }
    function renderAvatarCropPreview(){
        const tx=avatarCropTransforms(); if(!tx)return;
        const imgEl=document.getElementById('avatar-crop-image');
        if(imgEl.src!==avatarCropState.source) imgEl.src=avatarCropState.source;
        imgEl.style.width=tx.drawW+'px'; imgEl.style.height=tx.drawH+'px'; imgEl.style.left=tx.left+'px'; imgEl.style.top=tx.top+'px';
        const preview=document.getElementById('avatar-crop-preview');
        const mode=AVATAR_CROP_MODES[avatarCropState.mode];
        const previewW=120,previewH=Math.round(previewW*mode.h/mode.w);
        const previewBox=preview.parentElement;
        previewBox.style.width=previewW+'px';previewBox.style.height=previewH+'px';
        const tmp=document.createElement('canvas');tmp.width=previewW;tmp.height=previewH;
        const c=tmp.getContext('2d');
        c.drawImage(avatarCropState.img,tx.left*previewW/tx.stageW,tx.top*previewH/tx.stageH,tx.drawW*previewW/tx.stageW,tx.drawH*previewH/tx.stageH);
        preview.src=tmp.toDataURL('image/jpeg',.84);
        preview.removeAttribute('style');
    }
    function closeAvatarCropper(){
        const modal=document.getElementById('avatar-crop-modal');
        modal.classList.add('hidden');
        const host=avatarCropState.host;
        if(host){
            avatarCropState.returnMarker.replaceWith(modal);
            avatarCropState.returnMarker=null;
            avatarCropState.host=null;
            if(host.open)host.close();
        }
        avatarCropState.callback=null;
        if(avatarCropState.source.startsWith('blob:'))URL.revokeObjectURL(avatarCropState.source);
        avatarCropState.source='';avatarCropState.img=null;
    }
    async function openAvatarCropper(source, callback, opts={}){
        const img=new Image(); img.src=source; await img.decode();
        const modal=document.getElementById('avatar-crop-modal');
        avatarCropState.source=source; avatarCropState.img=img; avatarCropState.mode=opts.mode||'portrait45'; avatarCropState.zoom=opts.zoom??1; avatarCropState.panX=0; avatarCropState.panY=opts.panY??0; avatarCropState.callback=callback; avatarCropState.title=opts.title||'Crop character portrait';
        document.getElementById('avatar-crop-title').textContent=avatarCropState.title;
        document.getElementById('avatar-crop-mode').value=avatarCropState.mode;
        const zoom=document.getElementById('avatar-crop-zoom');
        zoom.max=String(opts.maxZoom??260);
        zoom.value=String(avatarCropState.zoom*100);
        document.getElementById('avatar-crop-panx').value='0';
        document.getElementById('avatar-crop-pany').value=String(avatarCropState.panY*100);
        if(opts.host){
            avatarCropState.host=opts.host;
            avatarCropState.returnMarker=document.createComment('portrait cropper');
            modal.before(avatarCropState.returnMarker);
            opts.host.append(modal);
        }
        modal.classList.remove('hidden');
        if(opts.host){opts.host.showModal();zoom.focus();}
        renderAvatarCropPreview();
    }
    function avatarCropResult(){
        const tx=avatarCropTransforms(); if(!tx)return null; const mode=AVATAR_CROP_MODES[avatarCropState.mode]||AVATAR_CROP_MODES.portrait45;
        const canvas=document.createElement('canvas'); canvas.width=mode.w; canvas.height=mode.h; const ctx=canvas.getContext('2d');
        const scaleX=mode.w/tx.stageW, scaleY=mode.h/tx.stageH;
        ctx.drawImage(avatarCropState.img, tx.left*scaleX, tx.top*scaleY, tx.drawW*scaleX, tx.drawH*scaleY);
        return canvas.toDataURL('image/jpeg',0.9);
    }

    document.getElementById('avatar-crop-mode').addEventListener('change',e=>{ avatarCropState.mode=e.target.value; renderAvatarCropPreview(); });
    document.getElementById('avatar-crop-zoom').addEventListener('input',e=>{ avatarCropState.zoom=Math.max(1,Number(e.target.value)/100); renderAvatarCropPreview(); });
    document.getElementById('avatar-crop-panx').addEventListener('input',e=>{ avatarCropState.panX=Number(e.target.value)/100; renderAvatarCropPreview(); });
    document.getElementById('avatar-crop-pany').addEventListener('input',e=>{ avatarCropState.panY=Number(e.target.value)/100; renderAvatarCropPreview(); });
    // Pointer drag to position the portrait directly on desktop and touch devices.
    const avatarCropStage=document.getElementById('avatar-crop-stage');
    let cropDrag=null;
    avatarCropStage.addEventListener('pointerdown',e=>{
        if(!avatarCropState.img)return;
        cropDrag={pointerId:e.pointerId,x:e.clientX,y:e.clientY,panX:avatarCropState.panX,panY:avatarCropState.panY};
        avatarCropStage.setPointerCapture(e.pointerId);
    });
    avatarCropStage.addEventListener('pointermove',e=>{
        if(!cropDrag||e.pointerId!==cropDrag.pointerId)return;
        const tx=avatarCropTransforms();if(!tx)return;
        const maxPanX=(tx.drawW-tx.stageW)/2,maxPanY=(tx.drawH-tx.stageH)/2;
        if(maxPanX>0)avatarCropState.panX=Math.max(-1,Math.min(1,cropDrag.panX+(e.clientX-cropDrag.x)/maxPanX));
        if(maxPanY>0)avatarCropState.panY=Math.max(-1,Math.min(1,cropDrag.panY+(e.clientY-cropDrag.y)/maxPanY));
        document.getElementById('avatar-crop-panx').value=String(Math.round(avatarCropState.panX*100));
        document.getElementById('avatar-crop-pany').value=String(Math.round(avatarCropState.panY*100));
        renderAvatarCropPreview();
    });
    avatarCropStage.addEventListener('pointerup',()=>{cropDrag=null});
    avatarCropStage.addEventListener('pointercancel',()=>{cropDrag=null});
    document.getElementById('avatar-crop-save-btn').addEventListener('click', async ()=>{ try{const result=avatarCropResult();const cb=avatarCropState.callback;if(!result)throw new Error('No image loaded');if(cb)await cb(result);closeAvatarCropper();}catch(e){alert('Could not save portrait: '+e.message);} });
    window.addEventListener('resize',()=>{ if(!document.getElementById('avatar-crop-modal').classList.contains('hidden')) renderAvatarCropPreview(); });

    window.openAvatarCropper = openAvatarCropper;
    window.closeAvatarCropper = closeAvatarCropper;
})();
