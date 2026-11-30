/* Shared hub rules. No UI or persistence: callers commit the returned player atomically. */
(() => {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value ?? null));
  const ids = value => Array.isArray(value) ? value.filter(Boolean).map(String) : String(value || '').split(/[\n,]/).map(s => s.trim()).filter(Boolean);
  const kind = o => o.kind || (o.type === 'npc' ? 'unit' : o.type === 'zone' ? 'zone' : 'asset');
  const isHub = p => String(p?.locationType || p?.placeType || '').toLowerCase() === 'hub';
  const trader = o => o.trader === undefined ? (o.merchantMarket===undefined ? ids(o.merchantItemIds).length>0 : Array.isArray(o.merchantMarket)&&o.merchantMarket.some(e=>e&&e.enabled!==false)) : o.trader === true;
  function hubOf(planet) {
    const hub = clone(planet?.hub || {});
    if (!hub.maps?.length) hub.maps = [{id:'main', name:'Основная карта', width:1200, height:720, objects:[], spawnPoints:[{id:'default', name:'Вход', x:120, y:360}]}];
    hub.maps.forEach(m => { m.objects ||= []; m.spawnPoints ||= []; m.width = Math.max(640, Number(m.width) || 1200); m.height = Math.max(420, Number(m.height) || 720); });
    hub.dialogs ||= []; hub.dialogs.forEach(d=>{d.nodes ||= [];d.startNodeId ||= d.nodes[0]?.id;d.nodes.forEach(n=>{n.choices ||= [];n.terminal ??= !n.choices.length;});}); hub.prefabs ||= []; hub.flags ||= [];
    hub.defaultMapId ||= hub.maps[0].id;
    return hub;
  }
  function stateFor(player, planet, hub) {
    const old = clone(player.hubState?.planetId === planet.id ? player.hubState : player.hubProgress?.[planet.id] || {});
    const map = hub.maps.find(m => m.id === old.mapId) || hub.maps.find(m => m.id === hub.defaultMapId) || hub.maps[0];
    const spawn = map.spawnPoints.find(s => s.id === old.spawnId) || map.spawnPoints[0] || {x:100,y:100};
    return {...old, planetId:planet.id, mapId:map.id, spawnId:spawn.id || '',
      x:Math.max(0, Math.min(map.width, Number.isFinite(old.x) ? old.x : spawn.x)),
      y:Math.max(0, Math.min(map.height, Number.isFinite(old.y) ? old.y : spawn.y)),
      completedNodeConversations:old.completedNodeConversations || {}, completedConversations:old.completedConversations || {}, flags:old.flags || {}, completedDialogs:old.completedDialogs || {}, completedNodes:old.completedNodes || {},
      dialogCursors:old.dialogCursors || {}, completedChoices:old.completedChoices || {}, completedInteractions:old.completedInteractions || {}, objectStates:old.objectStates || {}};
  }
  function storeState(player, state) {
    player.hubState = clone(state);
    player.hubProgress = {...player.hubProgress, [state.planetId]:clone(state)};
  }
  function hasItem(player, id, where = 'either') {
    if (!id) return true;
    const equipped = [...Object.values(player.equipmentSlots || {}), ...(player.implantSlots || [])].some(x => String(x) === String(id));
    const inventory = (player.inventory || []).some(r => String(r.itemId) === String(id) && Number(r.qty) > 0);
    return where === 'equipped' ? equipped : where === 'inventory' ? inventory : inventory || equipped;
  }
  function textItemName(value) {
    let text = String(value ?? '');
    if (typeof document !== 'undefined' && /[<&]/.test(text)) {
      const template = document.createElement('template');
      template.innerHTML = text;
      template.content.querySelectorAll('script, style').forEach(node => node.remove());
      text = template.content.textContent;
    }
    return text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  }
  function hasTextItem(player, name) {
    const wanted = textItemName(name);
    const rows = player.textInventoryItems ?? player.weightlessItems ?? player.inventoryTextItems ?? player.looseItems;
    return Boolean(wanted && Array.isArray(rows) && rows.some(row => {
      if (typeof row === 'string') return textItemName(row) === wanted;
      return row && Number(row.qty ?? row.quantity ?? 1) > 0 && textItemName(row.name ?? row.title ?? row.label) === wanted;
    }));
  }
  const key = (...parts) => JSON.stringify(parts);
  function completedDialog(player,state,condition) {
    // Legacy unscoped prerequisites retain their original, current-hub meaning.
    if(!condition.npcId&&!condition.objectId&&!condition.planetId)return !!state.completedDialogs?.[condition.id];
    const states=[state,...Object.values(player.hubProgress||{}).filter(s=>s&&typeof s==='object'&&s.planetId!==state.planetId)];
    if(player.hubState?.planetId!==state.planetId&&player.hubState)states.push(player.hubState);
    return states.some(s=>{
      if(condition.planetId&&s.planetId!==condition.planetId)return false;
      if(!condition.npcId&&!condition.objectId)return !!s.completedDialogs?.[condition.id];
      return Object.values(s.completedConversations||{}).some(c=>c&&c.dialogId===condition.id&&(!condition.npcId||c.npcId===condition.npcId)&&(!condition.objectId||c.objectId===condition.objectId));
    });
  }
  const emotions333={neutral:'Нейтральный',angry:'Злой',laughing:'Смеющийся',disgusted:'Брезгливый'};
  function npcPortrait(npc,emotion='neutral',fallback='') {return npc?.emotionPortraits?.[emotion]||npc?.emotionPortraits?.neutral||npc?.image||fallback;}
  function completedNode(player,state,condition){
    if(!condition.npcId&&!condition.objectId&&!condition.planetId)return !!state.completedNodes?.[key(condition.id,condition.nodeId)];
    const states=[state,...Object.values(player.hubProgress||{}).filter(s=>s&&s.planetId!==state.planetId)];
    return states.some(s=>(!condition.planetId||s.planetId===condition.planetId)&&Object.values(s.completedNodeConversations||{}).some(c=>c.dialogId===condition.id&&c.nodeId===condition.nodeId&&(!condition.npcId||c.npcId===condition.npcId)&&(!condition.objectId||c.objectId===condition.objectId)));
  }
  function openingNode(d,s,o){return d.nodes.find(n=>n.id===(s.dialogCursors?.[key(d.id,s.mapId,o.id)]||d.startNodeId));}
  function openingLine(d,p,s,o){const n=openingNode(d,s,o);return n&&!nodeReason(d,n,p,s,o)?String(d.nodes.find(x=>x.id===d.startNodeId)?.text||n.text||'').trim()||'Начать разговор':'';}
  function markNode333(d,n,o,s){s.completedNodes[key(d.id,n.id)]=true;s.completedNodeConversations ||= {};s.completedNodeConversations[key(d.id,n.id,s.mapId,o.id,o.npcId||'')]={dialogId:d.id,nodeId:n.id,npcId:o.npcId||'',objectId:o.id,mapId:s.mapId,planetId:s.planetId};}
  function destination(dialog,choice) {
    if(choice?.target==='start')return dialog.startNodeId;
    if(['end','raid'].includes(choice?.target))return '';
    return choice?.nextNodeId||'';
  }
  function reason(rule, player, state, context = {}) {
    const maps = ids(rule.mapIds), objects = ids(rule.objectIds), npcs = ids(rule.npcIds);
    if (maps.length && !maps.includes(state.mapId)) return 'Недоступно на этой карте';
    if (objects.length && !objects.includes(context.object?.id)) return 'Недоступно для этого объекта';
    if (npcs.length && !npcs.includes(context.object?.npcId)) return 'Недоступно этому NPC';
    if (ids(rule.allowedPlayerIds).length && !ids(rule.allowedPlayerIds).includes(player.id)) return 'Нет доступа у персонажа';
    if (rule.requiredFlag && !state.flags[rule.requiredFlag]) return 'Не выполнено условие флага';
    if (rule.requiredItemId && !hasItem(player, rule.requiredItemId, rule.itemLocation)) return 'Нет требуемого предмета';
    if (rule.requiredDialogId && !completedDialog(player,state,{id:rule.requiredDialogId})) return 'Сначала завершите предыдущий диалог';
    for(const requirement of rule.prerequisites||[]){
      if(!(requirement.nodeId?completedNode(player,state,requirement):completedDialog(player,state,requirement)))return requirement.nodeId?'Сначала пройдите отмеченную реплику предыдущего диалога':'Сначала завершите предыдущий диалог';
    }
    const conditions=rule.conditions||[];
    if(conditions.some(c=>(c.type==='node'&&!c.nodeId)||!c.id||!['flag','dialog','node','item','text-item'].includes(c.type)))return 'Условие не настроено';
    const checks=conditions.map(c=>{
      let ok=c.type==='flag'?!!state.flags[c.id]:c.type==='dialog'?completedDialog(player,state,c):c.type==='node'?completedNode(player,state,c):c.type==='text-item'?hasTextItem(player,c.id):hasItem(player,c.id,c.location||'either');
      if(c.value===false)ok=!ok;
      return {ok,why:['item','text-item'].includes(c.type)?'Нет требуемого предмета':['dialog','node'].includes(c.type)?'Сначала завершите предыдущий диалог':'Не выполнено условие флага'};
    });
    if(checks.length&&(rule.conditionMode==='any'?!checks.some(c=>c.ok):!checks.every(c=>c.ok)))return checks.find(c=>!c.ok).why;
    return '';
  }
  function visible(o, p, s) {
    return (!ids(o.visiblePlayerIds).length || ids(o.visiblePlayerIds).includes(p.id)) &&
      hasItem(p, o.visibleRequiredItemId) && (!o.visibleRequiredFlag || !!s.flags[o.visibleRequiredFlag]) && (!o.hiddenAfterFlag || !s.flags[o.hiddenAfterFlag]);
  }
  function access(o, p, s) { return reason(o,p,s,{object:o}) || (o.once && s.completedInteractions[o.id] ? 'Взаимодействие уже завершено' : ''); }
  function dialogReason(d,p,s,o) { return access(o,p,s) || reason(d,p,s,{object:o}) || (d.once && s.completedDialogs[d.id] ? 'Диалог уже завершён' : ''); }
  function nodeReason(d,n,p,s,o) { return reason(n,p,s,{object:o}) || (n.once && s.completedNodes[key(d.id,n.id)] ? 'Колонка уже завершена' : ''); }
  function choiceReason(d,n,c,p,s,o) {
    if(c.target==='raid')return 'Ответ недоступен';
    const why = reason(c,p,s,{object:o}) || (c.once && s.completedChoices[key(d.id,n.id,c.id)] ? 'Действие уже выполнено' : '');
    if (why) return why;
    if(c.target==='unset'||(c.target==='node'&&!c.nextNodeId)||(c.target&&!['node','start','end','raid'].includes(c.target)))return 'У ответа нет назначения';
    const nextId=destination(d,c);
    if (nextId) {
      const next = d.nodes.find(x => x.id === nextId);
      if (!next) return 'Следующая колонка не найдена';
      const after=clone(s);effects(n,after);effects(c,after);markNode333(d,n,o,after);return nodeReason(d,next,p,after,o);
    }
    return '';
  }
  function dialogsFor(hub,o,p,s) {
    const assigned = ids(o.dialogIds || o.dialogId);
    return hub.dialogs.filter(d => assigned.includes(d.id) || ids(d.objectIds).includes(o.id) || (o.npcId && ids(d.npcIds).includes(o.npcId)))
      .filter(d => !dialogReason(d,p,s,o));
  }
  function effects(rule,s) { if (rule.setFlag) s.flags[rule.setFlag] = true; if (rule.clearFlag) delete s.flags[rule.clearFlag]; }
  function finishDialog(d,o,s) {
    s.completedDialogs[d.id] = true;
    s.completedConversations ||= {};s.completedConversations[key(d.id,s.mapId,o.id,o.npcId||'')]={dialogId:d.id,npcId:o.npcId||'',objectId:o.id,mapId:s.mapId,planetId:s.planetId};
    if (d.completionFlag) s.flags[d.completionFlag] = true;
    effects(d,s);effects(o,s); if (o.once) s.completedInteractions[o.id] = true;
  }
  function advance(hub,objectId,dialogId,nodeId,choiceId,player,state) {
    const o = hub.maps.find(m => m.id === state.mapId)?.objects.find(x => x.id === objectId);
    const d = hub.dialogs.find(x => x.id === dialogId);
    if (!o || !visible(o,player,state) || !d || !dialogsFor(hub,o,player,state).includes(d)) throw new Error('Диалог недоступен');
    const cursorKey=key(d.id,state.mapId,o.id);
    if(nodeId!==(state.dialogCursors[cursorKey]||d.startNodeId))throw new Error('Колонка уже изменилась. Откройте диалог заново.');
    const n = d.nodes.find(x => x.id === nodeId);
    if (!n) throw new Error('Колонка не найдена');
    const blocked = dialogReason(d,player,state,o) || nodeReason(d,n,player,state,o);
    if (blocked) throw new Error(blocked);
    const c = choiceId == null ? null : n.choices.find(x => x.id === choiceId);
    if (choiceId != null && !c) throw new Error('Ответ не найден');
    if(!c&&n.terminal===false&&!n.choices?.length)throw new Error('Узел не содержит ответов или завершения');
    if (!c && n.choices?.some(choice=>choice.target!=='raid')) throw new Error('Выберите доступный ответ');
    if (c) { const why=choiceReason(d,n,c,player,state,o); if (why) throw new Error(why); }
    effects(n,state); if (c) effects(c,state);
    markNode333(d,n,o,state);
    if (c) state.completedChoices[key(d.id,n.id,c.id)] = true;
    const nextId=destination(d,c);
    if (!nextId) {finishDialog(d,o,state);delete state.dialogCursors[cursorKey];}
    else state.dialogCursors[cursorKey]=nextId;
    return {nextNodeId:nextId, articleId:c?.articleId || n.articleId || ''};
  }
  function use(hub,o,p,s) {
    const why=access(o,p,s); if (why) throw new Error(why);
    if (o.type === 'transition') {
      const m=hub.maps.find(m=>m.id===o.targetMapId); if(!m)throw new Error('Целевая карта не найдена');
      if(o.targetObjectId||o.targetType==='transition'){
        const target=(m.objects||[]).find(x=>x.id===o.targetObjectId&&x.type==='transition');
        if(!target||(m.id===s.mapId&&target.id===o.id))throw new Error('Связанный переход не найден');
        Object.assign(s,{mapId:m.id,spawnId:'',arrivalObjectId:target.id,x:(+target.x||0)+(+target.width||90)/2,y:(+target.y||0)+(+target.height||90)/2});
      }else{
        // Previously saved spawn links retain their meaning; new links target transitions.
        const spawn=m.spawnPoints.find(x=>x.id===o.targetSpawnId)||m.spawnPoints[0];if(!spawn)throw new Error('Выберите переход назначения');
        Object.assign(s,{mapId:m.id,spawnId:spawn.id,arrivalObjectId:'',x:spawn.x,y:spawn.y});
      }
    } else if(o.type==='door') s.objectStates[o.id]=s.objectStates[o.id]==='open'?'closed':'open';
    else if(!o.articleId&&!o.setFlag&&!o.clearFlag&&!o.once) throw new Error('Действие не настроено');
    effects(o,s); if(o.once)s.completedInteractions[o.id]=true;
  }
  function merchantErrors(o) {
    if(o.merchantMarket===undefined)return [];
    if(!Array.isArray(o.merchantMarket))return ['Ассортимент торговца должен быть списком'];
    const errors=[],seen=new Set();
    for(const e of o.merchantMarket){
      if(!e||!e.itemId||seen.has(e.itemId)){errors.push('Повтор или отсутствие ID товара');continue;}seen.add(e.itemId);
      if(![e.appearanceChance,e.minPrice,e.maxPrice].every(v=>typeof v==='number'&&Number.isFinite(v))||e.appearanceChance<0||e.appearanceChance>100||e.minPrice<0||e.maxPrice<e.minPrice||!Number.isSafeInteger(e.minPrice)||!Number.isSafeInteger(e.maxPrice))errors.push('Шанс товара: 0–100%; цены — целые кредиты, минимум не больше максимума');
    }
    return errors;
  }
  function merchantRotation(o,item,context={}) {
    const equipment={},legacy=o.merchantMarket===undefined;
    let entries=legacy?ids(o.merchantItemIds).map(id=>{const i=item(id);return {itemId:id,enabled:true,appearanceChance:100,minPrice:Number(i?.price??i?.cost??0),maxPrice:Number(i?.price??i?.cost??0)};}):o.merchantMarket;
    const catalog=globalThis.GRPGMerchantCatalogV170,scope={kind:'hub',planetId:context.planetId||'',mapId:context.mapId||'',objectId:o.id};
    const all=context.equipment||{};const list=typeof all.values==='function'&&typeof all.get==='function'?[...all.values()]:Object.values(all);
    // Single-item validation still resolves its equipment-side assignment without a supplied catalogue.
    for(const e of entries){const value=item(e.itemId);if(value&&!list.some(i=>i.id===value.id))list.push(value);}
    const hasOverrides=Boolean(catalog&&(o.assortmentPolicy||list.some(i=>(i.merchantOffers||[]).some(e=>catalog.key(e)===catalog.key(scope)))));
    if(hasOverrides)entries=catalog.entries({market:entries,assortmentPolicy:o.assortmentPolicy,priceAdjustmentPct:context.priceAdjustmentPct},list,scope);
    const configuration=hasOverrides?JSON.stringify(entries):JSON.stringify(o.merchantMarket);
    const errors=merchantErrors({merchantMarket:legacy&&!hasOverrides?undefined:entries});if(errors.length)throw new Error(errors[0]);
    for(const e of entries){const i=item(e.itemId)||list.find(i=>i.id===e.itemId);if(i)equipment[e.itemId]=i;}
    const E=globalThis.GRPGMarketEngineV1071;
    // Legacy fixed lists remain usable in old embedded clients and standalone rule tests.
    if(legacy&&!hasOverrides)return {configuration,rotationKey:'legacy',usesGameDate:false,offers:entries.filter(e=>equipment[e.itemId]&&equipment[e.itemId].type!=='stock').map(e=>({itemId:e.itemId,price:e.minPrice}))};
    if(!E)throw new Error('Ассортимент торговца недоступен');
    const rotationScope=JSON.stringify(['hub-merchant',context.planetId||'',context.mapId||'',o.id]);
    return {...E.buildRotation({...context,equipment,planet:{id:rotationScope,market:entries.map(e=>({...e,unique:false})),stockMarketEnabled:false},marketState:{claims:{}}}),configuration};
  }
  function purchase(hub,o,itemId,p,s,item,canAdd=()=>({ok:true}),marketContext={},quote=null,quantity=1) {
    const why=access(o,p,s);if(why)throw new Error(why);
    if(!trader(o)||!item||item.type==='stock')throw new Error('Товар недоступен');
    const rotation=merchantRotation(o,id=>id===itemId?item:null,{...marketContext,equipment:marketContext.equipment||{[itemId]:item},planetId:s.planetId,mapId:s.mapId}),offer=rotation.offers.find(e=>e.itemId===itemId);
    if(!offer)throw new Error('Этот товар сегодня недоступен');
    if(rotation.configuration!==undefined&&(!quote||quote.rotationKey!==rotation.rotationKey||quote.price!==offer.price||quote.config!==rotation.configuration))throw new Error('Ассортимент изменился. Откройте торговца заново.');
    if(!Number.isSafeInteger(quantity)||quantity<1||quantity>10000)throw new Error('Укажите количество от 1 до 10 000');
    if(o.once&&quantity!==1)throw new Error('Это взаимодействие доступно один раз');
    const cost=Number(offer.price)*quantity,credits=Number(p.credits||0);
    if(!Number.isFinite(cost)||cost<0||(rotation.configuration!==undefined&&!Number.isSafeInteger(cost))||!Number.isFinite(credits))throw new Error('Некорректная цена или баланс');
    if(credits<cost)throw new Error('Недостаточно кредитов');
    const room=canAdd(p,itemId,quantity);if(!room?.ok)throw new Error(room?.reason||'Недостаточно места');
    p.credits=credits-cost;p.inventory ||= [];
    const row=p.inventory.find(r=>r.itemId===itemId);if(row)row.qty=Number(row.qty||0)+quantity;else p.inventory.push({itemId,qty:quantity,positions:[]});
    effects(o,s);if(o.once)s.completedInteractions[o.id]=true;
  }
  function sell(hub,o,itemId,unitIndex,p,s,item,marketContext={},quote=null) {
    const why=access(o,p,s);if(why)throw new Error(why);
    if(!trader(o)||!item||item.type==='stock')throw new Error('Предмет недоступен');
    const rotation=merchantRotation(o,id=>id===itemId?item:null,{...marketContext,equipment:marketContext.equipment||{[itemId]:item},planetId:s.planetId,mapId:s.mapId}),offer=rotation.offers.find(e=>e.itemId===itemId);
    if(!offer)throw new Error('Торговец не принимает этот предмет');
    if(!quote||quote.rotationKey!==rotation.rotationKey||quote.price!==offer.price||quote.config!==rotation.configuration)throw new Error('Ассортимент изменился. Откройте торговца заново.');
    const row=(p.inventory||[]).find(r=>r.itemId===itemId),equipped=[...Object.values(p.equipmentSlots||{}),...(p.implantSlots||[])].filter(id=>id===itemId).length;
    if(!row||!Number.isSafeInteger(unitIndex)||unitIndex<equipped||unitIndex>=Number(row.qty)||Number(row.qty)<=equipped)throw new Error('Предмет изменился или экипирован');
    const price=Math.floor(Number(offer.price)*.7),credits=Number(p.credits||0);
    if(!Number.isFinite(price)||price<0||!Number.isFinite(credits)||!Number.isFinite(credits+price))throw new Error('Некорректная цена или баланс');
    row.qty=Number(row.qty)-1;if(Array.isArray(row.positions))row.positions.splice(unitIndex,1);if(!row.qty)p.inventory=p.inventory.filter(r=>r!==row);
    p.credits=credits+price;effects(o,s);if(o.once)s.completedInteractions[o.id]=true;
  }
  function canMove(map,state,x,y){
    for(const o of map.objects||[]){
      if(!o.blockMovement||(o.type==='door'&&state.objectStates[o.id]==='open'))continue;
      const w=Number(o.width)||90,h=Number(o.height)||70,cx=(+o.x||0)+w/2,cy=(+o.y||0)+h/2,a=-(+o.rotation||0)*Math.PI/180;
      const point=(x,y)=>({x:(x-cx)*Math.cos(a)-(y-cy)*Math.sin(a),y:(x-cx)*Math.sin(a)+(y-cy)*Math.cos(a)});
      const p=point(state.x,state.y),q=point(x,y),dx=q.x-p.x,dy=q.y-p.y;
      let low=0,high=1,hit=true;
      for(const [v,min,max] of [[0,-w/2-20,w/2+20],[1,-h/2-20,h/2+20]]){
        const start=v?p.y:p.x,delta=v?dy:dx;
        if(Math.abs(delta)<1e-9){if(start<min||start>max)hit=false;continue;}
        let t1=(min-start)/delta,t2=(max-start)/delta;if(t1>t2)[t1,t2]=[t2,t1];low=Math.max(low,t1);high=Math.min(high,t2);
      }
      if(hit&&low<=high)return false;
    }
    return true;
  }
  function inspectDialog(d) {
    const issues=[],seen=new Set(),error=(message,nodeId)=>issues.push({level:'error',message,nodeId});
    if(!d.nodes?.some(n=>n.id===d.startNodeId))error('Выберите начальный узел');
    for(const n of d.nodes||[]){
      if(!n.id||seen.has(n.id))error('Повтор или отсутствие ID узла',n.id);seen.add(n.id);
      if(n.terminal===false&&!n.choices?.length)error('Добавьте ответы или отметьте завершение: '+(n.name||n.id),n.id);
      const replies=new Set();for(const c of n.choices||[]){if(!c.id||replies.has(c.id))error('Повтор или отсутствие ID ответа',n.id);replies.add(c.id);
        if(c.target==='unset')error('У ответа нет назначения: '+(c.text||c.id),n.id);
        if(c.target&&!['node','start','end','raid','unset'].includes(c.target))error('Неизвестное назначение ответа',n.id);
        if(destination(d,c)&&!d.nodes.some(x=>x.id===destination(d,c)))error('Ответ ведёт в удалённый узел',n.id);
        if(c.target==='node'&&!c.nextNodeId)error('Выберите назначение ответа',n.id);
        if(n.once&&destination(d,c)===n.id)issues.push({level:'warning',message:'Одноразовый узел не может возвращаться к себе: '+(n.name||n.id),nodeId:n.id});
      }
    }
    const reached=new Set(),queue=[d.startNodeId];while(queue.length){const id=queue.shift();if(reached.has(id))continue;reached.add(id);const n=d.nodes?.find(x=>x.id===id);for(const c of n?.choices||[]){const next=destination(d,c);if(next&&!reached.has(next))queue.push(next);}}
    for(const n of d.nodes||[])if(!reached.has(n.id))issues.push({level:'warning',message:'Недостижимый узел: '+(n.name||n.id),nodeId:n.id});
    return issues;
  }
  function validate(hub,{npcs}={}) {
    const errors=[],seen=new Set();
    for(const m of hub.maps){if(seen.has(m.id))errors.push('Повтор ID карты: '+m.id);seen.add(m.id);if(!Number.isFinite(+m.width)||+m.width<640||!Number.isFinite(+m.height)||+m.height<420)errors.push('Минимальный размер карты: 640 × 420');}
    if(!hub.maps.some(m=>m.id===hub.defaultMapId))errors.push('Выберите стартовую карту');
    const all=hub.maps.flatMap(m=>m.objects||[]),dialogIds=hub.dialogs.map(d=>d.id);
    for(const o of all){for(const id of ids(o.dialogIds||o.dialogId))if(!dialogIds.includes(id))errors.push('Диалог объекта не найден: '+(o.name||o.id));if(o.type==='transition'&&o.targetMapId&&!hub.maps.some(m=>m.id===o.targetMapId))errors.push('Карта перехода не найдена');}
    for(const m of hub.maps)for(const o of m.objects||[])if(o.type==='transition'&&(o.targetObjectId||(o.targetType==='transition'&&o.targetMapId))){const target=hub.maps.find(t=>t.id===o.targetMapId)?.objects?.find(t=>t.id===o.targetObjectId&&t.type==='transition');if(!target||(m.id===o.targetMapId&&o.id===o.targetObjectId))errors.push('Связанный переход не найден: '+(o.name||o.id));}
    const checkConditions=r=>{for(const id of ids(r.mapIds))if(!hub.maps.some(m=>m.id===id))errors.push('Карта условия не найдена: '+id);for(const id of ids(r.objectIds))if(!all.some(o=>o.id===id))errors.push('Объект условия не найден: '+id);if(npcs){for(const id of ids(r.npcIds))if(!npcs.some(n=>n.id===id))errors.push('НПС условия не найден: '+id);if(r.speakerNpcId&&!npcs.some(n=>n.id===r.speakerNpcId))errors.push('Собеседник не найден: '+r.speakerNpcId);}for(const c of r.conditions||[])if((c.type==='node'&&!hub.dialogs.find(d=>d.id===c.id)?.nodes.some(n=>n.id===c.nodeId))||!c.id||!['flag','dialog','node','item','text-item'].includes(c.type)||(c.type==='dialog'&&!dialogIds.includes(c.id)))errors.push('Незаполненное или неверное условие');};
    all.forEach(checkConditions);
    for(const o of [...all,...(hub.prefabs||[])])errors.push(...merchantErrors(o));
    for(const d of hub.dialogs){
      for(const r of d.prerequisites||[]){const source=hub.dialogs.find(x=>x.id===r.id);if(!source||source===d||(r.nodeId&&!source.nodes.some(n=>n.id===r.nodeId)))errors.push('Неверная связь продолжения: '+(d.name||d.id));}
      checkConditions(d);for(const n of d.nodes||[]){checkConditions(n);for(const c of n.choices||[])checkConditions(c);}}
    const visiting=new Set(),visited=new Set();const visit=id=>{if(visiting.has(id)){errors.push('Циклическая связь продолжений');return;}if(visited.has(id))return;visiting.add(id);for(const r of hub.dialogs.find(d=>d.id===id)?.prerequisites||[])visit(r.id);visiting.delete(id);visited.add(id);};for(const d of hub.dialogs)visit(d.id);
    for(const d of hub.dialogs)errors.push(...inspectDialog(d).filter(x=>x.level==='error').map(x=>x.message));
    if(new Set(hub.dialogs.map(d=>d.id)).size!==hub.dialogs.length)errors.push('Повтор ID диалога');
    return [...new Set(errors)];
  }
  globalThis.GRPGHubCoreV156={emotions333,npcPortrait,completedNode,openingNode,openingLine,clone,ids,kind,isHub,trader,hubOf,stateFor,storeState,hasItem,hasTextItem,key,completedDialog,destination,reason,visible,access,dialogReason,nodeReason,choiceReason,dialogsFor,effects,advance,use,merchantErrors,merchantRotation,purchase,sell,canMove,inspectDialog,validate};
})();
