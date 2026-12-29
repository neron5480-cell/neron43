import { T, el } from "./neron_common.js";

export function readClips(items) {
    if (!Array.isArray(items)) return;
    const seconds = n => Math.min(3600, Math.max(0, Number(n) || 0));
    return items.filter(c => c && c.length > 0).map(c => ({
        at:seconds(c.at), start:seconds(c.start), length:seconds(c.length),
        gain:Number.isFinite(c.gain) ? Math.max(0, Math.min(2, c.gain)) : 1,
        fadeIn:seconds(c.fadeIn), fadeOut:seconds(c.fadeOut),
    }));
}

// Clip coordinates always refer to the unmodified input, including after undo.
export function mixerClips({root, row, button, tracks, state, raw, videoLength, changed, seek, layout}) {
    const toggle = button(T("✂ Монтаж", "✂ Edit clips"));
    row.append(toggle);
    const bar = el("div", "nm-vrow nas-clip-bar");
    root.append(bar);
    const undo = [], redo = [];
    let slot = "", index = -1, cursor = 0, active = false;
    const parts = id => state(id).clips ?? [{at:0,start:0,length:raw(id)?.duration || 0,gain:1,fadeIn:0,fadeOut:0}];
    const selected = () => slot && raw(slot) && parts(slot)[index];
    const duration = id => parts(id).reduce((n,c) => {
        const length=Math.min(c.length,(raw(id)?.duration || 0)-c.start);
        return length>0 ? Math.max(n,c.at+length) : n;
    },0);
    function span(all=false) {
        const rows = tracks().filter(c => raw(c.slot));
        const solo = rows.some(c => state(c.slot).solo);
        let end = videoLength();
        for (const c of rows) {
            const s = state(c.slot);
            if (all || (!s.mute && (!solo || s.solo))) end = Math.max(end,duration(c.slot));
        }
        return end;
    }
    const scale = () => Math.max(0.1, span(true)) * 1.2;
    function buffer(id, entry) {
        const clips = state(id).clips;
        if (!clips) { entry.edit = null; return entry.buf; }
        const b = entry.buf, rate = b.sampleRate;
        const frames = Math.max(1,Math.round(Math.max(span(),duration(id))*rate));
        if (entry.edit?.clips === clips && entry.edit.buf.length === frames) return entry.edit.buf;
        const out = new AudioBuffer({numberOfChannels:2, length:frames, sampleRate:rate});
        for (const c of clips) {
            const at = Math.round(c.at*rate), start = Math.round(c.start*rate);
            const n = Math.min(frames-at,b.length-start,Math.round(c.length*rate));
            const fi = Math.min(n,Math.round(c.fadeIn*rate)), fo = Math.min(n,Math.round(c.fadeOut*rate));
            for (let ch=0;ch<2;ch++) {
                const src = b.getChannelData(ch), dst = out.getChannelData(ch);
                for (let i=0;i<n;i++) {
                    let gain = c.gain;
                    if (i<fi) gain *= i/Math.max(1,fi-1);
                    if (i>=n-fo && fo>1) gain *= (n-i-1)/(fo-1);
                    dst[at+i] += src[start+i]*gain;
                }
            }
        }
        entry.edit = {clips,buf:out};
        return out;
    }
    function snapshot() { return {slot,index,cursor,clips:state(slot).clips,off:state(slot).off}; }
    function restore(from,to) {
        const step = from.pop();
        slot = step.slot;
        to.push(snapshot());
        index = step.index; cursor = step.cursor;
        Object.assign(state(slot),{clips:step.clips,off:step.off});
        changed(); paint();
    }
    function commit(clips, next=index) {
        undo.push(snapshot());
        if (undo.length>50) undo.shift();
        redo.length=0;
        state(slot).clips = readClips(clips);
        state(slot).off = 0;
        index=next;
        changed(); paint();
    }
    function update(patch) {
        commit(parts(slot).map((c,i) => i===index ? {...c,...patch} : c));
    }
    function action(ru,en,fn) {
        const b=button(T(ru,en));
        b.onclick=fn; bar.append(b); return b;
    }
    const split=action("✂ Разрезать","✂ Split",()=>{
        const c=selected(), a=cursor-c.at, list=parts(slot).slice();
        list.splice(index,1,{...c,length:a,fadeOut:0},{...c,at:cursor,start:c.start+a,length:c.length-a,fadeIn:0});
        commit(list,index+1);
    });
    const copy=action("Копия","Duplicate",()=>{
        const c=selected();
        commit([...parts(slot),{...c,at:duration(slot)}],parts(slot).length);
    });
    const remove=action("Удалить","Delete",()=>commit(parts(slot).filter((_,i)=>i!==index),-1));
    const back=action("↶ Отмена","↶ Undo",()=>restore(undo,redo));
    const forward=action("↷ Повтор","↷ Redo",()=>restore(redo,undo));
    const reset=action("Исходник","Original",()=>commit(undefined,0));
    reset.title=T("Вернуть целиком выбранную дорожку", "Restore the entire selected track");
    const hint=el("span","nm-lbl");
    bar.append(hint);
    const cut=el("input","nm-num");
    cut.type="number"; cut.step="0.01"; cut.min="0"; cut.style.width="70px";
    cut.title=T("Точка разреза, секунды","Split position, seconds");
    cut.onkeydown=e=>{e.stopPropagation(); if(e.key==="Enter") cut.blur();};
    cut.onchange=()=>{
        if (Number.isFinite(cut.valueAsNumber)) cursor=Math.max(0,cut.valueAsNumber);
        seek(cursor);paint();changed(false);
    };
    bar.append(cut);
    const fields=[];
    for (const [key,ru,en] of [["at","Начало, с","Start, s"],["length","Длина, с","Length, s"],["gain","Громкость","Gain"],["fadeIn","Вход, с","Fade in, s"],["fadeOut","Выход, с","Fade out, s"]]) {
        const label=el("label","nm-lbl",T(ru,en)+" ");
        const input=el("input","nm-num");
        input.type="number"; input.min=key==="length"?"0.01":"0"; input.step="0.01"; input.style.width="65px";
        input.onkeydown=e=>{e.stopPropagation(); if(e.key==="Enter") input.blur();};
        input.onchange=()=>{
            const c=selected(), v=input.valueAsNumber;
            if (c && Number.isFinite(v)) update({[key]:Math.max(+input.min,Math.min(v,key==="length"?raw(slot).duration-c.start:key==="gain"?2:3600))});
            else paint();
        };
        label.append(input); bar.append(label); fields.push({key,label,input});
    }
    function paint() {
        bar.style.display=active?"flex":"none";
        root.classList.toggle("nas-editing",active);
        toggle.textContent=active?T("Готово","Done"):T("✂ Монтаж","✂ Edit clips");
        const c=selected();
        split.disabled=!c || cursor<=c.at+0.01 || cursor>=c.at+c.length-0.01;
        copy.disabled=remove.disabled=!c;
        back.disabled=!undo.length; forward.disabled=!redo.length;
        reset.disabled=!slot || !state(slot).clips;
        hint.textContent=c?T("Курсор, с","Cursor, s"):T("Щёлкните по волне. Тяните середину или края.","Click a wave. Drag the middle or the edges.");
        cut.style.display=c?"":"none";
        cut.value=cursor.toFixed(3);
        for (const {key,label,input} of fields) {
            label.style.display=c?"":"none";
            if (c) input.value=Number(c[key]).toFixed(3);
        }
        if (active) layout();
    }
    function draw(id,wave) {
        wave.querySelector(".nas-parts")?.remove();
        const cv=wave.querySelector("canvas");
        cv.style.width="100%";
        if (!active || !raw(id)) return;
        const seconds=scale();
        cv.style.width=100*(state(id).clips?Math.max(span(),duration(id)):raw(id).duration)/seconds+"%";
        const layer=el("div","nas-parts");
        layer.onpointerdown=e=>{
            e.stopPropagation();
            slot=id; index=-1; cursor=time(e); seek(cursor); paint(); changed(false);
        };
        wave.append(layer);
        const time=e=>Math.max(0,(e.clientX-layer.getBoundingClientRect().left)/layer.getBoundingClientRect().width*seconds);
        parts(id).forEach((c,i)=>{
            const box=el("div","nas-part");
            box.classList.toggle("selected",slot===id && index===i);
            box.title=T("Клик — курсор, тяните блок для переноса, края для обрезки","Click to position, drag to move, drag edges to trim");
            const place=(at,len)=>{box.style.left=at*100/seconds+"%";box.style.width=len*100/seconds+"%";};
            place(c.at,c.length); layer.append(box);
            for (const edge of ["left","right"]) {
                const grip=el("i",""); grip.dataset.edge=edge; grip.style[edge]="0"; box.append(grip);
            }
            box.onpointerdown=e=>{
                e.stopPropagation(); e.preventDefault();
                const edge=e.target.dataset.edge, t=time(e);
                slot=id; index=i; cursor=t;
                box.setPointerCapture(e.pointerId);
                let patch=null;
                box.onpointermove=ev=>{
                    if (Math.abs(ev.clientX-e.clientX)<2 && !patch) return;
                    const d=time(ev)-t;
                    if (edge==="left") {
                        const v=Math.max(-c.at,-c.start,Math.min(c.length-0.01,d));
                        patch={at:c.at+v,start:c.start+v,length:c.length-v};
                    } else if (edge==="right") {
                        patch={length:Math.max(0.01,Math.min(raw(id).duration-c.start,c.length+d))};
                    } else patch={at:Math.max(0,c.at+d)};
                    place(patch.at??c.at,patch.length??c.length);
                    hint.textContent=`${(patch.at??c.at).toFixed(2)} → ${((patch.at??c.at)+(patch.length??c.length)).toFixed(2)} s`;
                };
                box.onpointerup=ev=>{
                    ev.stopPropagation(); box.onpointermove=null;
                    if (patch) { cursor=patch.at??c.at; update(patch); }
                    else { seek(cursor); paint(); changed(false); }
                };
                box.onpointercancel=()=>{box.onpointermove=null;place(c.at,c.length);};
            };
        });
        if (slot===id && index>=0) {
            const mark=el("div","nas-cut");mark.style.left=cursor*100/seconds+"%";layer.append(mark);
        }
    }
    toggle.onclick=()=>{active=!active; paint(); changed(false); layout();};
    paint();
    return {buffer,draw,scale,get active(){return active;},
        close(){if(active) toggle.onclick();},
        clear(){slot="";index=-1;undo.length=redo.length=0;paint();}};
}
