(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const n = (value,fallback=0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const rgba = (value,fallback) => /^(?:#[\da-f]{3,8}|rgba?\([\d.,%\s]+\))$/i.test(value||'') ? value : fallback;
  function element(tag,attributes={},parent) {
    const node = document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attributes)) node.setAttribute(key,String(value));
    if(parent)parent.append(node);
    return node;
  }
  function hexPoints(cell) {
    return Array.from({length:6},(_,i)=>{
      const angle=Math.PI*i/3;
      return [cell.x+Math.cos(angle)*GRPGUnitSizeV184.side,cell.y+Math.sin(angle)*GRPGUnitSizeV184.side].join(',');
    }).join(' ');
  }
  function imageUrl(data) {
    if(typeof data!=='string'||!/^data:image\/(?:png|jpeg|webp);base64,/.test(data))return '';
    const [header, encoded]=data.split(',',2);
    return URL.createObjectURL(new Blob([Uint8Array.from(atob(encoded),char=>char.charCodeAt(0))],
      {type:header.slice(5,header.indexOf(';'))}));
  }
  window.GRPGCombatLiveWeb = {
    create({call,identity,campaign}) {
      let host, status, title, sceneMeta, order, svg, currentFrame, timer=0, abort, cursor=0, stream='', key='', zoom=1, active=false;
      const images = new Map(), touches=new Map();
      let panX=0,panY=0;
      function resetCamera(){zoom=1;panX=panY=0;touches.clear();}
      function scale(){
        const {width,height}=currentFrame.scene;
        return Math.max(.001,Math.min(svg.clientWidth/width,svg.clientHeight/height)*zoom);
      }
      function moveCamera(x,y,factor,dx=0,dy=0){
        if(!currentFrame)return;
        const rect=svg.getBoundingClientRect(),before=scale();
        zoom=Math.min(12,Math.max(1,zoom*factor));
        const after=scale();
        panX+=(x-rect.left-rect.width/2)*(1/before-1/after)-dx/before;
        panY+=(y-rect.top-rect.height/2)*(1/before-1/after)-dy/before;
        viewBox();
      }
      function gesture(){
        const [a,b]=touches.values();
        return b?[(a.x+b.x)/2,(a.y+b.y)/2,Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))]:[a.x,a.y,1];
      }
      function clearImages(){
        for(const url of images.values())URL.revokeObjectURL(url);
        images.clear();
      }
      function viewBox() {
        if(!currentFrame)return;
        const {width,height}=currentFrame.scene;
        const w=width/zoom,h=height/zoom;
        const bound=(v,r)=>Math.max(-r,Math.min(r,v));
        panX=bound(panX,(width-w)/2);panY=bound(panY,(height-h)/2);
        svg.setAttribute('viewBox',[(width-w)/2+panX,(height-h)/2+panY,w,h].join(' '));
      }
      function init(node) {
        host=node;host.innerHTML=`
          <div class="live-battle-toolbar">
            <div><h2 data-live-battle-title></h2><span data-live-battle-meta></span></div>
            <div class="live-battle-zoom">
              <button type="button" data-live-zoom="out" aria-label="Отдалить карту">−</button>
              <button type="button" data-live-zoom="fit">Вся карта</button>
              <button type="button" data-live-zoom="in" aria-label="Приблизить карту">+</button>
            </div>
          </div>
          <div class="live-battle-status" role="status"></div>
          <div class="live-battle-order" aria-label="Очередь ходов" hidden></div>
          <svg class="live-battle-board" role="img" aria-label="Карта боя" hidden></svg>`;
        status=host.querySelector('.live-battle-status');
        title=host.querySelector('[data-live-battle-title]');
        sceneMeta=host.querySelector('[data-live-battle-meta]');
        order=host.querySelector('.live-battle-order');
        svg=host.querySelector('svg');
        svg.addEventListener('wheel',e=>{
          if(!currentFrame)return;
          e.preventDefault();moveCamera(e.clientX,e.clientY,Math.exp(-Math.sign(e.deltaY)*.18));
        },{passive:false});
        svg.onpointerdown=e=>{
          if(e.button!==0||touches.size>=2)return;
          svg.setPointerCapture(e.pointerId);
          touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
        };
        svg.onpointermove=e=>{
          if(!touches.has(e.pointerId))return;
          const [a,b,d]=gesture();
          touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
          const [x,y,next]=gesture();
          moveCamera(x,y,next/d,x-a,y-b);
        };
        svg.onpointerup=svg.onpointercancel=svg.onlostpointercapture=e=>touches.delete(e.pointerId);
        for(const button of host.querySelectorAll('[data-live-zoom]')) button.onclick=()=>{
          const action=button.dataset.liveZoom;
          zoom=action==='fit'?1:Math.max(1,Math.min(12,zoom*(action==='in'?1.25:.8)));
          viewBox();
        };
      }
      function clear(message) {
        currentFrame=null;resetCamera();title.textContent='Боевая сцена';sceneMeta.textContent='';
        order.hidden=true;order.replaceChildren();svg.setAttribute('hidden','');svg.replaceChildren();
        status.textContent=message;
      }
      function draw(frame, seq) {
        const {scene,runtime}=frame;
        if(currentFrame?.scene.id!==scene.id)resetCamera();
        currentFrame=frame;
        title.textContent=scene.name||'Боевая сцена';
        const current=runtime.tokens.find(token=>token.id===runtime.currentId);
        sceneMeta.textContent=scene.mode==='combat'
          ? 'Раунд '+n(runtime.round,1)+(current||runtime.hiddenTurn?' · Ход: '+(current?.name||'скрытый участник'):'')
          : 'Обычный режим';
        status.textContent='Трансляция активна · шаг '+seq+(frame.missingImages?' · часть изображений недоступна':'');
        order.replaceChildren();
        order.hidden=!runtime.initiative?.length;
        for(const id of runtime.initiative||[]) {
          const token=runtime.tokens.find(row=>row.id===id);
          if(!token)continue;
          const item=document.createElement('span');
          item.style.borderLeft='4px solid '+rgba(token.color,'#acbac9');
          const portrait=images.get(token.image);
          if(portrait){const img=document.createElement('img');img.src=portrait;img.alt='';item.append(img);}
          item.append(token.name||'№ '+(order.childElementCount+1));
          if(token.id===runtime.currentId)item.setAttribute('aria-current','step');
          order.append(item);
        }
        const turn=order.querySelector('[aria-current]');
        if(turn)order.scrollLeft=turn.offsetLeft-(order.clientWidth-turn.offsetWidth)/2;
        svg.removeAttribute('hidden');
        viewBox();svg.replaceChildren();
        const layer=element('g',{},svg),cover=scene.fogMode==='cover';
        if(cover){
          const defs=element('defs',{},svg),clip=element('clipPath',{id:'liveBattleFog'},defs);
          for(const cell of frame.visibleCells||[])element('polygon',{points:hexPoints(cell)},clip);
          layer.setAttribute('clip-path','url(#liveBattleFog)');
        }
        element('rect',{x:0,y:0,width:scene.width,height:scene.height,fill:rgba(scene.backgroundColor,'#151c24')},layer);
        const background=images.get(scene.backgroundImage);
        if(background)element('image',{x:0,y:0,width:scene.width,height:scene.height,href:background,preserveAspectRatio:'none'},layer);
        const grid=element('g',{class:'live-battle-grid'},layer);
        grid.innerHTML=GRPGUnitSizeV184.gridSvg(n(scene.width,1),n(scene.height,1));
        for(const asset of scene.assets||[]){
          const href=images.get(asset.image);
          if(!href)continue;
          const x=n(asset.x),y=n(asset.y),w=n(asset.w,1),h=n(asset.h,1);
          element('image',{x,y,width:w,height:h,href,preserveAspectRatio:'none',opacity:n(asset.opacity,1),transform:`rotate(${n(asset.rotation)} ${x+w/2} ${y+h/2})`},layer);
        }
        for(const zone of scene.zones||[]){
          const x=n(zone.x),y=n(zone.y),w=n(zone.w,1),h=n(zone.h,1),color=rgba(zone.color,'#a78132');
          const points=(zone.points||[]).map(point=>n(point.x)+','+n(point.y)).join(' ');
          if(points)element(zone.shape==='wall'?'polyline':'polygon',{points,stroke:color,'stroke-width':.065,fill:zone.shape==='wall'?'none':color,'fill-opacity':.25},layer);
          else element(zone.shape==='circle'?'ellipse':'rect',zone.shape==='circle'
            ?{cx:x+w/2,cy:y+h/2,rx:w/2,ry:h/2,fill:color,'fill-opacity':.25}
            :{x,y,width:w,height:h,fill:color,'fill-opacity':.25},layer);
        }
        // Participant markers are already filtered by the DM. Allies remain
        // visible even if their footprint extends beyond the illuminated cells.
        for(const [index,token] of runtime.tokens.entries()){
          const x=n(token.x),y=n(token.y),w=n(token.w,1),h=n(token.h,1),color=rgba(token.color,'#acbac9');
          const group=element('g',{'data-live-token':token.id},svg);
          const href=images.get(token.image),isCurrent=token.id===runtime.currentId;
          const sizes=GRPGUnitSizeV184.info(token.unitSize);
          const ring={stroke:isCurrent?'#e7bd72':color,'stroke-width':isCurrent?.08:.04,fill:href?'#0c141b':'#293844'};
          if(sizes.count>1&&token.footprintV184) {
            for(const cell of GRPGUnitSizeV184.cells(token)) element('polygon',{points:hexPoints(cell),...ring},group);
          }else element('ellipse',{cx:x+w/2,cy:y+h/2,rx:w/2,ry:h/2,...ring},group);
          const circle={cx:x+w/2,cy:y+h/2,r:Math.min(w,h)/2};
          if(href){
            const clip=element('clipPath',{id:'portrait'+index},group);
            element('circle',circle,clip);
            element('image',{x,y,width:w,height:h,href,preserveAspectRatio:'xMidYMid slice',
              'clip-path':'url(#portrait'+index+')',transform:`rotate(${n(token.rotation)} ${circle.cx} ${circle.cy})`},group);
          }
          element('circle',{...circle,stroke:color,'stroke-width':.065,fill:'none'},group);
          if(isCurrent)element('circle',{...circle,r:circle.r+.08,stroke:'#ffe094','stroke-width':.05,fill:'none'},group);
          const states=token.states?.join(' · ')||(token.prone?'Лежит':'');
          if(states)element('text',{x:circle.cx,y:y-.09,class:'live-battle-token-label live-state'},group).textContent=states;
          const label=[token.name,token.player?`HP ${n(token.hp)}/${n(token.maxHp,1)}`:''].filter(Boolean).join(' · ');
          if(label)element('text',{x:x+w/2,y:y+h+.24,class:'live-battle-token-label'},group).textContent=label;
        }
      }
      async function receive(signal) {
        if(!active)return;
        try {
          const result=await call('pull',{campaign:campaign(),stream,since:cursor},signal);
          if(signal.aborted || identity()!==key)return;
          if (!result.active) {
            stream='';cursor=0;clearImages();clear('ДМ ещё не открыл трансляцию.');
            return;
          }
          if(result.reset||stream!==result.stream) {
            stream=result.stream;cursor=0;clearImages();clear('Загружается карта…');
          }
          for(const row of result.frames||[]) {
            if(row.seq<=cursor)continue;
            const missing=(row.frame.media||[]).filter(hash=>!images.has(hash));
            for(let i=0;i<missing.length;i+=8){
              const {images:payload}=await call('media',{campaign:campaign(),stream,hashes:missing.slice(i,i+8)},signal);
              if(signal.aborted||identity()!==key)return;
              for(const [hash,data] of Object.entries(payload||{})){
                const url=imageUrl(data);
                if(url&&!images.has(hash))images.set(hash,url);else if(url)URL.revokeObjectURL(url);
              }
            }
            if(signal.aborted||identity()!==key)return;
            draw(row.frame,row.seq);cursor=row.seq;
            // Keep the current frame and a small set of images reused in nearby frames.
            const used=new Set(row.frame.media||[]);
            for(const [hash,url] of images){
              if(images.size<=440)break;
              if(!used.has(hash)){URL.revokeObjectURL(url);images.delete(hash);}
            }
            if(row.seq<result.head)await new Promise(resolve=>setTimeout(resolve,140));
          }
        } catch(error) {
          if(signal.aborted||identity()!==key)return;
          if(error.status===401||error.status===403) {
            clearImages();clear('Трансляция доступна авторизованным игрокам кампании.');
          } else if(error.status===404)clear('Сервер трансляции ещё не настроен.');
          else status.textContent='Связь прервалась. Повтор подключения…';
        } finally {
          if(active&&!signal.aborted&&identity()===key)timer=setTimeout(()=>void receive(signal),document.hidden?3500:850);
        }
      }
      return {
        show(node){
          const next=identity();
          if(active&&host===node&&key===next)return;
          this.leave();
          init(node);key=next;active=true;
          clear(next?'Подключение к трансляции…':'Войдите персонажем этой кампании для просмотра.');
          if(next){abort=new AbortController();void receive(abort.signal);}
        },
        leave(){
          active=false;clearTimeout(timer);abort?.abort();stream='';cursor=0;
          clearImages();
          if(host)host.replaceChildren();
          host=null;currentFrame=null;
        }
      };
    }
  };
})();
