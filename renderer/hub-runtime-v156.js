(() => {
  'use strict';
  const C=window.GRPGHubCoreV156,S=window.GRPGHubSpatialV157;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function create(B) {
    let ctx=null,queue=Promise.resolve(),walking=false,epoch=0,cameraCleanup=null,workspaceCleanup=null,interactionId=null;const cameras=new Map();
    function modal(title,html){window.GRPGDialogViewV161.active?.leave();document.querySelector('.hub-modal-v153')?.remove();const n=document.createElement('div');n.className='hub-modal-v153';n.innerHTML=`<div class="hub-modal-card-v153"><div class="row" style="justify-content:space-between"><h3>${esc(title)}</h3><button class="secondary" data-close>ЗАКРЫТЬ</button></div><div data-modal-body>${html}</div><div role="status" data-status></div></div>`;document.body.append(n);n.onclick=e=>{if(e.target===n||e.target.closest('[data-close]'))n.remove();};return n;}
    function transact(mutator,notice=null,captured=ctx) {
      const task=queue.then(async()=>{
        if(!captured||B.currentPlayer()?.id!==captured.playerId||B.currentPlanet()?.id!==captured.planet.id)throw new Error('Персонаж или хаб изменился. Откройте хаб заново.');
        let result;
        await B.commit(p=>{
          if(p.id!==captured.playerId||p.currentPlanetId!==captured.planet.id)throw new Error('Персонаж сменил локацию');
          const planet=B.currentPlanet(),hub=C.hubOf(planet),state=C.stateFor(p,planet,hub);
          result=mutator(p,state,hub);C.storeState(p,state);
        },notice,captured.playerId);
        if(ctx===captured||ctx?.playerId===captured.playerId) refresh();
        return result;
      });
      queue=task.catch(()=>{});return task;
    }
    async function busy(node,task,onSuccess){
      if(node.dataset.busy==='1')return;node.dataset.busy='1';node.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{const value=await task();if(onSuccess)onSuccess(value);}catch(e){const s=node.querySelector('[data-status]');if(s)s.textContent=e.message;B.notify(e.message,'err');}
      finally{node.dataset.busy='';node.querySelectorAll('button').forEach(b=>b.disabled=b.dataset.blocked==='1');}
    }
    function refresh(){const p=B.currentPlayer(),planet=B.currentPlanet();if(!p||!C.isHub(planet)){ctx=null;return null;}const hub=C.hubOf(planet),state=C.stateFor(p,planet,hub);ctx={playerId:p.id,planet,hub,state,map:hub.maps.find(m=>m.id===state.mapId)};return ctx;}
    function objectsHtml(p, {map,state}=ctx){const sight=map.fogEnabled?S.visibleCells(map,state,p):null;
      return map.objects.filter(o=>o.type!=='spawn'&&o.type!=='wall'&&C.visible(o,p,state)&&S.inSight(map,state,p,o,sight)).map(o=>{
      const unit=C.kind(o)==='unit',size=Math.max(24,+o.width||48),open=state.objectStates[o.id]==='open';
      return `<button class="hub-object-v153 ${unit?'hub-unit-v156':''} ${open?'hub-door-open-v156':''}" data-object="${esc(o.id)}" aria-label="${esc(o.name||'Объект')}" title="${esc(o.name||'Объект')}" data-type="${esc(o.type)}" style="left:${+o.x||0}px;top:${+o.y||0}px;width:${unit?size:Math.max(24,+o.width||90)}px;height:${unit?size:Math.max(24,+o.height||70)}px;z-index:${Math.max(1,Math.min(90,+o.zIndex||1))};transform:rotate(${+o.rotation||0}deg)">${o.image?`<img src="${esc(o.image)}" alt="" draggable="false">`:`<span>${esc(o.name||'Объект')}${o.type==='door'?(open?' · Открыта':' · Закрыта'):''}</span>`}</button>`;
    }).join('');
    }
    function mapHtml(p){const {map,state}=ctx;return `<div class="hub-map-v153" data-runtime-map style="width:${map.width}px;height:${map.height}px;${map.background?`background-image:url('${esc(map.background)}')`:''}">${S.gridMarkup(map)}${S.wallsMarkup(map)}<canvas class="hub-fog-v157" data-fog></canvas><svg class="hub-route-v160" data-route viewBox="0 0 ${map.width} ${map.height}" aria-hidden="true"></svg>${objectsHtml(p)}<div class="hub-player-v153" style="left:${state.x}px;top:${state.y}px;width:${window.GRPGHubFreeV178?window.GRPGHubFreeV178.radius(map)*2:40}px;height:${window.GRPGHubFreeV178?window.GRPGHubFreeV178.radius(map)*2:40}px">${p.image?`<img src="${esc(p.image)}" alt="${esc(p.displayName||'Персонаж')}">`:`<span>${esc(p.avatarGlyph||(p.displayName||p.id||'?')[0].toUpperCase())}</span>`}</div></div>`;}
    function closeInteraction(){interactionId=null;B.root()?.querySelector('[data-interaction-popover]')?.remove();B.root()?.querySelectorAll('[data-object].selected').forEach(n=>n.classList.remove('selected'));}
    function positionInteraction(){
      const root=B.root(),menu=root?.querySelector('[data-interaction-popover]'),camera=root?.querySelector('.hub-camera-v164'),object=Array.from(root?.querySelectorAll('[data-object]')||[]).find(n=>n.dataset.object===interactionId);
      if(!menu||!camera||!object)return;
      const area=camera.getBoundingClientRect(),at=object.getBoundingClientRect();
      if(at.bottom<area.top||at.top>area.bottom||at.right<area.left||at.left>area.right){menu.hidden=true;return;}
      menu.hidden=false;const gap=8,width=menu.offsetWidth,height=menu.offsetHeight;
      const left=Math.max(gap,Math.min(area.width-width-gap,(at.left+at.right)/2-area.left-width/2));
      let top=at.top-area.top-height-gap;
      if(top<gap)top=at.bottom-area.top+gap;
      top=Math.max(gap,Math.min(area.height-height-gap,top));
      menu.style.left=left+'px';menu.style.top=top+'px';
    }
    function fitWorkspace(onFirstFit){
      workspaceCleanup?.();const root=B.root(),shell=root.querySelector('.hub-shell-v153'),module=root.closest('.fs-module'),web=!module&&root.id==='screen-hub-v153',before=root.getAttribute('style');let first=true;
      if(web)root.classList.add('hub-workspace-v320');
      const fit=()=>{
        if(!shell.isConnected)return;
        const viewport=window.visualViewport,vtop=viewport?.offsetTop||0,vleft=viewport?.offsetLeft||0,vbottom=vtop+(viewport?.height||window.innerHeight),vright=vleft+(viewport?.width||window.innerWidth),gap=8;
        let bottom=module?Math.min(vbottom,module.getBoundingClientRect().bottom-16):vbottom-gap;
        if(web){
          let left=vleft+gap,right=vright-gap,top=vtop+gap;
          const header=document.querySelector('.topbar.title-bar,.topbar'),dock=document.querySelector('.bottom-nav'),hr=header?.getBoundingClientRect(),dr=dock?.getBoundingClientRect();
          if(hr?.width>0&&hr.height>0){top=Math.max(top,hr.bottom+gap);left=Math.max(left,hr.left);right=Math.min(right,hr.right);}
          if(dr?.width>0&&dr.height>0&&getComputedStyle(dock).position==='fixed'){
            if(dr.height>dr.width){if(dr.left+dr.width/2<(vleft+vright)/2)left=Math.max(left,dr.right+gap);else right=Math.min(right,dr.left-gap);}
            else if(dr.top>vtop+(vbottom-vtop)/2)bottom=Math.min(bottom,dr.top-gap);else top=Math.max(top,dr.bottom+gap);
          }
          Object.assign(root.style,{position:'fixed',left:left+'px',top:top+'px',width:Math.max(1,right-left)+'px',height:Math.max(1,bottom-top)+'px',maxWidth:'none',minHeight:'0',padding:'0',overflow:'hidden',zIndex:'5'});
        }
        shell.style.setProperty('--hub-workspace-height',Math.max(1,bottom-shell.getBoundingClientRect().top)+'px');if(first){first=false;onFirstFit?.();}positionInteraction();
      };
      let frame=requestAnimationFrame(fit);const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(fit);};
      window.addEventListener('resize',resize);window.visualViewport?.addEventListener('resize',resize);window.visualViewport?.addEventListener('scroll',resize);
      const observer=new ResizeObserver(resize);observer.observe(root);for(const node of document.querySelectorAll('.topbar.title-bar,.bottom-nav'))observer.observe(node);
      workspaceCleanup=()=>{cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('scroll',resize);if(web){root.classList.remove('hub-workspace-v320');if(before===null)root.removeAttribute('style');else root.setAttribute('style',before);}};
    }
    function camera(map){
      const wrap=map.closest('.hub-map-wrap-v153'),stage=map.parentElement,key=C.key(ctx.playerId,ctx.planet.id,ctx.map.id),record=cameras.get(key),v=record||{scale:1,left:0,top:0};cameras.set(key,v);
      const width=ctx.map.width,height=ctx.map.height;let gesture=null,suppress=false;
      const apply=()=>{stage.style.width=width*v.scale+'px';stage.style.height=height*v.scale+'px';map.style.transform=`scale(${v.scale})`;B.root().querySelector('[data-camera-scale]').textContent=Math.round(v.scale*100)+'%';positionInteraction();};
      const zoom=(value,x=wrap.clientWidth/2,y=wrap.clientHeight/2)=>{const px=(wrap.scrollLeft+x)/v.scale,py=(wrap.scrollTop+y)/v.scale;v.scale=Math.max(.25,Math.min(3,value));apply();wrap.scrollTo(px*v.scale-x,py*v.scale-y);};
      const center=()=>wrap.scrollTo({left:ctx.state.x*v.scale-wrap.clientWidth/2,top:ctx.state.y*v.scale-wrap.clientHeight/2});
      apply();if(record)wrap.scrollTo(v.left,v.top);else center();
      wrap.onscroll=()=>{v.left=wrap.scrollLeft;v.top=wrap.scrollTop;positionInteraction();};
      const controls=B.root().querySelector('[data-camera-controls]');controls.onpointerdown=e=>e.stopPropagation();controls.querySelector('[data-camera-in]').onclick=()=>zoom(v.scale*1.2);controls.querySelector('[data-camera-out]').onclick=()=>zoom(v.scale/1.2);controls.querySelector('[data-camera-center]').onclick=()=>{v.scale=1;apply();center();};
      wrap.addEventListener('wheel',e=>{e.preventDefault();const r=wrap.getBoundingClientRect();zoom(v.scale*Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*.002),e.clientX-r.left,e.clientY-r.top);},{passive:false});
      wrap.ondragstart=e=>e.preventDefault();wrap.addEventListener('mousedown',e=>{if(e.button===1)e.preventDefault();});
      const finish=e=>{if(!gesture||e.pointerId!==gesture.id)return;const moved=gesture.moved;gesture=null;wrap.classList.remove('hub-camera-dragging-v164');if(wrap.hasPointerCapture(e.pointerId))wrap.releasePointerCapture(e.pointerId);if(moved){suppress=true;setTimeout(()=>suppress=false,0);}};
      const move=e=>{if(!gesture||e.pointerId!==gesture.id)return;if(!map.isConnected){finish(e);return;}const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;if(!gesture.moved&&Math.hypot(dx,dy)<5)return;if(!gesture.moved){gesture.moved=true;wrap.setPointerCapture(e.pointerId);wrap.classList.add('hub-camera-dragging-v164');closeInteraction();if(!walking)drawRoute(map,[]);}e.preventDefault();wrap.scrollTo(gesture.left-dx,gesture.top-dy);};
      wrap.onpointerdown=e=>{if(e.target.closest('[data-interaction-popover]'))return;if(e.button!==0&&e.button!==1)return;if(e.button===1)e.preventDefault();gesture={id:e.pointerId,x:e.clientX,y:e.clientY,left:wrap.scrollLeft,top:wrap.scrollTop,moved:false};};
      wrap.addEventListener('click',e=>{if(suppress){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
      window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);window.addEventListener('pointercancel',finish);
      cameraCleanup=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);window.removeEventListener('pointercancel',finish);if(gesture&&wrap.hasPointerCapture(gesture.id))wrap.releasePointerCapture(gesture.id);gesture=null;};
      return {dragging:()=>Boolean(gesture?.moved),scale:()=>v.scale,afterLayout:()=>{if(record)wrap.scrollTo(v.left,v.top);else center();}};
    }
    let presenceCleanup, livePoint;
    function leave(){
      presenceCleanup?.();
      presenceCleanup = null;
      document.querySelector('[data-hub-storage-v221]')?.remove();
      closeInteraction();
      cameraCleanup?.();
      workspaceCleanup?.();
      cameraCleanup = workspaceCleanup = null;
      epoch++;
    }
    function show(){
      leave();
      const root=B.root();if(!root)return; if(!refresh()){root.innerHTML='<div class="hub-empty-v153">Персонаж сейчас не находится в хабе.</div>';return;}
      B.activate?.();const p=B.currentPlayer();
      root.innerHTML=`<div class="hub-shell-v153"><div class="hub-camera-v164"><div class="hub-map-wrap-v153 hub-camera-wrap-v164"><div class="hub-map-stage-v164">${mapHtml(p)}</div></div><div class="hub-camera-controls-v164" data-camera-controls><button class="secondary" data-camera-out aria-label="Отдалить камеру">−</button><span data-camera-scale>100%</span><button class="secondary" data-camera-in aria-label="Приблизить камеру">+</button><button class="secondary" data-camera-center>К ПЕРСОНАЖУ</button></div></div></div>`;
      root.onkeydown=e=>{if(e.key==='Escape')closeInteraction();};
      root.onclick=e=>{if(!e.target.closest('[data-object],[data-interaction-popover],[data-camera-controls]'))closeInteraction();};
      root.querySelectorAll('[data-object]').forEach(el=>el.onclick=e=>{e.stopPropagation();select(el.dataset.object);});
      const map=root.querySelector('[data-runtime-map]');S.drawFog(map.querySelector('[data-fog]'),ctx.map,ctx.state,p);const cam=camera(map);fitWorkspace(cam.afterLayout);
      livePoint = ctx.state;
      presenceCleanup = window.GRPGHubMultiplayerV221?.presence(B, map, ctx, p, () => livePoint);
      let hoverKey='',frame=0,pointer=null;
      const position=e=>{const r=map.getBoundingClientRect();return{x:(e.clientX-r.left)/r.width*ctx.map.width,y:(e.clientY-r.top)/r.height*ctx.map.height};};
      map.onpointermove=e=>{
        pointer=e;if(walking||cam.dragging()||frame)return;
        frame=requestAnimationFrame(()=>{frame=0;if(walking||cam.dragging()||!B.isActive()||!map.isConnected||!pointer)return;
          if(pointer.target.closest('[data-object]')){hoverKey='';drawRoute(map,[]);return;}
          const at=position(pointer),goal=S.nearest(ctx.map,at.x,at.y),key=goal&&S.cellKey(goal);
          if(key===hoverKey)return;hoverKey=key;
          const route=S.path(ctx.map,ctx.state,at.x,at.y);drawRoute(map,route,goal);
        });
      };
      map.onpointerleave=()=>{pointer=null;hoverKey='';if(frame)cancelAnimationFrame(frame);frame=0;if(!walking)drawRoute(map,[]);};
      map.onclick=e=>{if(e.target.closest('[data-object]')||walking||cam.dragging())return;closeInteraction();hoverKey='';const at=position(e);walk(at.x,at.y);};
    }
    function drawRoute(mapNode,route,goal,state=ctx.state){
      const overlay=mapNode.querySelector('[data-route]');if(!overlay)return;
      if(!route.length){const here=S.hex(ctx.map,state.x,state.y);overlay.innerHTML=goal&&S.distance(here,goal)?`<polygon class="hub-route-blocked-v160" points="${S.polygon(ctx.map,goal)}"/>`:'';return;}
      const points=[state,...route].map(p=>p.x+','+p.y).join(' '),last=route[route.length-1];
      overlay.innerHTML=`<polyline points="${points}"/>${route.map(p=>`<circle cx="${p.x}" cy="${p.y}" r="4"/>`).join('')}<polygon points="${S.polygon(ctx.map,last)}"/>`;
    }
    function animateRoute(token, start, route, active, onFrame, onCheckpoint) {
      let elapsed = 0;
      let lastTime = performance.now();
      let index = 0;
      let from = start;
      let duration = Math.hypot(route[0].x - from.x, route[0].y - from.y) / 0.3;
      const { transition, willChange } = token.style;
      token.style.transition = 'none';
      token.style.willChange = 'translate';
      token.style.left = start.x + 'px';
      token.style.top = start.y + 'px';
      return new Promise((resolve, reject) => {
        function finish(error) {
          token.style.left = from.x + 'px';
          token.style.top = from.y + 'px';
          token.style.translate = '';
          token.style.transition = transition;
          token.style.willChange = willChange;
          if (error) reject(error);
          else resolve(index);
        }
        function frame(now) {
          if (!active()) return finish();
          // A delayed frame should slow the animation instead of teleporting the token.
          elapsed += Math.min(50, Math.max(0, now - lastTime));
          lastTime = now;
          try {
            while (index < route.length && elapsed >= duration) {
              elapsed -= duration;
              from = route[index++];
              onCheckpoint(from, index);
              const next = route[index];
              if (next) duration = Math.hypot(next.x - from.x, next.y - from.y) / 0.3;
            }
            const next = route[index];
            const ratio = next ? elapsed / duration : 0;
            const x = next ? from.x + (next.x - from.x) * ratio : from.x;
            const y = next ? from.y + (next.y - from.y) * ratio : from.y;
            token.style.translate = `${x - start.x}px ${y - start.y}px`;
            onFrame(x, y, now);
            if (next) requestAnimationFrame(frame);
            else finish();
          } catch (error) {
            finish(error);
          }
        }
        requestAnimationFrame(frame);
      });
    }
    function updateObjects(mapNode, markup) {
      const fresh = document.createElement('template');
      fresh.innerHTML = markup;
      mapNode.querySelectorAll('[data-object]').forEach(node => node.remove());
      for (const node of fresh.content.children) {
        node.onclick = event => { event.stopPropagation(); select(node.dataset.object); };
      }
      mapNode.append(fresh.content);
    }
    async function walk(x,y){
      if (walking || !refresh()) return;
      const captured = ctx;
      const {playerId, planet, map, state} = captured;
      const root = B.root();
      const mapNode = root.querySelector('[data-runtime-map]');
      if (!mapNode) return;
      const route = S.path(map, state, x, y);
      if (!route.length) {
        const target = S.nearest(map, x, y);
        if (target && S.distance(S.hex(map, state.x, state.y), target)) B.notify('Нет доступного пути к этой точке','err');
        return;
      }
      const currentEpoch = epoch;
      const sameLocation = () => B.currentPlayer()?.id === playerId && B.currentPlanet()?.id === planet.id;
      const active = () => epoch === currentEpoch && B.isActive() && sameLocation() && mapNode.isConnected;
      const player = B.currentPlayer();
      const preview = C.clone(state);
      const token = mapNode.querySelector('.hub-player-v153');
      const canvas = mapNode.querySelector('[data-fog]');
      const wrap = mapNode.closest('.hub-map-wrap-v153');
      const scale = cameras.get(C.key(playerId, planet.id, map.id))?.scale || 1;
      let lastFogAt = -Infinity;
      let visibleObjects = objectsHtml(player, captured);
      closeInteraction();
      walking = true;
      drawRoute(mapNode, route);
      mapNode.classList.add('hub-walking-v157');

      try {
        const count = await animateRoute(token, state, route, active, (x, y, now) => {
          livePoint = {x, y};
          if (map.fogEnabled && now - lastFogAt >= 50) {
            S.drawFog(canvas, map, {...preview, x, y}, player);
            lastFogAt = now;
          }
        }, (destination, index) => {
          S.step(map, preview, player, destination);
          drawRoute(mapNode, route.slice(index), null, preview);
          const markup = objectsHtml(player, {map, state: preview});
          if (markup !== visibleObjects) {
            updateObjects(mapNode, markup);
            visibleObjects = markup;
          }
          const px = destination.x * scale, py = destination.y * scale;
          if (px < wrap.scrollLeft + 50 || px > wrap.scrollLeft + wrap.clientWidth - 50 ||
              py < wrap.scrollTop + 50 || py > wrap.scrollTop + wrap.clientHeight - 50) {
            wrap.scrollTo({left: px - wrap.clientWidth / 2, top: py - wrap.clientHeight / 2, behavior: 'smooth'});
          }
        });
        if (count && sameLocation()) {

          await transact((p, live, hub) => {
            if (live.mapId !== map.id || Math.hypot(live.x - state.x, live.y - state.y) > 1) {
              throw new Error('Положение персонажа изменилось. Выберите путь заново.');
            }
            const liveMap = hub.maps.find(entry => entry.id === live.mapId);
            for (let index = 0; index < count; index++) S.step(liveMap, live, p, route[index]);
          }, null, captured);
        }
      } catch (error) {
        B.notify(error.message, 'err');
      } finally {
        walking = false;
        if (B.isActive() && sameLocation()) {
          const current = refresh();
          if (!current || current.map.id !== map.id || !active()) {
            show();
          } else {
            livePoint = current.state;
            token.style.left = current.state.x + 'px';
            token.style.top = current.state.y + 'px';
            drawRoute(mapNode, []);
            S.drawFog(canvas, current.map, current.state, B.currentPlayer());
            const markup = objectsHtml(B.currentPlayer(), current);
            if (markup !== visibleObjects) updateObjects(mapNode, markup);
            mapNode.classList.remove('hub-walking-v157');

          }
        }
      }
    }

    function objectNow(id,p,s,h){const o=h.maps.find(m=>m.id===s.mapId)?.objects.find(o=>o.id===id);if(!o||!C.visible(o,p,s))throw new Error('Объект недоступен');S.assertObject(h,o,p,s);return o;}
    function select(id){
      if(walking)return;refresh();const o=ctx?.map.objects.find(o=>o.id===id);if(!o||!S.inSight(ctx.map,ctx.state,B.currentPlayer(),o))return;
      const p=B.currentPlayer(),why=S.interactionReason(ctx.map,ctx.state,p,o)||C.access(o,p,ctx.state),dialogs=C.dialogsFor(ctx.hub,o,p,ctx.state).filter(d=>C.openingLine(d,p,ctx.state,o));
      closeInteraction();interactionId=id;
      const menu=document.createElement('div');menu.className='hub-interaction-v167';menu.dataset.interactionPopover='';
      const actions=`${o.type==='storage' && B.hubRequest && window.GRPGHubMultiplayerV221 ? '<button class="primary" data-storage>ОТКРЫТЬ ЯЩИК</button>' : ''}${['door','terminal','transition','item'].includes(o.type)||o.setFlag||o.clearFlag?'<button class="primary" data-use>ИСПОЛЬЗОВАТЬ</button>':''}${dialogs.map(d=>`<button class="secondary" data-dialog="${esc(d.id)}">${esc(C.openingLine(d,p,ctx.state,o))}</button>`).join('')}${C.trader(o)?'<button class="secondary" data-trade>ТОРГОВАТЬ</button>':''}`;
      menu.innerHTML=`<button class="primary" data-interact-toggle aria-expanded="false" aria-controls="hub-interaction-options-v167">ВЗАИМОДЕЙСТВОВАТЬ</button><div id="hub-interaction-options-v167" data-interaction-options hidden><b>${esc(o.name||'Объект')}</b>${why?`<p>${esc(why)}</p>`:''}<div class="hub-actions-v153">${actions||'<p>Нет доступных действий.</p>'}</div><div data-status role="status"></div></div>`;
      B.root().querySelector('.hub-camera-v164').append(menu);
      Array.from(B.root().querySelectorAll('[data-object]')).find(n=>n.dataset.object===id)?.classList.add('selected');
      menu.addEventListener('pointerdown',e=>e.stopPropagation());menu.addEventListener('click',e=>e.stopPropagation());
      menu.querySelector('[data-interact-toggle]').onclick=()=>{const options=menu.querySelector('[data-interaction-options]');options.hidden=!options.hidden;menu.querySelector('[data-interact-toggle]').setAttribute('aria-expanded',String(!options.hidden));positionInteraction();};
      if(why)menu.querySelectorAll('[data-interaction-options] button').forEach(b=>{b.disabled=true;b.dataset.blocked='1';});
      menu.querySelector('[data-use]')?.addEventListener('click',()=>busy(menu,()=>transact((p,s,h)=>{const live=objectNow(id,p,s,h);if(live.articleId&&!B.article(live.articleId))throw new Error('Статья не найдена');C.use(h,live,p,s);return live.articleId;}),articleId=>{if(B.isActive()){show();select(id);}if(articleId)B.openArticle(articleId);}));
      menu.querySelector('[data-storage]')?.addEventListener('click', () => window.GRPGHubMultiplayerV221.storage(B, modal, ctx, o, esc));
      menu.querySelectorAll('[data-dialog]').forEach(b=>b.onclick=()=>openDialog(id,b.dataset.dialog));
      menu.querySelector('[data-trade]')?.addEventListener('click',()=>merchant(id));positionInteraction();
    }

    function openDialog(objectId,dialogId){
      if(walking||!refresh())return;const object=ctx.map.objects.find(x=>x.id===objectId),dialog=ctx.hub.dialogs.find(x=>x.id===dialogId);
      if(!object||!dialog)return;const blocked=S.interactionReason(ctx.map,ctx.state,B.currentPlayer(),object);if(blocked){B.notify(blocked,'err');return;}
      const playerId=ctx.playerId,planetId=ctx.planet.id,mapId=ctx.map.id;
      document.querySelector('.hub-modal-v153:not(.hub-conversation-v161)')?.remove();
      return window.GRPGDialogViewV161.open({
        npc:B.npc,
        snapshot:()=>{
          if(!refresh()||ctx.playerId!==playerId||ctx.planet.id!==planetId||ctx.map.id!==mapId||!B.isActive())return {why:'Диалог больше недоступен'};
          const p=B.currentPlayer(),o=ctx.map.objects.find(x=>x.id===objectId),d=ctx.hub.dialogs.find(x=>x.id===dialogId),id=d&&(ctx.state.dialogCursors[C.key(d.id,mapId,objectId)]||d.startNodeId),n=d?.nodes.find(x=>x.id===id);
          return {dialog:d,node:n,object:o,player:p,state:ctx.state,why:!o?'Собеседник недоступен':S.interactionReason(ctx.map,ctx.state,p,o)};
        },
        choose:(choiceId,nodeId)=>{if(!B.isActive()||B.currentPlayer()?.id!==playerId||B.currentPlanet()?.id!==planetId)throw new Error('Диалог больше недоступен');return transact((p,s,h)=>{if(s.mapId!==mapId)throw new Error('Собеседник на другой карте');return C.advance(h,objectId,dialogId,nodeId,choiceId,p,s);},null);},
        onLeave:()=>{if(B.isActive()&&B.currentPlayer()?.id===playerId&&B.currentPlanet()?.id===planetId){show();select(objectId);}},
        openArticle:B.openArticle
      });
    }
    function merchant(id){
      if(walking)return;refresh();const o=ctx.map.objects.find(x=>x.id===id);if(!o||!C.trader(o))return;const blocked=S.interactionReason(ctx.map,ctx.state,B.currentPlayer(),o);if(blocked){B.notify(blocked,'err');return;}
      let rotation;try{rotation=C.merchantRotation(o,B.item,{...B.marketContext?.(),planetId:ctx.planet.id,mapId:ctx.map.id});}catch(e){B.notify(e.message,'err');return;}
      const playerId=ctx.playerId,planetId=ctx.planet.id,mapId=ctx.map.id,config=rotation.configuration;
      window.GRPGMerchantUIV163.open({
        name:o.name,rotation,item:B.item,itemThumb:B.itemThumb,inventoryLayout:p=>B.inventoryLayout?.(C.clone(p)),player:B.currentPlayer,canAdd:B.canAdd,once:o.once,notify:B.notify,
        available:()=>{if(!B.isActive()||B.currentPlayer()?.id!==playerId||B.currentPlanet()?.id!==planetId)return false;const hub=C.hubOf(B.currentPlanet()),state=C.stateFor(B.currentPlayer(),B.currentPlanet(),hub),map=hub.maps.find(m=>m.id===mapId),object=map?.objects.find(o=>o.id===id);return state.mapId===mapId&&object&&C.visible(object,B.currentPlayer(),state)&&!S.interactionReason(map,state,B.currentPlayer(),object);},
        transact:(chosen,quantity)=>transact((p,s,h)=>{
          if(s.mapId!==mapId)throw new Error('Торговец на другой карте');
          const live=objectNow(id,p,s,h),quote={rotationKey:rotation.rotationKey,price:rotation.offers.find(e=>e.itemId===chosen.itemId)?.price,config};
          if(chosen.source==='market')C.purchase(h,live,chosen.itemId,p,s,B.item(chosen.itemId),B.canAdd,B.marketContext?.()||{},quote,quantity);
          else if(chosen.source==='inventory')C.sell(h,live,chosen.itemId,chosen.unitIndex,p,s,B.item(chosen.itemId),B.marketContext?.()||{},quote);
          else throw new Error('Выберите предмет в инвентаре');
        },chosen.source==='market'?'Покупка сохранена':'Продажа сохранена'),
        onLeave:()=>{if(B.isActive()&&B.currentPlayer()?.id===playerId&&B.currentPlanet()?.id===planetId){show();select(id);}}
      });
    }
    return {show,leave,select,openDialog,merchant,transact,refresh,walk};
  }
  window.GRPGHubRuntimeV156={create};
})();
