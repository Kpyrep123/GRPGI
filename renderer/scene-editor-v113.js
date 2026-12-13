/* v1.0.130 — combat tab opening hotfix; equipment actions, drones and injuries */
(() => {
  'use strict';
  if (window.__grpgSceneEditorV109 || typeof Combat === 'undefined') return;
  window.__grpgSceneEditorV109 = true;

  const diagnostics = window.GRPGCombatDiagnostics;
  const measureDiagnostic = (name, fn, details) => diagnostics ? diagnostics.measure(name, fn, details) : fn();
  let turnTiming331=null;
  function timedSync331(key,fn){const trace=turnTiming331;if(!trace)return fn();const start=performance.now();try{return fn();}finally{trace[key]=(trace[key]||0)+performance.now()-start;}}
  async function timedTurn331(key,fn){const trace=turnTiming331;if(!trace)return fn();const start=performance.now();try{return await fn();}finally{trace[key]=(trace[key]||0)+performance.now()-start;}}
  async function callLua331(payload){
    const trace=turnTiming331;if(trace){trace.luaCalls++;const mode=payload.mode||'execute';trace.luaModes[mode]=(trace.luaModes[mode]||0)+1;}
    return timedTurn331('luaMs',()=>measureDiagnostic('combat.lua',()=>window.electronAPI?.runCombatLuaHook?.(payload),{mode:payload.mode||'execute'}));
  }
  const LOCAL_KEY = 'grpg-scene-editor-local-v2';
  const SAVE_DELAY = 120;
  const PATH_STEP = 0.5;
  const DEFAULT_MOVE_WORLD = 6;
  const DEFAULT_ATTACK_WORLD = 10;
  const local = {
    loaded: false,
    loading: null,
    saveTimer: 0,
    store: null,
    ui: { palette: 'assets', assetCategory: 'all', sceneCategory: 'all', soundsOpen: false, soundSearch: '', unitSearch: '', action: 'select', pendingPlacement: null, initiativeOpen: false },
    draw: null,
    spaceDown: false,
    preview: null,
    context: null,
    broadcastRaf: 0,
    cameraRuntime: Object.create(null),
    stability: { active:false, dirtyProfiles:false, remotePending:false, localPersistTimer:0, enteredAt:0, generation:0 },
    lua119: { busy:false, pointPicker:null },
    saveChainV120: Promise.resolve({ok:true}),
    profileSaveChainV120: Promise.resolve({ok:true}),
    combatProfileHashesV120: new Map(),
    combatTransactionV120: null,
    combatTransactionSeqV120: 0,
    moveBusyV122: false
  };

  const clone = value => {
    try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value ?? null)); }
  };
  const html = value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const num = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const clamp104 = (value, min, max) => Math.max(min, Math.min(max, num(value, min)));
  const makeId = prefix => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,7)}`;
  const list = value => Array.isArray(value) ? value : [];
  const unique = values => [...new Set(list(values).map(v => String(v || '').trim()).filter(Boolean))];
  const COVER_TYPES_V120 = new Set(['none','weak','partial','good','total','concealment']);
  function coverDefaults120(type='none') {
    if(type==='weak') return {armor:1,defense:0};
    if(type==='partial') return {armor:2,defense:0};
    if(type==='good') return {armor:3,defense:0};
    return {armor:0,defense:0};
  }
  function normalizeCoverType120(value='none') {
    const type=String(value||'none').trim().toLowerCase();
    // Preserve old scene archives: light was the former +2 cover and heavy the
    // former strongest physical cover.
    if(type==='light')return'partial';
    if(type==='heavy')return'good';
    return COVER_TYPES_V120.has(type)?type:'none';
  }

  function blankStore() {
    return { version: 3, cameraSchema: 109, rangeSchema: 109, mediaSchema: 110, scenes: {}, runtimes: {}, cameraByScene: {}, categories: ['Общее'], assetCategories: ['Общее'], assetLibrary: [], selectedSceneId: '', publishedSceneId191: '', legacyImportedAt: null, updatedAt: null };
  }
  function normalizeStore(raw = {}) {
    const next = { ...blankStore(), ...(raw && typeof raw === 'object' ? raw : {}) };
    next.scenes = next.scenes && typeof next.scenes === 'object' && !Array.isArray(next.scenes) ? next.scenes : {};
    next.runtimes = next.runtimes && typeof next.runtimes === 'object' && !Array.isArray(next.runtimes) ? next.runtimes : {};
    // v1.0.107 could persist camera coordinates after a transient layout frame. Do not reuse those coordinates.
    // This is a one-time migration; all v1.0.108 camera states are stored with cameraSchema=108.
    const cameraSchema = num(raw?.cameraSchema, 0);
    next.cameraByScene = [108,109].includes(cameraSchema) && next.cameraByScene && typeof next.cameraByScene === 'object' && !Array.isArray(next.cameraByScene) ? next.cameraByScene : {};
    next.cameraSchema = 109;
    if(num(raw?.rangeSchema,0)!==109){for(const runtime of Object.values(next.runtimes||{})){for(const token of list(runtime?.tokens))if(token&&typeof token==='object')token.movedThisTurn=0;}}
    next.rangeSchema = 109;
    next.mediaSchema = 110;
    next.categories = unique(['Общее', ...list(next.categories)]);
    next.assetCategories = unique(['Общее', ...list(next.assetCategories)]);
    next.assetLibrary = list(next.assetLibrary).map(item => normalizeLibraryAsset(item));
    next.selectedSceneId = String(next.selectedSceneId || '');
    next.publishedSceneId191 = String(next.publishedSceneId191 || '');
    return next;
  }
  function normalizeLibraryAsset(item = {}) {
    return {
      id: String(item.id || makeId('assetlib')),
      name: String(item.name || 'Ассет').trim() || 'Ассет',
      image: String(item.image || ''),
      w: clamp104(item.w || 2, .25, 40),
      h: clamp104(item.h || 2, .25, 40),
      category: String(item.category || 'Общее').trim() || 'Общее',
      favorite: Boolean(item.favorite),
      blockMovement: Boolean(item.blockMovement),
      difficultTerrain: Boolean(item.difficultTerrain),
      blockSight: Boolean(item.blockSight),
      coverType: normalizeCoverType120(item.coverType),
      coverArmorBonus: Math.max(0,num(item.coverArmorBonus,coverDefaults120(normalizeCoverType120(item.coverType)).armor)),
      coverDefenseBonus: 0,
      coverHardness: Math.max(0,num(item.coverHardness,0)),
      coverPenetrable: Boolean(item.coverPenetrable),
      visibleToPlayers: item.visibleToPlayers !== false,
      opacity: clamp104(item.opacity ?? 1, .05, 1),
      imageMeta: item.imageMeta && typeof item.imageMeta === 'object' ? clone(item.imageMeta) : null
    };
  }

  // Extend legacy normalizers without deleting old fields.
  const normalizeSceneBefore104 = normalizeCombatScene;
  normalizeCombatScene = function(scene = {}) {
    const next = normalizeSceneBefore104(scene);
    next.playerCameraMode247=scene.playerCameraMode247==='full'?'full':'mirror';
    next.showTokenNames322=scene.showTokenNames322!==false;
    next.playerSides231=Object.fromEntries(Object.entries(scene.playerSides231||{}).filter(([,side])=>[90,180,270].includes(side)));
    next.category = String(scene.category || next.category || 'Общее').trim() || 'Общее';
    next.parentId = String(scene.parentId || next.parentId || '').trim();
    // v1.0.128: tactical scenes use hexes directly. Legacy scale metadata is
    // normalized to a fixed value so old scene files remain readable without
    // reintroducing a second unit of measurement in the editor.
    next.scalePerHex = 1;
    next.scaleLabel = 'гекс';
    const requestedFogMode = String(scene.fogMode || next.fogMode || '').trim();
    next.fogMode = scene.fogEnabled === false ? 'off' : (['off','cover','objects'].includes(requestedFogMode) ? requestedFogMode : 'cover');
    next.fogEnabled = next.fogMode !== 'off';
    next.showWebOrder=scene.showWebOrder!==false;
    next.showInitiativeToPlayers = Boolean(scene.showInitiativeToPlayers ?? next.showInitiativeToPlayers);
    next.assets = list(scene.assets || next.assets).map(normalizeCombatAsset);
    next.templates = list(scene.templates || next.templates).map(normalizeCombatTemplate);
    return next;
  };
  const normalizeAssetBefore104 = normalizeCombatAsset;
  normalizeCombatAsset = function(asset = {}) {
    const next = normalizeAssetBefore104(asset);
    next.sensorSignal312=['active','passive'].includes(asset.sensorSignal312)?asset.sensorSignal312:'';
    next.sensorShielded312=asset.sensorShielded312===true;
    next.blockMovement = Boolean(asset.blockMovement);
    next.difficultTerrain = Boolean(asset.difficultTerrain);
    next.coverType = normalizeCoverType120(asset.coverType);
    const coverDefaults=coverDefaults120(next.coverType);
    next.coverArmorBonus = Math.max(0,num(asset.coverArmorBonus,coverDefaults.armor));
    next.coverDefenseBonus = 0;
    next.coverHardness = Math.max(0,num(asset.coverHardness,0));
    next.coverPenetrable = Boolean(asset.coverPenetrable);
    if(next.coverType==='total')next.blockSight=true;
    if(next.coverType==='concealment')next.blockSight=false;
    next.visibleToPlayers = asset.visibleToPlayers !== false;
    next.libraryId = String(asset.libraryId || '');
    if(asset.lootStateV118)next.lootStateV118=clone(asset.lootStateV118);
    next.imageMeta = asset.imageMeta && typeof asset.imageMeta === 'object' ? clone(asset.imageMeta) : null;
    return next;
  };
  const normalizeTokenBefore104 = normalizeCombatToken;
  function normalizeMagazineMap118(value) {
    const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
    return Object.fromEntries(Object.entries(source).map(([weaponId,entry])=>{
      const row=entry&&typeof entry==='object'?entry:{loaded:entry};
      return [String(weaponId||''),{loaded:Math.max(0,Math.trunc(num(row.loaded,0))),ammoTypeId:String(row.ammoTypeId||''),updatedAt:String(row.updatedAt||'')}];
    }).filter(([id])=>id));
  }
  normalizeCombatToken = function(token = {}) {
    const next = normalizeTokenBefore104(token);
    if(token.cover321)next.cover321=clone(token.cover321);
    next.participantId193=String(token.participantId193||'');
    next.initiativeBattle193=String(token.initiativeBattle193||'');
    next.usage193=clone(token.usage193||{battle:{},scene:{}});
    next.unitSize=window.GRPGUnitSizeV184.normalize(token.unitSize);
    next.footprintV184=token.footprintV184===true;
    next.visibleToPlayers = token.visibleToPlayers !== false;
    next.teamId=String(token.teamId||token.factionId||'');
    next.sharesVisionWithPlayers = token.sharesVisionWithPlayers == null ? Boolean(token.playerId) : Boolean(token.sharesVisionWithPlayers);
    next.visionRange = Math.max(0, num(token.visionRange, 0));
    next.moveRange = Math.max(0, num(token.moveRange, 0));
    next.attackRange = Math.max(0, num(token.attackRange, 0));
    next.movedThisTurn = Math.max(0, num(token.movedThisTurn, 0));
    next.actionUsed = Boolean(token.actionUsed);
    next.loseNextAction093 = token.loseNextAction093===true;
    next.dashUsedV198 = Boolean(token.dashUsedV198);
    next.luaResources204=clone(token.luaResources204||{});next.luaState204=clone(token.luaState204||{});next.reactionDebt204=Math.max(0,num(token.reactionDebt204));next.reactionWithheld204=String(token.reactionWithheld204||'');
    next.critical229=clone(token.critical229||null);next.dead229=token.dead229===true;
    next.aim229=clone(token.aim229||null);next.brace229=clone(token.brace229||null);next.help229=clone(token.help229||null);
    next.aberrationFailure256=clone(token.aberrationFailure256||null);
    next.aberrationDelayedRound256=clone(token.aberrationDelayedRound256||null);
    next.aberrationDelayedHits256=clone(list(token.aberrationDelayedHits256));
    next.armorTriggers261=clone(token.armorTriggers261||{});
    next.aberrationJams258=clone(token.aberrationJams258||{});
    next.aberrationRecoil255=clone(token.aberrationRecoil255||null);
    next.ownTurnV199=Math.max(0,Math.trunc(num(token.ownTurnV199)));
    window.GRPGCombatStateV291.stripMorale(next);
    next.initiativeWill229=num(token.initiativeWill229);
    next.initiativeBonus = num(token.initiativeBonus,0);
    next.initiativeOverrideV147 = token.initiativeOverrideV147 === true;
    next.reactionUsedV119 = Boolean(token.reactionUsedV119);
    next.disengagedV122 = Boolean(token.disengagedV122);
    next.proneV122 = Boolean(token.proneV122);
    const legacyConditionsV138=token.conditionsV138&&typeof token.conditionsV138==='object'?token.conditionsV138:{};
    next.conditionsV138={
      dying:Boolean(legacyConditionsV138.dying),
      stabilized:Boolean(legacyConditionsV138.stabilized),
      prone:Boolean(legacyConditionsV138.prone??token.proneV122),
      stunned:Boolean(legacyConditionsV138.stunned),
      grappled:Boolean(legacyConditionsV138.grappled),
      unconscious:Boolean(legacyConditionsV138.unconscious),
      cannotHeal:Boolean(legacyConditionsV138.cannotHeal),handsBusy:Boolean(legacyConditionsV138.handsBusy)
    };
    next.proneV122=next.conditionsV138.prone;
    next.movementModeV138=['ground','flight','swim','climb'].includes(String(token.movementModeV138||token.movementMode||''))?String(token.movementModeV138||token.movementMode):'ground';
    next.itemInstanceIdV215=String(token.itemInstanceIdV215||'');
    next.itemStateV138=token.itemStateV138&&typeof token.itemStateV138==='object'&&!Array.isArray(token.itemStateV138)?clone(token.itemStateV138):{};
    next.showNameToPlayers = token.showNameToPlayers !== false;
    next.blockMovement = token.blockMovement !== false;
    next.blockSight = Boolean(token.blockSight);
    next.armorClass = Math.max(0, num(token.armorClass, 0));
    next.defense = Math.max(0, num(token.defense, 0));
    next.armorClassOverrideV120 = token.armorClassOverrideV120 === true;
    next.defenseOverrideV120 = token.defenseOverrideV120 === true;
    next.visionRangeOverrideV122 = token.visionRangeOverrideV122 === true;
    next.moveRangeOverrideV122 = token.moveRangeOverrideV122 === true;
    next.attackRangeOverrideV122 = token.attackRangeOverrideV122 === true;
    next.weaponMalfunctionsV122 = token.weaponMalfunctionsV122&&typeof token.weaponMalfunctionsV122==='object'?{...token.weaponMalfunctionsV122}:{};
    next.timedModifiersV122 = list(token.timedModifiersV122).map(row=>({...row,effects:list(row?.effects).map(effect=>({...effect})),remainingTurns:Math.max(0,Math.trunc(num(row?.remainingTurns??row?.duration,0)))})).filter(row=>row.id&&row.remainingTurns>0);
    next.burstStateV122=token.burstStateV122&&typeof token.burstStateV122==='object'?{weaponId:String(token.burstStateV122.weaponId||''),nextShot:Math.max(1,Math.trunc(num(token.burstStateV122.nextShot,1))),maxShots:Math.max(1,Math.trunc(num(token.burstStateV122.maxShots,1))),lastTargetId:String(token.burstStateV122.lastTargetId||''),targetSwitches:Math.max(0,Math.trunc(num(token.burstStateV122.targetSwitches))),aberrationCritical254:token.burstStateV122.aberrationCritical254===true,aberrationFinisher255:token.burstStateV122.aberrationFinisher255===true,aberrationHit258:token.burstStateV122.aberrationHit258===true,immuneTargets263:list(token.burstStateV122.immuneTargets263).filter(id=>typeof id==='string')}:null;
    next.weaponId = String(token.weaponId || next.weaponId || '');
    next.grenadeId = String(token.grenadeId || '');
    next.tactic290=String(token.tactic290||'shooter');next.group290=String(token.group290||'');
    next.faunaId = String(token.faunaId || '');
    next.equipmentItemId = String(token.equipmentItemId || '');
    next.equipmentType = String(token.equipmentType || '');
    next.operatorTokenIdV129=String(token.operatorTokenIdV129||'');
    next.deployedItemIdV129=String(token.deployedItemIdV129||token.equipmentItemId||'');
    next.linkJammedV129=Boolean(token.linkJammedV129);
    next.freeDroneCommandUsedV129=Boolean(token.freeDroneCommandUsedV129);
    next.droneActions=Math.max(0,Math.trunc(num(token.droneActions)));next.droneControlV200=clone(token.droneControlV200||null);next.deviceEpochV200=String(token.deviceEpochV200||'');next.deviceOperationUsedV200=Boolean(token.deviceOperationUsedV200);next.destroyedV200=Boolean(token.destroyedV200);
    next.droneCommandV129=token.droneCommandV129&&typeof token.droneCommandV129==='object'?{...clone(token.droneCommandV129),operatorTokenId:String(token.droneCommandV129.operatorTokenId||token.operatorTokenIdV129||''),round:Math.max(1,Math.trunc(num(token.droneCommandV129.round,1))),returnOnly:Boolean(token.droneCommandV129.returnOnly),moduleUsed:Boolean(token.droneCommandV129.moduleUsed),completed:Boolean(token.droneCommandV129.completed)}:null;
    next.injuriesV129=clone(list(token.injuriesV129));
    if(token.traumaV195?.schema===195)next.traumaV195=Trauma195.normalize(token.traumaV195);
    Trauma195.ensure(next);
    next.weaponMagazinesV118 = normalizeMagazineMap118(token.weaponMagazinesV118 || token.weaponMagazines);
    if(token.npcGearV287)next.npcGearV287=clone(token.npcGearV287);
    if(token.aberrationControl287)next.aberrationControl287=clone(token.aberrationControl287);
    if(Array.isArray(token.combatInventoryV120))next.combatInventoryV120=clone(token.combatInventoryV120);
    const loot=token.lootStateV118&&typeof token.lootStateV118==='object'?token.lootStateV118:{};
    next.lootStateV118={searched:Boolean(loot.searched),searchedAt:String(loot.searchedAt||''),pendingTransfersV137:clone(loot.pendingTransfersV137||{}),items:list(loot.items).map(row=>({itemId:String(row?.itemId||''),qty:Math.max(0,Math.trunc(num(row?.qty,0))),...(Array.isArray(row?.aberrations)?{aberrations:clone(row.aberrations)}:{}),...(Array.isArray(row?.copiesV287)?{copiesV287:clone(row.copiesV287)}:{})})).filter(row=>row.itemId&&row.qty>0)};
    return next;
  };
  const normalizeTemplateBefore104 = normalizeCombatTemplate;
  normalizeCombatTemplate = function(template = {}) {
    const next = normalizeTemplateBefore104(template);
    next.blockMovement = Boolean(template.blockMovement);
    next.raidZone290=['spawn','transition','evacuation','objective'].includes(template.raidZone290)?template.raidZone290:'';
    next.targetMap290=String(template.targetMap290||'');next.targetZone290=String(template.targetZone290||'');
    next.visibleToPlayers = template.visibleToPlayers !== false;
    next.points = list(template.points).map(p => ({ x: num(p?.x), y: num(p?.y) })).filter(p => Number.isFinite(p.x) && Number.isFinite(p.y));
    next.thickness = clamp104(template.thickness || .18, .04, 4);
    next.coverType = normalizeCoverType120(template.coverType || (template.shape==='wall'&&template.blockSight?'total':'none'));
    next.coverArmorBonus = Math.max(0,num(template.coverArmorBonus,coverDefaults120(next.coverType).armor));
    next.coverHardness = Math.max(0,num(template.coverHardness,0));
    next.coverPenetrable = Boolean(template.coverPenetrable);
    if (['wall','polygon'].includes(String(template.shape || ''))) next.shape = String(template.shape);
    if(window.GRPGCombatVisionV225.isElevation(template))next.elevation233=template.elevation233;
    next.closed = template.closed !== false;
    return next;
  };

  // A root operation has one durable identity. Retries write its result, never rerun its logic.
  let operation194=null,recovery194=null,navigation194=null,retrying194=false;
  const profileFields194=['stats','modifiers','inventory','equipmentSlots','implantSlots','installedImplantIds','weaponMagazines','itemStateV138','traumaV195','combatState093','inventoryBaseSlots','carryBase','baseImplantSlots','inventorySize','carryWeightMax','implantSlotCount'];
  function profiles194(){return Object.fromEntries(Object.entries(App.state?.users||{}).filter(([,u])=>u.role!=='gm').map(([id,u])=>[id,Object.fromEntries(profileFields194.filter(k=>u[k]!==undefined).map(k=>[k,clone(u[k])]))]));}
  function changedProfiles194(){
    const before=operation194?.startProfiles||{},current=profiles194();
    return Object.fromEntries(Object.entries(current).map(([id,profile])=>[id,Object.fromEntries(Object.entries(profile).filter(([key,value])=>JSON.stringify(before[id]?.[key])!==JSON.stringify(value)))]).filter(([,patch])=>Object.keys(patch).length));
  }
  function applyProfiles194(profiles){for(const [id,patch] of Object.entries(profiles||{})){if(!App.state.users[id])continue;Object.assign(App.state.users[id],clone(patch));}}
  function snapshot194(revision){
    const capture = () => {
      const {operations194, ...store}=revision ?? collectStoreFromRuntime();
      return {store:clone(store),profiles:profiles194(),selection:clone(Combat.selectedObject)};
    };
    const status=window.GRPGDmProcessStatus;
    return status ? status.sync('Бой · снимок сцены и профилей',capture) : capture();
  }
  function restore194(snapshot){
    const journal=local.store.operations194,camera=clone(local.cameraRuntime);applyStore(clone(snapshot.store));ensureCombatState().scenes=clone(snapshot.store.runtimes);local.store.runtimes=clone(snapshot.store.runtimes);local.store.operations194=journal;local.cameraRuntime=camera;ensureCombatState().cameraByScene=clone(camera);local.store.cameraByScene=clone(camera);applyProfiles194(snapshot.profiles);Combat.selectedObject=clone(snapshot.selection)||null;local.preview=null;
  }
  function journal194(){return local.store.operations194||(local.store.operations194={version:194,active:null,history:[]});}
  function record194(){return operation194?.record||recovery194||null;}
  function operationFailure194(error){if(operation194)operation194.error=String(error?.message||error);}
  function recoverOperation194(){
    if(operation194||recovery194||!local.loaded)return;
    const record=local.store?.operations194?.active;if(!record)return;
    if(record.status==='prepared'){
      journal194().history=[{id:record.id,label:record.label,status:'cancelled',at:new Date().toISOString(),message:'Незавершённый ввод отменён после перезапуска'},...list(journal194().history)].slice(0,40);journal194().active=null;return;
    }
    recovery194=record;
  }
  async function writeOperation194(record,revision){return timedTurn331('journalMs',()=>writeOperationBase331(record,revision));}
  async function writeOperationBase331(record, revision){
    journal194().active=record;
    const payload=revision
      ? {...revision,operations194:clone(journal194())}
      : clone(collectStoreFromRuntime());
    if(operation194){operation194.allowWrite=true;operation194.pendingPayload=payload;}
    try{
      const result=await saveStoreNow(payload);if(result?.ok===false)throw Error(result.message||'Не удалось записать результат операции');
      if(operation194){operation194.lastDurable=payload;operation194.pendingPayload=null;}
      return result;
    }finally{if(operation194)operation194.allowWrite=false;}
  }
  async function sealOperation194(label){
    if(!operation194)return;
    const op=operation194;op.record.status='intermediate';op.record.stage=String(label);op.record.profiles=changedProfiles194();op.record.profileSaved=false;
    // A confirmed reaction survives cancellation of the parent. A failed write keeps the same payload for retry.
    op.boundary=snapshot194();op.confirmed=true;
    try{await writeOperation194(op.record);publishWebBattleStep();}catch(error){op.persistenceFailed=true;recovery194=op.record;throw error;}
  }
  async function finishRecord194(record,status){
    const journal=journal194(),oldHistory=journal.history;
    journal.history=[{id:record.id,label:record.label,status,stage:record.stage,error:record.error||'',at:new Date().toISOString()},...list(journal.history).filter(r=>r.id!==record.id)].slice(0,40);journal.active=null;
    try{
      if(operation194)operation194.allowWrite=true;
      const saved=await saveStoreNow();if(saved?.ok===false)throw Error(saved.message||'Не удалось завершить запись операции');
      recovery194=null;
    }catch(error){journal.active=record;journal.history=oldHistory;recovery194=record;record.error=String(error?.message||error);throw error;}
    finally{if(operation194)operation194.allowWrite=false;}
  }
  async function runOperation194(label,fn,nested=false){
    if(operation194){if(nested)return fn();Toast.show('Предыдущее действие ещё выполняется','info');return;}
    recoverOperation194();
    if(recovery194){Toast.show('Сначала повторите сохранение предыдущего результата','info');return;}
    const started331=performance.now();
    const before=snapshot194(),record={id:makeId('operation'),label,status:'prepared',stage:'Проверка и ввод',startedAt:new Date().toISOString(),profiles:{},profileSaved:false};
    const op=operation194={record,startProfiles:before.profiles,boundary:before,confirmed:false,applied:false,error:'',allowWrite:false,persistenceFailed:false,lastDurable:null,pendingPayload:null};
    const isTurn331=label==='Следующий ход';const capture331=diagnostics?.active;const trace331=(isTurn331||capture331)?{started:started331,snapshotMs:performance.now()-started331,luaCalls:0,luaModes:{},modalWaitMs:0}:null;if(trace331)turnTiming331=trace331;
    const endStatus=window.GRPGDmProcessStatus?.begin('Бой · '+label);
    clearTimeout(local.saveTimer);local.saveTimer=0;
    try{
      await writeOperation194(record,before.store);
      op.executing=true;const actor204=selectedToken104(),action204=['Атака','Активный навык','Активное снаряжение','Рывок','Перезарядка','Отход','Перемещение','Граната','Положение','Команда дрону','Размещение устройства','Завершение очереди','Устранение отказа'].includes(label);if(action204&&actor204)await emit204('OnActionDeclared',actor204,{attacker:actor204,action204:label});const result=op.cancelBeforeExecution?undefined:await fn();if(action204&&!['Атака','Завершение очереди'].includes(label)&&actor204&&op.applied&&!op.error&&!op.persistenceFailed&&!recovery194){const finished204={damage:0,effects:[]};await emit204('OnActionFinished',actor204,{attacker:actor204,action204:label},finished204);flushLuaEffects119(finished204);if(finished204.applied204)await checkpointCombat120('Последствия завершения: '+label,true);}
      if(op.persistenceFailed||recovery194){record.error=op.error||record.error;return result;}
      if(op.error&&op.applied){restore194(op.boundary);record.profiles=changedProfiles194();record.stage='После подтверждённого шага: '+op.error;}
      if(!op.applied){restore194(op.boundary);record.status=op.confirmed?'intermediate':'cancelled';record.profiles=changedProfiles194();record.stage=op.error?'Действие прервано: '+op.error:op.confirmed?'Ввод отменён; подтверждённые последствия сохранены':'Ввод отменён';}
      record.error=op.error;
      if(op.confirmed&&!op.applied){
        await writeOperation194(record);const saved=await persistCombatProfiles105('Подтверждённые последствия отменённого действия',{immediate:true});if(saved?.ok===false){recovery194=record;return result;}record.profileSaved=true;
      }
      await finishRecord194(record,op.error&&op.confirmed?'partial':op.applied?'applied':op.confirmed?'partial':'cancelled');return result;
    }catch(error){
      op.error=String(error?.message||error);
      if(!op.persistenceFailed&&!recovery194){restore194(op.boundary);record.status=op.confirmed?'intermediate':'cancelled';record.profiles=changedProfiles194();record.error=op.error;try{await finishRecord194(record,op.confirmed?'partial':'cancelled');}catch{}}
      Toast.show(op.error,'err');
    }finally{
      endStatus?.();
      operation194=null;updateOperation191();if(UI.activeModuleId==='combat')timedSync331('renderMs',()=>Combat.render());
      if(trace331){trace331.elapsedMs=performance.now()-trace331.started;delete trace331.started;const report=Object.fromEntries(Object.entries(trace331).map(([key,value])=>[key,typeof value==='number'?Math.round(value*100)/100:value]));report.failed=!!op.error||op.persistenceFailed;if(isTurn331)Debug.log('COMBAT_TURN_TIMING',report);
        if(capture331&&diagnostics.active)diagnostics.turn(started331,report,{action:label,units:list(Combat.getRuntime()?.tokens).length});
        turnTiming331=null;}
      if(navigation194&&!recovery194){const next=navigation194;navigation194=null;queueMicrotask(next);}
    }
  }
  async function retryOperation194(){
    if(retrying194||operation194||!recovery194)return;
    retrying194=true;const record=recovery194;
    try{
      // Restore only battle-owned profile fields; credit grants have their own idempotent receipts.
      applyProfiles194(record.profiles);
      if(record.externalJob){
        const job=record.externalJob,combatProfiles=profiles194();let result;try{result=await window.GRPGCombatAPIv138?.grantCredits?.(job.playerId,job.amount,{operationId:job.id,reason:record.label});}finally{applyProfiles194(combatProfiles);}
        if(!result?.ok)throw Error(result?.message||'Выдача денег не подтверждена');delete record.externalJob;
      }
      await writeOperation194(record);
      const result=await persistCombatProfiles105('Повтор сохранения боевого результата',{immediate:true});if(result?.ok===false)throw Error(result.message||'Не удалось сохранить профиль');record.profileSaved=true;
      await finishRecord194(record,record.status==='applied'?'applied':record.status==='cancelled'?'cancelled':'partial');
      publishWebBattleStep();
    }catch(error){record.error=String(error?.message||error);Toast.show(record.error,'err');}
    finally{retrying194=false;updateOperation191();if(UI.activeModuleId==='combat')Combat.render();if(navigation194&&!recovery194){const next=navigation194;navigation194=null;queueMicrotask(next);}}
  }
  function renderOperation194(){
    recoverOperation194();const record=record194();
    if(!record){
      const last=list(local.store?.operations194?.history).find(r=>r.status==='partial'&&r.error&&!r.acknowledged194);
      return last?`<div class="scene-operation-v194" role="status"><b>Действие выполнено частично</b><span>${html(last.label+': '+last.error)}. Подтверждённые последствия сохранены; проверьте результат вручную.</span><button class="secondary" type="button" data-operation-ack194="${html(last.id)}">ПОНЯТНО</button></div>`:'';
    }
    return `<div class="scene-operation-v194" role="status"><b>${html(record.label)}</b><span>${html(recovery194?'Результат ожидает сохранения. '+(record.error||''):record.stage||'Выполнение')}</span>${recovery194?`<button class="primary" type="button" data-operation-retry194 ${retrying194?'disabled':''}>${retrying194?'СОХРАНЕНИЕ…':'ПОВТОРИТЬ СОХРАНЕНИЕ'}</button>`:''}</div>`;
  }
  function deferNavigation194(fn){
    if(!operation194&&!recovery194)return false;
    navigation194=fn;if(operation194&&!operation194.executing)operation194.cancelBeforeExecution=true;if(document.querySelector('.scene-lua-overlay-v119'))closeCombatModal119(null);if(local.lua119.pointPicker)cancelAbilityPoint125();
    if(recovery194)Toast.show('Перед закрытием сохраните подтверждённый результат','info');return true;
  }
  function unloadStore194(){return operation194?.pendingPayload||operation194?.lastDurable||collectStoreFromRuntime();}

  const Session193=window.GRPGCombatSessionV193;
  function activeMap193(id=Combat.getSceneIdForView?.()){return !local.store?.session193||local.store.session193.activeMapId===id;}
  function ensureSession193(){
    if(!local.store||!local.loaded)return null;
    if(local.store.session193?.version===193&&COMBAT_SCENES[local.store.session193.activeMapId])return local.store.session193;
    const id=local.store.publishedSceneId191&&COMBAT_SCENES[local.store.publishedSceneId191]?local.store.publishedSceneId191:Combat.getSceneIdForView?.();
    if(!COMBAT_SCENES[id])return null;
    const runtime=Combat.getRuntime(id);
    local.store.session193=Session193.create(id,runtime,COMBAT_SCENES[id].mode,makeId);
    // enterCombatStability rehydrates from this archive immediately after the first render.
    local.store.runtimes[id]=clone(runtime);
    return local.store.session193;
  }
  function captureSession193(){
    const session=local.store?.session193;if(!session)return;
    const runtime=App?.state?.toolState?.[COMBAT_STATE_KEY]?.scenes?.[session.activeMapId];
    if(runtime)for(const token of list(runtime.tokens))syncTraumaProfile195(token);
    if(runtime)Session193.capture(session,session.activeMapId,runtime,COMBAT_SCENES[session.activeMapId]?.mode||session.mode);
  }
  function hydratePlaced193(token,mapId){
    const session=ensureSession193();if(!session)return;
    const pid=Session193.identity(token,mapId),actor=session.participants[pid];
    if(!actor&&token.playerId&&App.state.users?.[token.playerId]?.traumaV195?.schema===195)token.traumaV195=Trauma195.normalize(App.state.users[token.playerId].traumaV195);
    if(actor)Object.assign(token,Session193.place(actor,token));
    else if(activeMap193(mapId))Session193.register(session,token,mapId);
  }
  function resetSession193(kind){
    const session=ensureSession193();captureSession193();const oldRound=session.round;Session193.reset(session,kind,makeId);
    const runtime=Combat.getRuntime(session.activeMapId);
    for(const token of runtime.tokens){const actor=session.participants[Session193.identity(token,session.activeMapId)];if(actor)Object.assign(token,Session193.place(actor,token));}
    runtime.initiativeOrder=[];runtime.turnIndex=0;runtime.round=1;runtime.pendingTurnStart193='';runtime.pausedBudget191=null;runtime.battleStarted191=session.started;
    COMBAT_SCENES[session.activeMapId].mode=session.mode;
    for(const mapId of list(session.mapIds)){
      const other=ensureCombatState().scenes[mapId];if(!other)continue;
      other.thinkersV125=list(other.thinkersV125).filter(t=>t.resetScope193!=='battle'&&(kind!=='scene'||t.resetScope193!=='scene'));
      // Keep remaining lifetime when a new battle starts its round counter at one.
      for(const thinker of other.thinkersV125)for(const key of ['createdRound','expiresRound','nextPulseRound','lastPulseRound'])if(num(thinker[key])>0)thinker[key]=Math.max(1,num(thinker[key])+1-oldRound);
    }
  }
  function moveFollowers193(runtime){
    const ids=new Set(runtime.tokens.map(t=>t.id));
    for(const other of Object.values(ensureCombatState().scenes)){
      if(other===runtime)continue;
      const moving=list(other.thinkersV125).filter(t=>t.followUnitId&&ids.has(t.followUnitId));
      if(moving.length){runtime.thinkersV125=[...list(runtime.thinkersV125),...moving.filter(t=>!list(runtime.thinkersV125).some(r=>r.id===t.id))];other.thinkersV125=list(other.thinkersV125).filter(t=>!moving.includes(t));}
    }
  }
  function memberOut194(token){return list(local.store?.session193?.withdrawn194).includes(String(token?.participantId193||''));}
  function withdrawn194(token){return inBattle191()&&memberOut194(token);}
  async function membership194(absentOnly=false){
    const session=ensureSession193(),runtime=Combat.getRuntime(),scene=Combat.getScene();
    if(!session||!runtime||!scene)return;
    let scrollTop=0, query='';
    while(UI.activeModuleId==='combat'&&!navigation194){
      const present=new Set(runtime.tokens.map(token=>Session193.identity(token,scene.id)));
      const choices=Object.entries(session.participants).filter(([pid])=>!absentOnly||!present.has(pid));
      const rows=choices.map(([pid,actor])=>{
        const out=list(session.withdrawn194).includes(pid),onMap=present.has(pid);
        const button=(action,label)=>`<button class="secondary" type="button" data-roster-action="${action}" data-roster-id="${html(pid)}">${label}</button>`;
        return `<li data-roster-row><div><b>${html(actor.name||actor.id)}</b><small>${onMap?'На карте':'Вне карты'} · ${out?'выведен':'в составе'} · ${html(pid.slice(-8))}</small></div><div class="battle-roster-actions">${!onMap?button('place','Добавить на карту'):''}${!absentOnly?(out?button('return','Добавить в бой'):button('withdraw','Вывести'))+button('delete','Удалить'):''}</div></li>`;
      }).join('');
      const result=await combatModal119({
        title:absentOnly?'Участники вне карты':'Состав боя',decline:'ЗАКРЫТЬ',confirm:'',
        body:`<input class="input" type="search" data-roster-search placeholder="Поиск по имени" aria-label="Поиск по имени"><ul class="battle-roster-list">${rows||'<li>Список пуст.</li>'}</ul>`,
        setup:form=>{
          const input=form.querySelector('[data-roster-search]'), roster=form.querySelector('.battle-roster-list');
          input.value=query;
          const filter=()=>{for(const row of roster.querySelectorAll('[data-roster-row]'))row.hidden=!row.querySelector('b').textContent.toLowerCase().includes(input.value.trim().toLowerCase());};
          filter();roster.scrollTop=scrollTop;
          input.addEventListener('input',filter);
          form.addEventListener('click',event=>{
            const button=event.target.closest('[data-roster-action]');
            if(!button)return;
            query=input.value;scrollTop=roster.scrollTop;
            closeCombatModal119({pid:button.dataset.rosterId,action:button.dataset.rosterAction});
          });
        }
      });
      if(!result)return;
      const actor=session.participants[result.pid];
      if(!actor)continue;
      if(result.action==='place'){
        local.ui.pendingPlacement={kind:'participant193',entityId:result.pid};
        Toast.show('Укажите место участника на карте','info');return;
      }
      if(!activeMap193())return;
      const deleting=result.action==='delete';
      if(deleting){
        const confirmed=await combatModal119({title:'Удалить участника?',subtitle:actor.name||actor.id,
          body:'<p>Участник будет удалён из состава и со всех связанных карт этой игровой сцены.</p>',confirm:'УДАЛИТЬ',decline:'ОТМЕНА'});
        if(!confirmed)continue;
      }
      const values=new Set(list(session.withdrawn194)),wasWithdrawn=values.has(result.pid);
      if(result.action==='return')values.delete(result.pid);else values.add(result.pid);
      if(!deleting&&wasWithdrawn===values.has(result.pid))continue;
      const linkedMaps=Object.entries(ensureCombatState().scenes).filter(([id])=>id===scene.id||list(session.mapIds).includes(id));
      const matches=(token,mapId)=>Session193.identity(token,mapId)===result.pid;
      if(deleting&&(pendingLootV137(actor)||linkedMaps.some(([id,map])=>list(map.tokens).some(token=>matches(token,id)&&pendingLootV137(token))))){
        Toast.show('Сначала завершите передачу добычи','info');continue;
      }
      const wasCurrent=runtime.initiativeOrder?.[runtime.turnIndex]===actor.id;
      session.withdrawn194=[...values];
      if(result.action!=='return'){
        if(wasCurrent&&inBattle191())await Combat.nextTurn({allowMissing194:true,ignoreCommand194:true});
        if(operation194?.error||recovery194)return;
        if(runtime.pendingTurnStart193===actor.id)runtime.pendingTurnStart193='';
      }
      if(deleting){
        delete session.participants[result.pid];
        session.withdrawn194=session.withdrawn194.filter(id=>id!==result.pid);
        for(const [mapId,map] of linkedMaps){
          const removed=new Set(list(map.tokens).filter(token=>matches(token,mapId)).map(token=>token.id));
          removed.add(actor.id);
          map.tokens=list(map.tokens).filter(token=>!matches(token,mapId));
          map.thinkersV125=list(map.thinkersV125).filter(thinker=>!removed.has(thinker.followUnitId));
          if(map!==runtime){
            const current=map.initiativeOrder?.[map.turnIndex];
            map.initiativeOrder=list(map.initiativeOrder).filter(id=>!removed.has(id));
            map.turnIndex=Math.max(0,map.initiativeOrder.indexOf(current));
            if(removed.has(map.pendingTurnStart193))map.pendingTurnStart193='';
          }
        }
        if(Combat.selectedObject?.kind==='token'&&Combat.selectedObject.id===actor.id)Combat.selectedObject=null;
      }
      Combat.syncInitiative(scene.id,false);
      if(result.action!=='return'&&wasCurrent&&session.started&&!inBattle191())runtime.pendingTurnStart193=runtime.initiativeOrder[runtime.turnIndex]||'';
      if(!runtime.initiativeOrder.length){runtime.turnIndex=0;runtime.pendingTurnStart193='';}
      appendCombatLog105(runtime,`${actor.name}: ${deleting?'удалён из состава':result.action==='withdraw'?'выведен из боя':'возвращён в бой'}.`);
      await checkpointCombat120('Изменение состава боя',false);Combat.render();
    }
  }

  function renderLifecycle193(scene,runtime){
    const session=ensureSession193();if(!session)return'';
    const active=activeMap193(),present=new Set(runtime.tokens.map(t=>t.participantId193)),absent=Object.entries(session.participants).filter(([pid])=>!present.has(pid));
    const waiting=active&&inBattle191(scene)&&session.turnTokenId&&!runtime.tokens.some(t=>t.id===runtime.initiativeOrder[runtime.turnIndex]);
    return `<div class="scene-lifecycle-v193"><span>${active?'Действующая карта':'Подготовка карты'} · игровая сцена ${html(session.narrativeId.slice(-7))}${session.battleId?' · бой '+html(session.battleId.slice(-7)):''}</span>${active?`<button class="secondary" data-lifecycle193="membership" type="button">СОСТАВ БОЯ</button><button class="secondary" data-lifecycle193="battle" type="button">НОВЫЙ БОЙ</button><button class="secondary" data-lifecycle193="scene" type="button">НОВАЯ ИГРОВАЯ СЦЕНА</button>`:`<button class="primary" data-lifecycle193="transfer" type="button">ПЕРЕНЕСТИ СЮДА ИГРОВУЮ СЦЕНУ</button><span>Сейчас: ${html(COMBAT_SCENES[session.activeMapId]?.name||'—')}</span>`}<button class="secondary" data-lifecycle193="roster" type="button">УЧАСТНИКИ ВНЕ КАРТЫ · ${absent.length}</button>${!active&&selectedToken104()?'<button class="secondary" data-lifecycle193="bind" type="button">СВЯЗАТЬ ВЫБРАННЫЙ ТОКЕН</button>':''}${waiting?'<strong>Текущий участник ещё не размещён на карте. Разместите его через «Участники вне карты» чтобы продолжить бой.</strong>':''}</div>`;
  }
  function participantOptions193(filter=()=>true){
    return Object.entries(ensureSession193()?.participants||{}).filter(([pid,t])=>filter(t,pid)).map(([pid,t])=>`<option value="${html(pid)}">${html(t.name||t.id)} · ${t.playerId?'персонаж':t.equipmentType==='drone'?'дрон':'экземпляр '+html(pid.slice(-5))}</option>`).join('');
  }
  async function lifecycleCommand193(command){
    if(!Combat.isDm()||local.lua119.busy||local.moveBusyV122||local.combatTransactionV120)return;
    const scene=Combat.getScene(),runtime=Combat.getRuntime(),session=ensureSession193();if(!scene||!runtime||!session)return;
    if(['transfer','battle','scene'].includes(command)&&Object.values(ensureCombatState().scenes).some(r=>list(r.tokens).some(pendingLootV137))){Toast.show('Сначала завершите передачу добычи','info');return;}
    captureSession193();
    if(command==='membership'){await membership194();return;}
    if(command==='roster'){await membership194(true);return;}
    if(command==='bind'){
      const token=selectedToken104();if(!token||activeMap193())return;
      const options=participantOptions193(t=>token.playerId?t.playerId===token.playerId:!t.playerId&&t.npcId===token.npcId&&t.faunaId===token.faunaId&&t.equipmentItemId===token.equipmentItemId);
      if(!options){Toast.show('Нет сохранённого участника подходящего типа','info');return;}
      const pid=await combatModal119({title:'Связать токен с участником',subtitle:'Используйте для того же NPC, заранее поставленного на другой карте. Два разных NPC одного шаблона связывать не нужно.',body:`<label class="field">Экземпляр<select class="select" name="participant193">${options}</select></label>`,confirm:'СВЯЗАТЬ',decline:'ОТМЕНИТЬ',read:form=>form.elements.participant193.value});
      if(!pid)return;const actor=session.participants[pid];if(runtime.tokens.some(t=>t!==token&&Session193.identity(t,scene.id)===pid))throw Error('Этот участник уже есть на карте');
      const backup=clone(collectStoreFromRuntime());Object.assign(token,Session193.place(actor,token));Combat.selectedObject={kind:'token',id:token.id};
      try{await checkpointCombat120('Связь участника',false);}catch(error){if(!recovery194)applyStore(backup);throw error;}Combat.render();return;
    }
    if(command==='transfer'){
      if(activeMap193())return;
      const newUnits=runtime.tokens.filter(t=>!session.participants[Session193.identity(t,scene.id)]&&num(t.hpCurrent)>0&&!isControlledDevice200(t)&&!memberOut194(t));
      const rolls=await combatModal119({automatic:session.started?npcFields(newUnits.map(unit=>({unit})),newUnits.map((_,i)=>'join193_'+i)):{},title:'Перенести игровую сцену',subtitle:'Сохраняются текущий ход, раунд, расходы и состояния. Отсутствующих участников можно разместить позже. Показ игрокам переключается отдельно.',body:`<p>Из «${html(COMBAT_SCENES[session.activeMapId]?.name)}» в «${html(scene.name)}».</p>${session.started?newUnits.map((t,i)=>`<label class="field">Новый участник: ${html(t.name)} · d20 инициативы<input class="input" type="number" required min="1" max="20" name="join193_${i}"/></label>`).join(''):''}`,confirm:'ПЕРЕНЕСТИ',decline:'ОТМЕНИТЬ',read:form=>session.started?newUnits.map((t,i)=>Number(form.elements['join193_'+i].value)):[]});
      if(!rolls)return;const backup=clone(collectStoreFromRuntime());
      try{
        newUnits.forEach((t,i)=>{if(session.started){recordInitiative229(t,num(rolls[i]));t.initiativeOverrideV147=true;t.initiativeBattle193=session.battleId;}});
        scene.mode=Session193.transfer(session,scene.id,runtime);moveFollowers193(runtime);
        Combat.selectedObject=null;local.preview=null;Combat.syncInitiative(scene.id,false);await checkpointCombat120('Перенос игровой сцены',false);
      }catch(error){if(!recovery194)applyStore(backup);throw error;}Combat.render();return;
    }
    if(!activeMap193())return;
    if(command==='scene'){
      const confirmed=await combatModal119({title:'Новая игровая сцена',subtitle:'Закончить текущий бой и начать новую игровую сцену в обычном режиме. Сбросятся бюджеты хода и явно отмеченные лимиты боя/сцены. HP, травмы, патроны, заряды и поломки сохранятся.',confirm:'НОВАЯ ИГРОВАЯ СЦЕНА',decline:'ОТМЕНИТЬ'});if(!confirmed)return;
      const backup=clone(collectStoreFromRuntime());try{resetSession193('scene');await lifecycle204('OnSceneStart');await checkpointCombat120('Новая игровая сцена',false);}catch(error){if(!recovery194)applyStore(backup);throw error;}Combat.render();return;
    }
    if(command==='battle'){
      const units=runtime.tokens.filter(t=>num(t.hpCurrent)>0&&!isControlledDevice200(t)&&!memberOut194(t));if(!units.length){Toast.show('Добавьте участников боя','info');return;}
      const rolls=await combatModal119({initiativeBatch312:true,rolls225:units.map(unit=>({unit,type:'initiative',attribute:'will',purpose:'initiative',bonus:initiativeBonus195(unit)})),rollValue225:(value,index)=>value[index],title:'Новый бой',subtitle:'Новая инициатива и бюджеты хода. Реальные ресурсы сохраняются. Введите d20 игроков. НПС бросают автоматически; бонус участника прибавляется автоматически.',body:units.map((t,i)=>`<label class="field">${html(t.name)} · бонус ${initiativeBonus195(t)}<input class="input" type="number" min="1" max="20" required name="initiative191_${i}"/></label>`).join(''),confirm:'НАЧАТЬ НОВЫЙ БОЙ',decline:'ОТМЕНИТЬ',read:form=>units.map((t,i)=>Number(form.elements['initiative191_'+i].value))});
      if(!rolls)return;const backup=clone(collectStoreFromRuntime());
      try{resetSession193('battle');units.forEach((t,i)=>{recordInitiative229(t,num(rolls[i]));t.initiativeOverrideV147=true;t.initiativeBattle193=session.battleId;t.reactionUsedV119=false;});Combat.syncInitiative(scene.id,true);await checkpointCombat120('Новый бой',false);}catch(error){if(!recovery194)applyStore(backup);throw error;}
      await lifecycle204('OnBattleStart');const first=Combat.getCurrentTurnToken();if(first){startOwnTurn199(first);Combat.selectedObject={kind:'token',id:first.id};const effects={damage:0,effects:[]};await processCriticalTurn229(first,'start');await applyDelayedHits256(first);if(!conditionStateV138(first).unconscious)await emit204('OnTurnStart',first,{caster:first,attacker:first,target:first,targets:[first],event:'OnTurnStart'},effects);flushLuaEffects119(effects);await checkpointCombat120('Начало хода нового боя',true);}Combat.render();
    }
  }
  async function placeParticipant193(pid,point){
    const session=ensureSession193(),scene=Combat.getScene(),runtime=Combat.getRuntime(),actor=session?.participants[pid];if(!actor||!scene||!runtime)return;
    if(runtime.tokens.some(t=>Session193.identity(t,scene.id)===pid)){Toast.show('Участник уже размещён','info');return;}
    let initiative=null;
    if(activeMap193()&&session.started&&!isControlledDevice200(actor)&&num(actor.hpCurrent)>0&&actor.initiativeBattle193!==session.battleId){initiative=await combatModal119({rolls225:[{unit:actor,type:'initiative',attribute:'will',purpose:'initiative',bonus:initiativeBonus195(actor)}],title:'Инициатива участника',subtitle:actor.name||actor.id,body:'<label class="field">Физический d20<input class="input" required type="number" min="1" max="20" name="join193"/></label>',decline:'ОТМЕНИТЬ',read:form=>Number(form.elements.join193.value)});if(initiative===null)return;}
    const token=normalizeCombatToken({...clone(actor),x:point.x,y:point.y});
    if(initiative!==null){token.initiative=initiative+initiativeBonus195(token);token.initiativeOverrideV147=true;token.initiativeBattle193=session.battleId;}fitTokenToHex107(token,scene,nearestHexCenter107(scene,point));
    if(!window.GRPGUnitSizeV184.inBounds(token.unitSize,scene,centerOf(token))||window.GRPGUnitSizeV184.probes(token,centerOf(token)).some(p=>movementBlockedAt(scene,p.x,p.y,token.id,0,true))){Toast.show('Недостаточно свободного места','info');return;}
    runtime.tokens.push(token);Combat.selectedObject={kind:'token',id:token.id};local.ui.pendingPlacement=null;if(activeMap193())moveFollowers193(runtime);Combat.syncInitiative(scene.id,false);
    await beginPlacedTurn193(token,runtime);
    await checkpointCombat120('Размещение участника',false);Combat.render();
  }

  async function beginPlacedTurn193(token,runtime){
    const scene=Combat.getScene();
    if(activeMap193()&&runtime.pendingTurnStart193===token.id){
      const startOrder=list(runtime.initiativeOrder).slice(),startIndex=runtime.turnIndex;
      runtime.pendingTurnStart193='';token.dashUsedV198=false;token.movedThisTurn=0;token.actionUsed=false;token.reactionUsedV119=false;startOwnTurn199(token);token.disengagedV122=false;token.freeDroneCommandUsedV129=false;
      const effects={damage:0,effects:[]};await processCriticalTurn229(token,'start');await applyDelayedHits256(token);await processTimedModifiers122(token,'start',effects);if(num(token.hpCurrent)>0&&!conditionStateV138(token).unconscious)await emit204('OnTurnStart',token,{caster:token,attacker:token,target:token,targets:[token],event:'OnTurnStart'},effects);flushLuaEffects119(effects);Combat.syncInitiative(scene.id,false);
      if(!Session193.takesTurn(token))await Combat.nextTurn({allowMissing194:true,ignoreCommand194:true,skipEnd194:true,previousId194:token.id,orderBefore194:startOrder,indexBefore194:startIndex});
    }
  }

  function collectStoreFromRuntime() {
    if (!local.store) local.store = blankStore();
    captureSession193();
    local.store.scenes = Object.fromEntries(Object.entries(COMBAT_SCENES || {}).map(([id, scene]) => [id, normalizeCombatScene(scene)]));
    const combat = App?.state?.toolState?.[COMBAT_STATE_KEY] || null;
    // Persistence intentionally excludes combat from campaign state. While the scene
    // window is closed App.saveState() may therefore replace App.state with a copy
    // that has no combat branch. That absence is not an empty scene and must never
    // overwrite the dedicated local scene store.
    if (combat?.scenes && typeof combat.scenes === 'object') local.store.runtimes = clone(combat.scenes);
    if (combat?.cameraByScene && typeof combat.cameraByScene === 'object') local.store.cameraByScene = clone(local.cameraRuntime || combat.cameraByScene);
    else local.store.cameraByScene = clone(local.cameraRuntime || local.store.cameraByScene || {});
    local.store.selectedSceneId = String(Combat.selectedSceneId || local.store.selectedSceneId || '');
    if(local.stability.active&&local.stability.profilesReady225){
      const ids=unique([...Object.values(local.store.session193?.participants||{}),...list(Combat.getRuntime()?.tokens)].map(token=>token.playerId));
      const base={},profiles={},equal=window.GRPGPlayerSyncCoreV135.equal;
      for(const id of ids){
        if(!App.state.users[id])continue;
        const before=local.stability.profileBase225?.[id]||{};
        const after=combatProfilePatch120(App.state.users[id]);
        if(!equal(before,after)){base[id]=clone(before);profiles[id]=after;}
      }
      local.store.profileDrafts225={base,profiles};
    }
    local.store.updatedAt = new Date().toISOString();
    return local.store;
  }
  function applyStore(store) {
    local.store = normalizeStore(store);
    setCombatScenes(local.store.scenes || {});
    const combat = ensureCombatState();
    combat.scenes = clone(local.store.runtimes || {});
    combat.cameraByScene = clone(local.store.cameraByScene || {}); // compatibility mirror only; active camera lives in local.cameraRuntime
    local.cameraRuntime = clone(local.store.cameraByScene || {});
    combat.activeSceneId = '';
    for (const id of Object.keys(COMBAT_SCENES)) {
      const runtime=ensureCombatRuntime(id),scene=COMBAT_SCENES[id];
      list(runtime?.tokens).forEach(token=>fitTokenToHex107(token,scene,nearestHexCenter107(scene,centerOf(token))));
    }
    Combat.selectedSceneId = local.store.selectedSceneId && COMBAT_SCENES[local.store.selectedSceneId]
      ? local.store.selectedSceneId
      : (COMBAT_SCENE_LIST[0]?.id || null);
    Data.combatScenes = COMBAT_SCENES;
  }
  function migrateLegacyStore() {
    const next = blankStore();
    next.scenes = clone(COMBAT_SCENES || {});
    next.runtimes = clone(ensureCombatState().scenes || {});
    next.cameraByScene = clone(ensureCombatState().cameraByScene || {});
    next.selectedSceneId = COMBAT_SCENE_LIST[0]?.id || '';
    next.legacyImportedAt = new Date().toISOString();
    Object.values(next.scenes).forEach(scene => {
      scene.category = String(scene.category || 'Общее');
      if (!next.categories.includes(scene.category)) next.categories.push(scene.category);
    });
    return next;
  }
  async function loadLocalStore() {
    if (local.loaded) {
      const combat=App?.state?.toolState?.[COMBAT_STATE_KEY];
      if(local.store&&(!combat?.scenes||!Object.keys(combat.scenes).length))applyStore(clone(local.store));
      return local.store;
    }
    if (local.loading) return local.loading;
    local.loading = (async () => {
      let payload = null, exists = false;
      try {
        if (window.electronAPI?.loadLocalCombatScenes) {
          const result = await window.electronAPI.loadLocalCombatScenes();
          if (result?.ok) { payload = result.payload; exists = Boolean(result.exists); }
        } else {
          const raw = localStorage.getItem(LOCAL_KEY);
          if (raw != null) { payload = JSON.parse(raw); exists = true; }
        }
      } catch (error) { console.error('SCENE_LOCAL_LOAD_FAILED', error); }
      const store = exists ? normalizeStore(payload || {}) : migrateLegacyStore();
      applyStore(store);
      local.loaded = true;
      if (!exists) await saveStoreNow();
      return local.store;
    })().finally(() => { local.loading = null; });
    return local.loading;
  }
  function saveStoreNow(...args) {
    return measureDiagnostic('combat.sceneSave', () => saveStoreNowDiagnosticBase(...args));
  }
  async function saveStoreNowDiagnosticBase(revision) {
    if(operation194&&!operation194.allowWrite)return {ok:true,status:'deferred-operation'};
    if (!local.loaded && !local.store) return { ok: false };
    // Capture an immutable revision before entering the asynchronous writer. Otherwise a
    // later shot can mutate the same object while an earlier JSON write is still pending.
    const capture = () => clone(collectStoreFromRuntime());
    const status = window.GRPGDmProcessStatus;
    const payload = revision ?? measureDiagnostic('combat.captureScene', () => status ? status.sync('Бой · снимок сцены', capture) : capture());
    const write = async () => {
      const endStatus=window.GRPGDmProcessStatus?.begin('Бой · запись сцены');
      try {
        if (window.electronAPI?.saveLocalCombatScenes) return await measureDiagnostic('combat.diskWrite', () => window.electronAPI.saveLocalCombatScenes(payload));
        localStorage.setItem(LOCAL_KEY, JSON.stringify(payload));
        return { ok: true, fallback: true };
      } catch (error) {
        console.error('SCENE_LOCAL_SAVE_FAILED', error);
        return { ok: false, message: error?.message || String(error) };
      } finally { endStatus?.(); }
    };
    local.saveChainV120 = Promise.resolve(local.saveChainV120).catch(() => ({ok:false})).then(write);
    return local.saveChainV120;
  }
  Combat.saveJsonScenesV133 = async function(){
    clearTimeout(local.saveTimer);local.saveTimer=0;
    return saveStoreNow();
  };
  function queueStoreSave() {
    if(operation194||recovery194)return;
    // Update the authoritative in-memory copy immediately; the disk write remains
    // debounced. This also protects a newly reopened scene from an older async
    // profile/world save that replaces App.state while the window is open.
    collectStoreFromRuntime();
    clearTimeout(local.saveTimer);
    local.saveTimer = setTimeout(async () => {
      local.saveTimer = 0;
      const saved=await saveStoreNow();
      if(!operation194&&!recovery194&&saved?.ok&&saved.status!=='deferred-operation')publishWebBattleStep();
    }, SAVE_DELAY);
  }
  async function checkpointCombat120(reason='Боевое действие',saveProfiles=false) {
    clearTimeout(local.saveTimer); local.saveTimer=0;
    const op=operation194;
    if(op?.error&&!op.persistenceFailed)throw Error(op.error);
    if(op){op.applied=true;op.record.status='applied';op.record.stage=reason;op.record.profiles=changedProfiles194();op.record.profileSaved=!saveProfiles;}
    let sceneResult;
    try{sceneResult=op?await writeOperation194(op.record):await saveStoreNow();}
    catch(error){if(op){op.persistenceFailed=true;op.record.error=String(error.message||error);recovery194=op.record;}throw error;}
    if(sceneResult?.ok===false)throw new Error(sceneResult?.message||`Не удалось сохранить сцену: ${reason}`);
    let profileResult={ok:true,status:'not-requested'};
    if(saveProfiles){
      profileResult=await persistCombatProfiles105(reason,{immediate:true});
      if(profileResult?.ok===false){
        // A completed shot must remain visible and durable in the local scene even
        // when PocketBase is temporarily unavailable. The profile hash is not
        // advanced on failure, therefore the next checkpoint retries the cloud push.
        if(op){op.persistenceFailed=true;op.record.error=profileResult.message||'Профиль не сохранён';recovery194=op.record;}
        console.error('SCENE_PROFILE_CHECKPOINT_V120_FAILED',profileResult.message||reason);
        Toast.show(`Боевое действие сохранено локально. Облако: ${profileResult.message||'повтор при следующем действии'}`,'err');
      }
    }
    if(op&&profileResult?.ok!==false){op.record.profileSaved=true;op.boundary=snapshot194();op.confirmed=true;}
    broadcastScene104();
    publishWebBattleStep();
    return {...sceneResult,profileOk:profileResult?.ok!==false,profileResult};
  }

  // Scene data must never enter campaign/cloud snapshots again.
  const persistenceSaveBefore104 = Persistence.save.bind(Persistence);
  Persistence.save = async function(state) {
    const outgoing = clone(state || makeDefaultState());
    if (outgoing?.toolState) delete outgoing.toolState[COMBAT_STATE_KEY];
    return persistenceSaveBefore104(outgoing);
  };
  const buildSharedBefore104 = buildSharedStateSnapshot;
  buildSharedStateSnapshot = function(state = App?.state || makeDefaultState()) {
    const snap = buildSharedBefore104(state);
    if (snap?.toolState) delete snap.toolState[COMBAT_STATE_KEY];
    return snap;
  };
  const buildWorldBefore104 = buildWorldSnapshot;
  buildWorldSnapshot = function() {
    const snap = buildWorldBefore104();
    // Keep the legacy section readable until the one-time local migration has completed.
    // After that, omitting combatScenes leaves the old local JSON file untouched as a backup.
    if (local.loaded && snap && typeof snap === 'object') delete snap.combatScenes;
    return snap;
  };
  // Remote/world refreshes may still contain the legacy combatScenes section. Apply everything except it,
  // then restore the local scene store so cloud data can never overwrite local scenes.
  const applyWorldBefore104 = applyWorldData;
  applyWorldData = function(payload = {}) {
    // World Config updates may arrive before the debounced local scene write.
    // Capture the live runtime now; re-applying local.store here used to restore
    // an older token array and made recently placed units disappear.
    const liveStore = local.loaded ? clone(collectStoreFromRuntime()) : null;
    const safePayload = payload && typeof payload === 'object' ? { ...payload } : {};
    // On the first launch allow legacy scenes to load so they can be migrated into the PC-only store.
    // Once the local store exists, all later world/cloud refreshes are prevented from touching scenes.
    if (local.loaded) delete safePayload.combatScenes;
    const result = applyWorldBefore104(safePayload);
    if (liveStore) applyStore(liveStore);
    return result;
  };
  const configPersistAllBefore125=Configurator.persistAll.bind(Configurator);
  Configurator.persistAll=async function(...args){
    const sceneStore=local.loaded?clone(collectStoreFromRuntime()):null;
    try{return await configPersistAllBefore125(...args);}
    finally{
      // Configurator.persistAll reloads App.state from disk. Combat is deliberately
      // absent there, so reattach the dedicated scene runtime immediately.
      if(sceneStore){applyStore(sceneStore);refreshRuntimeSources122(Combat.getSceneIdForView?.());}
    }
  };
  const syncApplyBefore104 = Sync.applyRemoteSnapshot.bind(Sync);
  Sync.applyRemoteSnapshot = async function(payload, remoteMeta = {}, options = {}) {
    if(local.stability?.active){local.stability.remotePending=true;return {ok:true,status:'deferred-combat-session'};}
    const liveStore=local.loaded?clone(collectStoreFromRuntime()):null;
    const result = await syncApplyBefore104(payload, remoteMeta, options);
    if(liveStore)applyStore(liveStore);
    return result;
  };
  Combat.persist = async function(notice = '', options = {}) {
    if (!local.loaded) await loadLocalStore();
    queueStoreSave();
    broadcastScene104();
    if (UI.activeModuleId === 'combat' && options.render !== false) this.render();
    if (notice && !options.silentToast) Toast.show(notice, 'ok');
    return { ok: true, localOnly: true };
  };
  Combat.publishSceneState = async function() { queueStoreSave(); broadcastScene104(); return { ok: true, localOnly: true }; };
  Combat.startSync = function() {};
  Combat.stopSync = function() {};
  Combat.startRuntimeSync = function() {};
  Combat.stopRuntimeSync = function() { if (this.runtimePollTimer) { clearInterval(this.runtimePollTimer); this.runtimePollTimer = null; } };
  Combat.initRuntimeBridge = function() { if (this.runtimeListenerUnsub) { try { this.runtimeListenerUnsub(); } catch {} this.runtimeListenerUnsub = null; } };
  Combat.applyRemoteRuntimeRow = function() { return false; };
  Combat.pullRemoteRuntime = async function() { return { ok: true, status: 'local-only' }; };
  Combat.pushRemoteRuntime = async function() { return { ok: true, status: 'local-only' }; };
  Combat.persistCombatState = async function(notice = '', options = {}) {
    queueStoreSave(); broadcastScene104();
    if (options.render !== false && UI.activeModuleId === 'combat') this.render();
    if (notice && !options.silentToast) Toast.show(notice, 'ok');
    return { ok: true, localOnly: true };
  };
  function inBattle191(scene=Combat.getScene()){return scene?.mode==='combat';}
  function actionSpent191(token){return inBattle191()&&Boolean(token?.actionUsed);}
  function operationReason191(){
    if(combatEntry225)return 'Обновление профилей участников';
    if(combatExit225)return 'Сохранение профилей участников';
    if(recovery194)return 'Ожидается сохранение подтверждённого результата';
    if(operation194&&!operation194.executing)return 'Подготовка и сохранение операции';
    const title=document.querySelector('.scene-lua-overlay-v119 h3')?.textContent;
    if(title)return 'Ожидается решение ДМа: '+title;
    if(local.lua119.pointPicker)return 'Ожидается выбор точки или цели';
    if(local.moveBusyV122)return 'Выполняется перемещение';
    if(local.lua119.busy||local.combatTransactionV120)return 'Выполняется боевое действие';
    if(operation194)return operation194.record.stage||'Выполняется действие';
    if(local.commandBusy191)return 'Выполняется команда';
    return '';
  }
  function updateOperation191(){
    const reason=operationReason191(),node=document.querySelector('[data-operation191]');if(node)node.textContent=reason||'Готово';
    const next=document.getElementById('scene-next-turn-v104');if(next){next.disabled=Boolean(reason)||!inBattle191()||!activeMap193()||!Combat.getCurrentTurnToken?.();next.title=reason;}
  }
  async function runCommand191(fn){
    if(operationReason191()){Toast.show(operationReason191(),'info');return;}
    local.commandBusy191=true;updateOperation191();
    try{return await fn();}catch(error){console.error('SCENE_COMMAND_V191',error);Toast.show(String(error?.message||error),'err');}
    finally{local.commandBusy191=false;if(UI.activeModuleId==='combat')Combat.render();}
  }
  const turnFields191=['dashUsedV198','actionUsed','movedThisTurn','reactionUsedV119','burstStateV122','disengagedV122','freeDroneCommandUsedV129','droneCommandV129','droneControlV200','deviceEpochV200','deviceOperationUsedV200'];
  Combat.setBattleMode191=async function(){
    const scene=this.getScene(),runtime=this.getRuntime();if(!scene||!runtime||!this.isDm())return;
    if(!activeMap193()){Toast.show('Сначала перенесите игровую сцену на эту карту','info');return;}
    if(local.lua119.busy||local.moveBusyV122||local.combatTransactionV120){Toast.show(operationReason191(),'info');return;}
    if(inBattle191(scene)){
      runtime.pausedBudget191=Object.fromEntries(runtime.tokens.map(t=>[t.id,Object.fromEntries(turnFields191.map(k=>[k,clone(t[k])]))]));
      for(const t of runtime.tokens){t.dashUsedV198=false;t.actionUsed=false;t.movedThisTurn=0;t.burstStateV122=null;t.reactionUsedV119=false;}
      runtime.battleStarted191=true;scene.mode='standard';
    }else if(runtime.battleStarted191){
      for(const t of runtime.tokens){const budget=runtime.pausedBudget191?.[t.id];if(budget)Object.assign(t,clone(budget));}
      scene.mode='combat';delete runtime.pausedBudget191;const pending=this.getCurrentTurnToken();if(pending&&runtime.pendingTurnStart193===pending.id)await beginPlacedTurn193(pending,runtime);
    }else{
      const units=runtime.tokens.filter(t=>num(t.hpCurrent)>0&&!isControlledDevice200(t)&&!memberOut194(t));
      if(!units.length){Toast.show('Добавьте участников боя','info');return;}
      const rolls=await combatModal119({initiativeBatch312:true,rolls225:units.map(unit=>({unit,type:'initiative',attribute:'will',purpose:'initiative',bonus:initiativeBonus195(unit)})),rollValue225:(value,index)=>value[index],title:'Начать бой',subtitle:'Введите инициативу игроков. НПС бросают автоматически. К каждому прибавляется Воля и модификаторы участника.',body:units.map((t,i)=>`<label class="field">${html(t.name)} · бонус ${initiativeBonus195(t)}<input class="input" required type="number" min="1" max="20" name="initiative191_${i}"/></label>`).join(''),confirm:'НАЧАТЬ БОЙ',decline:'ОТМЕНИТЬ',read:form=>units.map((t,i)=>Number(form.elements['initiative191_'+i].value))});
      if(!rolls)return;
      resetSession193('battle');
      units.forEach((t,i)=>{recordInitiative229(t,rolls[i]);t.initiativeOverrideV147=true;t.initiativeBattle193=local.store.session193.battleId;});
      for(const t of runtime.tokens){t.dashUsedV198=false;t.actionUsed=false;t.movedThisTurn=0;t.reactionUsedV119=false;t.burstStateV122=null;t.disengagedV122=false;t.freeDroneCommandUsedV129=false;t.droneCommandV129=null;}
      runtime.battleStarted191=true;scene.mode='combat';this.syncInitiative(scene.id,true);
      await lifecycle204('OnBattleStart');const first=this.getCurrentTurnToken();if(first){startOwnTurn199(first);this.selectedObject={kind:'token',id:first.id};const effects={damage:0,effects:[]};await processCriticalTurn229(first,'start');await applyDelayedHits256(first);if(!conditionStateV138(first).unconscious)await emit204('OnTurnStart',first,{caster:first,attacker:first,target:first,targets:[first],event:'OnTurnStart'},effects);flushLuaEffects119(effects);}
    }
    local.preview=null;await checkpointCombat120('Сцена: режим боя',true);this.render();
  };
  const canActBefore191=Combat.canActWithToken.bind(Combat),currentBefore191=Combat.getCurrentTurnToken.bind(Combat);
  Combat.canActWithToken=function(token){if(withdrawn194(token)||token?.dead229||conditionStateV138(token||{}).unconscious||conditionStateV138(token||{}).dying)return false;if(!activeMap193())return false;return !inBattle191()?Boolean(token&&this.isDm()&&num(token.hpCurrent)>0):canActBefore191(token);};
  Combat.getCurrentTurnToken=function(){const token=activeMap193()&&inBattle191()?currentBefore191():null;return withdrawn194(token)?null:token;};
  function playerNamesButton322(scene){
    return `<button type="button" data-player-names322 aria-pressed="${scene.showTokenNames322!==false}" title="Показать или скрыть подписи токенов на втором экране">ИМЕНА ИГРОКАМ · ${scene.showTokenNames322===false?'ВЫКЛ':'ВКЛ'}</button>`;
  }
  function renderSession191(scene,runtime){
    return `<section class="scene-session-v191" aria-label="Режим сцены"><div><b>${!activeMap193()?'ПОДГОТОВКА КАРТЫ':inBattle191(scene)?'БОЕВОЙ РЕЖИМ':'ОБЫЧНЫЙ РЕЖИМ'}</b><button class="secondary" type="button" data-battle-mode191>${inBattle191(scene)?'ПРИОСТАНОВИТЬ БОЙ':runtime.battleStarted191?'ПРОДОЛЖИТЬ БОЙ':'НАЧАТЬ БОЙ'}</button><button class="primary" type="button" data-publish191>ПОКАЗАТЬ ИГРОКАМ</button>${renderWebBattleControl()}${playerNamesButton322(scene)}<span>На экране: ${html(COMBAT_SCENES[local.store?.publishedSceneId191]?.name||'ничего не опубликовано')}</span><span role="status" data-operation191>${html(operationReason191()||'Готово')}</span></div></section>`;
  }
  Combat.nextTurn = async function(options={}) {
    const runtime = this.getRuntime();
    if (!runtime) return;
    if(!inBattle191()||!activeMap193())return;
    if(!options.allowMissing194&&runtime.initiativeOrder?.length&&!this.getCurrentTurnToken()){Toast.show('Сначала разместите текущего участника на карте','info');return;}
    if(local.lua119.busy||local.moveBusyV122||local.combatTransactionV120||(local.commandBusy191&&!options.ignoreCommand194)){Toast.show(operationReason191(),'info');return;}
    const orderBefore=options.orderBefore194||list(runtime.initiativeOrder).map(String),indexBefore=options.indexBefore194??clamp104(runtime.turnIndex,0,Math.max(0,orderBefore.length-1)),previousId=String(options.previousId194||orderBefore[indexBefore]||'');
    this.syncInitiative?.(this.getSceneIdForView?.(),false);
    if (!runtime.initiativeOrder?.length){runtime.pendingTurnStart193='';return;}
    local.lua119.busy=true;
    try{
      const effects={damage:0,effects:[]},previous=list(runtime.tokens).find(token=>String(token.id)===previousId)||null;
      if(previous&&!options.skipEnd194)await timedTurn331('turnCriticalMs',()=>processCriticalTurn229(previous,'end'));
      if(previous&&num(previous.hpCurrent)>0&&!conditionStateV138(previous).unconscious&&!options.skipEnd194){previous.burstStateV122=null;previous.dashUsedV198=false;for(const drone of list(runtime.tokens).filter(row=>isControlledDevice200(row)&&String(row.operatorTokenIdV129)===String(previous.id))){if(drone.droneCommandV129)drone.droneCommandV129.completed=true;drone.burstStateV122=null;}await emit204('OnTurnEnd',previous,{caster:previous,attacker:previous,target:previous,targets:[previous],event:'OnTurnEnd'},effects);await timedTurn331('turnModifiersMs',()=>processTimedModifiers122(previous,'end',effects));endOwnTurn199(previous);}
      this.syncInitiative?.(this.getSceneIdForView?.(),false);
      const chooseAfter=(order,index)=>{
        const living=new Set(list(runtime.initiativeOrder).map(String));
        for(let offset=1;offset<=order.length;offset+=1){const sourceIndex=(index+offset)%order.length,id=String(order[sourceIndex]||'');if(id&&living.has(id))return{id,wrapped:sourceIndex<=index};}
        const id=String(runtime.initiativeOrder?.[0]||'');return{id,wrapped:false};
      };
      let choice=chooseAfter(orderBefore.length?orderBefore:list(runtime.initiativeOrder),orderBefore.length?indexBefore:-1);
      if(choice.wrapped){await lifecycle204('OnRoundEnd',effects);runtime.round=Math.max(1,num(runtime.round,1))+1;await processThinkers125(effects);await lifecycle204('OnRoundStart',effects);}
      runtime.turnIndex=Math.max(0,list(runtime.initiativeOrder).indexOf(choice.id));
      // A periodic effect can incapacitate the unit whose turn has just begun.
      // Remove it from initiative immediately and advance to the next living
      // unit without running its OnTurnStart scripts or leaving a dead turn.
      if(!this.getCurrentTurnToken?.())runtime.pendingTurnStart193=choice.id;
      let current=this.getCurrentTurnToken?.(),guard=Math.max(1,list(runtime.tokens).length+1);
      while(current&&guard-->0){
        const startOrder=list(runtime.initiativeOrder).map(String),startIndex=Math.max(0,startOrder.indexOf(String(current.id)));
        runtime.pendingTurnStart193='';current.dashUsedV198=false;current.movedThisTurn=0;current.actionUsed=false;current.reactionUsedV119=false;startOwnTurn199(current);current.disengagedV122=false;current.freeDroneCommandUsedV129=false;
        await timedTurn331('turnCriticalMs',()=>processCriticalTurn229(current,'start'));
        await timedTurn331('turnDelayedHitsMs',()=>applyDelayedHits256(current));
        await timedTurn331('turnModifiersMs',()=>processTimedModifiers122(current,'start',effects));
        if(Session193.takesTurn(current)){
          if(num(current.hpCurrent)>0&&!conditionStateV138(current).unconscious)await emit204('OnTurnStart',current,{caster:current,attacker:current,target:current,targets:[current],event:'OnTurnStart'},effects);
          if(Session193.takesTurn(current))break;
        }
        appendCombatLog105(runtime,`${current.name} выбывает из инициативы: здоровье равно 0.`);
        this.syncInitiative?.(this.getSceneIdForView?.(),false);
        choice=chooseAfter(startOrder,startIndex);
        if(choice.wrapped){await lifecycle204('OnRoundEnd',effects);runtime.round=Math.max(1,num(runtime.round,1))+1;await processThinkers125(effects);await lifecycle204('OnRoundStart',effects);}
        runtime.turnIndex=Math.max(0,list(runtime.initiativeOrder).indexOf(choice.id));
        current=this.getCurrentTurnToken?.();
      }
      if(current)Combat.selectedObject={kind:'token',id:current.id};
      timedSync331('renderMs',()=>this.render());flushLuaEffects119(effects);
      await timedTurn331('checkpointMs',()=>checkpointCombat120('Сцена: переход хода и Lua',true));
    }catch(error){
      operationFailure194(error);console.error('SCENE_NEXT_TURN_V120_FAILED',error);
      Toast.show(`Ход изменён, но контрольное сохранение не выполнено: ${error?.message||error}`,'err');
    }finally{local.lua119.busy=false;updateOperation191();if(!operation194&&UI.activeModuleId==='combat')timedSync331('renderMs',()=>Combat.render());}
  };

  // v1.0.109: preserve token object identity. Legacy ensureCombatRuntime() re-normalized by replacing
  // runtime.tokens on every read, which detached references during canAct/canMove checks.
  const getRuntimeBefore109 = Combat.getRuntime.bind(Combat);
  function normalizeThinker125(raw={}){
    return {
      geometry204:raw.geometry204?clone(raw.geometry204):null,duration204:raw.duration204?clone(raw.duration204):null,data204:clone(raw.data204||{}),events204:list(raw.events204).map(String),visualOnly204:raw.visualOnly204===true,
      id:String(raw.id||makeId('thinker')),
      thinkerId:String(raw.thinkerId||raw.id||''),
      name:String(raw.name||raw.thinkerId||'Thinker'),
      sourceId:String(raw.sourceId||''),
      sourceKind:String(raw.sourceKind||'skill'),
      sourceName:String(raw.sourceName||raw.name||'Thinker'),
      script:String(raw.script||''),
      resetScope193:['battle','scene'].includes(raw.resetScope193)?raw.resetScope193:'',
      sourceRaw:raw.sourceRaw&&typeof raw.sourceRaw==='object'?clone(raw.sourceRaw):{},
      casterId:String(raw.casterId||''),
      followUnitId:String(raw.followUnitId||''),
      x:num(raw.x),y:num(raw.y),radius:Math.max(0,num(raw.radius,1)),
      createdRound:Math.max(1,Math.trunc(num(raw.createdRound,1))),
      expiresRound:Math.max(0,Math.trunc(num(raw.expiresRound,0))),
      intervalRounds:Math.max(1,Math.trunc(num(raw.intervalRounds,1))),
      nextPulseRound:Math.max(1,Math.trunc(num(raw.nextPulseRound,2))),
      lastPulseRound:Math.max(0,Math.trunc(num(raw.lastPulseRound,0))),
      relation:['any','ally','enemy','self'].includes(String(raw.relation||''))?String(raw.relation):'any',
      players:raw.players!==false,npcs:raw.npcs!==false,units:raw.units===true,alive:raw.alive!==false,includeSelf:raw.includeSelf===true,
      visibleToPlayers:raw.visibleToPlayers!==false,blockSight:raw.blockSight===true,allowVision:raw.allowVision===true,color:String(raw.color||'#7df9ff')
    };
  }
  const runtimeShapeV137=new WeakMap();
  Combat.getRuntime = function(sceneId = this.getSceneIdForView()) {
    const id=String(sceneId||'').trim(); if(!id)return null;
    const combat=ensureCombatState();
    // Persistence.load() replaces App.state after a World Config save and the
    // campaign snapshot intentionally contains no combat branch. Recover the
    // scene runtime from its dedicated store instead of creating an empty one.
    if(!combat.scenes[id]&&local.loaded&&local.store?.runtimes?.[id])combat.scenes[id]=clone(local.store.runtimes[id]);
    if(!combat.scenes[id]) getRuntimeBefore109(id);
    const runtime=combat.scenes[id];
    if(!runtime)return null;
    if(!Array.isArray(runtime.tokens))runtime.tokens=[];
    let shape=runtimeShapeV137.get(runtime);
    if(!shape||shape.tokens!==runtime.tokens||shape.count!==runtime.tokens.length){
      runtime.tokens.forEach((token,index)=>{
        if(!token||typeof token!=='object'){runtime.tokens[index]=normalizeCombatToken(token||{});return;}
        Object.assign(token,normalizeCombatToken(token));
      });
      shape={tokens:runtime.tokens,count:runtime.tokens.length};
      runtimeShapeV137.set(runtime,shape);
    }
    if(!Array.isArray(runtime.initiativeOrder))runtime.initiativeOrder=[];
    if(shape.order!==runtime.initiativeOrder){runtime.initiativeOrder=runtime.initiativeOrder.map(String);shape.order=runtime.initiativeOrder;}
    runtime.turnIndex=Math.max(0,num(runtime.turnIndex,0));
    runtime.round=Math.max(1,num(runtime.round,1));
    if(!Array.isArray(runtime.log))runtime.log=[];
    if(shape.thinkers!==runtime.thinkersV125||shape.thinkerCount!==runtime.thinkersV125?.length){runtime.thinkersV125=list(runtime.thinkersV125).map(normalizeThinker125);shape.thinkers=runtime.thinkersV125;shape.thinkerCount=runtime.thinkersV125.length;}
    return runtime;
  };

  Combat.syncInitiative = function(sceneId=this.getSceneIdForView(),resetTurn=false){
    const runtime=this.getRuntime(sceneId);if(!runtime)return;
    // Never replace runtime.tokens here: active combat actions keep references to these exact objects.
    runtime.tokens.forEach(token=>Object.assign(token,normalizeCombatToken(token)));
    if(activeMap193(sceneId)&&local.store?.session193){Session193.order(local.store.session193,runtime,resetTurn);return;}
    const currentId=!resetTurn?String(runtime.initiativeOrder?.[Math.max(0,num(runtime.turnIndex,0))]||''):'';
    runtime.initiativeOrder=runtime.tokens.filter(token=>Session193.takesTurn(token)&&!isControlledDevice200(token)).sort((a,b)=>(num(b.initiative)-num(a.initiative))||(num(b.initiativeWill229)-num(a.initiativeWill229))||String(a.name||'').localeCompare(String(b.name||''),'ru')).map(token=>token.id);
    if(resetTurn){runtime.turnIndex=0;runtime.round=1;}else if(currentId&&runtime.initiativeOrder.includes(currentId))runtime.turnIndex=runtime.initiativeOrder.indexOf(currentId);else runtime.turnIndex=clamp104(runtime.turnIndex,0,Math.max(0,runtime.initiativeOrder.length-1));
  };

  // World Config: canonical scene ranges are stored on characters/NPCs and remain cloud-synced with the character itself.
  function combatConfig(entity = {}) {
    const derived=entity?.derivedStatsV113||{};
    return {
      visionRange: Math.max(0, num(entity?.combat?.visionRange ?? derived.vision, 6)),
      moveRange: Math.max(0, num(entity?.combat?.moveRange ?? derived.movement, 6))
    };
  }
  // World Config edits baseStats only; combat ranges are derived by Stats Engine.

  let luaEquipmentCatalog = null;
  let projectionEntities=null;
  function equipmentItem105(id) {
    if (!id) return null;
    const raw = Data.getItem?.(id) || EQUIPMENT?.[id];
    const cached = luaEquipmentCatalog?.get(id);
    if (cached && cached.raw === raw) return cached.item;
    const normalized = normalizeEquipmentItemV2(raw || {});
    const upgraded = window.GRPGGrenadeCatalogV321?.upgrade(normalized) ?? normalized;
    const item = window.GRPGMovementCatalogV323?.upgrade(upgraded) ?? upgraded;
    luaEquipmentCatalog?.set(id, { raw, item });
    return item;
  }
  const CONDITION_NAMES_V138=new Set(['dying','stabilized','prone','stunned','grappled','unconscious','handsBusy','cannotHeal']);
  function conditionStateV138(token={}){
    window.GRPGCombatStateV291.stripMorale(token);
    const source=token.conditionsV138&&typeof token.conditionsV138==='object'?token.conditionsV138:{};
    token.conditionsV138={dying:Boolean(source.dying),stabilized:Boolean(source.stabilized),prone:Boolean(source.prone??token.proneV122),stunned:Boolean(source.stunned),grappled:Boolean(source.grappled),unconscious:Boolean(source.unconscious),cannotHeal:Boolean(source.cannotHeal),handsBusy:Boolean(source.handsBusy)};
    token.proneV122=token.conditionsV138.prone;
    return token.conditionsV138;
  }
  function setConditionV138(token,name,enabled=true){
    if(['panic','shaken'].includes(name))return;
    if(!token||!CONDITION_NAMES_V138.has(String(name||'')))return false;
    const conditions=conditionStateV138(token),previous=conditions[name];conditions[name]=Boolean(enabled);
    if(name==='prone')token.proneV122=conditions.prone;
    if(name==='unconscious'&&token.critical229&&(conditions.dying||conditions.stabilized)){
      token.critical229.unconsciousAlready=Boolean(enabled);
      if(conditions.dying||token.hpCurrent<=0)conditions.unconscious=true;
    }
    if(name==='stabilized'&&enabled){
      conditions.dying=false;
      if(token.hpCurrent>0&&!token.critical229?.unconsciousAlready)conditions.unconscious=false;
    }
    if(name==='prone'&&previous!==conditions.prone)clearStance229(token);
    if(name==='dying'&&enabled){
      conditions.stabilized=false;
      if(!previous)token.critical229={damage:0,fallTurn:num(token.ownTurnV199),unconsciousAlready:conditions.unconscious};
      conditions.unconscious=true;conditions.prone=true;token.proneV122=true;clearStance229(token);
    }
    return true;
  }
  function itemStateContainerV138(token={}){
    const holder=token.playerId&&App.state?.users?.[token.playerId]?App.state.users[token.playerId]:token;
    if(!holder.itemStateV138||typeof holder.itemStateV138!=='object'||Array.isArray(holder.itemStateV138))holder.itemStateV138={};
    if(token.playerId)token.itemStateV138=holder.itemStateV138;
    return holder.itemStateV138;
  }
  function itemRuntimeStateV138(token,itemOrId,slot='',instanceId=''){
    if(token?.npcId)ensureNpcGear287(token);
    const item=typeof itemOrId==='object'&&itemOrId?itemOrId:equipmentItem105(itemOrId);
    if(!token||!item?.id)return{durability:0,durabilityMax:0,charges:0,chargesMax:0,broken:false,slot:String(slot||''),itemId:String(item?.id||itemOrId||'')};
    const copies=window.GRPGItemInstancesV215,profile=token.playerId?App.state.users?.[token.playerId]:token.npcGearV287?entityForToken(token):null;
    if(profile&&copies){
      let entry=profile.inventory?.find(row=>row.itemId===item.id);
      if(entry&&copies.tracked(item)&&(!entry.instancesV215||entry.instancesV215.length!==entry.qty)){
        copies.normalize(profile,equipmentItem105);
        entry=profile.inventory.find(row=>row.itemId===item.id);
      }
      const copy=instanceId?entry?.instancesV215?.find(row=>row.id===instanceId):copies.instance(profile,item.id,-1,slot===item.id?'':slot);
      if(copy)return copies.updateResources(copy,item);
    }
    const states=itemStateContainerV138(token);
    const key=slot&&slot!==item.id?slot+':'+item.id:String(item.id);
    if(!states[key]){
      const legacy=states[item.id];
      states[key]={...legacy,id:legacy?.id||token.itemInstanceIdV215||(profile?'equipped:'+profile.id:'scene:'+token.id)+':'+key,itemId:item.id,slot};
      if(key!==item.id&&legacy)delete states[item.id];
    }
    return copies.updateResources(states[key],item);
  }
  function equippedEntriesV138(token={},entity=entityForToken(token)||{}){
    const slots=entity.equipmentSlots||entity.loadout||{},rows=[];
    for(const [slot,id] of Object.entries(slots)){const item=equipmentItem105(id);if(item)rows.push({slot:String(slot),item});}
    list(entity.implantSlots?.length?entity.implantSlots:entity.installedImplantIds).forEach((id,index)=>{const item=equipmentItem105(id);if(item)rows.push({slot:`implant:${index}`,item});});
    if(token.equipmentItemId){const item=equipmentItem105(token.equipmentItemId);if(item&&!rows.some(row=>row.item.id===item.id))rows.push({slot:'module',item});}
    return rows;
  }
  function equippedEntryV138(token,slotOrId=''){
    const wanted=String(slotOrId||'');const rows=equippedEntriesV138(token);
    return rows.find(row=>row.slot===wanted||String(row.item.id)===wanted)
      ||(wanted?rows.find(row=>itemRuntimeStateV138(token,row.item,row.slot).id===wanted):rows[0])||null;
  }
  function itemBrokenV138(token,itemOrId,slot=''){return itemRuntimeStateV138(token,itemOrId,slot).broken;}
  function isDroneToken129(token={}){return String(token.equipmentType||token.type||equipmentItem105(token.equipmentItemId)?.type||'').toLowerCase()==='drone';}
  function isTurretToken129(token={}){return String(token.equipmentType||token.type||equipmentItem105(token.equipmentItemId)?.type||'').toLowerCase()==='turret';}
  function isControlledDevice200(token){return Boolean(token&&(isDroneToken129(token)||isTurretToken129(token)));}
  function currentTurnToken129(runtime=Combat.getRuntime()){const order=list(runtime?.initiativeOrder),id=String(order[Math.max(0,Math.min(order.length-1,num(runtime?.turnIndex,0)))]||'');return list(runtime?.tokens).find(row=>String(row.id)===id)||null;}
  const Trauma195=window.GRPGCombatTraumaV195;
  const createPlayerBefore195=createPlayerCombatToken;
  createPlayerCombatToken=function(playerId){const token=createPlayerBefore195(playerId),profile=App.state?.users?.[playerId]||PLAYER_TEMPLATES?.[playerId];if(token&&profile?.traumaV195?.schema===195)token.traumaV195=Trauma195.normalize(profile.traumaV195);if(token)restoreCombatState093(token,profile?.combatState093);return token;};
  function injurySeverity129(token={}){return Trauma195.ensure(token).degree;}
  function injuryEffects129(token={}){
    return Trauma195.effects(list(token.timedModifiersV122).some(row=>row.states322?.ignoreInjury===true)?0:token);
  }
  function injuryCheckPenalty129(token={}){return injuryEffects129(token).checkPenalty;}
  function injuryDisadvantage129(token={}){return injuryEffects129(token).disadvantage;}
  function injurySpeed129(base,token={}){return list(token.timedModifiersV122).some(row=>row.states322?.ignoreInjury===true)?base:Trauma195.speed(base,token);}
  function reactionBlocked195(token={}){return injuryEffects129(token).noReaction||restriction312(token,'no_reactions');}
  function reactionAvailable195(token={}){
    if(isControlledDevice200(token))return false;
    const conditions=conditionStateV138(token);
    if(num(token.hpCurrent)<=0)return false;
    const epoch=epochContext204(token),reaction=resources204(token,epoch).reaction;
    const eligible=reactionEligible195(token,conditions,reactionBlocked195(token),withdrawn194(token));
    return eligible&&reactionReady195(token,reaction,epoch);
  }
  function reactionEligible195(token,conditions,blocked,withdrawn){
    return num(token.hpCurrent)>0&&!blocked&&!withdrawn&&!conditions.unconscious&&!conditions.dying&&!conditions.stunned;
  }
  function reactionReady195(token,reaction,epoch){
    return (reaction ? reaction.value>0 : !token.reactionUsedV119)
      &&token.reactionWithheld204!==Lua204.epoch('turn',epoch);
  }
  function heavyBlocked195(token={}){return injuryEffects129(token).noHeavyWeapon;}
  function initiativeBonus195(token={}){return num(token.initiativeBonus,token.initiative)-checkPenalty199(token)+(helpFor229(token,'initiative')?.bonus||0);}
  function recordInitiative229(token,roll){
    token.initiative=roll+initiativeBonus195(token);
    token.initiativeWill229=abilityScore229(token,'will');
    consumeHelp229(token,'initiative',helpFor229(token,'initiative'));
  }
  const INJURY_LABELS_V129={1:'лёгкая: −1 к скорости',2:'заметная: −1 ко всем проверкам, −2 к скорости',3:'тяжёлая: половина скорости вверх, −1 к проверкам',4:'критическая: половина скорости вниз, нет реакции, −2 к проверкам',5:'смертельная: помеха на проверки, скорость 1, −5 к проверкам'};
  function isHeavyWeapon129(item={}){const value=[item.weaponCategory,item.weightClass,item.name,...list(item.tags)].map(row=>String(row||'').toLowerCase()).join(' ');return item.heavyWeapon===true||/heavy|тяж[её]л/.test(value);}
  function syncTraumaProfile195(token){
    const user=token?.playerId&&App.state?.users?.[token.playerId];if(user)user.traumaV195=clone(Trauma195.ensure(token));
  }
  function applyDamage195(token,amount,source='Попадание'){
    const before=injurySeverity129(token),beforePoints=Trauma195.ensure(token).injuryPoints,result=window.GRPGCombatRulesV119.applyDamage(token,amount);syncTraumaProfile195(token);
    if(result.applied>0&&!Trauma195.mechanical(token))appendCombatLog105(Combat.getRuntime(),`${token.name}: потеря ${result.applied} HP · пункты травмы ${beforePoints} → ${Trauma195.ensure(token).injuryPoints}/10, степень ${before} → ${injurySeverity129(token)} (${source}).`);
    return result;
  }
  function checkPenalty199(token){return injuryCheckPenalty129(token);}
  function startOwnTurn199(token){token.ownTurnV199=Math.max(0,num(token.ownTurnV199))+1;const lostAction=token.loseNextAction093;if(lostAction){token.actionUsed=true;token.loseNextAction093=false;}if(lostAction||token.conditionsV138?.dying)updatePlayerHp105(token);const pool=resources204(token).reaction;if(num(token.reactionDebt204)>0){if(pool){const n=Math.min(pool.value,token.reactionDebt204);Lua204.spend(token.luaResources204,'reaction',n,epochContext204(token));token.reactionDebt204-=n;}else{token.reactionDebt204--;token.reactionWithheld204=Lua204.epoch('turn',epochContext204(token));}}}
  async function processCriticalTurn229(token,phase){
    const before=clone(conditionStateV138(token)),outcome=window.GRPGCombatRulesV119.criticalTurn(token,phase);
    if(!outcome)return;
    appendCombatLog105(Combat.getRuntime(),outcome==='dead'?`${token.name}: погибает в конце пятого хода.`:`${token.name}: выходит из критического состояния на пятом ходу.`);
    updatePlayerHp105(token);
    await conditionEvents225(token,before,{reason204:'critical-state'});
  }
  function endOwnTurn199(token){if(token.aberrationRecoil255?.until===token.ownTurnV199)token.aberrationRecoil255.amount=0;}
  async function applyHit199(token,amount,name,source,options={}){
    const priorConditions225=clone(conditionStateV138(token)),result=applyDamage195(token,amount,name);
    if(token.conditionsV138?.unconscious&&!priorConditions225.unconscious)clearStance229(token);
    if(options.blastReduction093){
      wearArmorFromBlast093(token,options.blastReduction093);
      await resolveBlastShock093(token,options.blastReduction093,amount);
    }
    updatePlayerHp105(token);
    await conditionEvents225(token,priorConditions225,{attacker:source,caster:source,reason204:name});
    await emit204('OnDamageApplied',token,{attacker:source,caster:source,target:token,targets:[token],damage:result.applied,hpLost204:result.applied,rawDamage204:options.rawDamage??amount,absorbed204:options.absorbed||0,damageType:options.damageType||'kinetic',sourceName:name,explosion312:options.explosion312,...attackTotals119(options)});
    return result;
  }
  async function resolveAttackWithReactions312(options,context,effects,entered){
    const rules=window.GRPGCombatRulesV119;
    const state={damage:0,effects,attackBonus:options.attackBonus,defenseBonus:options.defenseBonus};
    let result=rules.resolveManualAttack(options);
    if(result.hit&&result.attackDie!==20&&!entered.defenseRerolled312&&options.defenseRoll>0&&list(entityForToken(context.target)?.skills).includes('skill_grpg_pain_threshold_v6')){
      await chooseReaction119('BeforeDefenseReroll',{...context,...attackTotals119(result),attackRoll:options.attackRoll,defenseRoll:options.defenseRoll,hit:true},state);
      if(state.defenseRoll312){
        entered.defenseRerolled312=true;
        options.defenseRoll=state.defenseRoll312;
        entered.defenseRoll=state.defenseRoll312;
        result=rules.resolveManualAttack(options);
      }
    }
    if(!result.hit&&!result.fumble&&context.weapon?.weaponCategory==='heavy'&&list(entityForToken(context.attacker)?.skills).includes('skill_grpg_arquebusier_recoil_v6')){
      await chooseReaction119('AfterAttackOutcome',{...context,...attackTotals119(result),attackRoll:options.attackRoll,defenseRoll:options.defenseRoll,hit:false},state);
      if(state.attackBonus!==options.attackBonus)result=rules.resolveManualAttack({...options,attackBonus:state.attackBonus});
    }
    return result;
  }
  function attackTotals119(result={}) {
    if(!Number.isFinite(result.attackMargin))return {};
    return {attackTotal:result.attackTotal,defenseTotal:result.defenseTotal,attackMargin:result.attackMargin};
  }
  async function applyWeaponHit261(target,amount,attacker,weapon,roll,options={}){
    const reflect=armorReaction261(target,attacker,weapon,roll);
    const hp=await applyHit199(target,amount,weapon.name,attacker,{...options,...attackTotals119(roll)});
    if(roll.hit)wearArmorOnTwentyV215(attacker,target,roll.attackDie);
    if(!reflect)return hp;
    const recipient=tokenById119(attacker.id);
    if(!recipient||num(recipient.hpCurrent)<=0)return hp;
    const owner=tokenById119(target.id)||target;
    const damageType='kinetic',defense=incomingDefense119(recipient,'melee',null,damageType);
    const damage=applyAbsorptionV138({damage:reflect},defense);
    await applyHit199(recipient,damage.applied,'Отражение брони',owner,{damageType,rawDamage:reflect,absorbed:damage.absorbed});
    appendCombatLog105(Combat.getRuntime(),`${owner.name}: отражение брони, ${recipient.name} получает ${damage.applied} урона.`);
    return hp;
  }
  function attackImmunity263(target,weapon){
    if(!target||!inBattle191())return null;
    const entity=entityForToken(target);
    const armor=equipmentItem105((entity?.equipmentSlots||entity?.loadout)?.armor);
    if(!armor)return null;
    const copy=itemRuntimeStateV138(target,armor,'armor');
    if(copy.broken)return null;
    const scope=equipmentIds311(target,'armor',copy).find(id=>/^armor-28-1:(?:any|melee|ranged)$/.test(id))?.split(':')[1];
    const kind=weapon.weaponCategory==='melee'?'melee':'ranged';
    if(scope!=='any'&&scope!==kind)return null;
    const {battleId}=epochContext204(target);
    const prior=target.armorTriggers261?.[copy.id];
    if(prior?.battleId===battleId&&prior.attackImmune263)return null;
    return {copyId:copy.id,battleId};
  }
  function cancelImmuneAttack263(target,weapon,result,immuneTargets=[]){
    if(!target)return false;
    if(!immuneTargets.includes(target.id)){
      if(!result.hit)return false;
      const immunity=attackImmunity263(target,weapon);
      if(!immunity)return false;
      const {copyId,battleId}=immunity,triggers=target.armorTriggers261||={};
      const prior=triggers[copyId];
      triggers[copyId]={...(prior?.battleId===battleId?prior:{}),battleId,attackImmune263:true};
      immuneTargets.push(target.id);
    }
    Object.assign(result,{hit:false,critical:false,damageApplied:0,cancelled263:true});
    appendCombatLog105(Combat.getRuntime(),`${target.name}: действие атаки блокировано аберрацией брони.`);
    return true;
  }
  function armorReaction261(target,attacker,weapon,roll){
    if(!inBattle191()||!roll.hit||!attacker||attacker.id===target.id)return 0;
    if(!roll.critical&&weapon.weaponCategory!=='melee')return 0;
    const entity=entityForToken(target);
    const armor=equipmentItem105((entity?.equipmentSlots||entity?.loadout)?.armor);
    if(!armor)return 0;
    const copy=itemRuntimeStateV138(target,armor,'armor');
    const ids=equipmentIds311(target,'armor',copy);
    if(copy.broken||!ids.length)return 0;
    const effects=window.GRPGAberrationWeapons?.effects(ids)||[];
    const reflect=weapon.weaponCategory==='melee'?effects.find(row=>row.group==='armor-25')?.value||0:0;
    const wear=roll.critical&&copy.durabilityMax>0?effects.find(row=>row.group==='armor-26')?.value||0:0;
    if(!reflect&&!wear)return 0;
    const {battleId,round}=epochContext204(target);
    const triggers=target.armorTriggers261||={};
    const prior=triggers[copy.id];
    const state=prior?.battleId===battleId?prior:{battleId};
    triggers[copy.id]=state;
    if(wear&&!state.fragile){
      state.fragile=true;
      const before=copy.durability;
      copy.durability=Math.max(0,before-wear);
      copy.broken=copy.durability===0;
      appendCombatLog105(Combat.getRuntime(),`${target.name}: хрупкость «${armor.name}», −${before-copy.durability} прочности (${copy.durability}/${copy.durabilityMax}).`);
    }
    if(!reflect||state.reflectedRound===round)return 0;
    state.reflectedRound=round;
    return reflect;
  }
  function editHp195(token,maximum,current){
    Trauma195.ensure(token);const oldHp=num(token.hpCurrent),cap=Math.max(1,num(maximum,token.hpMax));token.hpMax=cap;
    const before=Math.min(oldHp,cap),after=clamp104(current,0,cap);token.hpCurrent=before;
    if(after<before)applyDamage195(token,before-after,'Ручное изменение HP');else window.GRPGCombatRulesV119.applyHeal(token,after-before);
    syncTraumaProfile195(token);
  }
  async function treatInjury195(){
    const token=selectedToken104();if(!token||!Combat.isDm()||!activeMap193()||!Trauma195.ensure(token).injuryPoints)return;if(window.GRPGCombatStateV291.cannotHeal(token)){Toast.show('Лечение запрещено действующим эффектом','info');return;}
    const amount=await combatModal119({title:'Лечение травмы',subtitle:`${token.name}: степень ${injurySeverity129(token)}. HP и потраченная реакция не восстанавливаются.`,body:`<label class="field">Снять пунктов<input class="input" required type="number" min="1" max="${Trauma195.ensure(token).injuryPoints}" value="1" name="injuryHeal195"/></label>`,confirm:'ЛЕЧИТЬ ТРАВМУ',decline:'ОТМЕНИТЬ',read:form=>Number(form.elements.injuryHeal195.value)});
    if(amount===null)return;if(window.GRPGCombatStateV291.cannotHeal(token)){Toast.show('Лечение запрещено действующим эффектом','info');return;}const change=Trauma195.healPoints(token,amount);syncTraumaProfile195(token);appendCombatLog105(Combat.getRuntime(),`${token.name}: лечение травмы, пункты ${change.beforePoints} → ${change.afterPoints}/10, степень ${change.before} → ${change.after}.`);await checkpointCombat120('Лечение травмы',true);Combat.render();
  }
  function injuryReminder195(token){const e=Trauma195.effects(token||{});return Trauma195.ensure(token).injuryPoints?`<div class="small-note scene-injury-note-v195">Травма ${e.degree} — ${Trauma195.ensure(token).injuryPoints}/10: ${html(INJURY_LABELS_V129[e.degree]||'без штрафов')}. Штраф относится к проверкам; ввод урона сам по себе не уменьшается.</div>`:'';}
  function operatorForDrone129(drone,runtime=Combat.getRuntime()){return list(runtime?.tokens).find(row=>String(row.id)===String(drone?.operatorTokenIdV129||drone?.droneCommandV129?.operatorTokenId||''))||null;}
  function operatorIntelligence129(operator){const entity=entityForToken(operator)||{},computed=window.GRPGStatsV113?.compute?.(entity,{kind:operator?.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(operator)})||{};return Math.max(0,Math.trunc(num(computed.abilities?.intelligence??entity.abilities?.intelligence??entity.abilityBase?.intelligence,0)));}
  function hasDroneImplant312(operator,id){
    const entity=entityForTokenBase311(operator);
    const implants=list(entity?.implantSlots?.length?entity.implantSlots:entity?.installedImplantIds);
    const index=implants.indexOf(id);
    return index>=0&&!itemBrokenV138(operator,equipmentItem105(id),'implant:'+index);
  }
  function hasShepherd312(operator){
    return hasDroneImplant312(operator,'rule_implant_drone_neural_interface')&&hasDroneImplant312(operator,'implant_shepherd_distributed_interface');
  }
  function droneLinkState129(drone,operator=operatorForDrone129(drone),scene=Combat.getScene()){
    const current=unlimitedDroneLink129(drone,operator,scene);
    if(!current.ok||!isDroneToken129(drone)||!hasShepherd312(operator))return current;
    const linked=linkedDrones129(operator).filter(row=>unlimitedDroneLink129(row,operator,scene).ok);
    return linked.slice(0,3).some(row=>row.id===drone.id)?current:{ok:false,reason:'Все три канала Shepherd заняты'};
  }
  function unlimitedDroneLink129(drone,operator,scene){
    if(!drone||!operator||!scene)return{ok:false,reason:'Оператор не назначен'};if(withdrawn194(operator)||withdrawn194(drone)||num(operator.hpCurrent)<=0||num(drone.hpCurrent)<=0||drone.destroyedV200)return{ok:false,reason:'Оператор или устройство недоступны'};const conditions=conditionStateV138(operator);if(conditions.stunned||conditions.unconscious||conditions.dying)return{ok:false,reason:'Оператор не способен управлять'};if(drone.linkJammedV129)return{ok:false,reason:'Связь заглушена'};
    const distance=hexDistancePoints109(scene,centerOf(operator),centerOf(drone));if(distance>30)return{ok:false,reason:`Вне дальности связи: ${hexLabel109(distance)} / 30 гекс.`};
    const cover=coverBetween120(scene,centerOf(operator),centerOf(drone));if(cover.blocksAttack||sightSegmentBlocked105(scene,centerOf(operator),centerOf(drone),[operator.id,drone.id]))return{ok:false,reason:'Связь перекрыта полным укрытием'};
    return{ok:true,reason:'Связь установлена',distance};
  }
  function droneActionCapacity225(operator){
    const entity=entityForToken(operator);
    if(!entity)return null;
    const computed=window.GRPGStatsV113?.compute?.(entity,{
      kind:operator.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(operator)
    });
    return Math.max(0,Math.trunc(num(computed?.values?.droneActions)));
  }
  function droneActions225(operator,capacity=undefined){
    if(!operator)return 0;
    const limit=capacity===undefined ? droneActionCapacity225(operator) : capacity;
    if(limit!==null)operator.droneActions=limit;
    return window.GRPGCombatDevicesV200.remaining(operator,deviceEpoch200(operator));
  }
  function droneShareVision225(drone){
    return Boolean(isDroneToken129(drone)&&drone.sharesVisionWithPlayers&&droneLinkState129(drone).ok);
  }
  function deviceEpoch200(operator){return window.GRPGCombatDevicesV200.epoch(operator,local.store?.session193);}
  function activeDroneCommand129(token){
    if(!isControlledDevice200(token))return null;
    const command=token.droneCommandV129,operator=operatorForDrone129(token),current=currentTurnToken129();
    if(!command||command.completed||!operator||current?.id!==operator.id||command.epochV200!==deviceEpoch200(operator)||!droneLinkState129(token,operator).ok)return null;
    return command;
  }
  function canCombatAct129(token){
    if(!token||num(token.hpCurrent)<=0||withdrawn194(token)||!activeMap193())return false;
    const conditions=conditionStateV138(token);if(token.dead229||conditions.stunned||conditions.unconscious||conditions.dying)return false;
    if(!inBattle191())return Boolean(Combat.isDm()&&!token.destroyedV200);
    if(isControlledDevice200(token))return !deviceSuppressed312(token)&&window.GRPGCombatDevicesV200.operationAllowed(token,activeDroneCommand129(token));
    return Boolean(Combat.canActWithToken?.(token));
  }
  function completeDroneModule129(token,nonAttacking=false){
    if(!isControlledDevice200(token))return;
    const operator=operatorForDrone129(token);
    const splitMovement=nonAttacking&&isDroneToken129(token)&&list(entityForToken(operator)?.skills).includes('skill_grpg_ariadne_thread_v4');
    window.GRPGCombatDevicesV200.finishOperation(token,splitMovement);
  }
  function tokenDefense105(token) {
    if (!token) return 10;
    if (token.armorClassOverrideV120 && num(token.armorClass, 0) > 0) return num(token.armorClass, 10);
    if (token.equipmentItemId) {
      const item = equipmentItem105(token.equipmentItemId);
      if (num(item?.unitArmorClass, 0) > 0) return num(item.unitArmorClass, 10);
    }
    const entity = entityForToken(token);
    if (token.playerId && entity) {
      const user = entity;
      return Math.max(0, num(user.stats?.armorClass || user.stats?.baseArmorClass, 10));
    }
    // Armor Class decides whether an attack hits. Defense is damage reduction
    // and must never be used as an Armor Class fallback.
    return Math.max(0, num(entity?.armorClass ?? entity?.stats?.armorClass ?? token.armorClass, 10));
  }
  function itemIsPhysicalArmor119(item={}) {
    if(item.physicalArmor===true)return true;
    return list(item.tags).some(tag=>['физическая броня','physical armor'].includes(String(tag||'').trim().toLowerCase()));
  }
  function itemIsHeavyArmor122(item={}){const text=[item.armorWeightClass,item.armorClassType,...list(item.tags),item.name].map(value=>String(value||'').toLowerCase()).join(' ');return item.heavyArmor===true||/heavy|тяж[её]л/.test(text);}
  function itemIsPhysicalShield122(item={}){const text=[item.name,...list(item.tags)].map(value=>String(value||'').toLowerCase()).join(' ');return String(item.type||'').toLowerCase()==='shield'||/shield|щит/.test(text)||num(item.shieldCoverBonus??item.coverBonus,0)>0;}
  function shieldBonus122(item={}){if(!itemIsPhysicalShield122(item))return 0;const modifier=list(item.modifiers).filter(row=>row?.enabled!==false&&String(row?.target)==='armor_class'&&String(row?.op||'add')==='add'&&['','always'].includes(String(row?.condition||'always'))&&['','global'].includes(String(row?.scope||'global'))).reduce((sum,row)=>sum+num(row?.value),0),explicit=num(item.shieldCoverBonus??item.coverBonus,0);return Math.max(0,explicit,modifier);}
  function damageType202(weapon,ammo=null,attacker=null,slot){
    return window.GRPGDamageTypesV202.effective(weapon,ammo);
  }
  function attackCover287(attacker,weapon,cover,slot){
    if(!cover)return cover;
    return {...cover,armorBonus:Math.max(0,num(cover.armorBonus)-weaponAberration254(attacker,weapon,'weapon-60',slot))};
  }
  function attackDamageType202(attacker,weapon,slot){const magazine=magazineState118(attacker,weapon,slot);return damageType202(weapon,magazine.size>0?ammoForWeapon118(weapon,magazine):null,attacker,slot);}
  function damageLabel202(type){return window.GRPGDamageTypesV202.label(type);}
  function wearArmorOnTwentyV215(attacker, target, attackRoll) {
    if (Number(attackRoll) !== 20 || !target || !attacker || tokenTeam122(attacker) === tokenTeam122(target)) return false;
    const armor = equipmentItem105(entityForToken(target)?.equipmentSlots?.armor);
    if (!armor) return false;
    const copy = itemRuntimeStateV138(target, armor, 'armor');
    if (copy.broken || !copy.durabilityMax) return false;
    copy.durability = Math.max(0, copy.durability - 1);
    copy.broken = copy.durability === 0;
    appendCombatLog105(Combat.getRuntime(), `${target.name}: натуральная 20, броня «${armor.name || armor.id}» −1 прочность (${copy.durability}/${copy.durabilityMax})${copy.broken ? ' · СЛОМАНА' : ''}.`);
    return true;
  }
  function incomingDefense119(token,weaponCategory='light',cover=null,damageType=weaponCategory) {
    const category=String(weaponCategory||'light').trim().toLowerCase(),entity=entityForToken(token);
    const resolvedType=window.GRPGDamageTypesV202.normalize(damageType,'kinetic');
    let typedArmorDelta=0,typedArmorImmune=false,wornArmorAbsorption=0,gasProtectionFlat=0,gasProtectionPercent=0,energyProtectionPercent=0;
    let baseArmorClass=num(tokenDefense105(token),0),shieldArmorClass=0,coverArmorClass=Math.max(0,num(cover?.armorBonus,0));
    let baseAbsorption=token?.defenseOverrideV120?Math.max(0,num(token?.defense,0)):0,armorAbsorption=0,shieldAbsorption=0,coverAbsorption=Math.max(0,num(cover?.hardness,0));
    if(entity&&window.GRPGStatsV113?.compute){
      // Durability checks can normalize the live instances. Keep the same
      // inventory snapshot for all defense variants, without cloning lore or media.
      const source={...entity,equipmentSlots:{...(entity.equipmentSlots||entity.loadout||{})}};
      if (Array.isArray(entity.inventory)) {
        const usedIds = new Set([...Object.values(source.equipmentSlots),
          ...list(entity.implantSlots?.length ? entity.implantSlots : entity.installedImplantIds)]);
        source.inventory=clone(entity.inventory.filter(row=>usedIds.has(row?.itemId)));
      }
      for(const [slot,id] of Object.entries(source.equipmentSlots)){const item=equipmentItem105(id);if(item&&item.type!=='armor'&&itemBrokenV138(token,item,slot))source.equipmentSlots[slot]='';}
      // Keep slot indexes stable: runtime durability belongs to the equipped instance.
      const implants=list(source.implantSlots?.length?source.implantSlots:source.installedImplantIds).map((id,index)=>itemBrokenV138(token,equipmentItem105(id),`implant:${index}`)?'':id);
      source.implantSlots=implants;source.installedImplantIds=implants.slice();
      const wornArmor=equipmentItem105(source.equipmentSlots.armor),wornShields=['primaryWeapon','secondaryWeapon'].map(slot=>({slot,item:equipmentItem105(source.equipmentSlots[slot])})).filter(row=>itemIsPhysicalShield122(row.item||{}));
      if(wornArmor&&!itemBrokenV138(token,wornArmor,'armor')){
        const copy=window.GRPGItemInstancesV215.instance(entity,wornArmor.id,-1,'armor');
        const ids=equipmentIds311(token,'armor',copy);
        if(ids.some(id=>/^armor-(?:20|27)-/.test(id))){
          for(const effect of window.GRPGAberrationWeapons?.effects(ids)||[]){
            if(effect.type!==resolvedType)continue;
            if(effect.group==='armor-20')typedArmorDelta=effect.value;
            if(effect.group==='armor-27')typedArmorImmune=true;
          }
        }
      }
      if(resolvedType==='energy')for(const {slot} of wornShields)source.equipmentSlots[slot]='';
      try{
        const slots=source.equipmentSlots,shields=wornShields.filter(row=>slots[row.slot]),withoutShield={...source,equipmentSlots:{...slots}};
        for(const {slot} of shields)withoutShield.equipmentSlots[slot]='';
        const withoutArmor={...withoutShield,equipmentSlots:{...withoutShield.equipmentSlots,armor:''}};withoutArmor.implantSlots=list(withoutArmor.implantSlots).map(id=>itemIsPhysicalArmor119(equipmentItem105(id)||{})?'':id);withoutArmor.installedImplantIds=withoutArmor.implantSlots.slice();
        const computeOptions={kind:token?.npcId?'npc':'player',inCombat:true,incomingWeaponCategory:category,incomingDamageType:window.GRPGDamageTypesV202.normalize(damageType),temporaryModifiers:timedStatModifiers122(token)},computedBase=window.GRPGStatsV113.compute(withoutArmor,computeOptions),computed=window.GRPGStatsV113.compute(withoutShield,computeOptions);
        if(resolvedType==='energy')energyProtectionPercent=clamp104(num(computed?.values?.energyProtectionPercent),0,100);
        if(resolvedType==='gas'){
          gasProtectionFlat=Math.max(0,num(computed?.values?.gasProtectionFlat));
          gasProtectionPercent=clamp104(num(computed?.values?.gasProtectionPercent),0,100);
        }
        if(!token?.armorClassOverrideV120)baseArmorClass=num(computed?.values?.armorClass,baseArmorClass);
        if(!token?.defenseOverrideV120){baseAbsorption=Math.max(0,num(computedBase?.values?.defense,0));armorAbsorption=Math.max(0,num(computed?.values?.defense,0)-baseAbsorption);}
        if(resolvedType==='explosive'&&wornArmor&&armorAbsorption>0){
          const withoutWornArmor={...withoutShield,equipmentSlots:{...withoutShield.equipmentSlots,armor:''}};
          wornArmorAbsorption=clamp104(num(computed?.values?.defense)-num(window.GRPGStatsV113.compute(withoutWornArmor,computeOptions)?.values?.defense),0,armorAbsorption);
        }
        // A shield in either hand participates. Multiple shields do not sum their bonuses.
        const choices=shields.map(({slot,item})=>{const equipped={...withoutShield,equipmentSlots:{...withoutShield.equipmentSlots,[slot]:slots[slot]}};const value=window.GRPGStatsV113.compute(equipped,computeOptions);return{bonus:Math.max(0,(equipmentBaseline311?null:window.GRPGEquipmentStatsV311?.get(token,slot)?.effectiveStats?.armorClass)??shieldBonus122(item),num(value?.values?.armorClass)-num(computed?.values?.armorClass)),absorption:Math.max(0,num(value?.values?.defense)-num(computed?.values?.defense))};}).sort((a,b)=>b.bonus-a.bonus||b.absorption-a.absorption);
        shieldArmorClass=choices[0]?.bonus||0;if(!token?.defenseOverrideV120)shieldAbsorption=choices[0]?.absorption||0;
        if(!token?.armorClassOverrideV120){
          const dexContribution=num(list(computed?.breakdown?.armorClass).find(row=>row.op==='base'&&row.statRef==='dexterity')?.value),heavy=!itemBrokenV138(token,wornArmor,'armor')&&itemIsHeavyArmor122(wornArmor||{})&&wornArmor?.armorAllowsDexterity!==true;
          const caps=wornShields.map(({item})=>item.shieldDexterityCap).filter(value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value)));
          if(heavy)baseArmorClass-=dexContribution;
          else if(caps.length)baseArmorClass-=Math.max(0,dexContribution-Math.max(0,Math.min(...caps.map(Number))));
        }
      }catch(error){console.warn('SCENE_INCOMING_DEFENSE_V119',error);}
    }
    if(resolvedType==='energy'){baseAbsorption=0;armorAbsorption=0;}
    if(resolvedType==='electric')armorAbsorption=Math.floor(armorAbsorption/2);
    const defenseBonus=baseArmorClass+Math.max(shieldArmorClass,coverArmorClass),damageReduction=baseAbsorption+armorAbsorption+shieldAbsorption+coverAbsorption;
    return {defenseBonus,damageReduction,category,damageType:resolvedType,typedArmorDelta,typedArmorImmune,wornArmorAbsorption,gasProtectionFlat,gasProtectionPercent,energyProtectionPercent,coverBonus:coverArmorClass,baseArmorClass,shieldArmorClass,coverArmorClass,baseAbsorption,armorAbsorption,shieldAbsorption,coverAbsorption,absorptionSources:{base:baseAbsorption,armor:armorAbsorption,shield:shieldAbsorption,cover:coverAbsorption}};
  }
  function ensureNpcGear287(token){
    if(!token?.npcId)return;
    if(token.npcGearV287){
      if(!token.npcGearV287.stocked&&!token.lootStateV118?.searched)stockNpc(token,Data.getNpc(token.npcId));
      return;
    }
    const raw=Data.getNpc(token.npcId);if(!raw)return;
    const npc=window.GRPGStatsV113.normalizeNpc(raw);
    const owner=window.GRPGAberrationInstances.spawn(npc,equipmentItem105,(item,danger)=>rollLootCopy258(item,danger),()=>makeId('item'));
    token.combatInventoryV120=owner.inventory;
    token.npcGearV287={schema:1,equipmentSlots:owner.equipmentSlots};
    const legacy=token.itemStateV138||{};
    for(const row of owner.inventory)for(const copy of list(row.instancesV215)){
      const old=legacy[copy.slot+':'+row.itemId]||legacy[row.itemId];
      if(old?.durabilityMax>0&&copy.durabilityMax>0){copy.durability=Math.min(copy.durabilityMax,Math.max(0,num(old.durability)));copy.broken=copy.durability===0;}
    }
    token.itemStateV138={};
    if(!token.lootStateV118?.searched)stockNpc(token,npc);
  }
  function stockNpc(token,npc){
    if(!npc||token.npcGearV287.stocked)return;
    const gear=token.npcGearV287,inventory=token.combatInventoryV120||=[];
    const worn=new Set(inventory.filter(row=>list(row.instancesV215).some(copy=>copy.lootGuaranteed)).map(row=>row.itemId));
    const stock={};
    for(const entry of lootRows118(npc.lootTable)){
      const id=entry.itemId,item=equipmentItem105(id);
      if(!EQUIPMENT[id]||!item||worn.has(id)||Math.random()*100>=entry.chance)continue;
      const qty=entry.minQty+Math.floor(Math.random()*(entry.maxQty-entry.minQty+1));
      let row=inventory.find(r=>r.itemId===id);
      if(!row){row={itemId:id,qty:0,positions:[]};inventory.push(row);}
      const api=window.GRPGItemInstancesV215;
      if(api.tracked(item)){
        row.instancesV215||=[];
        for(let i=0;i<qty;i++){
          const copy=window.GRPGAberrationInstances.create(item,rollLootCopy258(item,npc.dangerLevel),()=>makeId('item'));
          copy.lootGuaranteed=true;
          row.instancesV215.push(copy);
        }
      }else stock[id]=(stock[id]||0)+qty;
      row.qty+=qty;
    }
    gear.stocked=true;
    gear.stackLoot=stock;
  }
  function entityForToken(token) {
    if(projectionEntities?.has(token))return projectionEntities.get(token);
    const entity=entityForTokenBase311(token),rows=equipmentBaseline311?[]:window.GRPGEquipmentStatsV311?.rows(token)||[];
    const result=entity&&rows.length?{...entity,equipmentCalculationV311:Object.fromEntries(rows.map(row=>[row.slot,row]))}:entity;
    if(token&&result)projectionEntities?.set(token,result);
    return result;
  }
  function entityForTokenBase311(token) {
    if (token?.playerId) { const p = App.state?.users?.[token.playerId] || PLAYER_TEMPLATES?.[token.playerId]; return p ? normalizePlayerProfileV2(p) : null; }
    if(token?.npcId)ensureNpcGear287(token);
    if (token?.npcId){const base=Data.getNpc?.(token.npcId);return base&&token.npcGearV287?{...base,equipmentSlots:token.npcGearV287.equipmentSlots,inventory:token.combatInventoryV120||[]}:base||null;}
    if (token?.faunaId) return Data.getFauna?.(token.faunaId) || FAUNA?.[token.faunaId] || null;
    if (token?.equipmentItemId) return equipmentItem105(token.equipmentItemId);
    return null;
  }
  function timedStatModifiers122(token={}){
    const out=[];
    for(const modifier of list(token.timedModifiersV122))for(const effect of list(modifier?.effects)){
      const target=String(effect?.property||effect?.target||'').trim();if(!target)continue;
      out.push({id:`${modifier.id}:${target}`,target,op:['add','set','replace_stat','add_stat'].includes(String(effect.operation||effect.op))?String(effect.operation||effect.op):'add',value:num(effect.value),statRef:String(effect.statRef||''),scope:String(effect.scope||'global'),scopeValue:String(effect.scopeValue||''),enabled:true,sourceId:String(modifier.id),sourceName:String(modifier.name||modifier.id),sourceKind:'timed_modifier'});
    }
    return out;
  }
  function isMassNpc122(entity={}){return String(entity.npcKind||entity.kind||'').toLowerCase()==='template'||entity.massNpc===true||entity.isMass===true;}
  function refreshRuntimeSources122(sceneId=Combat.getSceneIdForView?.()){
    const runtime=Combat.getRuntime(sceneId);if(!runtime)return false;
    let changed=false;
    for(const token of list(runtime.tokens)){
      if(!token?.playerId&&!token?.npcId)continue;
      const entity=entityForToken(token);if(!entity||(token.npcId&&(isMassNpc122(entity)||isMassNpc122(token))))continue;
      const before=JSON.stringify([token.name,token.image,token.hpMax,token.armorClass,token.defense,token.initiative,token.initiativeBonus,token.visionRange,token.moveRange,token.weaponId]);
      const computed=window.GRPGStatsV113?.compute?.(entity,{kind:token.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(token)})||{};
      const values=computed.values||{},newMax=Math.max(1,num(values.maxHp,entity?.stats?.hpMax||token.hpMax||1));
      token.name=String(entity.displayName||entity.name||token.name||token.id);
      token.image=String(entity.image||token.image||'');
      token.hpMax=newMax;token.hpCurrent=clamp104(token.hpCurrent,0,newMax);
      token.initiativeBonus=num(values.initiativeBonus,token.initiativeBonus);
      if(!token.initiativeOverrideV147)token.initiative=token.initiativeBonus;
      if(!token.armorClassOverrideV120)token.armorClass=Math.max(0,num(values.armorClass,token.armorClass));
      if(!token.defenseOverrideV120)token.defense=Math.max(0,num(values.defense,token.defense));
      if(!token.visionRangeOverrideV122)token.visionRange=Math.max(0,num(values.vision,combatConfig(entity).visionRange));
      if(!token.moveRangeOverrideV122)token.moveRange=Math.max(0,num(values.movement,combatConfig(entity).moveRange));
      const weapons=ownedItems105(token,'weapon');
      if(!weapons.some(item=>String(item.id)===String(token.weaponId))){token.weaponId=String(weapons[0]?.id||'');token.burstStateV122=null;}
      if(before!==JSON.stringify([token.name,token.image,token.hpMax,token.armorClass,token.defense,token.initiative,token.initiativeBonus,token.visionRange,token.moveRange,token.weaponId])){token.sourceRefreshedAtV122=new Date().toISOString();changed=true;}
    }
    Combat.syncInitiative?.(sceneId,false);
    if(changed){collectStoreFromRuntime();queueStoreSave();}
    return changed;
  }
  function tokenInventoryOwner120(token){
    if(token?.npcId)ensureNpcGear287(token);
    const entity=entityForToken(token);
    if(token?.npcId){
      if(!Array.isArray(token.combatInventoryV120))token.combatInventoryV120=clone(list(entity?.inventory));
      return{entity,rows:token.combatInventoryV120,set(rows){token.combatInventoryV120=list(rows);}};
    }
    return{entity,rows:list(entity?.inventory),set(rows){if(entity)entity.inventory=list(rows);}};
  }
  function inventoryQty105(owner, itemId) {
    const rows=owner?.rows||owner?.inventory||[];
    const row=list(rows).find(v=>String(v?.itemId||'')===String(itemId||''));
    return Math.max(0,Math.trunc(num(row?.qty,0)));
  }
  function ownedItems105(token, type) {
    const owner=tokenInventoryOwner120(token),entity=owner.entity; const rows=[]; const seen=new Set();
    for(const entry of list(owner.rows)){const item=equipmentItem105(entry?.itemId);if(!item||item.type!==type||num(entry.qty,0)<=0||seen.has(item.id))continue;seen.add(item.id);rows.push({...item,ownedQty:Math.max(0,Math.trunc(num(entry.qty,0)))});}
    if(type==='weapon'&&token?.playerId){const slots=entity?.equipmentSlots||{};for(const id of [slots.primaryWeapon||slots.weapon,slots.secondaryWeapon]){const item=equipmentItem105(id);if(item?.type==='weapon'&&!seen.has(item.id)){seen.add(item.id);rows.push({...item,ownedQty:Math.max(1,inventoryQty105(owner,item.id))});}}}
    if(type==='weapon'&&token?.npcId){const slots=entity?.equipmentSlots||entity?.loadout||{};for(const id of [slots.primaryWeapon||slots.weapon,slots.secondaryWeapon]){const item=equipmentItem105(id);if(item?.type==='weapon'&&!seen.has(item.id)){seen.add(item.id);rows.push({...item,ownedQty:1});}}}
    if(type==='weapon'&&!token?.playerId&&!token?.npcGearV287&&!rows.length&&token?.weaponId){const item=equipmentItem105(token.weaponId);if(item?.type==='weapon')rows.push({...item,ownedQty:1});}
    return rows;
  }
  function weaponForToken105(token) {
    if(!token)return null;
    if(token.faunaId){const fauna=entityForToken(token);if(fauna)return{id:`fauna_attack_${fauna.id}`,name:`Атака: ${fauna.name||fauna.id}`,type:'weapon',damage:String(fauna.damage||'1'),hitBonus:num(fauna.hitBonus),range:Math.max(0,num(fauna.attackRange??fauna.range,1)),weaponCategory:String(fauna.weaponCategory||'melee'),rapidFireShots:1};}
    if(token.equipmentItemId && ['turret','drone'].includes(String(token.equipmentType||equipmentItem105(token.equipmentItemId)?.type||''))){const item=equipmentItem105(token.equipmentItemId);if(item&&!itemBrokenV138(token,item,'module'))return item;}
    const chosen=ownedItems105(token,'weapon').find(item=>String(item.id)===String(token.weaponId));if(chosen&&itemBrokenV138(token,chosen))return chosen;
    const weapons=ownedItems105(token,'weapon').filter(item=>!itemBrokenV138(token,item,equippedEntriesV138(token).find(row=>row.item.id===item.id)?.slot||''));
    let weapon=weapons.find(w=>w.id===token.weaponId)||weapons[0]||null;
    if(!weapon&&!token.playerId&&token.weaponId)weapon=equipmentItem105(token.weaponId);
    return weapon||normalizeEquipmentItemV2({id:'__unarmed_v122',name:'Безоружная атака',type:'weapon',weaponCategory:'melee',damage:'1',hitBonus:0,range:1,rapidFireShots:1,isUnarmedV122:true});
  }
  function deviceOverload312(token){
    const overload=list(token?.timedModifiersV122).find(row=>row.id==='grpg_order66_overload');
    return clamp104(Math.trunc(num(overload?.data204?.extraShots)),0,2);
  }
  function rapidFireShots122(weapon={},actor){
    return Math.max(1,Math.trunc(num(weapon.rapidFireShots??weapon.burstShots,1)))+deviceOverload312(actor);
  }
  function weaponMalfunction122(token,weapon,slot){return Boolean(token?.weaponMalfunctionsV122?.[String(weapon?.id||'')]||jamState258(token,weapon,slot)?.jammed);}
  async function applyWeaponFumble196(attacker,weapon){
    attacker.burstStateV122=null;
    if(weapon.isUnarmedV122){const before=clone(conditionStateV138(attacker));if(await canKnockDown312(attacker,{reason204:'fumble'}))setConditionV138(attacker,'prone',true);attacker.reactionUsedV119=true;await conditionEvents225(attacker,before,{reason204:'fumble'});return;}
    // Natural 1 causes wear, never an automatic jam. Unconfigured limits keep a recorded wear count.
    if(attacker.faunaId)return;
    const slot=equippedEntriesV138(attacker).find(row=>String(row.item.id)===String(weapon.id))?.slot||'',state=itemRuntimeStateV138(attacker,weapon,slot);
    if(state.durabilityMax>0){state.durability=Math.max(0,state.durability-1);if(state.durability===0)state.broken=true;}
    else state.pendingWear197=Math.max(0,num(state.pendingWear197))+1;
    appendCombatLog105(Combat.getRuntime(),`${attacker.name}: натуральная 1, износ «${weapon.name||weapon.id}» +1; ${state.durabilityMax?`прочность ${state.durability} / ${state.durabilityMax}${state.broken?' · СЛОМАНО':''}`:`накопленный износ ${state.pendingWear197}, максимальная прочность не задана в WC`}.`);
  }
  function validateShot197(attacker,target,weapon,scene){
    if(isControlledDevice200(attacker)&&inBattle191()&&!droneLinkState129(attacker).ok)throw Error('После реакции связь с устройством или оператор недоступны');
    if(!attacker||!target||target.dead229||num(attacker.hpCurrent)<=0||conditionStateV138(attacker).unconscious)throw Error('Атака больше недоступна: участник отсутствует или не может действовать');
    if(itemBrokenV138(attacker,weapon))throw Error('Выбранное оружие сломано');
    if(weaponMalfunction122(attacker,weapon))throw Error('Сначала устраните ранее сохранённый отказ оружия');
    if(heavyBlocked195(attacker)&&isHeavyWeapon129(weapon))throw Error('Травма 3-й степени запрещает тяжёлое оружие');
    if(window.GRPGUnitSizeV184.distance(attacker,target)>Math.floor(shotRange229(attacker,weapon)+1e-6))throw Error('После реакции цель вне дальности');
    const cover=coverBetween120(scene,centerOf(attacker),centerOf(target),weapon.weaponCategory!=='melee');
    if(cover.blocksAttack||sightSegmentBlocked105(scene,centerOf(attacker),centerOf(target),[attacker.id,target.id]))throw Error('После реакции линия огня перекрыта');
    return cover;
  }
  function ignoresConcealment122(token,target){if(sharedDetection312(token,target))return true;const entity=entityForToken(token)||{},ids=unique([...Object.values(entity.equipmentSlots||{}),...list(entity.implantSlots),...list(entity.installedImplantIds)]),texts=[...ids.map(id=>{const item=equipmentItem105(id)||{};return`${item.name||''} ${list(item.tags).join(' ')}`;}),...list(entity.skills).map(id=>{const skill=skillForScene118(id)||{};return`${skill.name||''} ${list(skill.tags).join(' ')}`;})].join(' ').toLowerCase();return /сенсор|тепловизор|thermal|sensor|ignore concealment|сквозь дым/.test(texts);}
  function ammoFamily120(item={}){return String(item.ammoFamily||item.caliber||item.ammunitionFamily||'').trim().toLowerCase();}
  function ammoForWeapon118(weapon,state=null){
    const id=String(state?.ammoTypeId||weapon?.ammoTypeId||weapon?.ammunitionId||'');
    const item=id?equipmentItem105(id):null;
    return item&&String(item.type||'')==='ammo'?item:null;
  }
  function loadedAmmo238(attacker,weapon,slot){
    const magazine=magazineState118(attacker,weapon,slot);
    return magazine.size>0?ammoForWeapon118(weapon,magazine):null;
  }
  function shotModifiers238(attacker,ammo){
    return [...timedStatModifiers122(attacker),...list(ammo?.modifiers).map(mod=>({...mod,sourceId:ammo.id,sourceName:ammo.name||ammo.id,sourceKind:'ammo'}))];
  }
  function assertShotAmmo238(attacker,weapon,ammo,slot){
    if(loadedAmmo238(attacker,weapon,slot)?.id!==ammo?.id)throw Error('Тип патронов изменился во время атаки. Объявите выстрел заново.');
  }
  let shotSequence247=0;
  const recentShots247=[];
  function showShot247(attacker,{target,hit}){
    const scene=Combat.getScene();
    if(!scene||!target)return;
    const presentation=window.GRPGCombatPresentationV227;
    const start=centerOf(attacker),end=presentation.projectile(scene,start,centerOf(target),hit);
    const shot={id:++shotSequence247,at:Date.now(),sceneId:scene.id,sourceTokenId:attacker.id,targetTokenId:target.id,start,end,duration:Math.max(420,Math.min(1050,dist(start,end)*28))};
    recentShots247.push(shot);
    if(recentShots247.length>24)recentShots247.shift();
    presentation.paintShots(document.getElementById('combat-stage'),scene,[shot]);
    broadcastScene104();
  }
  async function emitShot238(attacker,context,ammoSpent,state){
    actualShot312(attacker,{...context,ammoSpent});
    if(context.weapon?.weaponCategory==='melee'){
      await notifyDevice312(attacker,context,state);
      if(context.weapon.shotSoundId247)audioApi()?.play?.(context.weapon.shotSoundId247);
      return;
    }
    const weaponSlot=context.weaponSlot||equippedEntriesV138(attacker).find(row=>row.item.id===context.weapon.id)?.slot||context.weapon.id;
    if(!context.cancelled263)await emit204('OnShotFired',attacker,{...context,weaponSlot,ammoSpent},state);
    if(context.weapon?.shotSoundId247)audioApi()?.play?.(context.weapon.shotSoundId247);
    showShot247(attacker,context);await notifyDevice312(attacker,context,state);
  }
  function compatibleAmmo120(token,weapon,{availableOnly=true,loadedTypeId=''}={}){
    const owner=tokenInventoryOwner120(isControlledDevice200(token)?operatorForDrone129(token):token),family=ammoFamily120(weapon),exact=String(weapon?.ammoTypeId||weapon?.ammunitionId||'');
    if(!owner.entity)return[];
    const rows=[];
    for(const entry of list(owner.rows)){
      const qty=Math.max(0,Math.trunc(num(entry?.qty,0))),item=equipmentItem105(entry?.itemId);
      if(!item||String(item.type||'')!=='ammo'||(availableOnly&&qty<=0))continue;
      // A weapon may point to a legacy exact ammunition item and also acquire a
      // calibre in v1.0.120. Keep that exact item compatible during migration.
      const compatible=family?(ammoFamily120(item)===family||String(item.id)===exact):(exact?String(item.id)===exact:false);
      if(!compatible)continue;
      if(loadedTypeId&&String(item.id)!==String(loadedTypeId))continue;
      rows.push({...item,ownedQty:qty});
    }
    return rows.sort((a,b)=>String(a.name||a.id).localeCompare(String(b.name||b.id),'ru'));
  }
  function magazineSize118(weapon,token,slot){
    const base=Math.max(0,Math.trunc(num(weapon?.magazineSize??weapon?.clipSize,0)));
    return base>0?Math.max(1,base+weaponAberration254(token,weapon,'weapon-8',slot)):0;
  }
  function ammoPerShot118(weapon){return Math.max(1,Math.trunc(num(weapon?.ammoPerShot??weapon?.roundsPerShot,1)));}
  function magazineState118(token,weapon,slot){
    if(!token||!weapon)return{loaded:0,size:0,ammoTypeId:''};
    const size=magazineSize118(weapon,token,slot),weaponId=String(weapon.id||token.weaponId||'');
    token.weaponMagazinesV118=normalizeMagazineMap118(token.weaponMagazinesV118);
    const entity=entityForToken(token);
    const entityMap=normalizeMagazineMap118(entity?.weaponMagazines);
    const actualSlot312=slot||equippedEntriesV138(token).find(row=>row.item.id===weaponId)?.slot;
    const stored=actualSlot312&&itemRuntimeStateV138(token,weapon,actualSlot312)?.magazine312||token.weaponMagazinesV118[weaponId]||entityMap[weaponId]||null;
    const configuredAmmo=String(weapon.ammoTypeId||weapon.ammunitionId||'');
    // Legacy weapons with an exact ammunition item retain their already-loaded first
    // magazine. A new family-only weapon starts empty so the DM chooses the real round.
    const initialLoaded=configuredAmmo?size:0;
    const state={loaded:clamp104(stored?.loaded??initialLoaded,0,size),size,ammoTypeId:String(stored?.ammoTypeId||configuredAmmo),updatedAt:String(stored?.updatedAt||'')};
    token.weaponMagazinesV118[weaponId]=state;
    return state;
  }
  function writeMagazineState118(token,weapon,state,slot){
    if(!token||!weapon)return;
    const weaponId=String(weapon.id||token.weaponId||'');
    const normalized={loaded:clamp104(Math.trunc(num(state?.loaded,0)),0,magazineSize118(weapon,token,slot)),ammoTypeId:String(state?.ammoTypeId||weapon.ammoTypeId||''),updatedAt:new Date().toISOString()};
    token.weaponMagazinesV118=normalizeMagazineMap118(token.weaponMagazinesV118);
    token.weaponMagazinesV118[weaponId]=normalized;
    const actualSlot312=slot||equippedEntriesV138(token).find(row=>row.item.id===weaponId)?.slot;if(actualSlot312)itemRuntimeStateV138(token,weapon,actualSlot312).magazine312=clone(normalized);
    const entity=entityForToken(token);
    if(entity&&token.playerId){
      entity.weaponMagazines=normalizeMagazineMap118(entity.weaponMagazines);
      entity.weaponMagazines[weaponId]={...normalized};
      if(App.state?.users?.[token.playerId])App.state.users[token.playerId]=entity;
      if(PLAYER_TEMPLATES?.[token.playerId])PLAYER_TEMPLATES[token.playerId]={...PLAYER_TEMPLATES[token.playerId],weaponMagazines:clone(entity.weaponMagazines)};
    }
  }
  function reserveAmmo118(token,weapon,state=magazineState118(token,weapon)){
    const locked=state.loaded>0?state.ammoTypeId:'';
    const compatible=compatibleAmmo120(token,weapon,{availableOnly:true,loadedTypeId:locked});
    const ammo=compatible.find(row=>String(row.id)===String(state.ammoTypeId||weapon?.ammoTypeId||''))||compatible[0]||ammoForWeapon118(weapon,state);
    return{ammo,qty:ammo?inventoryQty105(tokenInventoryOwner120(isControlledDevice200(token)?operatorForDrone129(token):token),ammo.id):0,compatible};
  }
  function consumeAmmoInventory118(token,itemId,qty){
    if(isControlledDevice200(token))token=operatorForDrone129(token);
    const owner=tokenInventoryOwner120(token),entity=owner.entity,take=Math.max(0,Math.trunc(num(qty,0)));if(!entity||!itemId||!take)return 0;
    const row=list(owner.rows).find(entry=>String(entry?.itemId||'')===String(itemId));if(!row)return 0;
    const used=Math.min(take,Math.max(0,Math.trunc(num(row.qty,0))));row.qty=Math.max(0,Math.trunc(num(row.qty,0))-used);
    if(Array.isArray(row.positions))row.positions=row.positions.slice(0,row.qty);
    if(row.qty<=0)owner.set(owner.rows.filter(entry=>entry!==row));
    if(token.playerId&&App.state?.users?.[token.playerId])App.state.users[token.playerId]=entity;
    return used;
  }
  function grenadeForToken105(token) { const grenades=ownedItems105(token,'grenade'); return grenades.find(g=>g.id===token?.grenadeId)||grenades[0]||null; }
  // v1.0.109: all tactical ranges are stored and interpreted as whole/decimal HEX COUNTS.
  function tokenVisionCells(token, scene) {
    if (num(token?.visionRange, 0) > 0) return Math.max(0, num(token.visionRange));
    if (token?.equipmentItemId && ['turret','drone'].includes(String(token.equipmentType || equipmentItem105(token.equipmentItemId)?.type || ''))) {
      return Math.max(0, num(equipmentItem105(token.equipmentItemId)?.unitVisionRange, 0));
    }
    const wc = combatConfig(entityForToken(token) || {});
    if (wc.visionRange > 0) return Math.max(0, wc.visionRange);
    if (num(token?.visionRadius, 0) > 0) return Math.max(0, num(token.visionRadius));
    return Math.max(1, num(scene?.visionRadius, COMBAT_DEFAULT_VISION));
  }
  function movementState198(token,scene){
    const entity=entityForToken(token)||{},mechanical=isDroneToken129(token)||isTurretToken129(token),carries=Boolean(token?.playerId||token?.npcId)&&!mechanical;
    const computed=window.GRPGStatsV113?.compute?.({...entity,baseStats:{...(entity.baseStats||{}),carryBase:5},carryBase:5},{kind:token?.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(token)})||{};
    let base;
    if(token?.moveRangeOverrideV122&&num(token.moveRange)>0)base=num(token.moveRange);
    else if(mechanical)base=num(equipmentItem105(token.equipmentItemId)?.unitMoveRange)+deviceOverload312(token);
    else if(computed.values?.movement!=null&&(token?.playerId||token?.npcId))base=num(computed.values.movement);
    else base=num(token?.moveRange)>0?num(token.moveRange):num(combatConfig(entity).moveRange,DEFAULT_MOVE_WORLD);
    let weight=0;
    if(carries){
      const slots=entity.equipmentSlots||entity.loadout||{},equipped=['primaryWeapon','secondaryWeapon','armor','backpack'].map(key=>slots[key]);if(!slots.primaryWeapon&&slots.weapon)equipped.push(slots.weapon);
      equipped.push(...list(entity.implantSlots?.length?entity.implantSlots:entity.installedImplantIds));
      const inventory=list(tokenInventoryOwner120(token).rows),carriedIds=new Set([...inventory.filter(row=>num(row.qty)>0).map(row=>String(row.itemId)),...equipped.filter(Boolean).map(String)]);
      const ammunition=Object.entries(token.weaponMagazinesV118||entity.weaponMagazines||{}).filter(([id,row])=>carriedIds.has(id)&&row?.ammoTypeId&&num(row.loaded)>0).map(([,row])=>({itemId:row.ammoTypeId,qty:row.loaded}));
      weight=window.GRPGCombatMovementV198.weight([...inventory,...ammunition],equipped,equipmentItem105);
    }
    if(isTurretToken129(token))base=0;
    if(token?.aberrationControl287?.slowUntil>=num(token.ownTurnV199))base=Math.max(0,base-num(token.aberrationControl287.slow));
    if(token?.aberrationControl287?.rootUntil>=num(token.ownTurnV199))base=0;
    const blocked312=isTurretToken129(token)||token.locked||conditionStateV138(token).grappled||conditionStateV138(token).stunned||conditionStateV138(token).dying||conditionStateV138(token).unconscious||restriction312(token,'no_movement')||token?.aberrationControl287?.rootUntil>=num(token.ownTurnV199);
    const speed=blocked312?0:(equipmentBaseline311?null:calculated312.get(token)?.final)??injurySpeed129(Math.max(0,base),token),result=window.GRPGCombatMovementV198.resolve({speed,weight,capacity:carries?num(computed.values?.carryCapacity,5+2*num(computed.abilities?.strength)):Number.MAX_SAFE_INTEGER,dash:inBattle191(scene)&&Boolean(token?.dashUsedV198||activeDroneCommand129(token)?.kindV200==='dash'),spent:token?.movedThisTurn});
    const recoil=token?.aberrationRecoil255;
    const movementPenalty=inBattle191(scene)&&recoil?.battleId===epochContext204(token).battleId
      &&num(token.ownTurnV199)<=recoil.until?recoil.amount:0;
    const fullSpeed=result.speed;
    if(token?.proneV122||token?.movementModeV138==='climb'){
      const speed=Math.ceil(fullSpeed/(token.proneV122?4:2)),budget=Math.max(0,speed*(inBattle191(scene)&&token.dashUsedV198?2:1)-movementPenalty);
      return {...result,speed,budget,remaining:Math.max(0,budget-result.spent),fullSpeed,baseSpeed:Math.max(0,base),injuredSpeed:speed,carries};
    }
    const budget=Math.max(0,result.budget-movementPenalty);
    return {...result,budget,remaining:Math.max(0,budget-result.spent),fullSpeed,baseSpeed:Math.max(0,base),injuredSpeed:speed,carries};
  }
  function tokenMoveCells(token,scene){return movementState198(token,scene).speed;}
  function tokenMoveBudget198(token,scene){return movementState198(token,scene).budget;}
  function dashAvailability198(token=selectedToken104()){
    if(!token||!inBattle191())return{enabled:false,reason:'Рывок доступен в боевом режиме'};
    if(num(token.hpCurrent)<=0||!canCombatAct129(token)||token.locked)return{enabled:false,reason:'Участник сейчас не может действовать'};
    if(isDroneToken129(token)||isTurretToken129(token))return{enabled:false,reason:'Рывок устройства требует отдельного правила'};
    if(token.burstStateV122)return{enabled:false,reason:'Сначала завершите скорострельную очередь'};
    if(token.dashUsedV198)return{enabled:false,reason:'Рывок уже использован в этом ходу'};
    if(actionSpent191(token))return{enabled:false,reason:'Действие уже потрачено'};
    const movement=movementState198(token,Combat.getScene());if(movement.speed<=0)return{enabled:false,reason:'Скорость равна нулю'};
    return{enabled:true,reason:'Потратить действие: удвоить запас движения хода',token,movement};
  }
  function renderDash198(){const state=dashAvailability198();return `<button class="secondary" type="button" data-scene-dash198 ${state.enabled?'':'disabled'} title="${html(state.reason)}">РЫВОК</button>`;}
  async function dash198(){
    const state=dashAvailability198();if(!state.enabled){Toast.show(state.reason,'info');return;}
    const token=state.token;token.actionUsed=true;token.dashUsedV198=true;const movement=movementState198(token,Combat.getScene());
    appendCombatLog105(Combat.getRuntime(),`${token.name} выполняет Рывок действием: скорость ${movement.speed}, запас ${movement.budget}, уже потрачено ${movement.spent}, осталось ${movement.remaining}.`);
    local.preview=null;Combat.render();await checkpointCombat120('Рывок',false);
  }
  function weaponCopy258(token,weapon,slot){
    if(!weapon?.id)return null;
    const entity=entityForToken(token);
    const key=slot||['primaryWeapon','secondaryWeapon'].find(name=>entity?.equipmentSlots?.[name]===weapon.id);
    const copy=key?window.GRPGItemInstancesV215.instance(entity,weapon.id,-1,key):null;
    return equipmentBaseline311?copy:window.GRPGEquipmentStatsV311.view(copy,window.GRPGEquipmentStatsV311.get(token,key));
  }
  function weaponAberrationEffects257(token,weapon,slot){
    const ids=weaponCopy258(token,weapon,slot)?.aberration252?.effects;
    return ids?.length?window.GRPGAberrationWeapons?.effects(ids)||[]:[];
  }
  function jamState258(token,weapon,slot){
    if(!token?.aberrationJams258||!Object.keys(token.aberrationJams258).length)return null;
    const id=weaponCopy258(token,weapon,slot)?.id;
    return id?token?.aberrationJams258?.[id]||null:null;
  }
  function jamOnHit258(attacker,weapon,result,slot){
    if(!inBattle191()||result.attackDie!==20||!result.defenseFumble)return false;
    const copy=weaponCopy258(attacker,weapon,slot);
    if(!copy?.aberration252?.effects?.includes('weapon-15-1')||magazineState118(attacker,weapon,slot).size<=0)return false;
    const {battleId,round}=epochContext204(attacker);
    const prior=jamState258(attacker,weapon,slot);
    if(prior?.battleId===battleId&&prior.round===round)return false;
    (attacker.aberrationJams258||={})[copy.id]={battleId,round,jammed:true};
    appendCombatLog105(Combat.getRuntime(),`«${weapon.name}» заклинило после суперкрита. Требуется перезарядка.`);
    return true;
  }
  function elementalPacket287(attacker,weapon,state,slot){
    const effect=weaponAberrationEffects257(attacker,weapon,slot).find(row=>row.group==='weapon-56');
    if(!effect||!state.damagePartsV138?.length)return;
    state.damage+=effect.value;state.damagePartsV138.push({amount:effect.value,absorptionSource:'all',damageType258:effect.type});
  }
  async function bonusDie258(attacker,weapon,state,damageType,slot){
    const copy=weaponCopy258(attacker,weapon,slot);
    const rollData=window.GRPGItemInstancesV215.typeBonusDamage(copy?.aberration252,weapon);
    const effect=window.GRPGAberrationWeapons?.effects(rollData?.effects).find(row=>row.group==='weapon-5');
    if(!effect)return;
    const sides=effect.value, type='kinetic';
    const roll=autoNpc(attacker)?{value:npcDice('d'+sides),type}:await combatModal119({
      title:`Дополнительный урон · 1d${sides}`,subtitle:`${weapon.name} · ${damageLabel202(type)}`,decline:'',
      body:`<label class="field">Результат физического броска<input class="input" name="value" type="number" required min="1" max="${sides}"></label>`,
      read:form=>({value:Number(form.elements.value.value),type}),
      validate:({value})=>!Number.isInteger(value)||value<1||value>sides?`Введите число от 1 до ${sides}`:''
    });
    if(!roll)throw new Error('Ввод дополнительного урона прерван');
    state.damage+=roll.value;
    if(roll.type===damageType)state.damagePartsV138[0].amount+=roll.value;
    else state.damagePartsV138.push({amount:roll.value,absorptionSource:'all',damageType258:roll.type});
    appendCombatLog105(Combat.getRuntime(),`${attacker.name}: дополнительный урон 1d${sides} = ${roll.value} (${damageLabel202(roll.type)}).`);
  }
  async function secondaryHit258(attacker,weapon,target,damageType,slot){
    if(!attacker||!target)return;
    const scene=Combat.getScene(),runtime=Combat.getRuntime();
    const push=weaponAberration254(attacker,weapon,'weapon-12',slot);
    const slow=weaponAberration254(attacker,weapon,'weapon-58',slot),root=weaponAberration254(attacker,weapon,'weapon-57',slot);
    if((slow||root)&&!target.dead229){
      const live=tokenById119(target.id)||target;
      if(slow){live.aberrationControl287={...live.aberrationControl287,slow:Math.max(slow,num(live.aberrationControl287?.slow)),slowUntil:num(live.ownTurnV199)+1};appendCombatLog105(runtime,`${live.name}: замедление −${slow} до конца следующего собственного хода.`);}
      if(root){
        const roll=autoNpc(attacker)?npcDice('d20'):await combatModal119({title:'Опутывание',subtitle:attacker.name,body:'<p>Отдельный d20 без модификаторов. Успех 15 и выше.</p><label class="field">Результат d20<input class="input" name="rootRoll" type="number" required min="1" max="20"></label>',read:form=>Number(form.elements.rootRoll.value),validate:value=>Number.isInteger(value)&&value>=1&&value<=20?'':'Введите d20 от 1 до 20'});
        if(roll==null)throw Error('Бросок опутывания отменён');
        const current=tokenById119(target.id)||target;
        if(roll>=15)current.aberrationControl287={...current.aberrationControl287,rootUntil:num(current.ownTurnV199)+1};
        appendCombatLog105(runtime,`${attacker.name}: опутывание, d20 ${roll} / 15 · ${roll>=15?'цель опутана':'неудача'}.`);
      }
    }
    const applyPush=push>0&&!target.dead229?await combatModal119({title:'Толчок',subtitle:weapon.name,body:`<p>Оттолкнуть ${html(target.name)} на ${push} гекс.?</p>`,confirm:'ТОЛКНУТЬ',decline:'ПРОПУСТИТЬ',read:()=>true}):false;
    if(applyPush){
      attacker=tokenById119(attacker.id)||attacker;target=tokenById119(target.id)||target;
      const from=centerOf(attacker),before=centerOf(target),origin=nearestHexNode108(scene,before);
      const length=dist(from,before);
      if(length>0){
        const step=hexStepDistance109();
        const ray={x:before.x+(before.x-from.x)/length*step*(push+1),y:before.y+(before.y-from.y)/length*step*(push+1)};
        let destination=origin;
        for(let distance=1;distance<=push;distance++){
          const point=hexEndpointAtRange109(scene,origin,ray,distance);
          if(dist(destination,point)<.001||!window.GRPGUnitSizeV184.inBounds(target.unitSize,scene,point)
            ||movementSegmentBlocked(scene,destination,point,target.id))break;
          destination=point;
        }
        if(destination!==origin){
          const moveEffects323={effects:[]};await displaceUnit323({unitId:target.id,x:destination.x,y:destination.y},{caster:attacker},moveEffects323);flushLuaEffects119(moveEffects323);
          appendCombatLog105(runtime,`Толчок: ${target.name} перемещён на ${hexLabel109(hexDistancePoints109(scene,origin,centerOf(target)))}.`);
        }
      }
    }
  }

  function weaponAberration254(token,weapon,group,slot){
    return weaponAberrationEffects257(token,weapon,slot)
      .filter(effect=>effect.group===group).reduce((sum,effect)=>sum+effect.value,0);
  }
  function finisher255(attacker,weapon,target,state,slot){
    if(weapon.weaponCategory!=='melee'||num(target.hpCurrent)<=0||num(target.hpCurrent)*4>num(target.hpMax))return false;
    const bonus=weaponAberration254(attacker,weapon,'weapon-13',slot);
    if(bonus<=0)return false;
    const parts=list(state.damagePartsV138);
    if(parts.length&&parts.reduce((total,part)=>total+Math.max(0,num(part.amount)),0)===state.damage){
      parts[0].amount+=bonus;
    }
    state.damage+=bonus;
    return true;
  }
  function recoil255(attacker,weapon,slot){
    if(!inBattle191()||weapon.weaponCategory==='melee')return;
    const {battleId,round,turn}=epochContext204(attacker),previous=attacker.aberrationRecoil255;
    if(previous?.battleId===battleId&&previous.round===round)return;
    const amount=-weaponAberration254(attacker,weapon,'weapon-16',slot);
    if(amount<=0)return;
    attacker.aberrationRecoil255={battleId,round,until:turn+1,amount};
    appendCombatLog105(Combat.getRuntime(),`${attacker.name}: отдача при промахе, движение −${amount} до конца следующего хода.`);
  }
  function attackFailure256(target,attacker){
    if(!inBattle191()||!target||!attacker||target.id===attacker.id)return null;
    const failure=target.aberrationFailure256,{battleId,turn}=epochContext204(target);
    return failure?.battleId===battleId&&failure.turn===turn&&failure.amount>0?failure:null;
  }
  function meleeOutcome256(attacker,weapon,target,result,damageRoll,slot){
    if(!attacker||!target||!inBattle191()||weapon.weaponCategory!=='melee')return;
    const {battleId,round,turn}=epochContext204(attacker);
    if(!result.hit){
      const prior=attacker.aberrationFailure256;
      if(prior?.battleId===battleId&&prior.round===round)return;
      const amount=weaponAberration254(attacker,weapon,'weapon-17',slot);
      if(amount>0)attacker.aberrationFailure256={battleId,round,turn,amount};
      return;
    }
  }

  async function applyDelayedHits256(token){
    // Retire already queued hits from test saves made before this effect was removed.
    token.aberrationDelayedHits256=[];
  }

  function weaponRangeBonus253(token,weapon,slot){
    return weaponAberration254(token,weapon,weapon?.weaponCategory==='melee'?'weapon-10':'weapon-9',slot);
  }
  function tokenAttackCells(token,scene){
    const weapon=weaponForToken105(token);
    return Math.max(0,(num(token?.attackRange)>0?num(token.attackRange):num(weapon?.range))+weaponRangeBonus253(token,weapon));
  }
  function shotBaseRange229(token,weapon,slot){
    if(!slot&&weapon?.id===weaponForToken105(token)?.id)return tokenAttackCells(token,Combat.getScene());
    return Math.max(0,num(weapon?.range)+weaponRangeBonus253(token,weapon,slot));
  }
  function shotRange229(token,weapon,slot){return weapon?.weaponCategory==='melee'?shotBaseRange229(token,weapon,slot):Infinity;}
  function primaryShotDamage093(result,attacker,target,weapon,damageType,slot){
    if(!result.hit)return 0;
    const base=result.damageApplied;
    if(damageType!=='energy'||weapon?.weaponCategory==='melee')return base;
    const distance=window.GRPGUnitSizeV184.distance(attacker,target),range=shotBaseRange229(attacker,weapon,slot);
    if(range<=0)return base;
    const damage=window.GRPGCombatRulesV119.attenuateEnergyDamage(base,distance,range);
    appendCombatLog105(Combat.getRuntime(),`«${weapon.name||weapon.id}»: ослабление энергии на ${hexLabel109(distance)} из ${hexLabel109(range)} · ${base} → ${damage} урона.`);
    return damage;
  }
  function longRangeDisadvantage229(token,target,weapon,slot){
    return weapon?.weaponCategory!=='melee'&&window.GRPGUnitSizeV184.distance(token,target)>shotBaseRange229(token,weapon,slot)+1e-6;
  }
  function postureDefense229(attacker,target,weapon){
    const grapple=target?.luaCombat312?.grapple;
    const grapplePenalty=grapple?.role==='target'&&grapple.otherId!==attacker.id?2:0;
    const proneBonus=target?.proneV122&&weapon?.weaponCategory!=='melee'&&window.GRPGUnitSizeV184.distance(attacker,target)>3?1:0;
    return proneBonus-grapplePenalty;
  }
  function postureAttack229(target,weapon){return target?.proneV122&&weapon?.weaponCategory==='melee'?2:0;}
  function weaponDisadvantage229(token,weapon){
    const entity=entityForToken(token)||{};
    if(weapon.weaponSkillId&&!list(entity.skills).includes(weapon.weaponSkillId)&&!skillForScene118(weapon.weaponSkillId)?.isBasic)return true;
    const key=weapon.requiredAbility,value=num(weapon.requiredAbilityValue);
    const requirements=weapon.requiredAbilities&&typeof weapon.requiredAbilities==='object'?weapon.requiredAbilities:{};
    return [...Object.entries(requirements),...(key?[[key,value]]:[])].some(([stat,minimum])=>num(minimum)>abilityScore229(token,stat)+(stat==='strength'&&token.proneV122&&isHeavyWeapon129(weapon)?1:0));
  }
  function grenadeRangeCells105(item,scene){return Math.max(0,num(item?.grenadeRange??item?.throwRange??item?.range,0));}
  function grenadeRadiusCells105(item,scene){return Math.max(0,num(item?.grenadeRadius??item?.blastRadius??item?.radius,0));}

  function scenePointFromEvent(event, stage, scene) {
    const rect = stage.getBoundingClientRect();
    return { x: clamp104(((event.clientX - rect.left) / Math.max(1, rect.width)) * scene.width, 0, scene.width), y: clamp104(((event.clientY - rect.top) / Math.max(1, rect.height)) * scene.height, 0, scene.height) };
  }
  function centerOf(obj) { if(obj?.footprintV184)return window.GRPGUnitSizeV184.anchor(obj); return { x: num(obj.x) + num(obj.w,1)/2, y: num(obj.y) + num(obj.h,1)/2 }; }
  function dist(a,b) { return Math.hypot(num(a.x)-num(b.x), num(a.y)-num(b.y)); }

  function pointSegmentDistance(p, a, b) {
    const vx=b.x-a.x, vy=b.y-a.y, wx=p.x-a.x, wy=p.y-a.y;
    const c1=vx*wx+vy*wy;
    if (c1<=0) return dist(p,a);
    const c2=vx*vx+vy*vy;
    if (c2<=c1) return dist(p,b);
    const t=c1/c2;
    return dist(p,{x:a.x+t*vx,y:a.y+t*vy});
  }
  function pointInPolygon(point, points = []) {
    if (!Array.isArray(points) || points.length < 3) return false;
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i], b = points[j];
      const hit = ((a.y > point.y) !== (b.y > point.y)) &&
        (point.x < (b.x - a.x) * (point.y - a.y) / ((b.y - a.y) || 1e-9) + a.x);
      if (hit) inside = !inside;
    }
    return inside;
  }
  function pointInAssetAlpha110(asset,x,y,padding=0){
    const ax=num(asset.x), ay=num(asset.y), aw=Math.max(.001,num(asset.w,1)), ah=Math.max(.001,num(asset.h,1));
    // Convert the scene point back into the unrotated image-local space.
    const cx=ax+aw/2, cy=ay+ah/2, angle=-num(asset.rotation,0)*Math.PI/180;
    const dx=x-cx, dy=y-cy, rx=dx*Math.cos(angle)-dy*Math.sin(angle)+cx, ry=dx*Math.sin(angle)+dy*Math.cos(angle)+cy;
    const lx=(rx-ax)/aw, ly=(ry-ay)/ah;
    if(lx < -padding/aw || lx > 1+padding/aw || ly < -padding/ah || ly > 1+padding/ah)return false;
    const meta=asset.imageMeta;
    if(!meta||!meta.alphaMask)return lx>=0&&lx<=1&&ly>=0&&ly<=1;
    const b=meta.alphaBounds||{x:0,y:0,w:1,h:1};
    if(lx < b.x-padding/aw || lx > b.x+b.w+padding/aw || ly < b.y-padding/ah || ly > b.y+b.h+padding/ah)return false;
    if(padding>0)return true; // conservative clearance around a transparent-shape obstacle
    const m=meta.alphaMask, gx=Math.max(0,Math.min(m.w-1,Math.floor(lx*m.w))), gy=Math.max(0,Math.min(m.h-1,Math.floor(ly*m.h)));
    const spans=Array.isArray(m.rows?.[gy])?m.rows[gy]:[];
    return spans.some(span=>gx>=span[0]&&gx<=span[1]);
  }
  function movementBlockedAt(scene, x, y, ignoreTokenId = '', clearance = 0, probe184 = false, passingAllies229 = false, pathContext = null) {
    const sizes=window.GRPGUnitSizeV184,tokens=pathContext?.tokens||list(Combat.getRuntime(scene.id)?.tokens);
    const moving=pathContext ? pathContext.moving : (!probe184||passingAllies229)&&tokens.find(t=>t.id===ignoreTokenId);
    if(moving&&!probe184&&sizes.info(moving.unitSize).count>1){
      if(!sizes.inBounds(moving.unitSize,scene,{x,y}))return true;
      return sizes.probes(moving,{x,y}).some(p=>movementBlockedAt(scene,p.x,p.y,ignoreTokenId,0,true,passingAllies229,pathContext));
    }
    const p={x,y}, pad=Math.max(0,num(clearance,0));
    for (const asset of pathContext?.assets||list(scene.assets)) {
      if (!asset.blockMovement) continue;
      if (pointInAssetAlpha110(asset,x,y,pad)) return true;
    }
    for (const zone of pathContext?.zones||list(scene.templates)) {
      if (!zone.blockMovement) continue;
      if (zone.shape === 'wall' && zone.points?.length > 1) {
        for (let i=1;i<zone.points.length;i++) if (pointSegmentDistance(p, zone.points[i-1], zone.points[i]) <= Math.max(.08, num(zone.thickness,.18))+pad) return true;
      } else if (zone.shape === 'polygon' && zone.points?.length > 2) {
        if (pointInPolygon(p, zone.points)) return true;
        for (let i=0;i<zone.points.length;i++) if (pointSegmentDistance(p, zone.points[i], zone.points[(i+1)%zone.points.length]) <= pad) return true;
      } else if (x >= zone.x-pad && x <= zone.x + zone.w+pad && y >= zone.y-pad && y <= zone.y + zone.h+pad) return true;
    }
    for (const token of tokens) {
      if (token.cover321&&(num(token.hpCurrent)<=0||num(Combat.getRuntime(scene.id)?.round,1)>=token.cover321.expiresRound))continue;
      if (token.id === ignoreTokenId || !token.blockMovement || (passingAllies229&&moving&&tokenTeam122(moving)===tokenTeam122(token))) continue;
      if (token.footprintV184 ? window.GRPGUnitSizeV184.contains(token,x,y,pad) : x >= token.x-pad && x <= token.x + token.w+pad && y >= token.y-pad && y <= token.y + token.h+pad) return true;
    }
    return false;
  }
  function movementSegmentBlocked(scene,a,b,ignoreTokenId='',clearance=0,passingAllies229=false,pathContext=null){
    const length=dist(a,b),steps=Math.max(1,Math.ceil(length/.12));
    for(let i=1;i<=steps;i++){const t=i/steps,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;if(movementBlockedAt(scene,x,y,ignoreTokenId,clearance,false,passingAllies229,pathContext))return true;}
    return false;
  }
  function sightBlockers105(scene,runtime=Combat.getRuntime(scene.id)){
    return {
      assets:list(scene.assets).filter(asset=>{
        const type=normalizeCoverType120(asset.coverType);
        return type==='total' ? !asset.coverPenetrable : Boolean(asset.blockSight);
      }),
      zones:list(scene.templates).filter(zone=>{
        const type=normalizeCoverType120(zone.coverType);
        return type==='total' ? !zone.coverPenetrable : Boolean(zone.blockSight)&&type==='none';
      }),
      thinkers:thinkerZoneModels125(runtime,scene).filter(zone=>zone.blockSight&&!zone.allowVision),
      tokens:list(runtime?.tokens).filter(token=>token.blockSight)
    };
  }
  function sightBlockedAt105(x,y,ignoreIds,blockers){
    const p={x,y};
    for(const asset of blockers.assets)if(pointInAssetAlpha110(asset,x,y,0))return true;
    for(const zone of blockers.zones){
      if(zone.shape==='wall'&&zone.points?.length>1){
        for(let i=1;i<zone.points.length;i++)if(pointSegmentDistance(p,zone.points[i-1],zone.points[i])<=Math.max(.05,num(zone.thickness,.18)))return true;
      }else if(zone.shape==='polygon'&&zone.points?.length>2){
        if(pointInPolygon(p,zone.points))return true;
      }else if(x>=num(zone.x)&&x<=num(zone.x)+num(zone.w,1)&&y>=num(zone.y)&&y<=num(zone.y)+num(zone.h,1))return true;
    }
    for(const zone of blockers.thinkers)if(pointInPolygon(p,zone.points))return true;
    for(const token of blockers.tokens){
      if(ignoreIds.has(token.id))continue;
      if(token.footprintV184?window.GRPGUnitSizeV184.contains(token,x,y):x>=num(token.x)&&x<=num(token.x)+num(token.w,1)&&y>=num(token.y)&&y<=num(token.y)+num(token.h,1))return true;
    }
    return false;
  }
  function sightSegmentBlocked105(scene,a,b,ignoreIds=[],readBlockers){
    if(window.GRPGCombatVisionV225.elevationBlocksSight(scene,a,b))return true;
    const blockers=readBlockers ? readBlockers() : sightBlockers105(scene);
    if(!blockers.assets.length&&!blockers.zones.length&&!blockers.thinkers.length&&!blockers.tokens.length)return false;
    const ids=new Set(ignoreIds),steps=Math.max(2,Math.ceil(dist(a,b)/.08));
    for(let i=1;i<steps;i++){
      const t=i/steps;
      if(sightBlockedAt105(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,ids,blockers))return true;
    }
    return false;
  }
  function coverBetween120(scene,a,b,directShot=false){
    const elevation=directShot?window.GRPGCombatVisionV225.elevationCover(scene,a,b):0;
    const found=elevation?[{name:'Высота',type:['','weak','partial','good'][elevation],armorBonus:elevation,hardness:0}]:[];
    for(const asset of [...list(scene?.assets),...coverAssets321(Combat.getRuntime(scene?.id))]){
      const type=normalizeCoverType120(asset?.coverType);
      if(type==='none')continue;
      const length=Math.max(.001,dist(a,b)),steps=Math.max(4,Math.ceil(length/.08));
      let intersects=false;
      // Endpoints are excluded so scenery directly under a token does not count as
      // cover against every direction; the line must cross the asset between units.
      for(let i=1;i<steps;i++){
        const t=i/steps;if(t<.06||t>.94)continue;
        if(pointInAssetAlpha110(asset,a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,0)){intersects=true;break;}
      }
      if(intersects){const defaults=coverDefaults120(type);found.push({id:asset.id,name:asset.name||'Укрытие',type,armorBonus:Math.max(0,num(asset.coverArmorBonus,defaults.armor)),defenseBonus:0,hardness:Math.max(0,num(asset.coverHardness,0)),penetrable:Boolean(asset.coverPenetrable)});}
    }
    for(const zone of list(scene?.templates)){
      const type=normalizeCoverType120(zone?.coverType);if(type==='none'||zone.shape!=='wall'||list(zone.points).length<2)continue;
      let intersects=false;const innerA={x:num(a.x)+(num(b.x)-num(a.x))*.06,y:num(a.y)+(num(b.y)-num(a.y))*.06},innerB={x:num(a.x)+(num(b.x)-num(a.x))*.94,y:num(a.y)+(num(b.y)-num(a.y))*.94};
      for(let index=1;index<zone.points.length;index++)if(segmentsIntersect122(innerA,innerB,zone.points[index-1],zone.points[index],Math.max(.02,num(zone.thickness,.18)/2))){intersects=true;break;}
      if(intersects){const defaults=coverDefaults120(type);found.push({id:zone.id,name:zone.label||zone.name||'Стена',type,armorBonus:Math.max(0,num(zone.coverArmorBonus,defaults.armor)),defenseBonus:0,hardness:Math.max(0,num(zone.coverHardness,0)),penetrable:Boolean(zone.coverPenetrable)});}
    }
    if(!found.length)return{assets:[],armorBonus:0,defenseBonus:0,label:'',concealment:false,blocksAttack:false,hardness:0};
    const total=found.filter(row=>row.type==='total').sort((x,y)=>y.hardness-x.hardness)[0],physical=found.filter(row=>!['concealment','total'].includes(row.type)).sort((x,y)=>y.armorBonus-x.armorBonus)[0],concealment=found.some(row=>row.type==='concealment');
    const strongest=total||physical||found[0];
    return{assets:found,armorBonus:total?0:(physical?.armorBonus||0),defenseBonus:0,label:strongest?.name||'',concealment,blocksAttack:Boolean(total&&!total.penetrable),hardness:total?.penetrable?total.hardness:0,total};
  }
  function segmentsIntersect122(a,b,c,d,tolerance=1e-7){
    const orient=(p,q,r)=>(num(q.y)-num(p.y))*(num(r.x)-num(q.x))-(num(q.x)-num(p.x))*(num(r.y)-num(q.y));
    const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);
    if(((o1>0&&o2<0)||(o1<0&&o2>0))&&((o3>0&&o4<0)||(o3<0&&o4>0)))return true;
    // Thick and collinear walls should count as cover as well. Testing all
    // four endpoints against the opposite segment also catches grazing shots.
    return pointSegmentDistance(a,c,d)<=tolerance||pointSegmentDistance(b,c,d)<=tolerance||pointSegmentDistance(c,a,b)<=tolerance||pointSegmentDistance(d,a,b)<=tolerance;
  }

  function keyCell(ix,iy){ return `${ix}:${iy}`; }
  function findPath(scene, start, end, tokenId = '') {
    const step=PATH_STEP, cols=Math.ceil(scene.width/step)+1, rows=Math.ceil(scene.height/step)+1;
    const movingToken=list(Combat.getRuntime(scene.id)?.tokens).find(t=>t.id===tokenId);
    const clearance=movingToken?Math.max(.06,Math.min(num(movingToken.w,1),num(movingToken.h,1))*.32):.06;
    if(movementBlockedAt(scene,end.x,end.y,tokenId,clearance))return null;
    const toCell=p=>({x:clamp104(Math.round(p.x/step),0,cols-1),y:clamp104(Math.round(p.y/step),0,rows-1)});
    const toPoint=c=>({x:clamp104(c.x*step,0,scene.width),y:clamp104(c.y*step,0,scene.height)});
    const s=toCell(start), g=toCell(end), sk=keyCell(s.x,s.y), gk=keyCell(g.x,g.y);
    const open=new Map([[sk,{...s,g:0,f:dist(s,g)}]]), came=new Map(), score=new Map([[sk,0]]);
    const dirs=[[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,Math.SQRT2],[-1,1,Math.SQRT2],[1,-1,Math.SQRT2],[-1,-1,Math.SQRT2]];
    let loops=0;
    while(open.size && loops++<18000){
      let currentKey='',current=null;
      for(const [k,v] of open){ if(!current || v.f<current.f){current=v;currentKey=k;} }
      open.delete(currentKey);
      if(currentKey===gk){
        const cells=[g]; let k=gk;
        while(came.has(k)){ k=came.get(k); const [x,y]=k.split(':').map(Number); cells.push({x,y}); }
        cells.reverse();
        const points=cells.map(toPoint); points[0]={...start}; points[points.length-1]={...end};
        return simplifyPath(points);
      }
      for(const [dx,dy,cost] of dirs){
        const nx=current.x+dx,ny=current.y+dy;if(nx<0||ny<0||nx>=cols||ny>=rows)continue;
        const nk=keyCell(nx,ny), point=toPoint({x:nx,y:ny}),currentPoint=toPoint(current);
        if(movementSegmentBlocked(scene,currentPoint,point,tokenId,clearance))continue;
        if(dx && dy){
          const p1=toPoint({x:current.x+dx,y:current.y}),p2=toPoint({x:current.x,y:current.y+dy});
          if(movementBlockedAt(scene,p1.x,p1.y,tokenId,clearance)||movementBlockedAt(scene,p2.x,p2.y,tokenId,clearance))continue;
        }
        const tentative=(score.get(currentKey)??Infinity)+cost*step;
        if(tentative >= (score.get(nk)??Infinity))continue;
        came.set(nk,currentKey);score.set(nk,tentative);
        open.set(nk,{x:nx,y:ny,g:tentative,f:tentative+Math.hypot(nx-g.x,ny-g.y)*step});
      }
    }
    return null;
  }
  function simplifyPath(points) {
    if(points.length<3)return points;
    const out=[points[0]];
    for(let i=1;i<points.length-1;i++){
      const a=out[out.length-1],b=points[i],c=points[i+1];
      const abx=b.x-a.x,aby=b.y-a.y,bcx=c.x-b.x,bcy=c.y-b.y;
      if(Math.abs(abx*bcy-aby*bcx)>.001)out.push(b);
    }
    out.push(points[points.length-1]);return out;
  }
  function pathLength(points){let total=0;for(let i=1;i<points.length;i++)total+=dist(points[i-1],points[i]);return total;}
  function truncatePath(points,maxLen){
    if(maxLen<=0)return {points:[points[0]],limited:true,end:points[0]};
    let used=0,out=[points[0]];
    for(let i=1;i<points.length;i++){
      const seg=dist(points[i-1],points[i]);
      if(used+seg<=maxLen+.0001){out.push(points[i]);used+=seg;continue;}
      const remain=Math.max(0,maxLen-used),t=seg?remain/seg:0;
      const end={x:points[i-1].x+(points[i].x-points[i-1].x)*t,y:points[i-1].y+(points[i].y-points[i-1].y)*t};
      out.push(end);return {points:out,limited:true,end,length:maxLen};
    }
    return {points:out,limited:false,end:out[out.length-1],length:used};
  }

  const HEX_SIDE_V107 = .42;
  function hexMetrics107(){
    const side=HEX_SIDE_V107, hexH=Math.sqrt(3)*side;
    return {side,hexH,stepX:side*1.5,tokenSize:hexH*.90};
  }
  function nearestHexCenter107(scene,point={x:0,y:0}){const n=nearestHexNode108(scene,point);return {x:n.x,y:n.y};}
  function hexStepDistance109(){return hexMetrics107().hexH;}
  function oddQToCube109(node){const q=num(node?.col,0),row=num(node?.row,0),r=row-(q-(q&1))/2;return{x:q,z:r,y:-q-r};}
  function cubeToOddQ109(cube){const col=Math.round(num(cube?.x,0)),z=Math.round(num(cube?.z,0)),row=Math.round(z+(col-(col&1))/2);return{col,row};}
  function cubeRound109(c){let rx=Math.round(c.x),ry=Math.round(c.y),rz=Math.round(c.z);const dx=Math.abs(rx-c.x),dy=Math.abs(ry-c.y),dz=Math.abs(rz-c.z);if(dx>dy&&dx>dz)rx=-ry-rz;else if(dy>dz)ry=-rx-rz;else rz=-rx-ry;return{x:rx,y:ry,z:rz};}
  function hexDistanceNodes109(a,b){const ac=oddQToCube109(a),bc=oddQToCube109(b);return Math.max(Math.abs(ac.x-bc.x),Math.abs(ac.y-bc.y),Math.abs(ac.z-bc.z));}
  function hexDistancePoints109(scene,a,b){return hexDistanceNodes109(nearestHexNode108(scene,a),nearestHexNode108(scene,b));}
  function hexEndpointAtRange109(scene,start,target,maxHexes){
    const s=nearestHexNode108(scene,start),g=nearestHexNode108(scene,target),distance=hexDistanceNodes109(s,g),limit=Math.max(0,Math.floor(num(maxHexes,0)+1e-6));
    if(distance<=limit)return{x:g.x,y:g.y,node:g,distance,limited:false};
    if(limit<=0)return{x:s.x,y:s.y,node:s,distance,limited:distance>0};
    const sc=oddQToCube109(s),gc=oddQToCube109(g),t=limit/Math.max(1,distance),rounded=cubeRound109({x:sc.x+(gc.x-sc.x)*t,y:sc.y+(gc.y-sc.y)*t,z:sc.z+(gc.z-sc.z)*t}),off=cubeToOddQ109(rounded),node=hexNode108(scene,off.col,off.row)||s;
    return{x:node.x,y:node.y,node,distance,limited:true};
  }
  function hexLabel109(value){const n=Math.max(0,Math.round(num(value,0)));return `${n} ${n===1?'гекс':'гексов'}`;}

  function playerVisionSources112(scene,runtime){
    return window.GRPGCombatVisionV225.sources(scene,{...runtime,tokens:list(runtime?.tokens).map(token=>({...token,droneShareVision225:droneShareVision225(token)}))}).map(token=>({token,origin:centerOf(token),radius:Math.max(0,Math.floor(tokenVisionCells(token,scene)+1e-6))}));
  }
  function visibleHexCells112(scene,runtime,sources=playerVisionSources112(scene,runtime),readBlockers){
    const cells=new Map();
    for(const src of sources){
      const center=nearestHexNode108(scene,src.origin),cc=oddQToCube109(center),radius=src.radius;
      for(let dx=-radius;dx<=radius;dx++){
        const yMin=Math.max(-radius,-dx-radius),yMax=Math.min(radius,-dx+radius);
        for(let dy=yMin;dy<=yMax;dy++){
          const dz=-dx-dy,cube={x:cc.x+dx,y:cc.y+dy,z:cc.z+dz},off=cubeToOddQ109(cube),node=hexNode108(scene,off.col,off.row);
          if(!node)continue;
          if((node.col!==center.col||node.row!==center.row)&&sightSegmentBlocked105(scene,src.origin,node,[src.token.id],readBlockers))continue;
          cells.set(`${node.col}:${node.row}`,node);
        }
      }
    }
    return [...cells.values()];
  }
  function visionBoundarySegments112(scene,runtime){
    const {side}=hexMetrics107(),edges=new Map();
    for(const cell of visibleHexCells112(scene,runtime)){
      const pts=[];for(let i=0;i<6;i++){const a=Math.PI/3*i;pts.push({x:cell.x+side*Math.cos(a),y:cell.y+side*Math.sin(a)});}
      for(let i=0;i<6;i++){const a=pts[i],b=pts[(i+1)%6],ka=`${a.x.toFixed(3)},${a.y.toFixed(3)}`,kb=`${b.x.toFixed(3)},${b.y.toFixed(3)}`,key=ka<kb?`${ka}|${kb}`:`${kb}|${ka}`;if(edges.has(key))edges.delete(key);else edges.set(key,{a,b});}
    }
    return [...edges.values()];
  }
  function visionOverlayMarkup112(...args) {
    return measureDiagnostic('combat.vision', () => visionOverlayMarkup112DiagnosticBase(...args));
  }
  function visionOverlayMarkup112DiagnosticBase(scene,runtime){
    if(scene.fogMode!=='objects')return '';
    const segs=visionBoundarySegments112(scene,runtime);if(!segs.length)return '';
    return `<svg class="scene-vision-boundary-v112" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none" aria-hidden="true">${segs.map(e=>`<line x1="${e.a.x}" y1="${e.a.y}" x2="${e.b.x}" y2="${e.b.y}"/>`).join('')}</svg>`;
  }

  function unitSource184(token){
    return token.playerId?(App.state?.users?.[token.playerId]||PLAYER_TEMPLATES[token.playerId]):token.npcId?NPCS[token.npcId]:token.faunaId?FAUNA[token.faunaId]:token.equipmentItemId?EQUIPMENT[token.equipmentItemId]:null;
  }
  function fitTokenToHex107(token,scene,center=null){
    if(!token||!scene)return token;
    const source=unitSource184(token),point=center||centerOf(token);
    if(center&&dist(point,centerOf(token))>.001)clearStance229(token);
    token.unitSize=window.GRPGUnitSizeV184.normalize(source?source.unitSize:token.unitSize);
    window.GRPGUnitSizeV184.fit(token,scene,point);return token;
  }
  function syncUnitSizes184(scene,runtime){
    for(const token of list(runtime?.tokens)){
      const source=unitSource184(token),size=window.GRPGUnitSizeV184.normalize(source?source.unitSize:token.unitSize);
      if(!token.footprintV184||token.unitSize!==size)fitTokenToHex107(token,scene,centerOf(token));
    }
  }
  function nearestHexNode108(scene,point={x:0,y:0}){
    const w=Math.max(1,num(scene?.width,20)),h=Math.max(1,num(scene?.height,12));
    const {side,hexH,stepX,tokenSize}=hexMetrics107();
    const approx=Math.round((num(point.x)-side)/stepX);let best=null,bestD=Infinity;
    for(let col=Math.max(0,approx-3);col<=approx+3;col++){
      const cx=side+col*stepX;if(cx<tokenSize/2||cx>w-tokenSize/2)continue;
      const base=hexH/2+(col%2)*hexH/2,row0=Math.round((num(point.y)-base)/hexH);
      for(let row=Math.max(0,row0-3);row<=row0+3;row++){
        const cy=base+row*hexH;if(cy<tokenSize/2||cy>h-tokenSize/2)continue;
        const d=(cx-num(point.x))**2+(cy-num(point.y))**2;if(d<bestD){bestD=d;best={col,row,x:cx,y:cy};}
      }
    }
    return best||{col:0,row:0,x:side,y:hexH/2};
  }
  function hexNode108(scene,col,row){
    const {side,hexH,stepX,tokenSize}=hexMetrics107(),w=Math.max(1,num(scene?.width,20)),h=Math.max(1,num(scene?.height,12));
    const x=side+col*stepX,y=hexH/2+(col%2)*hexH/2+row*hexH;
    if(col<0||row<0||x<tokenSize/2||x>w-tokenSize/2||y<tokenSize/2||y>h-tokenSize/2)return null;
    return {col,row,x,y};
  }
  function hexNeighbours108(scene,node){
    const even=(node.col%2)===0;
    const offsets=even?[[1,-1],[1,0],[0,-1],[0,1],[-1,-1],[-1,0]]:[[1,0],[1,1],[0,-1],[0,1],[-1,0],[-1,1]];
    return offsets.map(([dc,dr])=>hexNode108(scene,node.col+dc,node.row+dr)).filter(Boolean);
  }
  function terrainCostAt122(scene,point){
    return list(scene?.assets).some(asset=>asset?.difficultTerrain&&pointInAssetAlpha110(asset,num(point?.x),num(point?.y),0))?2:1;
  }
  function findHexPath108(...args) {
    return measureDiagnostic('combat.pathfinding', () => findHexPath108DiagnosticBase(...args));
  }
  function findHexPath108DiagnosticBase(scene,start,end,tokenId='',returnOwner=null){
    const s=nearestHexNode108(scene,start),g=nearestHexNode108(scene,end),runtime=Combat.getRuntime(scene.id),moving=list(runtime?.tokens).find(t=>t.id===tokenId);
    const clearance=moving?hexMetrics107().tokenSize*.18:.04;
    if(!returnOwner&&movementBlockedAt(scene,g.x,g.y,tokenId,clearance))return null;
    const key=n=>`${n.col}:${n.row}`,sk=key(s),gk=key(g),open=new Map([[sk,{...s,f:0}]]),came=new Map(),score=new Map([[sk,0]]);
    const terrainCosts=new Map(),step=hexMetrics107().hexH;
    const pathContext={
      moving,
      tokens:list(runtime?.tokens).filter(token=>token.blockMovement&&token.id!==tokenId),
      assets:list(scene.assets).filter(asset=>asset.blockMovement),
      zones:list(scene.templates).filter(zone=>zone.blockMovement)
    };
    let loops=0;
    while(open.size&&loops++<12000){
      let ck='',cur=null;for(const [k,v] of open){if(!cur||v.f<cur.f){ck=k;cur=v;}}open.delete(ck);
      if(returnOwner?canReachDroneOwner231(moving,returnOwner,cur,scene)&&!movementBlockedAt(scene,cur.x,cur.y,tokenId,clearance):ck===gk){const out=[cur];let k=ck;while(came.has(k)){k=came.get(k);const [c,r]=k.split(':').map(Number);const n=hexNode108(scene,c,r);if(n)out.push(n);}out.reverse();return out.map(n=>({x:n.x,y:n.y}));}
      for(const n of hexNeighbours108(scene,cur)){
        const nk=key(n),base=score.get(ck)??Infinity;
        if(base+1>=(score.get(nk)??Infinity))continue;
        if(movementSegmentBlocked(scene,cur,n,tokenId,clearance,true,pathContext))continue;
        if(!terrainCosts.has(nk))terrainCosts.set(nk,terrainCostAt122(scene,n));
        const tent=base+terrainCosts.get(nk);if(tent>=(score.get(nk)??Infinity))continue;
        came.set(nk,ck);score.set(nk,tent);const heuristic=returnOwner?Math.max(0,window.GRPGUnitSizeV184.distance(moving,returnOwner,n)-1):dist(n,g)/Math.max(.001,step);open.set(nk,{...n,f:tent+heuristic});
      }
    }
    return null;
  }
  function truncateHexPath108(path,maxCells,moverId=''){
    const scene=Combat.getScene(),maxCost=maxCells===Infinity?Infinity:Math.max(0,Math.floor(num(maxCells,0)+1e-6));let cost=0,used=0;
    const mover=moverId?tokenById119(moverId):null;
    for(let index=1;index<path.length;index++){const next=movementStepCost312(scene,path[index],mover);if(cost+next>maxCost)break;cost+=next;used=index;}
    while(used>0&&moverId&&movementBlockedAt(scene,path[used].x,path[used].y,moverId,hexMetrics107().tokenSize*.18)){
      cost-=movementStepCost312(scene,path[used],mover);used--;
    }
    const points=path.slice(0,used+1),steps=Math.max(0,path.length-1);
    return {points,steps:used,cost,limited:used<steps,end:points[points.length-1]||path[0]};
  }
  function canMechanicalMove108(token){
    if(!token||token.dead229||num(token.hpCurrent)<=0||restriction312(token,'no_movement'))return false;const conditions204=conditionStateV138(token);if(token.aberrationControl287?.rootUntil>=num(token.ownTurnV199)||conditions204.stunned||conditions204.unconscious||conditions204.dying||conditions204.grappled)return false;
    if(withdrawn194(token))return false;
    if(!activeMap193())return false;
    if(isTurretToken129(token))return false;
    if(!inBattle191())return Boolean(token&&!token.locked&&Combat.isDm?.()&&num(token.hpCurrent)>0);
    if(!token||token.locked||!Combat.isDm?.())return false;
    if(isControlledDevice200(token))return window.GRPGCombatDevicesV200.movementAllowed(token,activeDroneCommand129(token));
    const runtime=Combat.getRuntime?.();if(!runtime)return false;
    const order=list(runtime.initiativeOrder);if(!order.length)return true;
    const current=runtime.tokens.find(t=>t.id===order[Math.max(0,Math.min(order.length-1,num(runtime.turnIndex,0)))])||null;
    return !current||current.id===token.id;
  }

  function objectStyle(obj,scene,z=20){return `left:${(num(obj.x)/scene.width*100).toFixed(4)}%;top:${(num(obj.y)/scene.height*100).toFixed(4)}%;width:${(num(obj.w,1)/scene.width*100).toFixed(4)}%;height:${(num(obj.h,1)/scene.height*100).toFixed(4)}%;transform:rotate(${obj.footprintV184?0:num(obj.rotation)}deg);z-index:${num(obj.z,z)};`;}
  function tokenMarkup(token, scene, currentId='') {
    const selected=Combat.selectedObject?.kind==='token'&&Combat.selectedObject?.id===token.id;
    const hp=clamp104(num(token.hpCurrent)/Math.max(1,num(token.hpMax,1))*100,0,100);
    const fallback=(String(token.name||'•').trim().split(/\s+/).slice(0,2).map(v=>v[0]||'').join('').toUpperCase()||'•');
    const searchable=Boolean(token.npcId)&&num(token.hpCurrent,0)<=0;
    const searched=Boolean(token.lootStateV118?.searched);
    return `<button class="combat-object combat-token scene-token-v104 ${window.GRPGUnitSizeV184.info(token.unitSize).count>1?'unit-sized-v184':''} ${withdrawn194(token)?'is-withdrawn-v194':''} ${selected?'selected':''} ${currentId===token.id?'turn':''} ${searchable?'is-searchable-v118':''} ${searched?'is-searched-v118':''} ${token.proneV122?'is-prone-v122':''}" type="button" data-scene-kind-v104="token" data-scene-id-v104="${html(token.id)}" style="${objectStyle(token,scene,40)}--token-accent:${html(factionColor(token)||'#7df9ff')};">
      ${window.GRPGUnitSizeV184.svg(token)}${token.image?`<img src="${html(token.image)}" alt="" style="rotate:${num(token.rotation)}deg" decoding="async" draggable="false"/>`:`<span class="combat-token-fallback" style="rotate:${num(token.rotation)}deg">${html(fallback)}</span>`}<span class="combat-token-name">${html(token.name)}</span>${list(token.timedModifiersV122).length?`<span class="scene-token-effects-v122" title="${html(token.timedModifiersV122.map(row=>`${row.name}: ${row.remainingTurns}`).join('\n'))}">${token.timedModifiersV122.length}</span>`:''}${token.proneV122?`<span class="scene-token-prone-v122">ЛЕЖИТ</span>`:''}${searchable?`<span class="scene-token-loot-v118" data-scene-search-v118="${html(token.id)}" role="button" title="${searched?'Показать найденный лут':'Обыскать NPC'}">${searched?'✓':'⌕'}</span>`:''}<span class="combat-token-hp"><i style="width:${hp}%"></i></span></button>`;
  }
  function assetMarkup(asset,scene){
    const selected=Combat.selectedObject?.kind==='asset'&&Combat.selectedObject?.id===asset.id,cover=normalizeCoverType120(asset.coverType);
    const coverLabel={weak:'СЛАБОЕ',partial:'ЧАСТИЧНОЕ',good:'ХОРОШЕЕ',total:'ПОЛНОЕ',concealment:'МАСКИРОВКА'}[cover]||'',badges=[coverLabel,asset.difficultTerrain?'ТРУДНАЯ МЕСТНОСТЬ':''].filter(Boolean).join(' · ');
    return `<button class="combat-object combat-asset scene-asset-v104 ${selected?'selected':''} cover-${html(cover)} ${asset.difficultTerrain?'difficult-terrain-v122':''}" type="button" data-scene-kind-v104="asset" data-scene-id-v104="${html(asset.id)}" data-cover-type-v120="${html(cover)}" style="${objectStyle(asset,scene,10)}opacity:${clamp104(asset.opacity??1,.05,1)};">${asset.image?`<img src="${html(asset.image)}" alt="" draggable="false"/>`:`<span>◫</span>`}${badges?`<span class="scene-cover-badge-v120">${badges}</span>`:''}${asset.label?`<span class="combat-object-label">${html(asset.label)}</span>`:''}${selected&&!asset.locked&&local.ui.action==='select'?`<span class="asset-transform-v133 asset-rotate-v133" data-asset-transform-v133="rotate" title="Перетащите для поворота; Shift — шаг 15°">↻</span>${['nw','ne','sw','se'].map(c=>`<span class="asset-transform-v133 asset-resize-v133 ${c}" data-asset-transform-v133="${c}" title="Перетащите для размера; Shift — сохранить пропорции"></span>`).join('')}`:''}</button>`;
  }
  function elevationOptions233(value){
    return [-3,-2,-1,0,1,2,3].map(level=>`<option value="${level}" ${level===value?'selected':''}>${level>0?'+':''}${level}</option>`).join('');
  }
  async function chooseElevation233(){
    const level=await combatModal119({title:'Зона высоты',subtitle:'Выберите этаж, затем обведите область на карте. У гекса внутри контура изменится этаж.',body:`<label class="field">Этаж<select class="select" name="elevation233">${elevationOptions233(local.ui.elevation233??1)}</select></label>`,confirm:'РИСОВАТЬ',decline:'ОТМЕНИТЬ',read:form=>Number(form.elements.elevation233.value)});
    if(level===null)return;
    local.ui.elevation233=level;local.ui.action='height';local.preview=null;
  }
  function zoneMarkup(zone,scene){
    const selected=Combat.selectedObject?.kind==='zone'&&Combat.selectedObject?.id===zone.id;
    if(['wall','polygon'].includes(zone.shape)&&zone.points?.length>1){
      const points=zone.points.map(p=>`${p.x},${p.y}`).join(' '), color=html(zone.color||'rgba(255,190,92,.75)');
      const handle=selected?`<span class="scene-zone-resize-handle-v107 scene-zone-resize-absolute-v107" data-zone-resize-v107="${html(zone.id)}" style="left:${((num(zone.x)+num(zone.w,1))/scene.width*100).toFixed(4)}%;top:${((num(zone.y)+num(zone.h,1))/scene.height*100).toFixed(4)}%" title="Изменить размер зоны"></span>`:'';
      if(zone.shape==='polygon') return `<svg class="scene-zone-vector-wrap-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polygon class="scene-polygon-v104 ${selected?'selected':''}" data-scene-kind-v104="zone" data-scene-id-v104="${html(zone.id)}" points="${points}" style="--zone-color:${color}">${zone.elevation233==null?'':`<title>Этаж ${zone.elevation233}</title>`}</polygon>${zone.elevation233==null?'':`<text class="scene-elevation-label-v233" x="${zone.x+zone.w/2}" y="${zone.y+zone.h/2}">Этаж ${zone.elevation233>0?'+':''}${zone.elevation233}</text>`}</svg>${handle}`;
      return `<svg class="scene-zone-vector-wrap-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polyline class="scene-wall-v104 ${selected?'selected':''}" data-scene-kind-v104="zone" data-scene-id-v104="${html(zone.id)}" points="${points}" style="--zone-color:${color};stroke-width:${num(zone.thickness,.18)}"/></svg>${handle}`;
    }
    return `<button class="combat-object combat-template scene-zone-v104 shape-${html(zone.shape||'circle')} ${selected?'selected':''}" type="button" data-scene-kind-v104="zone" data-scene-id-v104="${html(zone.id)}" style="${objectStyle(zone,scene,25)}--template-color:${html(zone.color||'rgba(255,190,92,.35)')};">${zone.label?`<span class="combat-template-label">${html(zone.label)}</span>`:''}${selected?`<span class="scene-zone-resize-handle-v107" data-zone-resize-v107="${html(zone.id)}" title="Изменить размер зоны"></span>`:''}</button>`;
  }
  function previewMarkup(scene) {
    const p=local.preview;if(!p)return '';
    if(p.kind==='route'){
      const points=list(p.points).map(v=>`${v.x},${v.y}`).join(' '), end=p.end||p.points?.[p.points.length-1];
      return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polyline class="scene-route-v104 ${p.limited?'limited':''} ${p.blocked?'blocked':''}" points="${points}"/>${p.limited&&end?`<g class="scene-route-cross-v104" transform="translate(${end.x} ${end.y})"><path d="M-.28-.28 L.28.28 M.28-.28 L-.28.28"/></g>`:''}</svg><div class="scene-measure-label-v104">${html(p.label||'')}</div>`;
    }
    if(p.kind==='measure' || p.kind==='circle' || p.kind==='cone'){
      const a=p.start,b=p.end,r=Math.max(0,num(p.radius,dist(a,b))), label=p.label||hexLabel109(p.hexes??hexDistancePoints109(scene,a,b));
      if(p.kind==='circle') return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><circle class="scene-measure-shape-v104" cx="${a.x}" cy="${a.y}" r="${r}"/></svg><div class="scene-measure-label-v104">${html(label)}</div>`;
      if(p.kind==='cone'){
        const ang=Math.atan2(b.y-a.y,b.x-a.x), spread=Math.PI/6;
        const p1={x:a.x+Math.cos(ang-spread)*r,y:a.y+Math.sin(ang-spread)*r},p2={x:a.x+Math.cos(ang+spread)*r,y:a.y+Math.sin(ang+spread)*r};
        return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><path class="scene-measure-shape-v104" d="M ${a.x} ${a.y} L ${p1.x} ${p1.y} A ${r} ${r} 0 0 1 ${p2.x} ${p2.y} Z"/></svg><div class="scene-measure-label-v104">${html(label)}</div>`;
      }
      return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><line class="scene-measure-line-v104" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/><circle class="scene-measure-dot-v104" cx="${b.x}" cy="${b.y}" r=".12"/></svg><div class="scene-measure-label-v104">${html(label)}</div>`;
    }
    if(p.kind==='grenade'){
      const a=p.start||{},end=p.end||{},r=Math.max(0,num(p.radius,0));
      return `<svg class="scene-preview-svg-v104 scene-grenade-preview-v105" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><line class="scene-measure-line-v104 ${p.limited?'limited':''}" x1="${a.x}" y1="${a.y}" x2="${end.x}" y2="${end.y}"/><circle class="scene-grenade-zone-v105" cx="${end.x}" cy="${end.y}" r="${r}"/>${p.limited?`<g class="scene-route-cross-v104" transform="translate(${end.x} ${end.y})"><path d="M-.28-.28 L.28.28 M.28-.28 L-.28.28"/></g>`:''}</svg><div class="scene-measure-label-v104">${html(p.label||'')}</div>`;
    }
    if(p.kind==='wall'&&p.points?.length>1) return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polyline class="scene-wall-preview-v104" points="${p.points.map(v=>`${v.x},${v.y}`).join(' ')}"/></svg>`;
    if(p.kind==='area'&&p.points?.length>1) return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polygon class="scene-area-preview-v104" points="${p.points.map(v=>`${v.x},${v.y}`).join(' ')}"/></svg>`;
    return '';
  }
  // v1.0.108: camera is session-runtime state. Rendering, snapping, initiative and persistence may read it but never move it.
  function cameraState108(sceneId=Combat.getSceneIdForView?.()){
    const key=String(sceneId||'').trim()||'__default';
    if(!local.cameraRuntime || typeof local.cameraRuntime!=='object')local.cameraRuntime=Object.create(null);
    if(!local.cameraRuntime[key]){
      const saved=local.store?.cameraByScene?.[key]||{};
      local.cameraRuntime[key]={zoom:window.GRPGCombatPresentationV227.zoom(saved.zoom??1),panX:num(saved.panX,0),panY:num(saved.panY,0)};
    }
    const view=local.cameraRuntime[key];
    view.zoom=window.GRPGCombatPresentationV227.zoom(view.zoom);view.panX=num(view.panX,0);view.panY=num(view.panY,0);
    return view;
  }
  // Keep cursor-anchored zoom and panning without imposing an upper zoom limit.
  Combat.clampViewState=function(view,viewportEl){
    if(!view)return {zoom:1,panX:0,panY:0};
    const metrics=this.getBoardMetrics(viewportEl),zoom=window.GRPGCombatPresentationV227.zoom(view.zoom);
    const width=Math.max(1,num(metrics.boardWidth||metrics.viewportWidth,1)),height=Math.max(1,num(metrics.boardHeight||metrics.viewportHeight,1));
    const extent=Math.max(.18,(zoom-1)*.62+.18);
    Object.assign(view,{zoom,panX:clamp104(view.panX,-width*extent,width*extent),panY:clamp104(view.panY,-height*extent,height*extent),viewportWidth:metrics.viewportWidth,viewportHeight:metrics.viewportHeight,boardWidth:width,boardHeight:height});
    return view;
  };
  Combat.handleViewWheel=function(event,viewportEl=document.getElementById('combat-stage-viewport')){
    const sceneId=this.getSceneIdForView(),viewport=viewportEl||document.getElementById('combat-stage-viewport');
    if(!sceneId||!viewport)return;
    event.preventDefault();this.syncViewportBoardFrame(this.getScene(),viewport);
    const view=this.getViewState(sceneId),frame=document.getElementById('combat-stage-board-frame'),rect=(frame||viewport).getBoundingClientRect();
    const previous=window.GRPGCombatPresentationV227.zoom(view.zoom),candidate=previous*(event.deltaY<0?1.12:.89);
    if(!Number.isFinite(candidate))return;
    const next=window.GRPGCombatPresentationV227.zoom(candidate),ratio=next/previous;
    if(Math.abs(next-previous)<.0001)return;
    view.panX-= (event.clientX-rect.left-rect.width/2-view.panX)*(ratio-1);
    view.panY-= (event.clientY-rect.top-rect.height/2-view.panY)*(ratio-1);
    view.zoom=next;this.clampViewState(view,viewport);this.applyViewTransform(viewport);this.queueViewStateSave(sceneId);
  };
  Combat.getViewState=function(sceneId=this.getSceneIdForView?.()){return cameraState108(sceneId);};
  Combat.getViewTransform=function(sceneId=this.getSceneIdForView?.()){
    const view=cameraState108(sceneId);
    return `translate(${num(view.panX,0).toFixed(1)}px, ${num(view.panY,0).toFixed(1)}px) scale(${window.GRPGCombatPresentationV227.zoom(view.zoom).toFixed(3)})`;
  };
  Combat.applyViewTransform=function(viewportEl=document.getElementById('combat-stage-viewport')){
    const stage=document.getElementById('combat-stage'),viewport=viewportEl||document.getElementById('combat-stage-viewport');
    if(!stage||!viewport)return;
    const sceneId=this.getSceneIdForView?.(),view=cameraState108(sceneId),metrics=this.getBoardMetrics?.(viewport)||{};
    view.viewportWidth=num(metrics.viewportWidth,viewport.clientWidth||0);view.viewportHeight=num(metrics.viewportHeight,viewport.clientHeight||0);view.boardWidth=num(metrics.boardWidth,0);view.boardHeight=num(metrics.boardHeight,0);
    stage.style.transform=this.getViewTransform(sceneId);
    const scene=this.getScene();
    if(scene)stage.style.setProperty('--scene-grid-stroke-v232',window.GRPGUnitSizeV184.gridStroke(scene.width,scene.height,view.boardWidth,view.boardHeight,window.GRPGCombatPresentationV227.zoom(view.zoom)));
    viewport.classList.toggle('is-panning',Boolean(this.viewDragState));
    if(sceneId)this.queuePlayerDisplayMirrorUpdate?.(sceneId);
  };
  Combat.queueViewStateSave=function(sceneId=this.getSceneIdForView?.()){
    const key=String(sceneId||'').trim()||'__default',view=cameraState108(key);
    if(local.store){local.store.cameraByScene=local.store.cameraByScene||{};local.store.cameraByScene[key]=clone(view);}
    clearTimeout(this._viewStateSaveTimer);
    this._viewStateSaveTimer=setTimeout(()=>{queueStoreSave();this.queuePlayerDisplayMirrorUpdate?.(key);},90);
  };
  Combat.resetViewState=function(sceneId=this.getSceneIdForView?.(),options={}){
    const view=cameraState108(sceneId);view.zoom=1;view.panX=0;view.panY=0;
    this.applyViewTransform?.();
    if(options.persist!==false)this.queueViewStateSave?.(sceneId);
    if(options.render===true)this.render?.();
  };

  function renderBoard104(scene,runtime,tactical226=false){
    const current=Combat.getCurrentTurnToken?.();
    const camera=Combat.getViewTransform?.(scene.id, document.getElementById('combat-stage-viewport')) || 'translate(0px,0px) scale(1)';
    return `<div class="scene-board-shell-v104">
      <div class="combat-stage-viewport scene-stage-viewport-v104" id="combat-stage-viewport"><div id="combat-stage-board-frame" class="scene-board-frame-v104"><div class="combat-stage scene-stage-v104" id="combat-stage" data-scene-id="${html(scene.id)}" style="--combat-cols:${scene.width};--combat-rows:${scene.height};background:${html(scene.backgroundColor)};transform:${camera};">
        <div class="combat-stage-bg" style="${scene.backgroundImage?`background-image:url('${html(scene.backgroundImage)}');`:''}"></div>${window.GRPGUnitSizeV184.gridSvg(scene.width,scene.height)}
        <div class="combat-stage-layer combat-assets-layer">${list(scene.assets).map(a=>assetMarkup(a,scene)).join('')}</div>
        <div class="combat-stage-layer combat-templates-layer">${list(scene.templates).map(z=>zoneMarkup(z,scene)).join('')}${thinkerZoneModels125(runtime,scene).map(z=>thinkerMarkup125(z,scene)).join('')}</div>
        <div class="combat-stage-layer combat-tokens-layer">${list(runtime.tokens).map(t=>tokenMarkup(t,scene,current?.id||'')).join('')}</div>
        ${visionOverlayMarkup112(scene,runtime)}
        <div class="scene-preview-layer-v104">${previewMarkup(scene)}</div>
      </div></div>
      ${renderSelectedUnit104(scene)}</div>
      ${!tactical226&&inBattle191(scene)&&local.ui.initiativeOpen?renderInitiativePanel112(runtime):''}
      ${tactical226?'':`<div class="scene-command-deck-v118">
        <div class="scene-measurebar-v118"><span class="scene-bar-label-v118">ИНСТРУМЕНТЫ</span>${actionButton('select','ВЫБОР')}${actionButton('pan','РУКА')}${actionButton('measure','ЛИНЕЙКА')}${actionButton('circle','КРУГ')}${actionButton('cone','КОНУС')}${actionButton('wall','СТЕНА')}${actionButton('area','ОБЛАСТЬ')}${actionButton('height','ВЫСОТА')}<button class="ghost" type="button" data-scene-action-v104="clear">ОЧИСТИТЬ</button></div>
        <div class="scene-actionbar-v104 scene-character-actions-v118"><span class="scene-bar-label-v118">ДЕЙСТВИЯ</span>${actionButton('move','ДВИЖЕНИЕ')}${renderPostureAction128()}${renderDash198()}${actionButton('attack','АТАКА')}${actionButton('grenade','ГРАНАТА')}${renderDisengageAction122()}${renderReloadAction120()}${renderMalfunctionAction122()}${renderBurstFinish122()}${renderSearchAction118()}${renderForgeAction287()}${renderUnbind287()}${renderActiveSkills118()}${renderActiveEquipment129()}${renderDeviceActions129()}${renderActionEquipment105(scene,runtime)}<button class="ghost ${local.ui.initiativeOpen?'active':''}" id="scene-initiative-toggle-v112" type="button">ПОРЯДОК</button><span class="scene-action-spacer-v104"></span><span class="scene-round-v104">${inBattle191(scene)?'Раунд '+Math.max(1,num(runtime.round,1)):'Без инициативы'}</span><button class="primary" id="scene-next-turn-v104" type="button" ${!inBattle191(scene)||operationReason191()?'disabled':''}>СЛЕДУЮЩИЙ ХОД</button></div>
      </div>`}
    </div>`;
  }
  function renderInitiativePanel112(runtime){
    const order=list(runtime?.initiativeOrder),tokens=new Map(list(runtime?.tokens).map(t=>[t.id,t])),turn=Math.max(0,Math.min(order.length-1,num(runtime?.turnIndex,0)));
    if(!order.length)return `<div class="scene-initiative-panel-v112"><span>Инициатива ещё не задана.</span></div>`;
    return `<div class="scene-initiative-panel-v112"><b>ПОРЯДОК ИНИЦИАТИВЫ</b>${order.map((id,i)=>{const t=tokens.get(id);if(!t)return'';return `<span class="${i===turn?'active':''}"><i>${i+1}</i>${html(t.name||'Юнит')}<small>${num(t.initiative,0)}</small></span>`;}).join('')}</div>`;
  }
  function actionButton(id,label){const token=selectedToken104(),blocked=isControlledDevice200(token)&&inBattle191()&&(id==='move'&&!canMechanicalMove108(token)||id==='attack'&&!canCombatAct129(token)||id==='grenade');return `<button class="secondary ${local.ui.action===id?'active':''}" type="button" data-scene-action-v104="${id}" ${blocked?'disabled title="Нет подходящей команды оператора"':''}>${label}</button>`;}
  function reloadAvailability120(token=selectedToken104()){
    const weapon=weaponForToken105(token);
    if(!token)return{enabled:false,reason:'Сначала выберите действующего юнита'};
    if(!canCombatAct129(token))return{enabled:false,reason:'Участник сейчас не может действовать',token,weapon};
    if(isControlledDevice200(token)&&!canCombatAct129(token))return{enabled:false,reason:'Нет сложной команды с доступной операцией',token,weapon};
    if(!weapon)return{enabled:false,reason:'У юнита нет выбранного оружия'};
    if(token.burstStateV122)return{enabled:false,reason:'Сначала завершите скорострельную очередь',token,weapon};
    if(token.weaponMalfunctionsV122?.[weapon.id])return{enabled:false,reason:'Сначала устраните отказ оружия',token,weapon};
    const magazine=magazineState118(token,weapon);
    if(!magazine.size)return{enabled:false,reason:'Выбранное оружие не использует магазин',token,weapon,magazine};
    if(actionSpent191(token))return{enabled:false,reason:'Обычное действие уже потрачено',token,weapon,magazine};
    if(jamState258(token,weapon)?.jammed)return{enabled:true,reason:'Перезарядить заклинившее оружие',token,weapon,magazine};
    if(magazine.loaded>=magazine.size)return{enabled:false,reason:'Магазин уже полон',token,weapon,magazine};
    const reserve=reserveAmmo118(token,weapon,magazine);
    if(!reserve.compatible.length||reserve.compatible.every(row=>row.ownedQty<=0))return{enabled:false,reason:'В инвентаре нет совместимых патронов',token,weapon,magazine,reserve};
    return{enabled:true,reason:`Перезарядить ${weapon.name||'оружие'}`,token,weapon,magazine,reserve};
  }
  function renderReloadAction120(){
    const state=reloadAvailability120();
    return `<button class="secondary scene-reload-action-v120" type="button" data-scene-reload-v118 ${state.enabled?'':'disabled'} title="${html(state.reason)}">ПЕРЕЗАРЯДКА</button>`;
  }
  function renderDisengageAction122(){const token=selectedToken104(),enabled=Boolean(token&&Combat.canActWithToken?.(token)&&!actionSpent191(token)&&!token.disengagedV122&&!token.burstStateV122);return `<button class="secondary" type="button" data-scene-disengage-v122 ${enabled?'':'disabled'} title="Потратить действие: движение не вызывает атаку по возможности">ОТХОД</button>`;}
  function postureAvailability128(token=selectedToken104()){
    const scene=Combat.getScene();if(!token||!scene)return{enabled:false,cost:0,remaining:0,reason:'Сначала выберите действующего юнита'};
    const total=Math.max(0,Math.floor(tokenMoveBudget198(token,scene)+1e-6)),cost=total>0?(token.proneV122?Math.max(1,Math.ceil(movementState198(token,scene).fullSpeed/2)):1):0,spent=Math.max(0,Math.floor(num(token.movedThisTurn,0)+1e-6)),remaining=Math.max(0,total-spent);
    if(!canMechanicalMove108(token))return{enabled:false,cost,remaining,reason:'Сейчас не ход этого юнита'};
    if(token.burstStateV122)return{enabled:false,cost,remaining,reason:'Сначала завершите скорострельную очередь'};
    if(local.moveBusyV122||local.lua119.busy)return{enabled:false,cost,remaining,reason:'Предыдущее боевое действие ещё не завершено'};
    const postureRemaining=token.proneV122?Math.max(0,movementState198(token,scene).fullSpeed*(token.dashUsedV198?2:1)-spent):remaining;
    if(cost<=0||postureRemaining<cost)return{enabled:false,cost,remaining,reason:`Недостаточно движения: нужно ${cost}, осталось ${remaining}`};
    return{enabled:true,cost,remaining,reason:`Стоимость: ${cost} из ${total} движения`,token};
  }
  function renderPostureAction128(){const state=postureAvailability128(),token=selectedToken104();return `<button class="secondary scene-posture-action-v128" type="button" data-scene-posture-v128 ${state.enabled?'':'disabled'} title="${html(state.reason)}">${token?.proneV122?'ВСТАТЬ':'ЛЕЧЬ'}${state.cost?` · ${state.cost}`:''}</button>`;}
  function renderBurstFinish122(){const token=selectedToken104();return token?.burstStateV122?`<button class="secondary active" type="button" data-scene-burst-finish-v122>ЗАВЕРШИТЬ ОЧЕРЕДЬ (${Math.max(0,token.burstStateV122.maxShots-token.burstStateV122.nextShot+1)})</button>`:'';}
  function renderMalfunctionAction122(){const token=selectedToken104(),weapon=weaponForToken105(token),jammed=Boolean(token?.weaponMalfunctionsV122?.[weapon?.id]),enabled=jammed&&canCombatAct129(token)&&!actionSpent191(token);return jammed?`<button class="secondary" type="button" data-scene-clear-malfunction-v122 ${enabled?'':'disabled'}>УСТРАНИТЬ ОТКАЗ</button>`:'';}
  function skillForScene118(id){try{const skill=Data.getSkill?.(id)||Data.skills?.[id]||worldData?.skills?.SKILLS?.[id]||null;return skill&&window.GRPGMovementCatalogV323?window.GRPGMovementCatalogV323.upgrade(skill):skill;}catch{return null;}}
  const basicSkills229=Object.fromEntries([
    ['skill_766282','Прицеливание','Действие. До +3 к попаданию и урону по выбранной цели для одного выстрела.'],
    ['skill_378845','Помощь','Действие один раз за сцену. +1 + Воля помощника к одной выбранной проверке.'],
    ['skill_stabilization','Стабилизация','Действие. Доступная цель должна умирать. d20 + Интеллект против 12 + УКС.'],
    ['skill_brace','Упор','ДМ подтверждает фактическую опору оружия. Штраф очередности выстрела уменьшается на 1.']
  ].map(([id,name,description])=>[id,{id,name,description,isBasic:true,activationType:'active',native229:true}]));
  function activeSkillsForToken118(token=selectedToken104()){
    if(!token)return [];
    const entity=entityForToken(token)||{};
    const rows=list(entity.skills).map(id=>skillForScene118(id)).filter(skill=>skill&&!basicSkills229[skill.id]&&String(skill.skillType||skill.type||'skill')!=='specialization'&&String(skill.activationType||'passive')==='active');
    return isControlledDevice200(token)?rows:[...rows,...Object.values(basicSkills229)];

  }
  function renderActiveSkills118(){
    const count=activeSkillsForToken118().length;
    return count?`<button class="secondary" type="button" data-abilities-open192="skills">АКТИВНЫЕ НАВЫКИ · ${count}</button>`:'';
  }
  function activeEquipmentForToken129(token=selectedToken104()){if(!token)return[];return scriptSourcesForToken119(token).filter(source=>source.mode==='active'&&source.kind!=='skill');}
  function renderActiveEquipment129(){
    const count=activeEquipmentForToken129().length;
    return count?`<button class="secondary" type="button" data-abilities-open192="equipment">СНАРЯЖЕНИЕ · ${count}</button>`:'';
  }
  // Detached from the board: normal scene refreshes must not replace search/focus/scroll.
  let abilityWindow192=null;
  function abilityText192(value){const node=document.createElement('div');node.innerHTML=(window.GRPGSkillCatalogV176?.rich(value)||html(value)).replace(/<(?:br\b[^>]*|\/(?:p|div|li|h[1-6]|blockquote))>/gi,' ');return String(node.textContent||'').replace(/\s+/g,' ').trim();}
  function abilityRows192(token,kind){
    const rows=kind==='equipment'?activeEquipmentForToken129(token).map(source=>({...source.raw,id:source.id,name:source.raw?.activeUseLabel||source.name})):activeSkillsForToken118(token);
    return [...new Map(rows.map(row=>[String(row.id),row])).values()].sort((a,b)=>String(a.name||a.id).localeCompare(String(b.name||b.id),'ru',{numeric:true}));
  }
  function abilityReason192(token){
    if(withdrawn194(token))return 'Участник выведен из боя';
    if(!activeMap193())return 'Подготовка карты: сначала перенесите сюда игровую сцену';
    if(!token||num(token.hpCurrent)<=0)return 'Участник не способен действовать';
    if(operationReason191())return operationReason191();
    if(!canCombatAct129(token))return 'Сейчас не ход этого участника или нет активной команды';
    if(token.burstStateV122)return 'Сначала завершите скорострельную очередь';
    if(actionSpent191(token)&&!activeSkillsForToken118(token).some(row=>row.id==='skill_brace')&&!scriptSourcesForToken119(token).some(source=>scripted204(source)||/GetCostMode/.test(source.script)))return 'Действие этого участника уже потрачено';
    return '';
  }
  function closeAbilityWindow192(restore=true){
    const state=abilityWindow192;if(!state)return;
    abilityWindow192=null;state.overlay.remove();
    if(restore){const trigger=document.querySelector(`[data-abilities-open192="${state.kind}"]`);trigger?.focus({preventScroll:true});}
  }
  function refreshAbilityWindow192(){
    const state=abilityWindow192;if(!state)return;
    const token=selectedToken104();
    if(UI.activeModuleId!=='combat'||Combat.getScene()?.id!==state.sceneId||token?.id!==state.tokenId){closeAbilityWindow192(false);return;}
    const source204=state.sources?.find(row=>row.id===state.selectedId),baseReason204=abilityReason192(token),reason=baseReason204||(actionSpent191(token)&&state.selectedId!=='skill_brace'&&!scripted204(source204)?'Действие этого участника уже потрачено':''),button=state.overlay.querySelector('[data-ability-use192]');
    button.disabled=Boolean(reason)||!state.selectedId;
    state.overlay.querySelector('[data-ability-status192]').textContent=reason||(scripted204(source204)?'Стоимость применения задаёт Lua-скрипт.':'Применение расходует действие. Результат — по Lua или вручную по описанию.');
  }
  function openAbilityWindow192(kind='skills'){
    if(!Combat.isDm()||operationReason191())return;
    const token=selectedToken104(),scene=Combat.getScene();if(!token||!scene)return;
    closeAbilityWindow192(false);
    const overlay=document.createElement('div');overlay.className='scene-abilities-overlay-v192';
    overlay.innerHTML=`<section class="scene-abilities-window-v192" role="dialog" aria-modal="true" aria-labelledby="scene-abilities-title192"><header><div><small>${html(token.name)}</small><h2 id="scene-abilities-title192">${kind==='equipment'?'Активное снаряжение':'Активные навыки'}</h2></div><button class="ghost" type="button" data-abilities-close192 aria-label="Закрыть">✕</button></header><label class="scene-abilities-search-v192">Поиск по названию, тегам и описанию<input class="input" type="search" data-abilities-search192 placeholder="Начните вводить…" autocomplete="off"/></label><div class="scene-abilities-count-v192" role="status" data-abilities-count192></div><div class="scene-abilities-body-v192"><nav aria-label="Список способностей" data-abilities-list192></nav><article data-ability-details192></article></div><footer><span data-ability-status192 role="status"></span><button class="primary" type="button" data-ability-use192>ПРИМЕНИТЬ</button></footer></section>`;
    const state=abilityWindow192={overlay,kind,sceneId:scene.id,tokenId:token.id,selectedId:'',rows:abilityRows192(token,kind)};
    state.sources=scriptSourcesForToken119(token).filter(row=>row.mode==='active');
    void prepareSources228(state.sources).then(()=>{if(abilityWindow192===state)refreshAbilityWindow192();}).catch(error=>Toast.show(String(error.message||error),'err'));
    const detail=overlay.querySelector('[data-ability-details192]'),listNode=overlay.querySelector('[data-abilities-list192]'),search=overlay.querySelector('[data-abilities-search192]');
    const select=id=>{
      state.selectedId=id;const row=state.rows.find(r=>String(r.id)===id);
      for(const button of listNode.querySelectorAll('[data-ability-select192]')){const active=button.dataset.abilitySelect192===id;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
      detail.scrollTop=0;
      detail.innerHTML=row?`<h3>${html(row.name||row.id)}</h3>${list(row.tags).length?`<p class="scene-ability-tags-v192">${list(row.tags).map(t=>html(t)).join(' · ')}</p>`:''}<div class="sc-rich176">${window.GRPGSkillCatalogV176?.rich(row.description)||html(row.description||'Описание не задано.')}</div>${row.native229||row.luaEnabled===true&&String(row.luaScript||'').trim()?'':'<p class="scene-ability-manual-v192">Автоматизация не настроена. После применения действие будет потрачено; результат по описанию применяет ДМ.</p>'}`:'<p>Нет подходящих способностей.</p>';
      refreshAbilityWindow192();
    };
    const draw=()=>{
      const fold=v=>String(v).toLocaleLowerCase('ru').replace(/ё/g,'е'),query=fold(search.value.trim()),matches=state.rows.filter(row=>fold(`${row.name||row.id} ${list(row.tags).join(' ')} ${abilityText192(row.description||'')}`).includes(query));
      overlay.querySelector('[data-abilities-count192]').textContent=`Найдено: ${matches.length} из ${state.rows.length}`;
      listNode.innerHTML=matches.map(row=>`<button class="secondary" type="button" data-ability-select192="${html(row.id)}" aria-pressed="false"><b>${html(row.name||row.id)}</b><small>${html(abilityText192(row.description||'').slice(0,110)||'Описание не задано')}</small></button>`).join('')||'<p>Ничего не найдено. Измените запрос.</p>';
      select(matches.some(row=>String(row.id)===state.selectedId)?state.selectedId:String(matches[0]?.id||''));
    };
    search.addEventListener('input',draw);
    overlay.addEventListener('click',event=>{
      if(event.target===overlay||event.target.closest('[data-abilities-close192]')){closeAbilityWindow192();return;}
      const choice=event.target.closest('[data-ability-select192]');if(choice){select(choice.dataset.abilitySelect192);return;}
      if(event.target.closest('[data-ability-use192]')){
        // Revalidate against the live actor, not the list captured when the dialog opened.
        const actor=selectedToken104();refreshAbilityWindow192();if(abilityWindow192!==state||abilityReason192(actor))return;
        const row=abilityRows192(actor,kind).find(r=>String(r.id)===state.selectedId);if(!row){state.rows=abilityRows192(actor,kind);draw();return;}
        closeAbilityWindow192(false);void runCommand191(()=>kind==='equipment'?useActiveEquipment129(row.id):useActiveSkill118(row.id));
      }
    });
    overlay.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeAbilityWindow192();return;}
      if(event.key==='Tab'){
        const nodes=[...overlay.querySelectorAll('button:not(:disabled),input')],first=nodes[0],last=nodes.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
      event.stopPropagation();
    });
    document.body.appendChild(overlay);draw();search.focus({preventScroll:true});
  }
  function deviceInventory129(token,type){
    return list(tokenInventoryOwner120(token).rows).flatMap(row=>{
      const item=equipmentItem105(row?.itemId);
      if(!item||String(item.type)!==type||num(row.qty)<=0)return [];
      const copies=list(row.instancesV215);
      if(!copies.length)return [{...item,ownedQty:Math.trunc(num(row.qty))}];
      return copies.map((copy,index)=>({
        ...item,
        name:copies.length>1?`${item.name||item.id} №${index+1}`:item.name,
        ownedQty:1,
        instanceIdV215:copy.id
      }));
    });
  }
  function linkedDrones129(operator,runtime=Combat.getRuntime()){return list(runtime?.tokens).filter(row=>isDroneToken129(row)&&String(row.operatorTokenIdV129)===String(operator?.id));}
  function renderDeviceActions129(){
    const token=selectedToken104();if(!token)return '';
    if(isControlledDevice200(token)){
      const operator=operatorForDrone129(token),command=activeDroneCommand129(token),link=droneLinkState129(token,operator);
      return `<div class="small-note">Оператор: ${html(operator?.name||'не назначен')} · ${html(link.reason)}${command?' · '+({simple:'простая команда',complex:'сложная команда',dash:'Рывок'}[command.kindV200]||''):''}</div>${operator?'<button class="secondary" type="button" data-device-operator200>ВЫБРАТЬ ОПЕРАТОРА</button>':''}${command?'<button class="secondary" type="button" data-device-finish200>ЗАВЕРШИТЬ КОМАНДУ</button>':''}`;
    }
    const turrets=deviceInventory129(token,'turret'),drones=deviceInventory129(token,'drone'),linked=linkedDevices200(token),can=canCombatAct129(token)&&!actionSpent191(token)&&!token.burstStateV122;
    return `${turrets.length?`<button class="secondary" type="button" data-scene-deploy-v129="turret" ${can?'':'disabled'}>РАЗВЕРНУТЬ ТУРЕЛЬ</button>`:''}${drones.length?`<button class="secondary" type="button" data-scene-deploy-v129="drone" ${can&&linkedDrones129(token).length<operatorIntelligence129(token)?'':'disabled'}>РАЗВЕРНУТЬ ДРОН</button>`:''}${linked.length&&inBattle191()?'<button class="secondary" type="button" data-scene-command-drone-v129>УПРАВЛЕНИЕ УСТРОЙСТВАМИ</button>':''}`;
  }
  function linkedDevices200(operator,runtime=Combat.getRuntime()){return list(runtime?.tokens).filter(row=>isControlledDevice200(row)&&String(row.operatorTokenIdV129)===String(operator?.id));}
  const ABILITY_BEHAVIORS_V125=new Set(['scripted','no_target','self','unit_target','point','area','aura','persistent_area','toggle_aura']);
  function normalizeAbilityBehavior125(value){const key=String(value||'scripted').trim().toLowerCase();return ABILITY_BEHAVIORS_V125.has(key)?key:'scripted';}
  function abilityMetadata125(skill={}){
    return {
      behavior:normalizeAbilityBehavior125(skill.abilityBehavior||skill.behavior),
      castRange:Math.max(0,num(skill.castRange,1)),areaRadius:Math.max(0,num(skill.areaRadius??skill.aoeRadius,1)),
      thinkerDuration:Math.max(0,Math.trunc(num(skill.thinkerDuration??skill.durationRounds,1))),
      thinkerInterval:Math.max(1,Math.trunc(num(skill.thinkerInterval??skill.intervalRounds,1))),
      relation:['any','ally','enemy','self'].includes(String(skill.targetRelation||''))?String(skill.targetRelation):'any',
      players:skill.targetPlayers!==false,npcs:skill.targetNpcs!==false,units:skill.targetUnits===true,alive:skill.targetAlive!==false,includeSelf:skill.includeSelf===true,
      visibleToPlayers:skill.thinkerVisibleToPlayers!==false,color:String(skill.thinkerColor||skill.color||'#7df9ff')
    };
  }
  async function resolvedAbilityMetadata125(source,skill,token){
    const meta=abilityMetadata125(skill),context={caster:token,attacker:token,target:null,targets:[],ability:skill,sourceName:source?.name||skill?.name,inputs:{}};
    if(!source)return meta;
    const probe=await callLua331({mode:'metadata',hook:'',script:source.script,input:luaInput119(source,{...context,event:'AbilityMetadata'})});if(!probe?.ok)throw new Error(`${source.name}: ${probe?.message||'ошибка Lua'}`);const values=probe.metadata||{};
    if(values.GetBehavior!=null)meta.behavior=normalizeAbilityBehavior125(values.GetBehavior);
    if(values.GetCastRange!=null)meta.castRange=Math.max(0,num(values.GetCastRange,meta.castRange));
    if(values.GetAOERadius!=null)meta.areaRadius=Math.max(0,num(values.GetAOERadius,meta.areaRadius));
    if(values.GetThinkerDuration!=null)meta.thinkerDuration=Math.max(0,Math.trunc(num(values.GetThinkerDuration,meta.thinkerDuration)));
    if(values.GetThinkerInterval!=null)meta.thinkerInterval=Math.max(1,Math.trunc(num(values.GetThinkerInterval,meta.thinkerInterval)));
    return meta;
  }
  function abilityTargetsAtPoint125(point,spec={},caster=null){
    const runtime=Combat.getRuntime(),scene=Combat.getScene(),origin=caster||tokenById119(spec.casterId),relation=String(spec.relation||'any'),radius=Math.max(0,num(spec.radius??spec.areaRadius,0));
    return list(runtime?.tokens).filter(token=>{
      if(token.id===origin?.id&&spec.includeSelf!==true&&relation!=='self')return false;
      if(spec.alive!==false&&num(token.hpCurrent)<=0)return false;
      if(token.playerId&&spec.players===false)return false;
      if(token.npcId&&spec.npcs===false)return false;
      if(!token.playerId&&!token.npcId&&spec.units!==true)return false;
      if(hexDistancePoints109(scene,point,centerOf(token))>radius)return false;
      const same=tokenTeam122(token)===tokenTeam122(origin||{});
      if(relation==='ally'&&!same)return false;if(relation==='enemy'&&same)return false;if(relation==='self'&&token.id!==origin?.id)return false;return true;
    });
  }
  function chooseAbilityPoint125(meta,token,skill){
    if(local.lua119.pointPicker?.resolve)local.lua119.pointPicker.resolve(null);
    return new Promise(resolve=>{
      local.lua119.pointPicker={resolve,casterId:String(token.id),castRange:Math.max(0,num(meta.castRange,1)),areaRadius:Math.max(0,num(meta.areaRadius,0)),label:String(skill?.name||'Навык')};
      Toast.show(`Выберите точку применения «${skill?.name||skill?.id||'навыка'}» на карте`,'info');
    });
  }
  function cancelAbilityPoint125(){const picker=local.lua119.pointPicker;local.lua119.pointPicker=null;if(picker?.resolve)picker.resolve(null);local.preview=null;refreshPreviewDom104();}
  async function resolveAbilityTargets125(meta,token,skill){
    const behavior=normalizeAbilityBehavior125(meta.behavior),base={target:null,targets:[],position:null,toggled:null};
    if(behavior==='scripted'||behavior==='no_target')return base;
    if(behavior==='self'){base.target=token;base.targets=[token];base.position=centerOf(token);return base;}
    if(behavior==='unit_target'){
      const picked=await chooseTargets119({title:`Цель: ${skill.name||skill.id}`,originId:token.id,radius:meta.castRange,min:1,max:1,relation:meta.relation,players:meta.players,npcs:meta.npcs,units:meta.units,alive:meta.alive,includeSelf:meta.includeSelf},{caster:token,sourceName:skill.name||skill.id});
      if(picked===null)return null;base.targets=picked;base.target=picked[0]||null;base.position=base.target?centerOf(base.target):null;return base;
    }
    if(behavior==='aura'||behavior==='toggle_aura'){base.position=centerOf(token);base.targets=abilityTargetsAtPoint125(base.position,{...meta,radius:meta.areaRadius},token);base.target=base.targets[0]||null;return base;}
    const point=await chooseAbilityPoint125(meta,token,skill);if(!point)return null;base.position=point;
    if(behavior==='area'||behavior==='persistent_area'){base.targets=abilityTargetsAtPoint125(point,{...meta,radius:meta.areaRadius},token);base.target=base.targets[0]||null;}
    return base;
  }
  function renderUnbind287(){const token=selectedToken104();if(!token)return '';return token.aberrationControl287?.rootUntil>=num(token.ownTurnV199)?`<button type="button" class="secondary" data-unbind287 ${actionSpent191(token)||!canCombatAct129(token)?'disabled':''}>ОСВОБОДИТЬСЯ · ДЕЙСТВИЕ</button>`:'';}
  async function unbind287(){const token=selectedToken104();if(!token||actionSpent191(token)||!canCombatAct129(token)||token.aberrationControl287?.rootUntil==null)return;delete token.aberrationControl287.rootUntil;token.actionUsed=true;appendCombatLog105(Combat.getRuntime(),`${token.name}: освобождение от опутывания Действием.`);await checkpointCombat120('Освобождение от опутывания',false);Combat.render();}
  function renderForgeAction287(){
    const selected=selectedObject104();
    return Combat.isDm()&&selected&&['token','asset'].includes(selected.kind)?'<button type="button" class="secondary" data-forge-issue287>ВЫДАТЬ ИЗ КУЗНИЦЫ</button>':'';
  }
  async function issueForge287(){
    const target=selectedObject104(),recipes=window.GRPGAberrationForge.list();
    if(!Combat.isDm()||!activeMap193()||!target||!['token','asset'].includes(target.kind))return;
    if(!recipes.length){Toast.show('Добавьте заготовки в World Config → Кузница аберраций','info');return;}
    const chosen=await combatModal119({title:'Выдать экземпляр',subtitle:target.obj.name,body:`<label class="field">Заготовка<select class="select" name="recipe">${recipes.map(row=>`<option value="${html(row.id)}">${html(row.name)}</option>`).join('')}</select></label><label class="field">Размещение<select class="select" name="slot"><option value="">Инвентарь / ящик</option>${target.kind==='token'?'<option value="primaryWeapon">Основное оружие</option><option value="secondaryWeapon">Вторичное оружие</option><option value="armor">Броня</option><option value="backpack">Рюкзак</option>':''}</select></label>`,read:form=>({id:form.elements.recipe.value,slot:form.elements.slot.value})});
    if(!chosen)return;
    const recipe=recipes.find(row=>row.id===chosen.id);if(!recipe)return;
    const {item,copy}=window.GRPGAberrationForge.instantiate(recipe);
    const live=target.kind==='token'?tokenById119(target.obj.id):list(Combat.getScene()?.assets).find(row=>row.id===target.obj.id);if(!live)return;
    if(target.kind==='asset'){
      const state=live.lootStateV118||={searched:true,items:[],pendingTransfersV137:{}};
      if(pendingLootV137(live))throw Error('Сначала завершите передачу из ящика');
      state.items.push({itemId:item.id,qty:1,copiesV287:[copy],aberrations:[copy.aberration252||{rarity:'common',budget:0,effects:[]}]});
    }else{
      if(chosen.slot&&!window.GRPGInventoryV113.slotAccepts(chosen.slot,item))throw Error('Предмет не подходит к слоту');
      if(live.npcId)ensureNpcGear287(live);
      const owner=entityForToken(live);if(!owner)throw Error('Участник не имеет инвентаря');
      if(live.playerId){
        const check=window.GRPGInventoryV113.canAdd(owner,item.id,1,[copy.aberration252]);if(!check.ok)throw Error(check.reason);
        // GM profile grants use the same receipt-backed transfer as NPC loot.
        const stash={id:makeId('forge-grant'),name:'Кузница',lootStateV118:{searched:true,items:[{itemId:item.id,qty:1,copiesV287:[copy],aberrations:[copy.aberration252||{rarity:'common',budget:0,effects:[]}]}]}};
        Combat.getScene().assets.push(normalizeCombatAsset({...stash,x:0,y:0,w:1,h:1}));
        const result=await performLootTransferV137(Combat.getSceneIdForView(),stash.id,item.id,live.playerId);
        if(!result.ok){Toast.show('Экземпляр сохранён в ящике кузницы на карте. Завершите передачу через него.','info');return;}
        Combat.getScene().assets=Combat.getScene().assets.filter(row=>row.id!==stash.id);
      }else{
        window.GRPGAberrationInstances.append(owner,item,[copy]);
        live.combatInventoryV120=owner.inventory;
        if(live.npcId){const stored=owner.inventory.find(row=>row.itemId===item.id).instancesV215.find(row=>row.id===copy.id);stored.lootGuaranteed=true;if(live.lootStateV118?.searched)live.lootStateV118.items.push({itemId:item.id,qty:1,copiesV287:[window.GRPGAberrationInstances.snapshot(stored)],aberrations:[stored.aberration252||{rarity:'common',budget:0,effects:[]}]});}
      }
      if(chosen.slot){
        const profile=live.playerId?App.state.users[live.playerId]:entityForToken(live);
        profile.equipmentSlots[chosen.slot]=item.id;
        for(const row of profile.inventory)for(const instance of list(row.instancesV215))if(instance.slot===chosen.slot)delete instance.slot;
        window.GRPGItemInstancesV215.bind(profile,item.id,chosen.slot,copy.id);
        if(live.npcId)live.npcGearV287.equipmentSlots=profile.equipmentSlots;
        if(chosen.slot.includes('Weapon'))live.weaponId=item.id;
      }
    }
    refreshRuntimeSources122();appendCombatLog105(Combat.getRuntime(),`Кузница: «${recipe.name}» выдано ${live.name}.`);
    await checkpointCombat120('Выдача экземпляра кузницы',Boolean(live.playerId));Combat.render();
  }
  function renderSearchAction118(){const token=selectedToken104();return token?.npcId&&num(token.hpCurrent,0)<=0?`<button class="secondary scene-search-action-v118" type="button" data-scene-search-v118="${html(token.id)}">${token.lootStateV118?.searched?'ПОКАЗАТЬ ЛУТ':'ОБЫСКАТЬ'}</button>`:'';}
  function renderActionEquipment105(scene,runtime){
    const token=selectedToken104();if(!token)return '';
    if(local.ui.action==='attack'){
      if(token.equipmentItemId&&['turret','drone'].includes(token.equipmentType)){const w=weaponForToken105(token),magazine=magazineState118(token,w);return `<span class="scene-action-equipment-v105"><b>${html(w?.name||token.name)}</b><small>${html(w?.damage||'—')} · ${hexLabel109(num(w?.range ?? token.attackRange ?? DEFAULT_ATTACK_WORLD))}${magazine.size?` · патроны ${magazine.loaded} / ${magazine.size}`:''}</small></span>`;}
      const weapons=ownedItems105(token,'weapon');if(!weapons.length)return `<span class="scene-action-equipment-v105"><b>Безоружная атака</b><small>Урон 1 · ближний бой</small></span>`;
      if(!weapons.some(w=>w.id===token.weaponId))token.weaponId=weapons[0].id;
      const weapon=weapons.find(w=>w.id===token.weaponId)||weapons[0],magazine=magazineState118(token,weapon),reserve=reserveAmmo118(token,weapon,magazine),usesMagazine=magazine.size>0;
      const loadedAmmo=ammoForWeapon118(weapon,magazine);
      return `<label class="scene-action-select-v105">ОРУЖИЕ <select class="select" id="scene-weapon-v105" ${token.burstStateV122?'disabled':''}>${weapons.map(w=>`<option value="${html(w.id)}" ${w.id===token.weaponId?'selected':''}>${html(w.name)} · ${html(w.damage||'—')} · ${hexLabel109(num(w.range ?? DEFAULT_ATTACK_WORLD))}${rapidFireShots122(w)>1?` · очередь ${rapidFireShots122(w)}`:''}</option>`).join('')}</select></label>${weaponMalfunction122(token,weapon)?`<span class="scene-action-warning-v105">ОТКАЗ ОРУЖИЯ</span>`:''}${usesMagazine?`<span class="scene-magazine-v118"><b>${magazine.loaded} / ${magazine.size}</b><small>${html(loadedAmmo?.name||reserve.ammo?.name||'Тип патронов не задан')} · совместимый запас ${reserve.compatible.reduce((sum,row)=>sum+row.ownedQty,0)}</small></span>`:''}`;
    }
    if(local.ui.action==='grenade'){
      const grenades=ownedItems105(token,'grenade');if(!grenades.length)return `<span class="scene-action-warning-v105">В инвентаре нет гранат</span>`;
      if(!grenades.some(g=>g.id===token.grenadeId))token.grenadeId=grenades[0].id;
      return `<label class="scene-action-select-v105">ГРАНАТА <select class="select" id="scene-grenade-v105">${grenades.map(g=>`<option value="${html(g.id)}" ${g.id===token.grenadeId?'selected':''}>${html(g.name)} ×${g.ownedQty} · ${html(g.damage||'—')}</option>`).join('')}</select></label>`;
    }
    return '';
  }

  function sceneTreeRows(scene, depth, all, visited = new Set()) {
    if (!scene || visited.has(scene.id)) return '';
    const nextVisited = new Set(visited); nextVisited.add(scene.id);
    const children=all.filter(s=>String(s.parentId||'')===scene.id).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
    return `<button class="scene-tree-row-v104 ${Combat.selectedSceneId===scene.id?'active':''}" type="button" data-scene-select-v104="${html(scene.id)}" style="--depth:${depth}"><span>${html(scene.name)}</span><small>${html(scene.category||'Общее')}</small></button>${children.map(c=>sceneTreeRows(c,depth+1,all,nextVisited)).join('')}`;
  }
  function sceneDescendantIds(sceneId) {
    const out=new Set(), stack=[String(sceneId||'')];
    while(stack.length){const id=stack.pop();for(const scene of list(COMBAT_SCENE_LIST)){if(String(scene.parentId||'')===id&&!out.has(scene.id)){out.add(scene.id);stack.push(scene.id);}}}
    return out;
  }
  function renderSceneTree104() {
    const all=list(COMBAT_SCENE_LIST), categories=unique(all.map(s=>s.category||'Общее'));
    const filtered=local.ui.sceneCategory==='all'?all:all.filter(s=>(s.category||'Общее')===local.ui.sceneCategory);
    const roots=filtered.filter(s=>!s.parentId || !filtered.some(x=>x.id===s.parentId));
    return `<section class="scene-left-section-v104"><div class="scene-section-head-v104"><b>КАРТЫ</b><button class="mini-icon-btn" type="button" id="scene-new-v104" title="Новая карта">＋</button></div>
      <select class="select compact-v104" id="scene-category-filter-v104"><option value="all">Все категории</option>${categories.map(c=>`<option value="${html(c)}" ${local.ui.sceneCategory===c?'selected':''}>${html(c)}</option>`).join('')}</select>
      <div class="scene-tree-v104">${roots.map(s=>sceneTreeRows(s,0,filtered)).join('')||'<div class="small-note">Сцен пока нет.</div>'}</div></section>`;
  }
  function renderAssetPalette104() {
    const cats=unique(local.store?.assetCategories || ['Общее']);
    let assets=list(local.store?.assetLibrary);
    if(local.ui.assetCategory==='favorites')assets=assets.filter(a=>a.favorite);
    else if(local.ui.assetCategory!=='all')assets=assets.filter(a=>a.category===local.ui.assetCategory);
    assets.sort((a,b)=>Number(b.favorite)-Number(a.favorite)||a.name.localeCompare(b.name,'ru'));
    return `<div class="scene-palette-controls-v104"><select class="select compact-v104" id="scene-asset-category-v104"><option value="all">Все ассеты</option><option value="favorites" ${local.ui.assetCategory==='favorites'?'selected':''}>★ Избранные</option>${cats.map(c=>`<option value="${html(c)}" ${local.ui.assetCategory===c?'selected':''}>${html(c)}</option>`).join('')}</select><button class="secondary" type="button" id="scene-import-asset-v104">＋ ФАЙЛ</button></div>
      <div class="scene-add-category-v104"><input class="input" id="scene-new-asset-category-v104" placeholder="Новая категория"/><button class="ghost" id="scene-add-asset-category-v104" type="button">＋</button></div>
      <div class="scene-palette-grid-v104">${assets.map(a=>`<div class="scene-palette-card-v104" draggable="true" data-scene-drag-v104="asset" data-scene-library-id-v104="${html(a.id)}">${a.image?`<img src="${html(a.image)}" alt=""/>`:'<span>◫</span>'}<b>${html(a.name)}</b><button class="scene-favorite-v104 ${a.favorite?'active':''}" type="button" data-scene-favorite-v104="${html(a.id)}" title="Избранное">★</button><button class="scene-asset-library-delete-v144" type="button" data-scene-delete-library-asset-v144="${html(a.id)}" title="Удалить из библиотеки" aria-label="Удалить ассет ${html(a.name)} из библиотеки">×</button><small>${html(a.category)}</small><button class="scene-place-btn-v105 scene-place-asset-v105" type="button" data-scene-place-v105="asset" data-scene-library-id-v104="${html(a.id)}" title="Разместить на карте">＋</button></div>`).join('')||'<div class="small-note">Импортируй изображение или сохрани размещённый ассет как шаблон.</div>'}</div>`;
  }
  function renderUnitPalette104(){
    const q=String(local.ui.unitSearch||'').trim().toLowerCase();
    const players=Object.values(App.state?.users||{}).filter(u=>String(u.role||'').toLowerCase()!=='gm').filter(u=>!q||String(u.displayName||u.name||u.id).toLowerCase().includes(q));
    const npcs=list(NPC_LIST).filter(n=>!q||String(n.name||n.id).toLowerCase().includes(q));
    const fauna=Object.values(FAUNA||{}).filter(row=>!q||String(`${row.name||''} ${row.id||''} ${row.summary||''}`).toLowerCase().includes(q));
    const equipmentUnits=Object.values(EQUIPMENT||{}).map(normalizeEquipmentItemV2).filter(i=>['turret','drone'].includes(i.type)).filter(i=>!q||String(i.name||i.id).toLowerCase().includes(q));
    const turrets=equipmentUnits.filter(i=>i.type==='turret'),drones=equipmentUnits.filter(i=>i.type==='drone');
    const card=(kind,id,name,image,meta='')=>`<div class="scene-unit-card-v104" draggable="true" data-scene-drag-v104="${kind}" data-scene-entity-id-v104="${html(id)}">${image?`<img src="${html(image)}" alt=""/>`:`<span>${html((name||'?')[0]||'?')}</span>`}<span class="scene-card-main-v105"><b>${html(name||id)}</b>${meta?`<small>${html(meta)}</small>`:''}</span><button class="scene-place-btn-v105" type="button" data-scene-place-v105="${kind}" data-scene-entity-id-v104="${html(id)}" title="Разместить на карте">＋</button></div>`;
    return `<div class="scene-unit-palette-v105"><input class="input scene-unit-search-sticky-v105" id="scene-unit-search-v104" placeholder="Поиск персонажа, NPC, фауны, турели или дрона" value="${html(local.ui.unitSearch)}"/><div class="scene-unit-scroll-v105"><div class="scene-palette-subtitle-v104">ПЕРСОНАЖИ</div><div class="scene-unit-list-v104">${players.map(p=>card('player',p.id,p.displayName||p.name||p.id,p.image||'')).join('')||'<div class="small-note">Нет персонажей.</div>'}</div><div class="scene-palette-subtitle-v104">NPC</div><div class="scene-unit-list-v104">${npcs.map(n=>card('npc',n.id,n.name||n.id,n.image||'')).join('')||'<div class="small-note">Нет NPC.</div>'}</div><div class="scene-palette-subtitle-v104">ФАУНА</div><div class="scene-unit-list-v104">${fauna.map(row=>card('fauna-unit',row.id,row.name||row.id,row.image||'',`HP ${Number(row.hpMax??row.hp??10)} · атака ${Number(row.attackRange??row.range??1)} · ход ${Number(row.moveRange??6)}`)).join('')||'<div class="small-note">Фауна не создана.</div>'}</div><div class="scene-palette-subtitle-v104">ТУРЕЛИ</div><div class="scene-unit-list-v104">${turrets.map(i=>card('equipment-unit',i.id,i.name,i.image||'',`HP ${i.unitHp} · дальность ${i.range}`)).join('')||'<div class="small-note">Нет турелей.</div>'}</div><div class="scene-palette-subtitle-v104">ДРОНЫ</div><div class="scene-unit-list-v104">${drones.map(i=>card('equipment-unit',i.id,i.name,i.image||'',`HP ${i.unitHp} · движение ${i.unitMoveRange}`)).join('')||'<div class="small-note">Нет дронов.</div>'}</div></div></div>`;
  }
  function renderZonePalette104(){
    const zones=[['circle','Круг'],['rect','Прямоугольник'],['cone','Конус'],['line','Линия'],['polygon','Область'],['wall','Стена']];
    return `<div class="small-note">Перетащи зону на карту или нажми ＋ и укажи точку. Стену и произвольную область удобнее рисовать нижними режимами.</div><div class="scene-zone-palette-v104">${zones.map(([id,name])=>`<div class="scene-zone-palette-card-v104" draggable="true" data-scene-drag-v104="zone" data-scene-zone-shape-v104="${id}"><span class="zone-icon-v104 shape-${id}"></span><b>${name}</b><button class="scene-place-btn-v105" type="button" data-scene-place-v105="zone" data-scene-zone-shape-v104="${id}" title="Разместить зону">＋</button></div>`).join('')}</div>`;
  }
  function renderLeft104(){
    const body=local.ui.palette==='units'?renderUnitPalette104():local.ui.palette==='zones'?renderZonePalette104():renderAssetPalette104();
    return `<aside class="scene-left-v104">${renderSceneTree104()}<section class="scene-left-section-v104 scene-palette-v104"><div class="scene-palette-tabs-v104"><button class="${local.ui.palette==='assets'?'active':''}" data-scene-palette-v104="assets" type="button">АССЕТЫ</button><button class="${local.ui.palette==='units'?'active':''}" data-scene-palette-v104="units" type="button">ЮНИТЫ</button><button class="${local.ui.palette==='zones'?'active':''}" data-scene-palette-v104="zones" type="button">ЗОНЫ</button></div>${body}</section></aside>`;
  }

  function getSelection(scene,runtime){
    const sel=Combat.selectedObject;if(!sel)return null;
    if(sel.kind==='token')return {kind:'token',obj:runtime.tokens.find(x=>x.id===sel.id)};
    if(sel.kind==='asset')return {kind:'asset',obj:scene.assets.find(x=>x.id===sel.id)};
    if(sel.kind==='zone'||sel.kind==='template')return {kind:'zone',obj:scene.templates.find(x=>x.id===sel.id)};
    return null;
  }
  function checkbox(name,checked,label){return `<label class="toggle-row"><input type="checkbox" name="${name}" ${checked?'checked':''}/> ${label}</label>`;}
  function renderTokenEquipmentInspector105(token,scene){
    if(token.equipmentItemId&&['turret','drone'].includes(token.equipmentType)){const item=weaponForToken105(token);return `<div class="scene-token-loadout-v105"><b>Встроенная атака</b><span>${html(item?.name||token.name)} · ${html(item?.damage||'—')} · дальность ${hexLabel109(num(item?.range ?? DEFAULT_ATTACK_WORLD))}</span></div>`;}
    const weapons=ownedItems105(token,'weapon'),grenades=ownedItems105(token,'grenade');
    if(weapons.length&&!weapons.some(w=>w.id===token.weaponId))token.weaponId=weapons[0].id;
    if(grenades.length&&!grenades.some(g=>g.id===token.grenadeId))token.grenadeId=grenades[0].id;
    return `<div class="scene-token-loadout-v105"><div class="field"><label>Оружие для выстрела</label><select class="select" name="weaponId"><option value="">— не выбрано —</option>${weapons.map(w=>`<option value="${html(w.id)}" ${w.id===token.weaponId?'selected':''}>${html(w.name)} · ${html(w.damage||'—')} · ${hexLabel109(num(w.range ?? DEFAULT_ATTACK_WORLD))}</option>`).join('')}</select></div><div class="field"><label>Граната</label><select class="select" name="grenadeId"><option value="">— нет —</option>${grenades.map(g=>`<option value="${html(g.id)}" ${g.id===token.grenadeId?'selected':''}>${html(g.name)} ×${g.ownedQty} · ${html(g.damage||'—')}</option>`).join('')}</select></div></div>`;
  }
  function renderInspector104(scene,runtime){
    const selected=getSelection(scene,runtime);
    const descendants=sceneDescendantIds(scene.id);
    const parents=list(COMBAT_SCENE_LIST).filter(s=>s.id!==scene.id&&!descendants.has(s.id));
    if(!selected){
      return `<aside class="scene-inspector-v104"><div class="scene-inspector-head-v104"><b>СЦЕНА</b><span>${html(scene.name)}</span></div><form class="scene-inspector-form-v104" id="scene-properties-form-v104">
        <div class="field"><label>Название</label><input class="input" name="name" value="${html(scene.name)}"/></div>
        <div class="cols2"><div class="field"><label>Категория</label><input class="input" name="category" list="scene-categories-list-v104" value="${html(scene.category||'Общее')}"/></div><div class="field"><label>Вложена в</label><select class="select" name="parentId"><option value="">— корень —</option>${parents.map(p=>`<option value="${html(p.id)}" ${scene.parentId===p.id?'selected':''}>${html(p.name)}</option>`).join('')}</select></div></div>
        <datalist id="scene-categories-list-v104">${unique(local.store?.categories||['Общее']).map(c=>`<option value="${html(c)}"></option>`).join('')}</datalist>
        <div class="cols2"><div class="field"><label>Ширина</label><input class="input" type="number" name="width" min="8" max="100" step="1" value="${scene.width}"/></div><div class="field"><label>Высота</label><input class="input" type="number" name="height" min="8" max="100" step="1" value="${scene.height}"/></div></div>
        <div class="field"><label>Туман войны</label><select class="select" name="fogMode"><option value="off" ${scene.fogMode==='off'?'selected':''}>Выключен</option><option value="cover" ${scene.fogMode==='cover'?'selected':''}>Полный туман — скрывает карту</option><option value="objects" ${scene.fogMode==='objects'?'selected':''}>Только объекты — карта остаётся видимой</option></select></div>
        ${checkbox('showWebOrder',scene.showWebOrder!==false,'Очередь видимых участников на сайте')}
        ${checkbox('showInitiativeToPlayers',scene.showInitiativeToPlayers,'Показывать порядок инициативы игрокам')}
        <div class="field"><label>Цвет поля</label><input class="input" type="color" name="backgroundColor" value="${html(scene.backgroundColor||'#0b1420')}"/></div>
        <div class="row"><button class="secondary" type="button" id="scene-background-v104">ФОН</button><button class="ghost" type="button" id="scene-background-clear-v104">УБРАТЬ</button><button class="primary" type="submit">СОХРАНИТЬ</button></div>
        <div class="row"><button class="secondary" type="button" id="scene-duplicate-v104">ДУБЛИРОВАТЬ</button><button class="danger" type="button" id="scene-delete-v104">УДАЛИТЬ</button></div>
      </form></aside>`;
    }
    const o=selected.obj;if(!o)return `<aside class="scene-inspector-v104"><div class="small-note">Объект не найден.</div></aside>`;
    if(selected.kind==='token'){
      const entity=entityForToken(o), wc=combatConfig(entity||{}), vision=num(o.visionRange,0), move=num(o.moveRange,0),conditions=conditionStateV138(o),defenseInfo=incomingDefense119(o,'light'),itemStates=equippedEntriesV138(o).map(({slot,item})=>({slot,item,state:itemRuntimeStateV138(o,item,slot)}));
      return `<aside class="scene-inspector-v104"><div class="scene-inspector-head-v104"><b>ЮНИТ</b><span>${html(o.name)}</span></div><form class="scene-inspector-form-v104" data-object-form-v104="token">
        <div class="field"><label>Имя</label><input class="input" name="name" value="${html(o.name)}"/></div>
        ${o.npcId?`<details><summary>Инвентарь НПС</summary>${list(o.combatInventoryV120).filter(r=>r.qty>0).map(r=>`<div>${html(equipmentItem105(r.itemId)?.name||r.itemId)} ×${r.qty}</div>`).join('')||'Пусто'}</details>`:''}
        <div class="cols2"><div class="field"><label>HP тек.</label><input class="input" type="number" name="hpCurrent" value="${num(o.hpCurrent)}"/></div><div class="field"><label>HP макс.</label><input class="input" type="number" name="hpMax" min="1" value="${num(o.hpMax,1)}"/></div></div>
        <div class="field"><label>Инициатива вручную</label><input class="input" type="number" name="initiative" value="${num(o.initiative)}"/></div>
        <div class="cols2"><div class="field"><label>Класс брони</label><input class="input" type="number" min="0" name="armorClass" value="${num(o.armorClass,0)}"/><div class="small-note">0 = автоматически (${tokenDefense105(o)}). Участвует в проверке попадания.</div></div><div class="field"><label>Защита</label><input class="input" type="number" min="0" name="defense" value="${num(o.defense,0)}"/><div class="small-note">0 = автоматически (${incomingDefense119(o,'light').damageReduction}). Снижает получаемый урон.</div></div></div>
        <div class="small-note scene-defense-breakdown-v138">КБ: базовый ${defenseInfo.baseArmorClass} + щит ${defenseInfo.shieldArmorClass}; Защита: базовая ${defenseInfo.baseAbsorption}, броня ${defenseInfo.armorAbsorption}, щит ${defenseInfo.shieldAbsorption}.</div>
        <div class="cols2"><div class="field"><label>Видимость</label><input class="input" type="number" min="0" step="1" name="visionRange" value="${vision}"/><div class="small-note">0 = значение из настройки мира (${wc.visionRange})</div></div><div class="field"><label>Движение</label><input class="input" type="number" min="0" step="1" name="moveRange" value="${move}"/><div class="small-note">0 = значение из настройки мира (${wc.moveRange})</div></div></div>
        <div class="field"><label>Переопределение дальности атаки</label><input class="input" type="number" min="0" step="1" name="attackRange" value="${num(o.attackRange,0)}"/><div class="small-note">0 = дальность выбранного оружия / встроенной атаки.</div></div>
        ${renderTokenEquipmentInspector105(o,scene)}
        ${isControlledDevice200(o)?`<div class="field"><label>Оператор устройства</label><select class="select" name="operator200" ${runtime.battleStarted191?'disabled':''}><option value="">Не назначен</option>${runtime.tokens.filter(t=>!isControlledDevice200(t)).map(t=>`<option value="${html(t.id)}" ${o.operatorTokenIdV129===t.id?'selected':''}>${html(t.name)}</option>`).join('')}</select><small>Назначается до боя; при переносе сохраняется связь с участником.</small></div>`:''}
        <div class="field"><label>Режим движения</label><select class="select" name="movementModeV138"><option value="ground" ${o.movementModeV138==='ground'?'selected':''}>Обычное</option><option value="flight" ${o.movementModeV138==='flight'?'selected':''}>Полёт</option><option value="swim" ${o.movementModeV138==='swim'?'selected':''}>Плавание</option><option value="climb" ${o.movementModeV138==='climb'?'selected':''}>Лазание</option></select></div>
        ${itemStates.length?`<div class="scene-token-loadout-v105"><b>Состояние снаряжения</b>${itemStates.map(row=>`<span>${html(row.item.name||row.item.id)} (${html(row.slot)}): ${row.state.durabilityMax?`прочность ${row.state.durability}/${row.state.durabilityMax}`:`прочность не задана${row.state.pendingWear197?` · износ ${row.state.pendingWear197}`:''}`}${row.state.chargesMax?` · заряды ${row.state.charges}/${row.state.chargesMax}`:''}${row.state.broken?' · СЛОМАНО':''}</span>`).join('')}</div>`:''}
        ${Trauma195.ensure(o).injuryPoints?`<div class="scene-token-loadout-v105"><b>Травма ${injurySeverity129(o)} — ${Trauma195.ensure(o).injuryPoints}/10</b><span>${html(INJURY_LABELS_V129[injurySeverity129(o)]||'без штрафов')}. Восстановление HP травму не лечит.</span><button class="secondary" type="button" data-scene-treat-injury195>ЛЕЧИТЬ ТРАВМУ</button></div>`:''}
        <div class="small-note">Размер: ${html(window.GRPGUnitSizeV184.info(o.unitSize).label)} · ${window.GRPGUnitSizeV184.info(o.unitSize).count} гекс. (World Config)</div><div class="small-note">Эффективно: обзор ${hexLabel109(tokenVisionCells(o,scene))} · движение ${hexLabel109(tokenMoveCells(o,scene))} · атака ${hexLabel109(tokenAttackCells(o,scene))}</div>
        ${checkbox('visibleToPlayers',o.visibleToPlayers!==false,'Может быть виден игрокам')}${checkbox('sharesVisionWithPlayers',o.sharesVisionWithPlayers,'Даёт обзор игрокам')}${checkbox('hidden',o.hidden,'Скрыт')}${checkbox('proneV122',conditions.prone,'Лежит')}${checkbox('conditionDyingV138',conditions.dying,'Умирает')}${checkbox('conditionStabilizedV138',conditions.stabilized,'Стабилизирован')}${checkbox('conditionStunnedV138',conditions.stunned,'Оглушён')}${checkbox('conditionGrappledV138',conditions.grappled,'Захвачен')}${checkbox('conditionUnconsciousV138',conditions.unconscious,'Без сознания')}${checkbox('conditionHandsBusyV138',conditions.handsBusy,'Руки заняты')}${isControlledDevice200(o)?checkbox('linkJammedV129',o.linkJammedV129,'Связь дрона заглушена'):''}${checkbox('locked',o.locked,'Заблокировать ручное перемещение')}${checkbox('blockMovement',o.blockMovement,'Блокирует путь другим юнитам')}
        <div class="row"><button class="primary" type="submit">ПРИМЕНИТЬ</button><button class="danger" type="button" data-scene-delete-object-v104="1">УДАЛИТЬ</button></div>
      </form></aside>`;
    }
    if(selected.kind==='asset')return `<aside class="scene-inspector-v104"><div class="scene-inspector-head-v104"><b>АССЕТ</b><span>${html(o.name)}</span></div>${renderForgeAction287()}${renderUnbind287()}${o.lootStateV118?`<button type="button" class="secondary" data-scene-search-v118="${html(o.id)}">ОТКРЫТЬ ЯЩИК</button>`:''}<div class="small-note">Выберите ассет: углы — размер, круглый маркер — поворот. Shift сохраняет пропорции или задаёт шаг 15°.</div><form class="scene-inspector-form-v104" data-object-form-v104="asset">
      <div class="field"><label>Название</label><input class="input" name="name" value="${html(o.name)}"/></div><div class="cols2"><div class="field"><label>Ширина</label><input class="input" type="number" min=".25" step=".25" name="w" value="${o.w}"/></div><div class="field"><label>Высота</label><input class="input" type="number" min=".25" step=".25" name="h" value="${o.h}"/></div></div>
      <div class="cols2"><div class="field"><label>Поворот</label><input class="input" type="number" name="rotation" value="${num(o.rotation)}"/></div><div class="field"><label>Прозрачность</label><input class="input" type="number" min=".05" max="1" step=".05" name="opacity" value="${num(o.opacity,1)}"/></div></div>
      <div class="field"><label>Вид защиты</label><select class="select" name="coverType"><option value="none" ${normalizeCoverType120(o.coverType)==='none'?'selected':''}>Не является укрытием</option><option value="weak" ${normalizeCoverType120(o.coverType)==='weak'?'selected':''}>Слабое укрытие (+1)</option><option value="partial" ${normalizeCoverType120(o.coverType)==='partial'?'selected':''}>Частичное укрытие (+2)</option><option value="good" ${normalizeCoverType120(o.coverType)==='good'?'selected':''}>Хорошее укрытие (+3)</option><option value="total" ${normalizeCoverType120(o.coverType)==='total'?'selected':''}>Полное укрытие</option><option value="concealment" ${normalizeCoverType120(o.coverType)==='concealment'?'selected':''}>Маскировка (помеха)</option></select></div>
      <div class="cols2"><div class="field"><label>Бонус укрытия</label><input class="input" type="number" min="0" step="1" name="coverArmorBonus" value="${num(o.coverArmorBonus,coverDefaults120(normalizeCoverType120(o.coverType)).armor)}"/></div><div class="field"><label>Твёрдость при простреле</label><input class="input" type="number" min="0" step="1" name="coverHardness" value="${num(o.coverHardness,0)}"/></div></div><div class="small-note">Засчитывается только между атакующим и целью. Используется один лучший бонус укрытия или физического щита.</div>
      <div class="field"><label>Электроника</label><select class="select" name="sensorSignal312"><option value="">Нет</option><option value="active" ${o.sensorSignal312==='active'?'selected':''}>Активная</option><option value="passive" ${o.sensorSignal312==='passive'?'selected':''}>Пассивная</option></select></div>
      ${checkbox('sensorShielded312',o.sensorShielded312,'Электроника экранирована')}
      ${checkbox('coverPenetrable',o.coverPenetrable,'Можно прострелить полное укрытие через Твёрдость')}${checkbox('difficultTerrain',o.difficultTerrain,'Труднопроходимая местность: вход в гекс стоит 2 движения')}${checkbox('blockMovement',o.blockMovement,'Блокирует движение')}${checkbox('blockSight',o.blockSight,'Блокирует обзор')}${checkbox('visibleToPlayers',o.visibleToPlayers!==false,'Виден игрокам')}
      <div class="row"><button class="primary" type="submit">ПРИМЕНИТЬ</button><button class="secondary" type="button" id="scene-save-template-v104">В ШАБЛОНЫ</button><button class="danger" type="button" data-scene-delete-object-v104="1">УДАЛИТЬ</button></div></form></aside>`;
    return `<aside class="scene-inspector-v104"><div class="scene-inspector-head-v104"><b>ЗОНА</b><span>${html(o.label||o.shape||'Зона')}</span></div><form class="scene-inspector-form-v104" data-object-form-v104="zone">
      <div class="field"><label>Подпись</label><input class="input" name="label" value="${html(o.label||'')}"/></div><div class="field"><label>Цвет</label><input class="input" name="color" value="${html(o.color||'rgba(255,190,92,.35)')}"/></div>
      ${!['wall','polygon'].includes(o.shape)?`<div class="cols2"><div class="field"><label>Ширина</label><input class="input" type="number" min=".25" step=".25" name="w" value="${o.w}"/></div><div class="field"><label>Высота</label><input class="input" type="number" min=".25" step=".25" name="h" value="${o.h}"/></div></div>`:o.shape==='wall'?`<div class="field"><label>Толщина стены</label><input class="input" type="number" min=".04" step=".04" name="thickness" value="${num(o.thickness,.18)}"/></div>`:`<div class="small-note">Форма области задаётся нарисованным контуром.</div>`}
      ${o.shape==='polygon'?`<label class="field">Этаж<select class="select" name="zoneElevation233"><option value="">Обычная зона</option>${elevationOptions233(o.elevation233)}</select></label>`:''}
      ${o.shape==='wall'?`<div class="field"><label>Стена как укрытие</label><select class="select" name="coverType"><option value="none" ${normalizeCoverType120(o.coverType)==='none'?'selected':''}>Нет</option><option value="weak" ${normalizeCoverType120(o.coverType)==='weak'?'selected':''}>Слабое +1</option><option value="partial" ${normalizeCoverType120(o.coverType)==='partial'?'selected':''}>Частичное +2</option><option value="good" ${normalizeCoverType120(o.coverType)==='good'?'selected':''}>Хорошее +3</option><option value="total" ${normalizeCoverType120(o.coverType)==='total'?'selected':''}>Полное</option><option value="concealment" ${normalizeCoverType120(o.coverType)==='concealment'?'selected':''}>Маскировка</option></select></div><div class="cols2"><div class="field"><label>Бонус</label><input class="input" type="number" name="coverArmorBonus" min="0" value="${num(o.coverArmorBonus,coverDefaults120(normalizeCoverType120(o.coverType)).armor)}"/></div><div class="field"><label>Твёрдость</label><input class="input" type="number" name="coverHardness" min="0" value="${num(o.coverHardness,0)}"/></div></div>${checkbox('coverPenetrable',o.coverPenetrable,'Можно прострелить через Твёрдость')}`:''}
      ${checkbox('blockMovement',o.blockMovement,'Блокирует движение')}${checkbox('blockSight',o.blockSight,'Блокирует обзор')}${checkbox('visibleToPlayers',o.visibleToPlayers!==false,'Видна игрокам')}
      <div class="row"><button class="primary" type="submit">ПРИМЕНИТЬ</button><button class="danger" type="button" data-scene-delete-object-v104="1">УДАЛИТЬ</button></div></form></aside>`;
  }

  function audioApi(){return window.CombatAudioV37 || null;}
  function ambientSelection107(api,sceneId){
    const section=api?.state?.sceneAmbientSections?.[sceneId];
    if(section?.sectionId)return `section:${section.sectionId}:${section.mode==='random'?'random':'sequential'}`;
    const sound=api?.state?.sceneAmbient?.[sceneId];
    return sound?`sound:${sound}`:'';
  }
  function renderSounds104(scene){
    const api=audioApi();if(!api)return '<div class="small-note">Аудиобиблиотека недоступна.</div>';
    const q=String(local.ui.soundSearch||'').toLowerCase(),active=ambientSelection107(api,scene.id);
    return `<div class="scene-sound-drawer-v104"><div class="scene-sound-tools-v104"><input class="input" id="scene-sound-search-v104" placeholder="Поиск звука" value="${html(local.ui.soundSearch)}"/><input class="input" id="scene-sound-new-section-v104" placeholder="Новый раздел"/><button class="secondary" id="scene-sound-add-section-v104" type="button">＋ РАЗДЕЛ</button><button class="ghost" id="scene-stop-all-v104" type="button">СТОП ВСЁ</button></div>
      <div class="small-note scene-ambient-help-v107">Раздел можно назначить эмбиентом целиком: ПО ПОРЯДКУ проигрывает все треки последовательно и начинает заново, СЛУЧАЙНО выбирает следующий трек в случайном порядке.</div>
      <div class="scene-sound-sections-v104">${list(api.sections).map(section=>{const sounds=list(section.sounds).filter(s=>!q||String(s.name).toLowerCase().includes(q));const seq=`section:${section.id}:sequential`,rnd=`section:${section.id}:random`;return `<section class="scene-sound-section-v104"><header><input class="input scene-sound-section-name-v144" value="${html(section.name)}" data-scene-sound-section-rename-v144="${html(section.id)}" aria-label="Название раздела звуков"/><span><button class="ghost" type="button" data-scene-sound-section-delete-v144="${html(section.id)}">УДАЛИТЬ РАЗДЕЛ</button><button class="secondary" type="button" data-scene-sound-add-v104="${html(section.id)}">＋ ФАЙЛ</button><button class="ghost" type="button" data-scene-sound-random-v104="${html(section.id)}">▶ СЛУЧАЙНО</button><button class="ghost ${active===seq?'active':''}" type="button" data-scene-section-ambient-v107="${html(section.id)}" data-scene-section-mode-v107="sequential">ФОН ПО ПОРЯДКУ</button><button class="ghost ${active===rnd?'active':''}" type="button" data-scene-section-ambient-v107="${html(section.id)}" data-scene-section-mode-v107="random">ФОН СЛУЧАЙНО</button></span></header>${sounds.map(s=>`<div class="scene-sound-row-v104"><span>${html(s.name)}</span><span><button class="ghost" type="button" data-scene-sound-play-v104="${html(s.id)}">▶</button><button class="ghost" type="button" data-scene-sound-stop-v104="${html(s.id)}">■</button><button class="ghost ${active===`sound:${s.id}`?'active':''}" type="button" data-scene-sound-ambient-v104="${html(s.id)}">ФОН</button><button class="ghost" type="button" data-scene-sound-delete-v104="${html(section.id)}:${html(s.id)}">×</button></span></div>`).join('')||'<div class="small-note">Нет звуков.</div>'}</section>`;}).join('')}</div></div>`;
  }
  function renderSceneClose104(){
    return '<button class="secondary scene-close-v104" type="button" data-scene-close-v104>ЗАКРЫТЬ</button>';
  }
  function renderTop104(scene,runtime,showClose=true){
    const api=audioApi(), ambientChoice=ambientSelection107(api,scene.id);
    const sounds=list(api?.sections).flatMap(s=>list(s.sounds).map(x=>({...x,section:s.name}))),current=inBattle191(scene)&&list(runtime?.initiativeOrder).length?list(runtime.tokens).find(t=>t.id===runtime.initiativeOrder[Math.max(0,Math.min(list(runtime.initiativeOrder).length-1,num(runtime.turnIndex,0)))])||null:null;
    return `<header class="scene-top-v104"><div class="scene-top-title-v104"><b title="${html(scene.name)}">${html(scene.name)}</b><small>${scene.width}×${scene.height} гексов${current?` · Раунд ${Math.max(1,num(runtime.round,1))} · Ход: ${html(current.name)}`:''}</small></div>
      <div class="scene-top-controls-v104"><label>ТУМАН <select class="select scene-fog-select-v112" id="scene-fog-mode-top-v112"><option value="off" ${scene.fogMode==='off'?'selected':''}>ВЫКЛ.</option><option value="cover" ${scene.fogMode==='cover'?'selected':''}>ПОЛНЫЙ</option><option value="objects" ${scene.fogMode==='objects'?'selected':''}>ТОЛЬКО ОБЪЕКТЫ</option></select></label>
      <label>ФОН <select class="select" id="scene-ambient-v104"><option value="">— выключен —</option>${list(api?.sections).flatMap(section=>[...list(section.sounds).map(sound=>`<option value="sound:${html(sound.id)}" ${ambientChoice===`sound:${sound.id}`?'selected':''}>${html(section.name)} / ${html(sound.name)}</option>`),`<option value="section:${html(section.id)}:sequential" ${ambientChoice===`section:${section.id}:sequential`?'selected':''}>${html(section.name)} — весь раздел по порядку</option>`,`<option value="section:${html(section.id)}:random" ${ambientChoice===`section:${section.id}:random`?'selected':''}>${html(section.name)} — весь раздел случайно</option>`]).join('')}</select></label><button class="ghost" id="scene-ambient-stop-v104" type="button">■</button>
      ${Combat.isDm()&&activeMap193()?`<button class="secondary" id="scene-map-loot" type="button">ДОБЫЧА</button>`:''}
      <button class="ghost" id="scene-center-v108" type="button">ЦЕНТР КАРТЫ</button><button class="secondary ${local.ui.soundsOpen?'active':''}" id="scene-sounds-toggle-v104" type="button">ЗВУКИ</button><button class="secondary" id="scene-export-v104" type="button">ЭКСПОРТ</button><button class="secondary" id="scene-import-v104" type="button">ИМПОРТ</button>
      ${window.electronAPI?.openPlayerDisplay?`<button class="${Combat.displayWindowOpen?'danger':'primary'}" id="scene-display-v104" type="button">${Combat.displayWindowOpen?'ЗАКРЫТЬ ВТОРОЙ ЭКРАН':'ВТОРОЙ ЭКРАН'}</button>`:''}</div>
      ${showClose?renderSceneClose104():''}
      ${local.ui.soundsOpen?renderSounds104(scene):''}</header>`;
  }

  // Tactical presentation uses the same actions and runtime as the scene editor.
  function portrait226(row,extra=''){
    return `<span class="battle-portrait-v226 ${extra}" aria-hidden="true">${row.image?`<img src="${html(row.image)}" alt="" loading="lazy"/>`:`<span>${html(String(row.name||'?').slice(0,2).toUpperCase())}</span>`}</span>`;
  }
  function battleWeaponRows226(token){
    if(!token)return[];
    const selected=weaponForToken105(token),rows=isControlledDevice200(token)?(selected?[selected]:[]):ownedItems105(token,'weapon');
    if(!rows.length&&selected)rows.push(selected);
    return rows.map(weapon=>{
      const magazine=magazineState118(token,weapon),reserve=magazine.size?reserveAmmo118(token,weapon,magazine):null;
      // Inventory stores rounds, not detachable magazine objects. Full loads are an estimate.
      const rounds=reserve?reserve.compatible.reduce((sum,row)=>sum+num(row.ownedQty),0):0;
      const effects=list(weaponCopy258(token,weapon)?.aberration252?.effects).map(id=>window.GRPGAberrationWeapons?.describe(id)).filter(Boolean);
      return{weapon,magazine,rounds,effects,loads:magazine.size?Math.floor(rounds/magazine.size):0,selected:weapon.id===selected?.id,broken:itemBrokenV138(token,weapon),jammed:weaponMalfunction122(token,weapon)};
    });
  }
  function renderBattleWeapons226(token){
    return `<section class="battle-weapons-v226" aria-label="Оружие и боезапас"><h3>ВООРУЖЕНИЕ</h3><div class="battle-weapon-list-v226">${battleWeaponRows226(token).map(({weapon,magazine,rounds,loads,selected,broken,jammed,effects})=>`<button type="button" class="battle-weapon-v226 ${selected?'is-selected':''}" data-battle-weapon226="${html(weapon.id)}" aria-pressed="${selected}" ${token.burstStateV122||isControlledDevice200(token)?'disabled':''} title="${html(weapon.name)} · ${html(weapon.damage||'—')} урона · ${hexLabel109(num(weapon.range ?? token.attackRange ?? DEFAULT_ATTACK_WORLD))}">${portrait226(weapon)}<span><b>${html(weapon.name||'Безоружная атака')}</b><small>Урон ${html(weapon.damage||'—')} · ${hexLabel109(num(weapon.range ?? token.attackRange ?? DEFAULT_ATTACK_WORLD))}</small>${magazine.size?`<strong class="${magazine.loaded?'':'is-empty'}">${magazine.loaded}<em> / ${magazine.size}</em></strong><small>Запас: ${rounds} патр. ≈ ${loads} полн. магаз.</small><small>${html(ammoForWeapon118(weapon,magazine)?.name||'Патроны не выбраны')}</small>`:'<small>Без магазина</small>'}${effects.length?`<small title="${html(effects.join(' · '))}">${html(effects.join(' · '))}</small>`:''}${broken?'<small class="battle-danger-v226">СЛОМАНО</small>':jammed?'<small class="battle-danger-v226">ОТКАЗ</small>':''}</span></button>`).join('')||'<p>Оружие отсутствует</p>'}</div></section>`;
  }
  function selectedStatus104(token){
    const labels={dying:`Умирает · УКС ${num(token.critical229?.damage)} · сложность ${window.GRPGCombatRulesV119.stabilizationDifficulty(token)}`,stabilized:'Стабилизирован',prone:'Лежит',stunned:'Оглушён',grappled:'Захвачен',unconscious:'Без сознания',cannotHeal:'Лечение запрещено',handsBusy:'Руки заняты'};
    const states=Object.entries(conditionStateV138(token)).filter(([,value])=>value).map(([key])=>labels[key]||key);
    if(token.dead229)states.push('Погиб');
    if(token.aim229)states.push(`Прицеливание +${token.aim229.bonus}`);
    if(token.brace229)states.push('Упор');
    if(token.help229)states.push(`Помощь +${token.help229.bonus}`);
    if(withdrawn194(token))states.push('Выведен из боя');
    const injury=Trauma195.ensure(token);
    if(injury.injuryPoints)states.push(`Травма ${injury.degree} · ${injury.injuryPoints}/10 · проверки −${injuryCheckPenalty129(token)}${injuryDisadvantage129(token)?' · помеха':''}`);
    if(token.dashUsedV198&&inBattle191())states.push('Рывок');
    if(token.burstStateV122)states.push(`Очередь ${token.burstStateV122.nextShot}/${token.burstStateV122.maxShots}`);
    return states.concat(list(token.timedModifiersV122).map(modifier=>modifier.name||modifier.id));
  }
  function renderSelectedUnit104(scene){
    const token=selectedToken104();
    if(!token)return '';
    const combat=inBattle191(scene),device=isControlledDevice200(token);
    const movement=movementState198(token,scene),defense=incomingDefense119(token,'light');
    const actions=device?(canCombatAct129(token)?'Операция доступна':'Операция недоступна')
      :combat?`Действие ${actionSpent191(token)?'0':'1'}`:'Действие без лимита';
    const resources=[
      actions,
      device?'':`Реакция ${reactionAvailable195(token)?'доступна':'недоступна'}`,
      combat?`Движение ${movement.remaining}/${movement.budget}`:'Движение без лимита',
      !device&&num(token.droneActions)>0?`Такты дронов ${droneActions225(token)}/${token.droneActions}`:''
    ].filter(Boolean);
    if(movement.carries)resources.push(`Вес ${movement.weight.toFixed(2)}/${movement.capacity.toFixed(2)}${movement.factor<1?' · перегруз':''}`);
    const elevation=window.GRPGCombatVisionV225.elevationAt(scene,centerOf(token));
    const states=selectedStatus104(token);
    return `<aside class="scene-selected-unit-v104" aria-label="Выбранный участник">
      <strong>${html(token.name)}</strong> · HP ${Math.max(0,num(token.hpCurrent))}/${Math.max(1,num(token.hpMax,1))} · КБ ${defense.defenseBonus} · Защита ${defense.damageReduction} · Обзор ${tokenVisionCells(token,scene)}${elevation?` · Этаж ${elevation}`:''}
      <div>${html(resources.join(' · '))}</div>
      ${states.length?`<div class="scene-selected-states-v104">${html(states.join(' · '))}</div>`:''}
    </aside>`;
  }
  function modifierTokens322(playerId){
    return Object.keys(COMBAT_SCENES).flatMap(id=>list(Combat.getRuntime(id)?.tokens)).filter(t=>t.playerId===playerId);
  }
  function modifierRows322(playerId){
    const user=App.state.users?.[playerId];if(!user)return [];
    const token=list(Combat.getRuntime()?.tokens).find(t=>t.playerId===playerId)||modifierTokens322(playerId)[0];
    const timed=token?.timedModifiersV122||user.combatState093?.lua204?.modifiers||[];
    const rows=list(user.modifiers).map((m,i)=>({key:'personal:'+i,kind:'personal',index:i,id:m.id,name:m.name||m.sourceName||m.target||m.id,details:`${m.target||''} ${m.op||'add'} ${m.value??''}`,duration:'Личный · без срока'}));
    for(const m of timed){const d=m.duration204;rows.push({key:'timed:'+m.id,kind:'timed',id:m.id,name:m.name||m.id,details:[m.states322?.cannotHeal?'Лечение запрещено':'',...list(m.effects).map(e=>`${e.property||e.target}: ${e.value}`)].filter(Boolean).join(' · '),duration:!d?`${m.remainingTurns} ход.`:d.scope==='manual'?'Бессрочно · снять вручную':d.scope==='battle'?'До нового боя':d.scope==='scene'?'До новой сцены':`${d.remaining??d.count} ${d.scope==='turn'?'собств. ход.':'раунд.'} · ${d.phase}`,source:m.sourceId});}
    const effects=token?.luaCombat312?.effects||user.combatState093?.lua204?.combat312?.effects||[];
    for(const m of effects)rows.push({key:'restriction:'+m.id,kind:'restriction',id:m.id,name:m.name||m.kind,details:m.kind,duration:m.duration?.scope==='manual'?'Бессрочно':m.duration?.scope||'Без срока'});
    if((token?.conditionsV138||user.combatState093?.conditions)?.cannotHeal)rows.push({key:'condition:cannotHeal',kind:'condition',id:'cannotHeal',name:'Лечение запрещено',duration:'Состояние · до нового боя'});
    return rows;
  }
  async function removePlayerModifier322(playerId,key){
    if(!Combat.isDm())throw Error('Снимать эффекты может только ДМ');
    if(!local.loaded)await loadLocalStore();
    const row=modifierRows322(playerId).find(r=>r.key===key);if(!row)throw Error('Эффект уже изменился; откройте список повторно');
    return runOperation194('Снятие модификатора',async()=>{
      const user=App.state.users[playerId],tokens=modifierTokens322(playerId);
      const remove=token=>{
        if(row.kind==='timed')token.timedModifiersV122=list(token.timedModifiersV122).filter(m=>m.id!==row.id);
        if(row.kind==='restriction'&&token.luaCombat312)token.luaCombat312.effects=list(token.luaCombat312.effects).filter(m=>m.id!==row.id);
        if(row.kind==='condition'&&token.conditionsV138)token.conditionsV138.cannotHeal=false;
      };
      if(row.kind==='personal')user.modifiers=list(user.modifiers).filter((m,i)=>i!==row.index);
      if(user.combatState093){const state=user.combatState093,bridge={timedModifiersV122:state.lua204?.modifiers,luaCombat312:state.lua204?.combat312,conditionsV138:state.conditions};remove(bridge);if(state.lua204){state.lua204.modifiers=bridge.timedModifiersV122||[];state.lua204.combat312=bridge.luaCombat312;}state.conditions=bridge.conditionsV138||{};}
      for(const token of tokens)remove(token);
      for(const token of Object.values(local.store.session193?.participants||{}))if(token.playerId===playerId)remove(token);
      App.state.users[playerId]=normalizePlayerProfileV2(user);
      for(const id of Object.keys(COMBAT_SCENES))refreshRuntimeSources122(id);
      const live=list(Combat.getRuntime()?.tokens).find(t=>t.playerId===playerId)||tokens[0];if(live)updatePlayerHp105(live);
      if(!tokens.length&&Sync.config?.enabled){const pushed=await pushCombatProfile120(playerId,combatProfilePatch120(App.state.users[playerId]));if(pushed?.ok===false)throw Error(pushed.message||'Профиль не сохранён');}
      await checkpointCombat120('Снятие модификатора ДМом',true);Combat.render();return true;
    });
  }
  Combat.openModifierManager322=async function(playerId){
    if(!this.isDm())return;if(!local.loaded)await loadLocalStore();
    const rows=modifierRows322(playerId),user=App.state.users[playerId];if(!user)return;
    const choice=await combatModal119({title:'Модификаторы персонажа',subtitle:user.displayName||playerId,body:rows.length?`<div class="scene-lua-reactions-v119">${rows.map(row=>`<label><input type="radio" name="modifier322" value="${html(row.key)}"/><span><b>${html(row.name)}</b><small>${html([row.details,row.duration,row.source?'Источник: '+row.source:''].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>`:'<p>Личных и временных модификаторов нет.</p>',confirm:'СНЯТЬ ВЫБРАННЫЙ',decline:'ЗАКРЫТЬ',read:form=>form.elements.modifier322?.value||'',validate:value=>value?'':'Выберите эффект'});
    if(!choice)return;await removePlayerModifier322(playerId,choice);
    if(Wiki.currentView?.type==='player'&&Wiki.currentView.id===playerId)Wiki.showEntity('player',playerId);
    return this.openModifierManager322(playerId);
  };
  const modifierButton322=playerId=>`<button class="secondary" type="button" data-player-modifiers322="${html(playerId)}">МОДИФИКАТОРЫ · СНЯТЬ ЭФФЕКТ</button>`;
  const wikiBefore322=Wiki.showEntity.bind(Wiki);
  Wiki.showEntity=function(type,id,...args){const result=wikiBefore322(type,id,...args);if(type==='player'&&Combat.isDm()&&App.state.users?.[id]){const host=document.getElementById('wiki-detail');if(host&&!host.querySelector('[data-player-modifiers322]'))host.insertAdjacentHTML('afterbegin',modifierButton322(id));}return result;};
  function battleAction226(action,label,enabled,reason=''){
    return `<button type="button" class="battle-command-v226 ${local.ui.action===action?'active':''}" data-scene-action-v104="${action}" ${enabled?'':'disabled'} aria-pressed="${local.ui.action===action}" title="${html(reason||label)}">${label}</button>`;
  }
  function renderBattleHud226(scene,runtime){
    const token=selectedToken104();
    if(!token)return `<footer class="battle-hud-v226 is-empty"><b>Выберите участника на карте или в очереди ходов</b><button type="button" data-battle-current226>ТЕКУЩИЙ ЮНИТ</button></footer>`;
    const current=Combat.getCurrentTurnToken?.(),movement=movementState198(token,scene),can=canCombatAct129(token)&&!operationReason191(),weapon=weaponForToken105(token),magazine=magazineState118(token,weapon),freeAction=can&&!actionSpent191(token),attackReady=can&&(!actionSpent191(token)||Boolean(token.burstStateV122))&&weapon&&!itemBrokenV138(token,weapon)&&!weaponMalfunction122(token,weapon)&&(magazine.size===0||magazine.loaded>=ammoPerShot118(weapon));
    return `<footer class="battle-hud-v226" aria-label="Боевые действия"><div class="battle-kit-v226">${renderBattleWeapons226(token)}</div><div class="battle-hud-bottom-v226"><div class="battle-commands-v226">${token.playerId?modifierButton322(token.playerId):''}${battleAction226('move','ДВИЖЕНИЕ',canMechanicalMove108(token)&&movement.remaining>0&&!operationReason191(),'Выберите гекс назначения')}${battleAction226('attack',token.burstStateV122?'ПРОДОЛЖИТЬ ОЧЕРЕДЬ':'АТАКА',attackReady,'Выберите цель на карте. Для атаки нужны действие или продолжение очереди и заряженное исправное оружие.')}${battleAction226('grenade','ГРАНАТА',freeAction&&!isControlledDevice200(token)&&ownedItems105(token,'grenade').length>0)}${renderReloadAction120()}${renderPostureAction128()}${renderDash198()}${renderDisengageAction122()}${renderMalfunctionAction122()}${renderBurstFinish122()}${renderSearchAction118()}${renderForgeAction287()}${renderUnbind287()}${renderActiveSkills118()}${renderActiveEquipment129()}${renderDeviceActions129()}${local.ui.action==='grenade'?renderActionEquipment105(scene,runtime):''}<button class="battle-end-turn-v226" id="scene-next-turn-v104" type="button" ${!current||operationReason191()?'disabled':''}>ЗАВЕРШИТЬ ХОД <small>${html(current?.name||'Нет участника')}</small></button></div></div></footer>`;
  }
  async function editPlayerSides231(){
    const scene=Combat.getScene(),runtime=Combat.getRuntime();
    const players=[...new Map(list(runtime?.tokens).filter(token=>token.playerId).map(token=>[token.playerId,token.name])).entries()];
    if(!players.length){Toast.show('Добавьте персонажей игроков на карту','info');return;}
    const sides=[[0,'Нижняя'],[90,'Левая'],[180,'Верхняя'],[270,'Правая']];
    const rows=players.map(([id,name],index)=>`<tr><th scope="row"><label for="side231_${index}">${html(name)}</label></th><td><select class="select" id="side231_${index}" name="side231_${index}" aria-label="Сторона экрана: ${html(name)}">${sides.map(([angle,label])=>`<option value="${angle}" ${num(scene.playerSides231?.[id])===angle?'selected':''}>${label}</option>`).join('')}</select></td></tr>`).join('');
    const body=`<table class="scene-player-sides-v232" aria-label="Персонажи игроков на карте"><thead><tr><th scope="col">Персонаж</th><th scope="col">Сторона экрана</th></tr></thead><tbody>${rows}</tbody></table>`;
    const values=await combatModal119({title:'Стороны второго экрана',subtitle:'Стороны указаны относительно карты на втором экране. Во время хода персонажа интерфейс и токены поворачиваются к его стороне.',body,confirm:'СОХРАНИТЬ',decline:'ОТМЕНИТЬ',read:form=>Object.fromEntries(players.map(([id],index)=>[id,Number(form.elements['side231_'+index].value)]))});
    if(!values||Combat.getScene()?.id!==scene.id)return;
    scene.playerSides231={...scene.playerSides231,...values};
    queueStoreSave();broadcastScene104();
  }
  function renderTactical226(scene,runtime){
    const current=Combat.getCurrentTurnToken?.(),selected=selectedToken104(),tokens=new Map(list(runtime.tokens).map(token=>[token.id,token]));
    return `<div class="scene-tactical-v226"><header class="battle-top-v226"><div class="battle-title-v226"><small>БОЕВОЙ РЕЖИМ · РАУНД ${Math.max(1,num(runtime.round,1))}</small><b>${html(scene.name)}</b></div><div class="battle-top-actions-v226">${activeMap193()?'<button type="button" id="scene-map-loot">ДОБЫЧА</button>':''}<button type="button" data-battle-current226>ТЕКУЩИЙ ЮНИТ</button><button type="button" data-publish191>ПОКАЗАТЬ ИГРОКАМ</button>${renderWebBattleControl()}<button type="button" data-battle-mode191>ПАУЗА БОЯ</button><button type="button" data-battle-tools226 aria-expanded="${Boolean(local.ui.battleTools226)}" aria-controls="battle-tools226">ИНСТРУМЕНТЫ ДМа</button>${renderSceneClose104()}</div></header><main class="battle-map-v226">${renderBoard104(scene,runtime,true)}<nav class="battle-order-v226 battle-order-overlay-v227" aria-label="Очередь ходов">${window.GRPGCombatPresentationV227.order(list(runtime.initiativeOrder).map(id=>tokens.get(id)).filter(Boolean),{currentId:current?.id,selectedId:selected?.id,interactive:true,showNpcHealth:true})}</nav><div class="battle-map-tools-v226">${actionButton('select','ВЫБОР')}${actionButton('pan','РУКА')}${actionButton('measure','ЛИНЕЙКА')}<button type="button" data-player-sides231>СТОРОНЫ ЭКРАНА</button>${playerNamesButton322(scene)}<button type="button" data-player-camera247>Камера игроков · ${scene.playerCameraMode247==='full'?'Вся карта':'Вид ДМа'}</button><span>${html({height:'Обведите контур этажа',move:'Выберите гекс назначения',attack:'Выберите цель атаки',grenade:'Укажите точку броска гранаты'}[local.ui.action]||'Выберите участника')}</span></div><div class="battle-feedback-v226">${renderOperation194()}<span role="status" data-operation191>${html(operationReason191()||'')}</span></div></main>${renderBattleHud226(scene,runtime)}${local.ui.battleTools226?`<aside class="battle-tools-v226" id="battle-tools226" aria-label="Инструменты ДМа"><header><b>ИНСТРУМЕНТЫ ДМа</b><button type="button" data-battle-tools226 aria-label="Закрыть инструменты ДМа">ЗАКРЫТЬ</button></header><details open><summary>Сцена и участники</summary>${renderLifecycle193(scene,runtime)}</details><details><summary>Карты и объекты</summary>${renderLeft104()}</details><details open><summary>Инспектор</summary>${renderInspector104(scene,runtime)}</details><details><summary>Экран, звук и архив</summary>${renderTop104(scene,runtime,false)}</details><details><summary>Шаблоны и измерения</summary>${actionButton('circle','КРУГ')}${actionButton('cone','КОНУС')}${actionButton('wall','СТЕНА')}${actionButton('area','ОБЛАСТЬ')}${actionButton('height','ВЫСОТА')}${actionButton('clear','ОЧИСТИТЬ')}</details></aside>`:''}</div>`;
  }

  const panelScrollV137=new Map();
  const scrollSelectorsV137=['.scene-unit-scroll-v105','.scene-palette-grid-v104','.scene-tree-v104','.scene-sound-drawer-v104','.scene-inspector-v104','.battle-order-v226','.battle-weapon-list-v226','.battle-ability-list-v226','.battle-hud-v226','.battle-tools-v226'];
  let renderedSceneV137='';
  Combat.render = function() {
    return measureDiagnostic('combat.render', () => {
      const result = renderCombatDiagnosticsBase.call(this);
      if (this.isDm()) {
        const root = document.getElementById('combat-content');
        diagnostics?.mount(root?.querySelector('.battle-top-v226, .scene-center-v104 .scene-session-stack-v193'));
      }
      return result;
    });
  };
  function renderCombatDiagnosticsBase() {
    ensureCombatModuleMarkup();
    const root=document.getElementById('combat-content'); if(!root)return;
    root.parentElement.querySelector(':scope > .fs-header')?.remove();
    root.parentElement.setAttribute('aria-label','Тактическая сцена');
    const drawerDetails226=[...root.querySelectorAll('.battle-tools-v226>details')].map(node=>node.open);
    if(drawerDetails226.length)local.ui.hudDetails226=drawerDetails226;
    if(!this.isDm()) { root.innerHTML=`<div class="card pad18 scene-empty-v104"><span>Сцены доступны только ДМу.</span>${renderSceneClose104()}</div>`; return; }
    if(!local.loaded){ root.innerHTML=`<div class="card pad18 scene-empty-v104"><span>Загрузка локальных сцен…</span>${renderSceneClose104()}</div>`; loadLocalStore().then(()=>this.render()); return; }
    if(!this.selectedSceneId || !COMBAT_SCENES[this.selectedSceneId]) this.selectedSceneId=COMBAT_SCENE_LIST[0]?.id||null;
    const scene=this.getScene();
    if(!scene){ root.innerHTML=`<div class="scene-empty-v104"><b>Нет карт</b><button class="primary" id="scene-new-v104" type="button">СОЗДАТЬ КАРТУ</button>${renderSceneClose104()}</div>`; return; }
    if(renderedSceneV137)for(const selector of scrollSelectorsV137){const node=root.querySelector(selector);if(node)panelScrollV137.set(renderedSceneV137+selector,{top:node.scrollTop,left:node.scrollLeft});}
    ensureSession193();
    document.getElementById('mod-combat')?.classList.toggle('tactical-layout-v227',inBattle191(scene));
    const runtime=this.getRuntime(scene.id);
    if(!activeMap193())Session193.project(local.store.session193,scene.id,runtime);
    syncUnitSizes184(scene,runtime);
    if(inBattle191(scene)&&!this.selectedObject&&local.ui.hudScene226!==scene.id){const current=this.getCurrentTurnToken?.();if(current)this.selectedObject={kind:'token',id:current.id};}
    local.ui.hudScene226=inBattle191(scene)?scene.id:'';
    const previousStage=root.querySelector('#combat-stage');
    const shotLayer=previousStage?.dataset.sceneId===scene.id?previousStage.querySelector('.combat-shot-layer'):null;
    root.innerHTML=inBattle191(scene)?renderTactical226(scene,runtime):`<div class="scene-editor-v104">${renderTop104(scene,runtime)}${renderLeft104()}<main class="scene-center-v104"><div class="scene-session-stack-v193">${renderSession191(scene,runtime)}${renderCriticalAdvance229()}${renderLifecycle193(scene,runtime)}${renderOperation194()}</div>${renderBoard104(scene,runtime)}</main>${renderInspector104(scene,runtime)}</div>`;
    updateWebBattleControl();
    root.querySelectorAll('.battle-tools-v226>details').forEach((node,index)=>{if(local.ui.hudDetails226?.[index]!=null)node.open=local.ui.hudDetails226[index];});
    const stage=document.getElementById('combat-stage');
    if(shotLayer)stage?.append(shotLayer);
    window.GRPGCombatPresentationV227.paintShots(stage,scene,recentShots247.filter(shot=>shot.sceneId===scene.id));
    renderedSceneV137=scene.id;
    for(const selector of scrollSelectorsV137){const node=root.querySelector(selector),pos=panelScrollV137.get(scene.id+selector);if(node&&pos){node.scrollTop=pos.top;node.scrollLeft=pos.left;}}
    const turn226=scene.id+':'+(this.getCurrentTurnToken?.()?.id||'');
    if(inBattle191(scene)&&local.ui.hudTurn226!==turn226){root.querySelector('.battle-order-unit-v226.is-current')?.scrollIntoView?.({block:'nearest',inline:'nearest'});local.ui.hudTurn226=turn226;}
    // Keep board sizing and camera transform in the same JS task as DOM replacement: no one-frame jump to a default frame.
    try{const viewport=document.getElementById('combat-stage-viewport');this.syncViewportBoardFrame?.(scene,viewport);this.applyViewTransform?.(viewport);}catch{}
    local.boardResize227?.disconnect();
    const viewport227=document.getElementById('combat-stage-viewport');
    if(window.ResizeObserver&&viewport227){
      local.boardResize227=new ResizeObserver(()=>{if(!viewport227.isConnected||UI.activeModuleId!=='combat'||viewport227.clientWidth<=0||viewport227.clientHeight<=0||Combat.getScene()?.id!==scene.id)return;Combat.syncViewportBoardFrame?.(scene,viewport227);Combat.applyViewTransform?.(viewport227);broadcastScene104();});
      local.boardResize227.observe(viewport227);
    }
    broadcastScene104();
    updateOperation191();refreshAbilityWindow192();
    const modeButton=document.querySelector('[data-battle-mode191]');if(modeButton&&!activeMap193())modeButton.hidden=true;
  };

  function addScene104(){
    const scene=createBlankCombatScene();scene.mode='standard';scene.category=local.ui.sceneCategory==='all'?'Общее':local.ui.sceneCategory;scene.scalePerHex=1;scene.scaleLabel='гекс';scene.parentId='';scene.templates=[];
    COMBAT_SCENES[scene.id]=normalizeCombatScene(scene);sortCombatScenes();ensureCombatRuntime(scene.id);Combat.selectedSceneId=scene.id;Combat.selectedObject=null;queueStoreSave();Combat.render();
  }
  function deleteScene104(sceneId){
    if(!sceneId||!COMBAT_SCENES[sceneId])return;
    if(local.store?.session193?.activeMapId===sceneId){Toast.show('Сначала перенесите игровую сцену на другую карту','info');return;}
    if([...list(Combat.getRuntime(sceneId)?.tokens),...list(scene.assets)].some(pendingLootV137)){Toast.show('Сначала завершите передачу добычи.','info');return;}
    if(!confirm(`Удалить сцену «${COMBAT_SCENES[sceneId].name}»?`))return;
    Object.values(COMBAT_SCENES).forEach(s=>{if(s.parentId===sceneId)s.parentId='';});delete COMBAT_SCENES[sceneId];delete ensureCombatState().scenes[sceneId];delete ensureCombatState().cameraByScene?.[sceneId];delete local.cameraRuntime?.[sceneId];if(local.store?.cameraByScene)delete local.store.cameraByScene[sceneId];sortCombatScenes();Combat.selectedSceneId=COMBAT_SCENE_LIST[0]?.id||null;Combat.selectedObject=null;queueStoreSave();Combat.render();broadcastScene104();
  }
  function duplicateScene104(sceneId){
    const scene=COMBAT_SCENES[sceneId];if(!scene)return;if([...list(Combat.getRuntime(sceneId)?.tokens),...list(scene.assets)].some(pendingLootV137)){Toast.show('Сначала завершите передачу добычи.','info');return;}const id=makeId('scene');const copy=normalizeCombatScene({...clone(scene),id,name:`${scene.name} — копия`,parentId:scene.parentId||''});for(const asset of list(copy.assets))if(asset.lootStateV118){asset.id=makeId('asset');const rekey=instance=>{instance.id=makeId('item');for(const mod of list(instance.attachments))rekey(mod.copy);};for(const row of list(asset.lootStateV118.items))for(const instance of list(row.copiesV287))rekey(instance);asset.lootStateV118.pendingTransfersV137={};}COMBAT_SCENES[id]=copy;ensureCombatState().scenes[id]=Session193.forkMap(ensureCombatRuntime(sceneId),makeId);sortCombatScenes();Combat.selectedSceneId=id;queueStoreSave();Combat.render();
  }
  async function requestLocalImage104(stem='scene_asset'){
    return new Promise(resolve=>{
      const input=document.createElement('input');
      input.type='file'; input.accept='image/*,.dds,image/vnd.ms-dds,application/octet-stream';
      input.style.position='fixed'; input.style.left='-10000px'; input.style.top='-10000px'; input.style.opacity='0';
      document.body.appendChild(input);
      let settled=false;
      const finish=value=>{if(settled)return;settled=true;try{input.remove();}catch{}resolve(value||null);};
      input.addEventListener('change',async()=>{
        const file=input.files?.[0]; if(!file){finish(null);return;}
        try{
          const nativePath=window.electronAPI?.getPathForFile?.(file)||'';
          const isDds=String(file.name||'').toLowerCase().endsWith('.dds')||String(file.type||'').toLowerCase().includes('dds');
          if(nativePath&&!isDds&&window.electronAPI?.saveLocalCombatAssetFile){
            const res=await window.electronAPI.saveLocalCombatAssetFile({filePath:nativePath,preferredStem:stem});
            if(res?.ok&&(res.url||res.localUrl)){finish(res.url||res.localUrl);return;}
            if(res?.message)throw new Error(res.message);
          }
          const dataUrl=await readImageFileAsRenderableDataUrlV51(file);
          if(window.electronAPI?.saveLocalCombatAsset){
            const res=await window.electronAPI.saveLocalCombatAsset({dataUrl,preferredStem:stem});
            if(res?.ok&&(res.url||res.localUrl)){finish(res.url||res.localUrl);return;}
            if(res?.message)throw new Error(res.message);
          }
          finish(dataUrl);
        }catch(e){Toast.show(`Не удалось загрузить изображение: ${e?.message||e}`,'err');finish(null);}
      },{once:true});
      input.addEventListener('cancel',()=>finish(null),{once:true});
      input.click();
    });
  }
  Combat.requestImage=requestLocalImage104;
  async function importAsset104(){
    try{
      let saved=null;
      let originalAssetName='Новый ассет';
      if(window.electronAPI?.chooseCombatMedia&&window.electronAPI?.saveLocalCombatAssetFile){
        const picked=await window.electronAPI.chooseCombatMedia({kind:'image'});
        if(picked?.canceled)return;
        const filePath=String(picked?.filePaths?.[0]||'');
        if(!filePath)throw new Error(picked?.message||'Файл не выбран');
        const sourceBase=(filePath.split(/[\/]/).pop()||'scene_library');
        const stem=sourceBase.replace(/\.[^.]+$/,'');
        originalAssetName=String(stem||'Новый ассет').trim()||'Новый ассет';
        saved=await window.electronAPI.saveLocalCombatAssetFile({filePath,preferredStem:stem});
        if(!saved?.ok)throw new Error(saved?.message||'Не удалось скопировать ассет');
      } else {
        const image=await requestLocalImage104('scene_library'); if(!image)return;
        saved={ok:true,url:image,localUrl:image,imageMeta:null};
      }
      const image=String(saved.url||saved.localUrl||'');
      if(!image)throw new Error('Локальный файл ассета не создан');
      // Packaged Electron does not support window.prompt(). Asset import must never depend on it.
      // Use the source filename as the initial library name; it can be edited after placement.
      const name=originalAssetName;
      const category=local.ui.assetCategory!=='all'&&local.ui.assetCategory!=='favorites'?local.ui.assetCategory:'Общее';
      const meta=saved.imageMeta&&typeof saved.imageMeta==='object'?saved.imageMeta:null;
      const aspect=meta?.width&&meta?.height?meta.width/meta.height:1;
      const asset=normalizeLibraryAsset({id:makeId('assetlib'),name,image,category,favorite:false,createdAt:new Date().toISOString(),imageMeta:meta,w:2,h:clamp104(2/Math.max(.1,aspect),.25,10)});
      local.store.assetLibrary=Array.isArray(local.store.assetLibrary)?local.store.assetLibrary:[];
      local.store.assetLibrary.push(asset);
      if(!local.store.assetCategories.includes(category))local.store.assetCategories.push(category);
      local.ui.assetCategory=category;
      const result=await saveStoreNow();
      if(result?.ok===false)throw new Error(result?.message||'Не удалось сохранить библиотеку ассетов');
      Combat.render();
      Toast.show(`Ассет «${name}» добавлен в локальную библиотеку`,'ok');
    }catch(e){console.error('SCENE_ASSET_IMPORT_V110_FAILED',e);Toast.show(`Не удалось добавить ассет: ${e?.message||e}`,'err');}
  }
  function placeLibraryAsset104(id, point){const lib=local.store.assetLibrary.find(a=>a.id===id),scene=Combat.getScene();if(!lib||!scene){Toast.show('Ассет не найден в локальной библиотеке','err');return;}scene.assets=Array.isArray(scene.assets)?scene.assets:[];const obj=normalizeCombatAsset({...clone(lib),id:makeId('asset'),libraryId:lib.id,x:clamp104(point.x-lib.w/2,0,Math.max(0,scene.width-lib.w)),y:clamp104(point.y-lib.h/2,0,Math.max(0,scene.height-lib.h))});scene.assets.push(obj);Combat.selectedObject={kind:'asset',id:obj.id};local.ui.pendingPlacement=null;queueStoreSave();Combat.render();broadcastScene104();}
  function createEquipmentUnit105(id){const item=equipmentItem105(id);if(!item||!['turret','drone'].includes(item.type))return null;return normalizeCombatToken({id:`token_${item.type}_${item.id}_${Date.now().toString(36)}`,type:item.type,name:item.name||item.id,image:item.image||'',equipmentItemId:item.id,equipmentType:item.type,x:0,y:0,w:1,h:1,hpCurrent:item.unitHp||10,hpMax:item.unitHp||10,initiative:item.unitInitiative||0,armorClass:item.unitArmorClass||10,visionRange:item.unitVisionRange||0,moveRange:item.unitMoveRange||0,attackRange:item.range||0,color:item.type==='drone'?'#b9a7ff':'#ffd078',visibleToPlayers:true,showNameToPlayers:item.showNameToPlayers!==false,sharesVisionWithPlayers:false,blockMovement:true,weaponId:item.id});}
  function createFaunaUnitV146(id){const fauna=Data.getFauna?.(id)||FAUNA?.[id];if(!fauna)return null;const hp=Math.max(1,num(fauna.hpMax??fauna.hp,10));return normalizeCombatToken({id:`token_fauna_${fauna.id}_${Date.now().toString(36)}`,type:'fauna',faunaId:fauna.id,name:fauna.name||fauna.id,image:fauna.image||'',x:0,y:0,w:1,h:1,hpCurrent:hp,hpMax:hp,initiative:num(fauna.initiative),initiativeBonus:num(fauna.initiative),armorClass:Math.max(0,num(fauna.armorClass,10)),defense:Math.max(0,num(fauna.defense)),visionRange:Math.max(0,num(fauna.visionRange,6)),moveRange:Math.max(0,num(fauna.moveRange,6)),attackRange:Math.max(0,num(fauna.attackRange??fauna.range,1)),color:'#c49a63',visibleToPlayers:true,showNameToPlayers:fauna.showNameToPlayers!==false,sharesVisionWithPlayers:false,blockMovement:true});}
  async function placeUnit104(kind,id,point){const scene=Combat.getScene(),runtime=Combat.getRuntime();if(!scene||!runtime)return;let token=kind==='player'?createPlayerCombatToken(id):kind==='npc'?createNpcCombatToken(id):kind==='equipment-unit'?createEquipmentUnit105(id):kind==='fauna-unit'?createFaunaUnitV146(id):null;if(!token){Toast.show('Не удалось создать юнит','err');return;}token=normalizeCombatToken({...token,id:token.playerId?token.id:makeId('token'),visibleToPlayers:true});fitTokenToHex107(token,scene,nearestHexCenter107(scene,point));if(!window.GRPGUnitSizeV184.inBounds(token.unitSize,scene,centerOf(token))||window.GRPGUnitSizeV184.probes(token,centerOf(token)).some(p=>movementBlockedAt(scene,p.x,p.y,token.id,0,true))){Toast.show('Для юнита этого размера недостаточно свободных гексов','info');return;}if(token.playerId&&runtime.tokens.some(t=>t.playerId===token.playerId)){Toast.show('Этот персонаж уже размещён на карте','info');return;}if(token.npcId)ensureNpcGear287(token);hydratePlaced193(token,scene.id);runtime.tokens.push(token);Combat.selectedObject={kind:'token',id:token.id};local.ui.pendingPlacement=null;Combat.syncInitiative(scene.id,false);if(runtime.pendingTurnStart193===token.id){await beginPlacedTurn193(token,runtime);await checkpointCombat120('Размещение текущего участника',false);}else queueStoreSave();Combat.render();broadcastScene104();}
  function placeZone104(shape,point){const scene=Combat.getScene();if(!scene)return;const dims=shape==='line'?{w:4,h:.5}:shape==='cone'?{w:4,h:4}:shape==='circle'?{w:3,h:3}:{w:3,h:3};const zone=normalizeCombatTemplate({id:makeId('zone'),shape,name:'Зона',label:'',x:point.x-dims.w/2,y:point.y-dims.h/2,w:dims.w,h:dims.h,color:'rgba(255,190,92,.35)',visibleToPlayers:true,blockMovement:false,blockSight:false,points:shape==='wall'?[{x:point.x-1,y:point.y},{x:point.x+1,y:point.y}]:shape==='polygon'?[{x:point.x-1.4,y:point.y-1},{x:point.x+1.4,y:point.y-1},{x:point.x+1.4,y:point.y+1},{x:point.x-1.4,y:point.y+1}]:[]});scene.templates.push(zone);Combat.selectedObject={kind:'zone',id:zone.id};queueStoreSave();Combat.render();broadcastScene104();}

  function selectedObject104(){const s=Combat.getScene(),r=Combat.getRuntime();return s&&r?getSelection(s,r):null;}
  function deleteSelected104(){
    const scene=Combat.getScene(),runtime=Combat.getRuntime(),sel=selectedObject104();if(!scene||!runtime||!sel)return;
    if(pendingLootV137(sel.obj)){Toast.show('Сначала завершите передачу добычи.','info');return;}
    if(sel.kind==='token'){
      const id=sel.obj.id,pid=sel.obj.participantId193;
      runtime.tokens=runtime.tokens.filter(row=>row.id!==id);
      const session=local.store.session193;
      if(session){for(const [key,actor] of Object.entries(session.participants||{}))if(key===pid||actor.id===id)delete session.participants[key];session.order=list(session.order).filter(value=>value!==id);}
      for(const map of Object.values(local.store.runtimes||{})){
        map.thinkersV125=list(map.thinkersV125).filter(row=>row.casterId!==id&&row.followUnitId!==id);
        map.tokens=list(map.tokens).filter(row=>row.id!==id||row.playerId);
      }
    }
    if(sel.kind==='asset')scene.assets=scene.assets.filter(row=>row.id!==sel.obj.id);
    if(sel.kind==='zone')scene.templates=scene.templates.filter(row=>row.id!==sel.obj.id);
    Combat.selectedObject=null;Combat.syncInitiative(scene.id,false);queueStoreSave();Combat.render();broadcastScene104();
  }

  function saveAssetTemplate104(){const sel=selectedObject104();if(sel?.kind!=='asset')return;const a={...sel.obj};delete a.lootStateV118;const category=local.ui.assetCategory!=='all'&&local.ui.assetCategory!=='favorites'?local.ui.assetCategory:'Общее';local.store.assetLibrary.push(normalizeLibraryAsset({...a,id:makeId('assetlib'),category,favorite:false}));if(!local.store.assetCategories.includes(category))local.store.assetCategories.push(category);queueStoreSave();Toast.show('Ассет сохранён в локальную библиотеку','ok');Combat.render();}

  async function applyObjectForm104(form){
    if(recovery194)return;
    const scene=Combat.getScene(),runtime=Combat.getRuntime(),sel=selectedObject104();if(!scene||!runtime||!sel)return;const fd=new FormData(form),o=sel.obj,beforeConditions225=sel.kind==='token'?clone(conditionStateV138(sel.obj)):null;
    if(sel.kind==='token'&&!activeMap193()){Toast.show('Ресурсы участника редактируются на действующей карте','info');return;}
    if(sel.kind==='token'){o.tactic290=String(fd.get('tactic290')||o.tactic290||'shooter');if(fd.has('group290'))o.group290=String(fd.get('group290')||'');o.name=String(fd.get('name')||o.name);editHp195(o,fd.get('hpMax'),fd.get('hpCurrent'));o.initiative=num(fd.get('initiative'));o.initiativeOverrideV147=true;o.armorClass=Math.max(0,num(fd.get('armorClass'),0));o.defense=Math.max(0,num(fd.get('defense'),0));o.armorClassOverrideV120=o.armorClass>0;o.defenseOverrideV120=o.defense>0;o.visionRange=Math.max(0,num(fd.get('visionRange')));o.moveRange=Math.max(0,num(fd.get('moveRange')));o.attackRange=Math.max(0,num(fd.get('attackRange')));o.visionRangeOverrideV122=o.visionRange>0;o.moveRangeOverrideV122=o.moveRange>0;o.attackRangeOverrideV122=o.attackRange>0;if(fd.has('weaponId'))o.weaponId=String(fd.get('weaponId')||'');if(fd.has('grenadeId'))o.grenadeId=String(fd.get('grenadeId')||'');o.visibleToPlayers=fd.get('visibleToPlayers')==='on';o.sharesVisionWithPlayers=fd.get('sharesVisionWithPlayers')==='on';o.hidden=fd.get('hidden')==='on';setConditionV138(o,'prone',fd.get('proneV122')==='on');setConditionV138(o,'dying',fd.get('conditionDyingV138')==='on');setConditionV138(o,'stabilized',fd.get('conditionStabilizedV138')==='on');setConditionV138(o,'stunned',fd.get('conditionStunnedV138')==='on');setConditionV138(o,'grappled',fd.get('conditionGrappledV138')==='on');setConditionV138(o,'unconscious',fd.get('conditionUnconsciousV138')==='on');setConditionV138(o,'handsBusy',fd.get('conditionHandsBusyV138')==='on');o.movementModeV138=['ground','flight','swim','climb'].includes(String(fd.get('movementModeV138')||''))?String(fd.get('movementModeV138')):'ground';o.locked=fd.get('locked')==='on';o.blockMovement=fd.get('blockMovement')==='on';Combat.syncInitiative(scene.id,false);if(o.playerId)updatePlayerHp105(o);}
    if(sel.kind==='token'&&isControlledDevice200(o)){o.linkJammedV129=fd.get('linkJammedV129')==='on';if(!runtime.battleStarted191&&fd.has('operator200')){const id=String(fd.get('operator200')||'');if(!id||runtime.tokens.some(t=>t.id===id&&!isControlledDevice200(t)))o.operatorTokenIdV129=id;}}
    if(sel.kind==='asset'){o.sensorSignal312=['active','passive'].includes(fd.get('sensorSignal312'))?fd.get('sensorSignal312'):'';o.sensorShielded312=fd.has('sensorShielded312');o.name=String(fd.get('name')||o.name);o.w=clamp104(fd.get('w'),.25,40);o.h=clamp104(fd.get('h'),.25,40);o.rotation=num(fd.get('rotation'));o.opacity=clamp104(fd.get('opacity'),.05,1);o.coverType=normalizeCoverType120(fd.get('coverType'));const defaults=coverDefaults120(o.coverType);o.coverArmorBonus=Math.max(0,num(fd.get('coverArmorBonus'),defaults.armor));o.coverDefenseBonus=0;o.coverHardness=Math.max(0,num(fd.get('coverHardness'),0));o.coverPenetrable=fd.get('coverPenetrable')==='on';o.blockMovement=fd.get('blockMovement')==='on';o.difficultTerrain=fd.get('difficultTerrain')==='on';o.blockSight=o.coverType==='concealment'?false:((o.coverType==='total'&&!o.coverPenetrable)||fd.get('blockSight')==='on');o.visibleToPlayers=fd.get('visibleToPlayers')==='on';}
    if(sel.kind==='zone'){if(o.shape==='polygon'&&fd.has('zoneElevation233')){const level=fd.get('zoneElevation233');if(level==='')delete o.elevation233;else o.elevation233=Number(level);}o.label=String(fd.get('label')||'');o.color=String(fd.get('color')||o.color);if(!['wall','polygon'].includes(o.shape)){o.w=clamp104(fd.get('w'),.25,60);o.h=clamp104(fd.get('h'),.25,60);}else if(o.shape==='wall')o.thickness=clamp104(fd.get('thickness'),.04,4);o.coverType=o.shape==='wall'?normalizeCoverType120(fd.get('coverType')):'none';const defaults=coverDefaults120(o.coverType);o.coverArmorBonus=Math.max(0,num(fd.get('coverArmorBonus'),defaults.armor));o.coverHardness=Math.max(0,num(fd.get('coverHardness'),0));o.coverPenetrable=fd.get('coverPenetrable')==='on';o.blockMovement=fd.get('blockMovement')==='on';o.blockSight=o.coverType==='concealment'?false:((o.coverType==='total'&&!o.coverPenetrable)||(fd.get('blockSight')==='on'&&o.coverType==='none'));o.visibleToPlayers=fd.get('visibleToPlayers')==='on';}
    if(sel.kind==='token'){await conditionEvents225(o,beforeConditions225,{reason204:'manual'});await checkpointCombat120('Изменение участника',true);}else queueStoreSave();Combat.render();broadcastScene104();
  }
  function applySceneForm104(form){const scene=Combat.getScene();if(!scene)return;const fd=new FormData(form);scene.name=String(fd.get('name')||scene.name).trim()||'Сцена';scene.category=String(fd.get('category')||'Общее').trim()||'Общее';scene.parentId=String(fd.get('parentId')||'');if(scene.parentId===scene.id||sceneDescendantIds(scene.id).has(scene.parentId))scene.parentId='';scene.width=clamp104(fd.get('width'),8,100);scene.height=clamp104(fd.get('height'),8,100);scene.scalePerHex=1;scene.scaleLabel='гекс';scene.fogMode=['off','cover','objects'].includes(String(fd.get('fogMode')||''))?String(fd.get('fogMode')):'cover';scene.fogEnabled=scene.fogMode!=='off';scene.showWebOrder=fd.has('showWebOrder');scene.showInitiativeToPlayers=fd.get('showInitiativeToPlayers')==='on';scene.backgroundColor=String(fd.get('backgroundColor')||scene.backgroundColor);if(!local.store.categories.includes(scene.category))local.store.categories.push(scene.category);sortCombatScenes();queueStoreSave();Combat.render();broadcastScene104();}

  function refreshPreviewDom104(...args) {
    return measureDiagnostic('combat.preview', () => refreshPreviewDom104DiagnosticBase(...args));
  }
  function refreshPreviewDom104DiagnosticBase(){const scene=Combat.getScene(),layer=document.querySelector('#combat-stage .scene-preview-layer-v104');if(scene&&layer)layer.innerHTML=previewMarkup(scene);broadcastScene104();}
  function selectedToken104(){const sel=selectedObject104();return sel?.kind==='token'?sel.obj:null;}
  function makeRoutePreview104(point,attack=false,targetId=''){
    const scene=Combat.getScene(),token=selectedToken104();if(!scene||!token)return null;const start=centerOf(token);
    if(attack){const weapon=weaponForToken105(token);if(!weapon)return {kind:'route',mode:'attack',sourceTokenId:token.id,points:[start,start],end:start,limited:true,blocked:true,label:'Нет выбранного оружия'};const max=shotBaseRange229(token,weapon),ranged=weapon.weaponCategory!=='melee',snapped=nearestHexCenter107(scene,point),target=list(Combat.getRuntime(scene.id)?.tokens).find(t=>t.id!==token.id&&window.GRPGUnitSizeV184.contains(t,point.x,point.y)),distance=target?window.GRPGUnitSizeV184.distance(token,target):hexDistancePoints109(scene,start,snapped),rangeEnd=target||ranged?snapped:hexEndpointAtRange109(scene,start,snapped,max),end={x:rangeEnd.x,y:rangeEnd.y},limited=!ranged&&distance>Math.floor(max+1e-6),blocked=!limited&&sightSegmentBlocked105(scene,start,end,[token.id]);return {kind:'route',mode:'attack',sourceTokenId:token.id,points:[start,end],end,hexes:ranged?distance:Math.min(distance,Math.floor(max+1e-6)),maxHexes:Math.floor(max+1e-6),limited,blocked,label:`${weapon.name||'Выстрел'}: ${hexLabel109(ranged?distance:Math.min(distance,max))} / ${hexLabel109(max)}${ranged&&distance>max+1e-6?' · ПОМЕХА':''}${blocked?' · ЛИНИЯ ОГНЯ БЛОКИРОВАНА':''}`};}
    if(token.burstStateV122)return {kind:'route',mode:'move',sourceTokenId:token.id,points:[start],end:start,steps:0,cost:0,limited:true,blocked:true,label:'Сначала завершите скорострельную очередь'};if(!canMechanicalMove108(token))return {kind:'route',mode:'move',sourceTokenId:token.id,points:[start],end:start,steps:0,cost:0,limited:true,blocked:true,label:'Выбран не текущий юнит инициативы'};const owner=isDroneToken129(token)?operatorForDrone129(token):null,returnOwner=owner?.id===targetId?owner:null,snappedTarget=nearestHexCenter107(scene,returnOwner?centerOf(returnOwner):point),path=findHexPath108(scene,start,snappedTarget,token.id,returnOwner),totalMax=Math.max(0,Math.floor(tokenMoveBudget198(token,scene)+1e-6)),spentCells=Math.max(0,Math.floor(num(token.movedThisTurn,0)+1e-6)),max=inBattle191()?Math.max(0,totalMax-spentCells):Infinity;if(!path){return {kind:'route',mode:'move',sourceTokenId:token.id,points:[start],end:start,steps:0,cost:0,limited:true,blocked:true,label:'Путь заблокирован'};}const cut=truncateHexPath108(path,max,token.id),remaining=Math.max(0,max-cut.cost),terrainExtra=Math.max(0,cut.cost-cut.steps),command=activeDroneCommand129(token),operator=command?.returnOnly?operatorForDrone129(token):null,wrongDirection=Boolean(operator&&!returnOwner&&hexDistancePoints109(scene,cut.end,centerOf(operator))>=hexDistancePoints109(scene,start,centerOf(operator)));return {kind:'route',mode:'move',sourceTokenId:token.id,returnOwnerId231:returnOwner?.id,points:cut.points,end:cut.end,steps:cut.steps,cost:cut.cost,limited:cut.limited||wrongDirection,blocked:wrongDirection,label:wrongDirection?'Без связи дрон может двигаться только к оператору':`${returnOwner?'Возврат к владельцу':'Движение'}: ${hexLabel109(cut.steps)} · стоимость ${cut.cost}${terrainExtra?` (+${terrainExtra} за трудную местность)`:''} / останется ${inBattle191()?remaining:'без лимита'}`};
  }
  function makeGrenadePreview105(point){const scene=Combat.getScene(),token=selectedToken104(),grenade=grenadeForToken105(token);if(!scene||!token||!grenade)return null;const start=centerOf(token),max=grenadeRangeCells105(grenade,scene),snapped=nearestHexCenter107(scene,point),distance=hexDistancePoints109(scene,start,snapped),rangeEnd=hexEndpointAtRange109(scene,start,snapped,max),end={x:rangeEnd.x,y:rangeEnd.y},radiusHexes=Math.max(0,Math.floor(grenadeRadiusCells105(grenade,scene)+1e-6)),radius=radiusHexes*hexStepDistance109(),limited=distance>Math.floor(max+1e-6);return {kind:'grenade',mode:'grenade',sourceTokenId:token.id,start,end,radius,radiusHexes,hexes:Math.min(distance,max),maxHexes:max,limited,itemId:grenade.id,label:`${grenade.name}: бросок ${hexLabel109(Math.min(distance,max))} / ${hexLabel109(max)} · радиус ${hexLabel109(radiusHexes)}`};}
  function combatProfile(token){
    return token?.playerId?(App.state.users?.[token.playerId]||PLAYER_TEMPLATES[token.playerId]):
      token?.npcId?Data.getNpc(token.npcId):null;
  }
  function factionColor(token){
    const color=combatProfile(token)?.battleFaction?.color;
    return /^#[a-f0-9]{6}$/i.test(color)?color:token.color;
  }
  function tokenTeam122(token={}){
    const side=String(combatProfile(token)?.battleFaction?.name||'').trim();
    if(side)return 'side:'+side.toLocaleLowerCase('ru');
    return String(token.teamId||token.factionId||(token.playerId?'players':token.npcId?'npcs':token.type||'units'));}
  function meleeWeapons122(token){const rows=ownedItems105(token,'weapon').filter(item=>String(item.weaponCategory||'').toLowerCase()==='melee');return rows.length?rows:[normalizeEquipmentItemV2({id:'__unarmed_v122',name:'Безоружная атака',type:'weapon',weaponCategory:'melee',damage:'1',hitBonus:0,range:1,rapidFireShots:1,isUnarmedV122:true})];}
  async function resolveOpportunityAttack122(source,target,weapon,options={}){
    await refreshEquipment311({event:'BeforeAttackCalculation',attacker:source,target,weapon,firstShot:true,damageType:damageType202(weapon)});
    const parentTransaction312=local.combatTransactionV120,parentBusy312=local.lua119.busy,parentAction312=source.weaponAction312,parentShot312=source.currentShot312;
    if(parentTransaction312){local.combatTransactionV120=null;local.lua119.busy=false;}
    const scene=Combat.getScene(),rules=window.GRPGCombatRulesV119,transaction=beginCombatTransaction120('opportunity',scene?.id,source.id,[target.id]);if(!transaction){if(parentTransaction312){local.combatTransactionV120=parentTransaction312;local.lua119.busy=parentBusy312;}return num(target.hpCurrent)>0;}
    const opportunityAction312=startWeaponAction312(source,weapon,{mode:'single',source:'opportunity'});beginShot312(source,weapon,opportunityAction312,1);
    try{
      let refs=combatTransactionRefs120(transaction),attacker=refs.attacker,victim=refs.target;const entity=entityForToken(attacker)||{},attack=window.GRPGStatsV113?.weaponAttack?.(entity,weapon,{kind:attacker.npcId?'npc':'player',inCombat:true,damageType:damageType202(weapon,null,attacker),temporaryModifiers:timedStatModifiers122(attacker)}),hitBonus=num(attack?.bonus??weapon.hitBonus)+postureAttack229(victim,weapon)-checkPenalty199(attacker),damageBonus=num(attack?.damageBonus),defense=incomingDefense119(victim,'melee',null,damageType202(weapon,null,attacker));defense.defenseBonus-=checkPenalty199(victim);
      const declaredContext={attacker,target:victim,caster:attacker,targets:[victim],weapon,damageType:damageType202(weapon,null,attacker),sourceName:`Атака по возможности: ${weapon.name}`,firstShot:true},declared={damage:0,attackBonus:hitBonus,defenseBonus:defense.defenseBonus,effects:[]};await runAutomaticHooks119(attacker,'OnAttackDeclared',declaredContext,declared);await chooseReaction119('OnAttackDeclared',declaredContext,declared);
      const entered=await requestAttackRolls119({attacker,target:victim,weapon:{...weapon,damage:attack?.damage??weapon.damage},attackBonus:declared.attackBonus,defenseBonus:declared.defenseBonus,damageBonus,attackDisadvantage:injuryDisadvantage129(attacker),defenseDisadvantage:injuryDisadvantage129(victim)});if(!entered)return num(victim.hpCurrent)>0;

      const context={...declaredContext,attackRoll:entered.attackRoll,defenseRoll:entered.defenseRoll},pre={damage:0,attackBonus:declared.attackBonus,defenseBonus:declared.defenseBonus,effects:declared.effects};
      await runAutomaticHooks119(attacker,'BeforeAttackStart',{...context,attackBonus:pre.attackBonus,defenseBonus:pre.defenseBonus},pre);await chooseReaction119('BeforeAttackStart',{...context,attackBonus:pre.attackBonus,defenseBonus:pre.defenseBonus},pre);
      refs=combatTransactionRefs120(transaction);attacker=refs.attacker;victim=refs.target;validateShot197(attacker,victim,weapon,scene);if(!reactionAvailable195(attacker))throw Error('Реакция больше недоступна');await spendReaction204(attacker);actualShot312(attacker,{target:victim});if(entered.attackRoll===1)await applyWeaponFumble196(attacker,weapon);
      const result=await resolveAttackWithReactions312({attackRoll:entered.attackRoll,defenseRoll:entered.defenseRoll,attackBonus:pre.attackBonus+num(entered.attackBonusDelta204),defenseBonus:pre.defenseBonus+num(entered.defenseBonusDelta204),damageRoll:entered.damageRoll,damageBonus,damageReduction:0}, {...context,attacker,target:victim,weapon}, pre.effects, entered);
      context.defenseRoll=entered.defenseRoll;
      Object.assign(context,attackTotals119(result));
      const liveVictim=combatTransactionRefs120(transaction).target;
      if(!cancelImmuneAttack263(liveVictim,weapon,result)){
        meleeOutcome256(attacker,weapon,liveVictim,result,entered.damageRoll);
      }
      if(!result.cancelled263)await emit204('OnAttackResolved',attacker,{...context,hit:result.hit,critical:result.critical},pre);if(!result.hit&&!result.cancelled263)await emit204('OnMiss',attacker,{...context,hit:false});
      refs=combatTransactionRefs120(transaction);attacker=refs.attacker;victim=refs.target;let finalDamage=result.damageApplied,hp={before:num(victim?.hpCurrent),after:num(victim?.hpCurrent),applied:0},state={damage:result.hit?result.damageApplied:0,damagePartsV138:result.hit?[{amount:result.damageApplied,absorptionSource:'all'}]:[],effects:pre.effects,weaponPenetration287:weaponAberration254(attacker,weapon,'weapon-59')};
      if(result.hit&&victim){elementalPacket287(attacker,weapon,state);await bonusDie258(attacker,weapon,state,damageType202(weapon,null,attacker));refs=combatTransactionRefs120(transaction);attacker=refs.attacker;victim=refs.target;if(!attacker||!victim)return false;await runAutomaticHooks119(attacker,'OnHit',{...context,attacker,target:victim,damage:state.damage},state);await chooseReaction119('OnHit',{...context,attacker,target:victim,damage:state.damage},state);refs=combatTransactionRefs120(transaction);victim=refs.target;attacker=refs.attacker;if(victim){await runAutomaticHooks119(victim,'BeforeDamage',{...context,attacker,target:victim,damage:state.damage},state);await chooseReaction119('BeforeDamage',{...context,attacker,target:victim,damage:state.damage},state);refs=combatTransactionRefs120(transaction);victim=refs.target;attacker=refs.attacker;if(!victim||!attacker)return false;finisher255(attacker,weapon,victim,state);const reduced=applyAbsorptionV138(state,incomingDefense119(victim,'melee',null,damageType202(weapon,null,attacker)),type=>incomingDefense119(victim,'melee',null,type));finalDamage=await damageStages312(victim,state,reduced,context);if(result.defenseCritical)finalDamage=Math.floor(finalDamage/2);hp=await applyWeaponHit261(victim,finalDamage,attacker,weapon,result,{damageType:damageType202(weapon,null,attacker),blastReduction093:reduced});updatePlayerHp105(victim);const afterContext={...context,attacker,target:victim,damage:finalDamage};await runAutomaticHooks119(victim,'OnTakeDamage',afterContext,state);await chooseReaction119('OnTakeDamage',afterContext,state);refs=combatTransactionRefs120(transaction);victim=refs.target;hp.after=num(victim?.hpCurrent,hp.after);hp.applied=Math.max(0,hp.before-hp.after);if(victim)updatePlayerHp105(victim);}}
      if(result.hit&&victim)await secondaryHit258(attacker,weapon,victim,damageType202(weapon,null,attacker));
      if(weapon.shotSoundId247)audioApi()?.play?.(weapon.shotSoundId247);
      if(!result.cancelled263)appendCombatLog105(refs.runtime,`${attacker.name} ${result.hit?'попадает':'промахивается'} атакой по возможности по ${victim?.name||target.name}${result.hit?`: ${hp.before} → ${hp.after} HP`:''}${result.fumble?' · натуральная 1':''}.`);
      Combat.syncInitiative(scene.id,false);flushLuaEffects119(state);await sealOperation194('Подтверждена атака по возможности');if(!options.deferCheckpoint)await checkpointCombat120('Сцена: атака по возможности',true);return num(victim?.hpCurrent,0)>0;
    }catch(error){
      operationFailure194(error);console.error('SCENE_OPPORTUNITY_ATTACK_V122_FAILED',error);
      Toast.show(`Атака по возможности не завершена: ${error?.message||error}`,'err');
      return false;
    }finally{try{if(opportunityAction312.shots.length)await finishWeaponAction312(source,{attacker:source,target});else{opportunityAction312.finished=true;opportunityAction312.cancelled=true;}}finally{finishCombatTransaction120(transaction);if(parentTransaction312){local.combatTransactionV120=parentTransaction312;local.lua119.busy=parentBusy312;}if(parentAction312&&!parentAction312.finished){source.weaponAction312=parentAction312;source.currentShot312=parentShot312;}}}
  }
  async function resolveOpportunityAttacks122(mover,path){
    const scene=Combat.getScene(),runtime=Combat.getRuntime();if(!scene||!runtime)return{alive:true,reactionUsed:false};const start=centerOf(mover),travel=list(path).slice(1),candidates=list(runtime.tokens).filter(token=>token.id!==mover.id&&num(token.hpCurrent)>0&&reactionAvailable195(token)&&tokenTeam122(token)!==tokenTeam122(mover)&&window.GRPGUnitSizeV184.distance(token,mover)<=1&&travel.some(point=>window.GRPGUnitSizeV184.distance(token,mover,undefined,point)>1));
    let reactionUsed=false;
    for(const source of candidates){const weapons=meleeWeapons122(source).filter(item=>!weaponMalfunction122(source,item)&&(!heavyBlocked195(source)||!isHeavyWeapon129(item)));if(!weapons.length)continue;const body=`<div class="scene-lua-participants-v119"><b>${html(source.name)}</b><span>→</span><b>${html(mover.name)}</b></div><div class="field"><label>Ближняя атака</label><select class="select" name="opportunityWeapon">${weapons.map((item,index)=>`<option value="${html(item.id)}" ${index===0?'selected':''}>${html(item.name)} · ${html(item.damage||'1')}</option>`).join('')}</select></div><div class="small-note">Противник покидает соседний гекс без Отхода. ДМ может отклонить реакцию без её расхода.</div>`;const weaponId=await combatModal119({title:'Атака по возможности',subtitle:'Решение ДМа',body,confirm:'ИСПОЛЬЗОВАТЬ РЕАКЦИЮ',decline:'ОТКЛОНИТЬ',read:form=>String(form.elements.opportunityWeapon?.value||'')});if(!weaponId)continue;reactionUsed=true;const weapon=weapons.find(item=>String(item.id)===weaponId)||weapons[0];if(!await resolveOpportunityAttack122(source,mover,weapon,{deferCheckpoint:true}))return{alive:false,reactionUsed};}
    return{alive:num(mover.hpCurrent)>0,reactionUsed};
  }
  function canReachDroneOwner231(drone,owner,point,scene){
    return window.GRPGUnitSizeV184.distance(drone,owner,point)===1
      &&!sightSegmentBlocked105(scene,point,centerOf(owner),[drone.id,owner.id]);
  }
  function returnDrone231(drone,ownerId,scene,runtime){
    const owner=operatorForDrone129(drone,runtime);
    if(!owner||owner.id!==ownerId||!runtime.tokens.includes(drone)||!droneLinkState129(drone,owner,scene).ok||!canReachDroneOwner231(drone,owner,centerOf(drone),scene))return false;
    const item=equipmentItem105(drone.deployedItemIdV129||drone.equipmentItemId),inventory=tokenInventoryOwner120(owner);
    if(item?.type!=='drone'||!inventory.entity){Toast.show('Предмет дрона или инвентарь владельца недоступен','info');return false;}
    const profile=clone(inventory.entity);profile.inventory=clone(inventory.rows);
    const check=window.GRPGInventoryV113.canAdd(profile,item.id);
    if(!check.ok){Toast.show(check.reason,'info');return false;}
    const copies=window.GRPGItemInstancesV215,copy=clone(itemRuntimeStateV138(drone,item,'module'));
    delete copy.slot;
    copy.droneState231={hpCurrent:drone.hpCurrent,magazines:clone(drone.weaponMagazinesV118||{})};
    copies.normalize(profile,equipmentItem105);
    let row=profile.inventory.find(entry=>entry.itemId===item.id);
    if(!row){row={itemId:item.id,qty:0,positions:[]};profile.inventory.push(row);}
    copies.add(row,1,item,()=>copy.id||makeId('drone'));
    row.instancesV215[row.qty-1]=copy;
    if(owner.playerId)App.state.users[owner.playerId]=normalizePlayerProfileV2(profile);
    else inventory.set(profile.inventory);
    const session=local.store?.session193;
    for(const mapId of new Set([scene.id,...list(session?.mapIds)])){
      const mapRuntime=Combat.getRuntime(mapId);
      if(mapRuntime)mapRuntime.tokens=list(mapRuntime.tokens).filter(token=>token.id!==drone.id&&(!drone.participantId193||token.participantId193!==drone.participantId193));
    }
    if(session?.participants&&drone.participantId193)delete session.participants[drone.participantId193];
    Combat.selectedObject={kind:'token',id:owner.id};local.ui.action='select';
    appendCombatLog105(runtime,`${drone.name} возвращается в инвентарь: ${owner.name}.`);
    return true;
  }
  async function commitMove104(){
    if(local.commandBusy191){Toast.show(operationReason191(),'info');return;}
    const selected=selectedToken104(),scene=Combat.getScene(),preview=local.preview;
    if(!selected||!scene||preview?.kind!=='route'||preview.mode!=='move')return;
    if(local.moveBusyV122||local.lua119.busy){Toast.show('Предыдущее боевое действие ещё не завершено','info');return;}
    if(preview.blocked){Toast.show(preview.label||'Путь заблокирован','info');return;}
    if(!canMechanicalMove108(selected)){Toast.show('Сейчас не ход этого юнита','info');return;}
    if(num(preview.steps,0)<=0&&!preview.returnOwnerId231)return;
    const runtime=Combat.getRuntime(scene.id),token=list(runtime?.tokens).find(row=>row.id===selected.id);
    if(!token)return;
    local.moveBusyV122=true;
    try{
      if(!preview.steps){if(returnDrone231(token,preview.returnOwnerId231,scene,runtime))await checkpointCombat120('Возврат дрона',true);return;}
      let opportunity={alive:true,reactionUsed:false};const route323={id:makeId('route'),additional:false,dash:token.dashUsedV198===true,steps:0,spent:0},moveContext323={attacker:token,target:token,unit:token,movementKind204:'normal',route312:route323,action204:token.dashUsedV198?'Рывок':'Перемещение'};const effects={damage:0,effects:[]};await emitMovementEvent323('OnMoveStart',token,moveContext323,effects);
      const sources=await prepareSources228(collectLuaSources(list(runtime.tokens).filter(actor=>!withdrawn194(actor)),actor=>scriptSourcesForToken119(actor)));
      const stepHooks=sources.some(source=>handlesHook228(source,'OnPositionChanged')||handlesHook228(source,'OnMoveStep')||handlesHook228(source,'BeforeMoveStep'));
      const opportunityPossible=inBattle191()&&!token.disengagedV122&&list(runtime.tokens).some(actor=>
        actor.id!==token.id&&tokenTeam122(actor)!==tokenTeam122(token)&&reactionAvailable195(actor)
        && preview.points.some(point=>window.GRPGUnitSizeV184.distance(actor,token,undefined,point)<=1));
      const stepByStep=stepHooks||opportunityPossible||list(runtime.thinkersV125).length>0||list(runtime.tokens).some(t=>list(t.luaCombat312?.prepared).some(p=>['OnPositionChanged','OnMoveStep','BeforeMoveStep','OnUnitEnter','OnUnitLeave'].includes(p.trigger)));
      let moved=false;
      for(const next of preview.points.slice(1)){
        if(effects.stopRoute312||!moved&&dist(centerOf(token),preview.points[0])>.001)break;
        if(next===preview.points.at(-1)&&movementBlockedAt(scene,next.x,next.y,token.id,hexMetrics107().tokenSize*.18))break;
        const before=centerOf(token);if(!canMechanicalMove108(token))break;
        effects.stopRoute312=false;await emitMovementEvent323('BeforeMoveStep',token,{...moveContext323,route312:{...route323,next,previous:before},oldPosition204:before,newPosition204:next},effects);if(effects.stopRoute312||!canMechanicalMove108(token))break;
        if(stepByStep&&inBattle191()&&!token.disengagedV122){const resolved=await resolveOpportunityAttacks122(token,[before,next]);opportunity.reactionUsed ||=resolved.reactionUsed;if(!resolved.alive)break;}
        if(!canMechanicalMove108(token)||dist(centerOf(token),before)>.001||movementSegmentBlocked(scene,before,next,token.id,hexMetrics107().tokenSize*.18,true))break;
        const cost=movementStepCost312(scene,next,token);if(inBattle191()&&cost>tokenMoveBudget198(token,scene)-num(token.movedThisTurn))break;
        const carried312=token.luaCombat312?.grapple?.role==='holder'?tokenById119(token.luaCombat312.grapple.otherId):null,carriedBefore312=carried312?centerOf(carried312):null;
        if(!jointStep312(token,next,scene))break;token.movedThisTurn=Math.max(0,num(token.movedThisTurn))+cost;
        moved=true;route323.steps++;route323.spent+=cost;
        if(stepByStep){
          await positionEvents204(token,before,'normal',effects,moveContext323);if(carried312)await positionEvents204(carried312,carriedBefore312,'dragged',effects);
          await emitMovementEvent323('OnMoveStep',token,{...moveContext323,oldPosition204:before,newPosition204:centerOf(token)},effects);
          await sealOperation194('Подтверждён шаг перемещения и события областей');
        }
        if(effects.stopRoute312||dist(centerOf(token),next)>.001)break;
      }
      if(moved&&!stepByStep){clearMovementStance312(token);for(const actor of list(runtime.tokens))expireAim229(actor);await sealOperation194('Подтверждено перемещение');}
      await emitMovementEvent323('OnMoveEnd',token,moveContext323,effects);flushLuaEffects119(effects);
      const returned=preview.returnOwnerId231&&!preview.limited&&returnDrone231(token,preview.returnOwnerId231,scene,runtime);
      local.preview=returned?null:{...preview,effect:'move',movedTokenId:token.id};
      await checkpointCombat120(opportunity.reactionUsed?'Сцена: атака по возможности и перемещение':'Сцена: перемещение',opportunity.reactionUsed||returned);
      setTimeout(()=>{if(local.preview?.effect==='move'&&local.preview?.movedTokenId===token.id){local.preview=null;refreshPreviewDom104();}},650);
    }catch(error){
      operationFailure194(error);console.error('SCENE_MOVE_V122_FAILED',error);
      Toast.show(`Перемещение не завершено: ${error?.message||error}`,'err');
    }finally{local.moveBusyV122=false;updateOperation191();if(!operation194&&UI.activeModuleId==='combat')Combat.render();}
  }
  async function togglePosture128(){
    const state=postureAvailability128(),token=state.token;if(!state.enabled||!token){Toast.show(state.reason||'Смена положения недоступна','info');return;}
    local.moveBusyV122=true;
    try{
      const before=clone(conditionStateV138(token));
      setConditionV138(token,'prone',!token.proneV122);
      clearStance229(token);
      await conditionEvents225(token,before,{reason204:'voluntary'});
      token.movedThisTurn=Math.max(0,num(token.movedThisTurn))+state.cost;
      appendCombatLog105(Combat.getRuntime(),`${token.name} ${token.proneV122?'ложится':'встаёт'}, расходуя ${state.cost} движения.`);
      Combat.render();broadcastScene104();
      await checkpointCombat120(`Сцена: ${token.proneV122?'лечь':'встать'}`,false);
    }catch(error){operationFailure194(error);console.error('SCENE_POSTURE_V128_FAILED',error);Toast.show(`Смена положения не сохранена: ${error?.message||error}`,'err');}
    finally{local.moveBusyV122=false;Combat.render();}
  }
  function captureCombatState093(token){
    const conditions=conditionStateV138(token);
    return {schema:1,ownTurn:Math.max(0,Math.trunc(num(token.ownTurnV199))),critical:clone(token.critical229||null),
      dying:conditions.dying,stabilized:conditions.stabilized,unconscious:conditions.unconscious,dead:token.dead229===true,
      loseNextAction:token.loseNextAction093===true,control:clone(token.aberrationControl287||null),conditions:clone(conditions),lua204:window.GRPGCombatStateV291.captureLua(token)};
  }
  function restoreCombatState093(token,state){
    if(state?.schema!==1)return;
    const recordedTurn=Math.max(0,Math.trunc(num(state.ownTurn)));
    token.ownTurnV199=Math.max(recordedTurn,Math.trunc(num(token.ownTurnV199)));
    window.GRPGCombatStateV291.stripMorale(token);
    token.critical229=clone(state.critical||null);
    if(token.critical229)token.critical229.fallTurn=num(token.critical229.fallTurn,recordedTurn)+token.ownTurnV199-recordedTurn;
    token.dead229=state.dead===true;
    token.loseNextAction093=state.loseNextAction===true;
    if(state.control){token.aberrationControl287=clone(state.control);for(const key of ['rootUntil','slowUntil'])if(token.aberrationControl287[key]!=null)token.aberrationControl287[key]+=token.ownTurnV199-recordedTurn;}
    else delete token.aberrationControl287;
    window.GRPGCombatStateV291.restoreLua(token,state.lua204);
    const conditions=conditionStateV138(token),savedConditions=window.GRPGCombatStateV291.conditions(state);
    Object.assign(conditions,savedConditions);
    conditions.dying=savedConditions.dying===true;
    conditions.stabilized=savedConditions.stabilized===true;
    conditions.unconscious=savedConditions.unconscious===true;
    if(conditions.dying||conditions.unconscious){conditions.prone=true;token.proneV122=true;}
  }
  function updatePlayerHp105(token){
    if(!token?.playerId||!App.state?.users?.[token.playerId])return;
    const user=normalizePlayerProfileV2(App.state.users[token.playerId]);
    user.traumaV195=clone(Trauma195.ensure(token));
    user.stats={...(user.stats||{}),hpCurrent:token.hpCurrent,hpMax:Math.max(1,num(token.hpMax,1))};
    const state=captureCombatState093(token);
    if(user.combatState093||state.critical||state.dying||state.stabilized||state.unconscious||state.dead||state.loseNextAction||state.control||Object.keys(state.lua204.resources).length||Object.keys(state.lua204.sourceData).length||state.lua204.modifiers.length||state.lua204.reactionDebt||state.lua204.combat312&&(state.lua204.combat312.effects?.length||state.lua204.combat312.prepared?.length||state.lua204.combat312.shares?.length||state.lua204.combat312.grapple||Object.keys(state.lua204.combat312.sensors||{}).length||Object.keys(state.lua204.combat312.receipts||{}).length))user.combatState093=state;
    App.state.users[token.playerId]=user;
  }
  function combatProfilePatch120(user={}){
    return{
      stats:clone(user.stats||{}),
      modifiers:clone(list(user.modifiers)),
      inventory:clone(list(user.inventory)),
      equipmentSlots:clone(user.equipmentSlots||{}),
      implantSlots:clone(list(user.implantSlots)),
      installedImplantIds:clone(list(user.installedImplantIds)),
      weaponMagazines:clone(user.weaponMagazines||{}),
      itemStateV138:clone(user.itemStateV138||{}),
      ...(user.traumaV195?.schema===195?{traumaV195:clone(user.traumaV195)}:{}),
      ...(user.combatState093?.schema===1?{combatState093:clone(user.combatState093)}:{}),
      inventoryBaseSlots:user.inventoryBaseSlots,
      carryBase:user.carryBase,
      baseImplantSlots:user.baseImplantSlots,
      inventorySize:user.inventorySize,
      carryWeightMax:user.carryWeightMax,
      implantSlotCount:user.implantSlotCount
    };
  }
  async function pushCombatProfile120(playerId,patch){
    if(!PlayerSync?.pushPlayerPatch)return{ok:true,status:'local-only'};
    return PlayerSync.pushPlayerPatch(playerId,patch,{notice:null,rerender:false,writeLocalMirrors:false});
  }
  async function persistCombatProfiles105(...args){return timedTurn331('profilesMs',()=>persistCombatProfilesBase331(...args));}
  async function persistCombatProfilesBase331(reason='Сцена: боевое действие',options={}){
    local.stability.dirtyProfiles=true;
    clearTimeout(local.stability.localPersistTimer);local.stability.localPersistTimer=0;
    const save=async()=>{
      try{
        window.__grpgCombatCheckpointV120=true;
        try{
          // The scene checkpoint already stores pending profile changes. Saving the
          // live state here keeps offline profiles durable without rewriting the world.
          const saved=local.stability.active||!App.writeLocalMirrors
            ? await Persistence.save(App.state)
            : await App.writeLocalMirrors();
          if(saved?.ok===false)throw Error(saved.message||'Профиль не записан локально');
        }finally{window.__grpgCombatCheckpointV120=false;}
        if(options.immediate&&(!local.stability.active||options.flush225)){
          const runtime=Combat.getRuntime(),playerIds=unique([...list(runtime?.tokens),...Object.values(local.store?.session193?.participants||{})].map(token=>token?.playerId)),jobs=[];
          for(const playerId of playerIds){
            const user=normalizePlayerProfileV2(App.state?.users?.[playerId]||PLAYER_TEMPLATES?.[playerId]||{});
            if(!user.id)continue;
            const patch=combatProfilePatch120(user),hash=JSON.stringify(patch);
            if(local.combatProfileHashesV120.get(playerId)===hash)continue;
            jobs.push((async()=>{const pushed=await pushCombatProfile120(playerId,patch);if(pushed?.ok===false)throw Error(pushed.message||`Не удалось сохранить профиль ${user.displayName||playerId}`);local.combatProfileHashesV120.set(playerId,hash);if(options.flush225)(local.stability.profileBase225||={})[playerId]=clone(patch);})());
          }
          const results=await Promise.allSettled(jobs);
          if(jobs.length){const saved=await App.writeLocalMirrors?.();if(saved?.ok===false)throw Error(saved.message||'Подтверждённые профили не записаны локально');}
          const failed=results.find(result=>result.status==='rejected');if(failed)throw failed.reason;
        }
        return {ok:true,status:options.immediate?'saved':'saved-local',reason};
      }catch(error){console.error('SCENE_LOCAL_PROFILE_SAVE_FAILED',error);return {ok:false,message:error?.message||String(error),reason};}
    };
    local.profileSaveChainV120=Promise.resolve(local.profileSaveChainV120).catch(()=>({ok:false})).then(save);
    return local.profileSaveChainV120;
  }
  function appendCombatLog105(runtime,text){runtime.log=Array.isArray(runtime.log)?runtime.log:[];runtime.log.unshift({id:makeId('scene_log'),createdAt:new Date().toISOString(),text});runtime.log=runtime.log.slice(0,30);}
  function beginCombatTransaction120(kind,sceneId,attackerId,targetIds=[]){
    if(local.lua119.busy||local.combatTransactionV120){Toast.show('Предыдущее боевое действие ещё не завершено','info');return null;}
    const transaction={id:++local.combatTransactionSeqV120,kind,sceneId:String(sceneId||''),attackerId:String(attackerId||''),targetIds:list(targetIds).map(String),startedAt:Date.now()};
    local.combatTransactionV120=transaction;local.lua119.busy=true;updateOperation191();return transaction;
  }
  function combatTransactionRefs120(transaction){
    if(!transaction||local.combatTransactionV120?.id!==transaction.id)throw new Error('Боевая транзакция была отменена');
    const scene=COMBAT_SCENES?.[transaction.sceneId]||null,runtime=Combat.getRuntime(transaction.sceneId);
    if(!scene||!runtime)throw new Error('Боевая сцена была закрыта во время действия');
    const attacker=list(runtime.tokens).find(row=>String(row.id)===transaction.attackerId)||null;
    const targets=transaction.targetIds.map(id=>list(runtime.tokens).find(row=>String(row.id)===id)||null).filter(Boolean);
    if(!attacker)throw new Error('Атакующий больше не находится на сцене');
    return{scene,runtime,attacker,targets,target:targets[0]||null};
  }
  function finishCombatTransaction120(transaction){
    if(!transaction||local.combatTransactionV120?.id!==transaction.id)return;
    local.combatTransactionV120=null;local.lua119.busy=false;
    // A cancelled input must not roll back an already confirmed reaction.
    queueStoreSave();updateOperation191();if(UI.activeModuleId==='combat')Combat.render();
  }

  function closeCombatModal119(value=null){const overlay=document.querySelector('.scene-lua-overlay-v119');if(!overlay)return;const finish=overlay.__finishV119;overlay.remove();if(typeof finish==='function')finish(value);updateOperation191();}
  async function rollEvents225(hook,rolls,state={damage:0,effects:[]}){
    for(const roll of rolls){
      const unit=tokenById119(roll.unit?.id)||roll.unit;if(!unit)continue;
      roll.unit=unit;roll.id ||=makeId('roll');roll.bonusDelta=num(roll.bonusDelta);roll.bonus=num(roll.bonus);roll.min=roll.type==='damage'?0:1;roll.max=roll.type==='damage'?Infinity:20;
      if(hook==='AfterRoll')roll.natural=roll.value;
      state.currentRoll312=roll;
      try{
        await emit204(hook,unit,{...roll.context,unit,rollingUnit225:unit,rollType225:roll.type,roll225:roll.value,rollContext312:rollContext312(roll),caster:roll.context?.caster||unit,target:roll.context?.target||unit,targets:roll.context?.targets||[unit]},state);
        if(hook==='AfterRoll')await finalizeRoll312(roll,state);
      }finally{delete state.currentRoll312;}
    }
    flushLuaEffects119(state);return rolls;
  }
  function autoNpc(unit){
    if(!unit||unit.playerId||unit.type==='player')return false;
    if(isControlledDevice200(unit))unit=operatorForDrone129(unit)||unit;
    return !!(unit.npcId||unit.faunaId||unit.type==='npc')&&!unit.playerId;
  }
  function npcDice(expression,disadvantage=false){
    const text=String(expression??'').toLowerCase().replace(/[дк]/g,'d').replace(/[−–—]/g,'-').replace(/\s+/g,'')||'0';
    if(text.length>100||!/^[-+]?(?:\d*d\d+|\d+)(?:[-+](?:\d*d\d+|\d+))*$/.test(text))return null;
    let total=0;
    for(const term of text.match(/[+-]?[^+-]+/g)){
      if(!term.includes('d')){total+=Number(term);continue;}
      const [count,sides]=term.replace(/^[+-]/,'').split('d');
      if(Number(count||1)<1||Number(count)>100||Number(sides)<1||Number(sides)>10000)return null;
      const die=()=>1+Math.floor(Math.random()*Number(sides));
      for(let i=0;i<Number(count||1);i++)total+=(term.startsWith('-')?-1:1)*(disadvantage?Math.min(die(),die()):die());
    }
    return Number.isSafeInteger(total)?Math.max(0,total):null;
  }
  function npcFields(rolls,names){
    const fields={};
    rolls.forEach((roll,i)=>{
      if(!autoNpc(roll.unit))return;
      const value=npcDice(roll.dice??'d20',roll.disadvantage);
      if(value!==null)fields[names[i]]=value;
    });
    return fields;
  }
  async function combatModal119(options={}){
    if(options.initiativeBatch312){
      const initiativeBatch312=makeId('initiative');
      for(const roll of options.rolls225)roll.context={...roll.context,initiativeBatch312};
    }
    if(options.rolls225)await rollEvents225('BeforeRoll',options.rolls225);
    const first=options.rolls225?.[0];
    if(first){
      const names=options.initiativeBatch312?options.rolls225.map((_,i)=>'initiative191_'+i)
        :[options.autoField||({initiative:'join193',damage:'damageRoll',grenade:'grenadeRoll229',stabilization:'stabilize229',check:'blastWill093'})[first.type]];
      if(names[0])options.automatic=npcFields(options.rolls225,names);
    }
    let value=await measureDiagnostic('combat.waitForInput',()=>combatModalBase225(options));
    if(value!==null&&options.rolls225){
      const rolls=options.rolls225.map((roll,index)=>({...roll,value:options.rollValue225?options.rollValue225(value,index):value}));
      await rollEvents225('AfterRoll',rolls,options.rollState225);
      for(let i=0;i<rolls.length;i++){Object.assign(options.rolls225[i],{finalNatural:rolls[i].natural,bonusDelta:rolls[i].bonusDelta});rolls[i].unit.lastRoll312=rollContext312(rolls[i]);}
      if(Array.isArray(value))value=rolls.map(roll=>num(roll.natural)+num(roll.bonusDelta));
      else if(typeof value==='number')value=num(rolls[0].natural)+num(rolls[0].bonusDelta);
      else if(value&&typeof value==='object')for(const roll of rolls){const key=roll.type+'Roll';if(Object.hasOwn(value,key))value[key]=num(roll.natural)+num(roll.bonusDelta);}
    }
    return value;
  }
  function combatModalBase225({automatic={},title='',subtitle='',body='',confirm='ПОДТВЕРДИТЬ',decline='ОТКЛОНИТЬ',read=null,validate=null,setup=null}={}){
    if(navigation194&&UI.activeModuleId!=='combat')return Promise.resolve(null);
    closeCombatModal119(null);
    const trace331=turnTiming331,modalStarted331=performance.now();
    return new Promise(resolve=>{
      const overlay=document.createElement('div');overlay.className='scene-lua-overlay-v119';
      overlay.innerHTML=`<form class="scene-lua-modal-v119"><header><span class="tiny-label">БОЕВАЯ СЦЕНА · РЕШЕНИЕ ДМА</span><h3>${html(title)}</h3>${subtitle?`<p>${html(subtitle)}</p>`:''}</header><div class="scene-lua-modal-body-v119">${body}</div><footer>${decline?`<button class="ghost" type="button" data-lua-decline-v119>${html(decline)}</button>`:''}${confirm?`<button class="primary" type="submit">${html(confirm)}</button>`:''}</footer></form>`;
      const form=overlay.querySelector('form');
      for(const [name,value] of Object.entries(automatic)){
        const input=form.elements.namedItem(name);
        if(!input||input.min!==''&&value<Number(input.min)||input.max!==''&&value>Number(input.max))continue;
        input.value=String(value);
        input.readOnly=true;
        input.tabIndex=-1;
        input.title='Автоматический бросок НПС';
      }
      // Keep choices (including aim and grenade overrides) and explicit battle start confirmation.
      if(Object.keys(automatic).length&&!Object.keys(automatic).some(k=>k.startsWith('initiative191_')||k.startsWith('join193_'))&&
         !form.querySelector('input:not([readonly]),select,textarea')&&read){
        const result=read(form);
        if(!validate?.(result,form)){resolve(result);return;}
      }
      let completed=false;overlay.__finishV119=value=>{if(completed)return;completed=true;if(trace331)trace331.modalWaitMs+=performance.now()-modalStarted331;resolve(value);};
      overlay.querySelector('[data-lua-decline-v119]')?.addEventListener('click',()=>closeCombatModal119(null));
      overlay.querySelector('form')?.addEventListener('submit',event=>{event.preventDefault();if(!confirm)return;const form=event.currentTarget;const value=typeof read==='function'?read(form):true;const problem=typeof validate==='function'?validate(value,form):'';if(problem){const note=form.querySelector('[data-lua-modal-error-v119]');if(note)note.textContent=String(problem);else Toast.show(String(problem),'info');return;}closeCombatModal119(value);});
      // The scene renderer replaces #mod-combat. Keeping the decision window under body
      // prevents a harmless board refresh from orphaning this Promise and locking combat.
      document.body.appendChild(overlay);window.GRPGCheckboxPickerV172?.enhance?.(overlay);if(operation194)operation194.record.stage='Ожидается ввод: '+title;updateOperation191();
      setup?.(overlay.querySelector('form'));
      overlay.querySelector('input:not([readonly]),select,button.primary')?.focus({preventScroll:true});
    });
  }
  function manualDamageLabel119(expression=''){return window.GRPGCombatRulesV119?.requiresManualDamage?.(expression)?`Итог броска урона (${expression||'по описанию'})`:`Базовый урон (${expression||0})`;}
  async function requestAttackRolls119({attacker,target,weapon,ammo=loadedAmmo238(attacker,weapon),attackBonus,defenseBonus,damageBonus,disadvantage=false,attackDisadvantage=disadvantage,defenseDisadvantage=false,shotIndex=1,targetSwitches=0,burstPenalty=-(shotIndex-1)-targetSwitches,aimBonus=0,allowDeferAim=false,weaponSlot}){
    attackDisadvantage ||=restriction312(attacker,'next_attack_disadvantage');
    const attackHelp=helpFor229(attacker,'attack'),defenseHelp=helpFor229(target,'defense');
    attackBonus+=attackHelp?.bonus||0;defenseBonus+=defenseHelp?.bonus||0;
    const rollState204={damage:0,attackBonus,defenseBonus,effects:[]};
    const rollContext204={attacker,target,caster:attacker,targets:[target],weapon,ammo,damageType:damageType202(weapon,ammo,attacker,weaponSlot)};
    const rolls=[{unit:attacker,type:'attack',attribute:window.GRPGWeaponHandlingV203.stat(weapon),purpose:'attack',bonus:attackBonus,context:rollContext204},{unit:target,type:'defense',attribute:'dexterity',purpose:'active_armor',bonus:defenseBonus,context:rollContext204},{unit:attacker,type:'damage',purpose:'weapon_damage',bonus:damageBonus,context:rollContext204}];
    await rollEvents225('BeforeRoll',rolls,rollState204);
    await emit204('BeforeAttackRoll',attacker,rollContext204,rollState204);
    const failure=attackFailure256(tokenById119(target?.id)||target,attacker);
    const failureAmount=failure?.amount||0;
    rollState204.attackBonus+=failureAmount;
    attackBonus=rollState204.attackBonus;defenseBonus=rollState204.defenseBonus;
    const expression=String(weapon?.damage||'').trim(),suggested=window.GRPGCombatRulesV119?.suggestedDamage?.(expression)||0;
    const body=`<div class="small-note">Тип урона: ${html(damageLabel202(rollContext204.damageType))}</div><div class="scene-lua-participants-v119"><b>${html(attacker?.name||'Атакующий')}</b><span>→</span><b>${html(target?.name||'Цель')}</b>${shotIndex>1?`<strong>Выстрел ${shotIndex} · штраф ${burstPenalty}${targetSwitches?` (смен целей: ${targetSwitches})`:''}</strong>`:''}</div>${aimBonus?`<div class="small-note">Прицеливание: +${aimBonus} к попаданию и урону.${allowDeferAim?' <label><input type="checkbox" name="deferAim229"/> Оставить бонус для следующего выстрела</label>':''}</div>`:''}${attackDisadvantage&&!autoNpc(attacker)?'<div class="small-note scene-injury-note-v195">ПОМЕХА К АТАКЕ: выполните бросок на столе и введите выбранный d20.</div>':''}${defenseDisadvantage&&!autoNpc(target)?'<div class="small-note scene-injury-note-v195">ПОМЕХА К АКТИВНОЙ БРОНЕ: выполните бросок на столе и введите выбранный d20.</div>':''}<div class="cols4"><div class="field"><label>Результат d20 атаки</label><input class="input" required type="number" min="1" max="20" name="attackRoll"/><small>Бонус атаки: ${num(attackBonus)>=0?'+':''}${num(attackBonus)} (включая штраф травмы)</small></div><div class="field"><label>Активная броня цели · d20</label><input class="input" required type="number" min="1" max="20" name="defenseRoll"/><small>Бонус к Активной броне: ${num(defenseBonus)>=0?'+':''}${num(defenseBonus)} (включая штраф травмы)</small></div><div class="field"><label>${html(manualDamageLabel119(expression))}</label><input class="input" required type="number" min="0" name="damageRoll" value="${suggested||''}"/><small>Бонус урона: ${num(damageBonus)>=0?'+':''}${num(damageBonus)}</small></div></div><div class="small-note">Броски НПС заполняются автоматически. Натуральные значения проверяются до бонусов. Помеха — напоминание; приложение не выбирает кубик за игроков.</div><div class="scene-lua-modal-error-v119" data-lua-modal-error-v119></div>`;
    rolls[0].disadvantage=attackDisadvantage;
    rolls[1].disadvantage=defenseDisadvantage;
    rolls[2].dice=expression;
    const answer204=await combatModalBase225({automatic:npcFields(rolls,['attackRoll','defenseRoll','damageRoll']),title:`Атака: ${weapon?.name||'оружие'}`,subtitle:'Введите результаты физических бросков',body,confirm:'РАССЧИТАТЬ И ПРИМЕНИТЬ',decline:'ОТМЕНИТЬ АТАКУ',read:form=>{const attackRoll=num(form.elements.attackRoll.value),defenseRoll=num(form.elements.defenseRoll.value);return{attackRoll,attackRolls:[attackRoll],defenseRoll,defenseRolls:[defenseRoll],damageRoll:num(form.elements.damageRoll.value),aimApplied229:form.elements.deferAim229?.checked?0:aimBonus};},validate:value=>value.attackRoll<1||value.defenseRoll<1?'Введите все результаты d20.':''});
    if(answer204){
      const liveTarget=tokenById119(target?.id)||target;
      const activeFailure=attackFailure256(liveTarget,attacker);
      if(failure&&activeFailure?.battleId===failure.battleId&&activeFailure.round===failure.round){
        activeFailure.amount=0;
      }else{
        rollState204.attackBonus-=failureAmount;
      }
      const values=[answer204.attackRoll,answer204.defenseRoll,answer204.damageRoll];
      rolls[0].bonus=rollState204.attackBonus;rolls[1].bonus=rollState204.defenseBonus;rolls[0].dc=values[1]+rolls[1].bonus;rolls[1].dc=values[0]+rolls[0].bonus;rolls[0].opposedId=rolls[1].id;rolls[1].opposedId=rolls[0].id;
      const finalized312=await rollEvents225('AfterRoll',rolls.map((roll,index)=>({...roll,value:values[index]})),rollState204);
      answer204.defenseRerolled312=finalized312[1].rerolled===true;answer204.attackRoll=finalized312[0].natural;answer204.defenseRoll=finalized312[1].natural;answer204.damageRoll=num(finalized312[2].natural)+num(finalized312[2].bonusDelta);
      rollState204.attackBonus+=num(finalized312[0].bonusDelta);rollState204.defenseBonus+=num(finalized312[1].bonusDelta);
      consumeHelp229(attacker,'attack',attackHelp);consumeHelp229(target,'defense',defenseHelp);await emit204('AfterAttackRoll',attacker,{...rollContext204,...answer204},rollState204);answer204.attackBonusDelta204=rollState204.attackBonus-arguments[0].attackBonus+answer204.aimApplied229;answer204.defenseBonusDelta204=rollState204.defenseBonus-arguments[0].defenseBonus;flushLuaEffects119(rollState204);}return answer204;
  }
  function requestDamageRoll119({title,source,expression,damageBonus=0,targets=[]}){
    const suggested=window.GRPGCombatRulesV119?.suggestedDamage?.(expression)||0;
    const body=`<div class="scene-lua-participants-v119"><b>${html(source?.name||'Источник')}</b><span>→</span><b>${html(targets.map(row=>row.name).join(', ')||'область')}</b></div><div class="field"><label>${html(manualDamageLabel119(expression))}</label><input class="input" required type="number" min="0" name="damageRoll" value="${suggested||''}"/><small>Бонус приложения: ${num(damageBonus)>=0?'+':''}${num(damageBonus)}</small></div><div class="small-note">Одно введённое значение применяется ко всем целям области. НПС бросают автоматически.</div>`;
    return combatModal119({rolls225:[{unit:source,type:'damage',dice:expression}],rollValue225:value=>value.damageRoll,title,subtitle:'Введите итог физического броска',body,confirm:'ПРИМЕНИТЬ',decline:'ОТМЕНИТЬ',read:form=>({damageRoll:Math.max(0,num(form.elements.damageRoll?.value,0))})});
  }

  function collectLuaSources(tokens,select){
    return timedSync331('luaSourceDiscoveryMs',()=>withLuaEquipmentCatalog(()=>tokens.flatMap(select)));
  }

  function scriptSourcesForToken119(token={},shotAmmo=null){
    token=token&&typeof token==='object'?token:{};
    const entity=entityForToken(token)||{},rows=[],seen=new Set();
    const hasScript=raw=>raw?.id&&raw.luaEnabled===true&&String(raw.luaScript||'').trim();
    const add=(raw,kind)=>{if(!hasScript(raw))return;const key=`${kind}:${raw.id}`;if(seen.has(key))return;seen.add(key);const activation=String(raw.activationType||'passive');rows.push({id:String(raw.id),name:String(raw.name||raw.id),kind,ownerToken:token,script:String(raw.luaScript),mode:kind==='skill'?(activation==='reaction'?'reaction':activation==='active'?'active':'automatic'):(raw.activeUse===true?'active':String(raw.luaTriggerMode||'automatic')==='reaction'?'reaction':'automatic'),reactionLabel:String(raw.luaReactionLabel||raw.name||raw.id),raw});};
    list(entity.skills).filter(id=>!basicSkills229[id]).forEach(id=>add(skillForScene118(id),'skill'));
    const slots=Object.values(entity.equipmentSlots||{}),implants=list(entity.implantSlots?.length?entity.implantSlots:entity.installedImplantIds);
    let equipped;
    for(const id of unique([...slots,...implants,token.weaponId,token.grenadeId,token.equipmentItemId])){
      const item=equipmentItem105(id);
      // Only a Lua source needs its equipped instance resolved in this scan.
      if(!hasScript(item))continue;
      equipped??=equippedEntriesV138(token,entity);
      const slot=equipped.find(row=>row.item.id===item.id)?.slot||'';
      if(!itemBrokenV138(token,item,slot))add(item,item.type==='implant'?'implant':'equipment');
    }
    const inventory=token.npcId?token.combatInventoryV120:entity.inventory;
    for(const entry of list(inventory)){const item=equipmentItem105(entry?.itemId);if(item?.activeUse&&num(entry?.qty,0)>0)add(item,item.type==='implant'?'implant':'equipment');}
    add(shotAmmo,'ammo');
    return rows;
  }
  function thinkerPoint125(thinker,runtime=Combat.getRuntime()){
    const follow=thinker?.followUnitId?list(runtime?.tokens).find(token=>String(token.id)===String(thinker.followUnitId)):null;
    if(follow){const point=centerOf(follow);thinker.x=point.x;thinker.y=point.y;return point;}
    return{x:num(thinker?.x),y:num(thinker?.y)};
  }
  function thinkerContext125(thinker,runtime=Combat.getRuntime()){
    const caster=list(runtime?.tokens).find(token=>String(token.id)===String(thinker.casterId))||null,position=thinkerPoint125(thinker,runtime),targets=thinker.geometry204?candidateTargets119({...thinker,originId:thinker.casterId,radius:999999},{caster}).filter(unit=>Lua204.contains({...thinker.geometry204,...position},centerOf(unit))):abilityTargetsAtPoint125(position,{...thinker,radius:thinker.radius},caster);
    return{caster,attacker:caster,target:targets[0]||null,targets,position,thinker:{id:thinker.thinkerId||thinker.id,runtimeId:thinker.id,name:thinker.name,position,radius:thinker.radius,createdRound:thinker.createdRound,expiresRound:thinker.expiresRound,data:clone(thinker.data204||{}),geometry:clone(thinker.geometry204||{}),unitIds:targets.map(row=>row.id)},ability:thinker.sourceRaw||{},sourceName:thinker.sourceName||thinker.name,inputs:{}};
  }
  function sourceForThinker125(thinker,runtime=Combat.getRuntime()){
    if(!String(thinker?.script||'').trim())return null;
    const ownerToken=list(runtime?.tokens).find(token=>String(token.id)===String(thinker.casterId))||null;
    return{id:String(thinker.sourceId||thinker.thinkerId||thinker.id),name:String(thinker.sourceName||thinker.name),kind:String(thinker.sourceKind||'skill'),ownerId:String(thinker.casterId||''),ownerToken,script:String(thinker.script),mode:'automatic',reactionLabel:String(thinker.sourceName||thinker.name),raw:thinker.sourceRaw||{}};
  }
  function createThinker125(command={},context={},options={}){
    const runtime=Combat.getRuntime(),scene=Combat.getScene(),source=context.scriptSource||null;if(!runtime||!scene)return null;
    runtime.thinkersV125=list(runtime.thinkersV125).map(normalizeThinker125);
    const logicalId=String(command.thinkerId||options.thinkerId||source?.id||makeId('thinker'));
    if(options.replace!==false&&logicalId)runtime.thinkersV125=runtime.thinkersV125.filter(row=>!(String(row.thinkerId)===logicalId&&String(row.casterId)===String(command.casterId||context.caster?.id||source?.ownerToken?.id||source?.ownerId||'')));
    const currentRound=Math.max(1,Math.trunc(num(runtime.round,1))),duration=Math.max(0,Math.trunc(num(command.durationRounds??options.durationRounds,1))),interval=Math.max(1,Math.trunc(num(command.intervalRounds??options.intervalRounds,1))),position=command.position||context.position||{x:command.x,y:command.y}||centerOf(context.caster||{}),casterId=String(command.casterId||context.caster?.id||source?.ownerToken?.id||source?.ownerId||'');
    const thinker=normalizeThinker125({
      geometry204:Lua204.geometry({...command,x:position.x,y:position.y},hexStepDistance109()),data204:Lua204.data(command.data204||{}),events204:list(command.events204),duration204:command.duration204?Lua204.duration(command.duration204,epochContext204(tokenById119(casterId))):null,visualOnly204:command.visualOnly204===true,
      id:makeId('thinker'),thinkerId:logicalId,name:String(command.name||options.name||source?.name||logicalId||'Thinker'),
      sourceId:String(source?.id||context.ability?.id||''),sourceKind:String(source?.kind||'skill'),sourceName:String(source?.name||context.sourceName||logicalId),script:String(source?.script||''),sourceRaw:clone(source?.raw||context.ability||{}),casterId,
      followUnitId:String(command.followUnitId||options.followUnitId||''),x:num(position?.x,centerOf(context.caster||{}).x),y:num(position?.y,centerOf(context.caster||{}).y),radius:Math.max(0,num(command.radius??options.radius,1)),
      createdRound:currentRound,expiresRound:duration>0?currentRound+duration:0,intervalRounds:interval,nextPulseRound:currentRound+interval,lastPulseRound:0,
      relation:String(command.relation||options.relation||'any'),players:command.players??options.players??true,npcs:command.npcs??options.npcs??true,units:command.units??options.units??false,alive:command.alive??options.alive??true,includeSelf:command.includeSelf??options.includeSelf??false,visibleToPlayers:command.visibleToPlayers??options.visibleToPlayers??true,color:String(command.color||options.color||'#7df9ff')
      ,blockSight:command.blockSight??options.blockSight??false,allowVision:command.allowVision??options.allowVision??false
    });
    runtime.thinkersV125.push(thinker);appendCombatLog105(runtime,`${context.sourceName||thinker.name}: создана область «${thinker.name}»${duration?` на ${duration} раунд.`:' без ограничения срока'}`);return thinker;
  }
  async function destroyThinkers125(command={},context={}){
    const runtime=Combat.getRuntime();if(!runtime)return 0;const id=String(command.thinkerId||''),casterId=String(command.casterId||context.caster?.id||'');let removed=0;const destroyed204=[];
    runtime.thinkersV125=list(runtime.thinkersV125).filter(row=>{const match=(!id||String(row.id)===id||String(row.thinkerId)===id)&&(!casterId||String(row.casterId)===casterId);if(match){removed++;destroyed204.push(row);}return!match;});
    for(const row of destroyed204){const source=sourceForThinker125(row);if(source)await runInteractiveLuaHookV138(source,'OnThinkerDestroyed',{...thinkerContext125(row),reason204:'removed',scriptSource:source});}
    if(removed)appendCombatLog105(runtime,`${context.sourceName||'Lua'}: удалено областей thinker — ${removed}.`);return removed;
  }
  async function toggleOrCreateBehaviorThinker125(meta,source,context={}){
    const runtime=Combat.getRuntime(),behavior=normalizeAbilityBehavior125(meta.behavior),baseId=`ability:${source.id}`,logicalId=behavior==='persistent_area'?`${baseId}:${makeId('area')}`:baseId,casterId=String(context.caster?.id||source.ownerToken?.id||''),existing=list(runtime?.thinkersV125).find(row=>String(row.thinkerId)===baseId&&String(row.casterId)===casterId);
    if(behavior==='toggle_aura'&&existing){await destroyThinkers125({thinkerId:logicalId,casterId},context);return{thinker:null,toggled:false};}
    const thinker=createThinker125({thinkerId:logicalId,name:source.name,casterId,followUnitId:behavior==='aura'||behavior==='toggle_aura'?casterId:'',x:context.position?.x,y:context.position?.y,radius:meta.areaRadius,durationRounds:behavior==='toggle_aura'?0:meta.thinkerDuration,intervalRounds:meta.thinkerInterval,relation:meta.relation,players:meta.players,npcs:meta.npcs,units:meta.units,alive:meta.alive,includeSelf:meta.includeSelf,visibleToPlayers:meta.visibleToPlayers,color:meta.color},context,{replace:behavior!=='persistent_area'});
    return{thinker,toggled:true};
  }
  async function processThinkers125(state={effects:[]}){
    const runtime=Combat.getRuntime(),round=Math.max(1,Math.trunc(num(runtime?.round,1)));if(!runtime)return state;expireCovers321(runtime);runtime.thinkersV125=list(runtime.thinkersV125).map(normalizeThinker125);
    for(const thinkerId of runtime.thinkersV125.map(row=>row.id)){
      let thinker=runtime.thinkersV125.find(row=>row.id===thinkerId);if(!thinker)continue;const source=sourceForThinker125(thinker,runtime),context=thinkerContext125(thinker,runtime);
      if(thinker.expiresRound>0&&round>=thinker.expiresRound){runtime.thinkersV125=runtime.thinkersV125.filter(row=>row.id!==thinker.id);try{if(source){const result=await runLuaSource119(source,'OnThinkerDestroyed',context,'execute');if(result.hasHook)await applyLuaCommands119(result.commands,{...context,scriptSource:source},state);}}catch(error){console.error('SCENE_THINKER_DESTROY_V125',error);Toast.show(String(error?.message||error),'err');}appendCombatLog105(runtime,`Область «${thinker.name}» завершена.`);continue;}
      if(round<thinker.nextPulseRound||thinker.lastPulseRound===round)continue;
      thinker.lastPulseRound=round;thinker.nextPulseRound=round+thinker.intervalRounds;
      try{if(source){const result=await runLuaSource119(source,'OnThinkerInterval',context,'execute');if(result.hasHook)await applyLuaCommands119(result.commands,{...context,scriptSource:source},state);}}catch(error){console.error('SCENE_THINKER_INTERVAL_V125',error);Toast.show(String(error?.message||error),'err');}
    }
    return state;
  }
  function thinkerZoneModels125(runtime=Combat.getRuntime(),scene=Combat.getScene()){
    return list(runtime?.thinkersV125).map(raw=>{const thinker=normalizeThinker125(raw),point=thinkerPoint125(thinker,runtime),g=thinker.geometry204?{...thinker.geometry204,...point}:Lua204.geometry({...thinker,...point},hexStepDistance109()),points=Lua204.outline(g);return{id:`thinker:${thinker.id}`,runtimeId:thinker.id,thinkerId:thinker.thinkerId,shape:'polygon',points,name:thinker.name,label:thinker.name,x:point.x-g.radius,y:point.y-g.radius,w:g.radius*2,h:g.radius*2,rotation:0,color:g.color,visibleToPlayers:thinker.visibleToPlayers,blockSight:thinker.blockSight&&!thinker.allowVision,allowVision:thinker.allowVision,blockMovement:false,__thinkerV125:true};});
  }
  function thinkerMarkup125(thinker,scene){return `<svg class="scene-zone-vector-wrap-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polygon class="scene-polygon-v104 scene-thinker-v125" points="${list(thinker.points).map(p=>`${p.x},${p.y}`).join(' ')}" style="pointer-events:none;--zone-color:${html(thinker.color)}"><title>${html(thinker.label)}</title></polygon></svg>`;}
  const Lua204=window.GRPGCombatLuaV204,policyCache204=new Map();
  function epochContext204(unit,runtime=Combat.getRuntime(),scene){const session=local.store?.session193||{};return{sceneId:session.narrativeId||(scene||Combat.getScene())?.id,battleId:session.battleId||'',round:runtime?.round||1,turn:unit?.ownTurnV199||0,unitId:unit?.id||''};}
  function resources204(unit,ctx=epochContext204(unit)){const rows=unit.luaResources204||={},out={};for(const id of Object.keys(rows))out[id]=Lua204.resource(rows,id,ctx);return out;}
  async function spendReaction204(unit){
    if(!resources204(unit).reaction){unit.reactionUsedV119=true;return;}
    Lua204.spend(unit.luaResources204,'reaction',1,epochContext204(unit));
    if(resources204(unit).reaction.value===0)await runAutomaticHooks119(unit,'OnReactionSpent',{unit,lifecycle204:true});
  }
  function scripted204(source){return source?.costMode204==='scripted'||source?.raw?.luaCostMode==='scripted';}
  async function policy204(source){
    if(!source)return {};
    const key=source.script;
    let pending=policyCache204.get(key);
    if(!pending){
      pending=(async()=>{
        const response=await callLua331({
          mode:/\bGet(?:CostMode|EventScope)\b/.test(key)?'metadata':'validate',
          script:key,input:{source:{id:source.id,kind:source.kind,ownerId:source.ownerToken?.id},units:[],params:{}}
        });
        if(!response?.ok)throw Error(response?.message||'Lua metadata');
        const metadata=response.metadata||response.result?.metadata||response.result||{};
        const hooks=response.hooks??response.result?.hooks;
        return {metadata,hooks:Array.isArray(hooks)?new Set(hooks):null};
      })();
      policyCache204.set(key,pending);
      pending.catch(()=>{if(policyCache204.get(key)===pending)policyCache204.delete(key);});
      if(policyCache204.size>256)policyCache204.delete(policyCache204.keys().next().value);
    }
    const {metadata,hooks}=await pending;
    const policy={
      costMode204:String(metadata.GetCostMode||metadata.costMode||'').toLowerCase()==='scripted'||source.raw?.luaCostMode==='scripted'?'scripted':'legacy',
      eventScope204:String(metadata.GetEventScope||metadata.eventScope||'').toLowerCase()==='scene'?'scene':'owner',
      hooks228:hooks
    };
    Object.assign(source,policy);
    return policy;
  }
  function handlesHook228(source,hook){return !source.hooks228||source.hooks228.has(hook);}
  async function prepareSources228(sources){
    for(let i=0;i<sources.length;i+=4)await Promise.all(sources.slice(i,i+4).map(policy204));
    return sources;
  }
  function geometryQuery204(row){const scene=Combat.getScene();if(row.query==='area'){const geometry=Lua204.geometry(row.area,hexStepDistance109());return list(Combat.getRuntime()?.tokens).filter(unit=>Lua204.contains(geometry,centerOf(unit))).map(unit=>String(unit.id));}const a=row.a,b=row.b,actor=tokenById119(a.id),other=tokenById119(b.id),distance=hexDistancePoints109(scene,a,b),clear=!sightSegmentBlocked105(scene,a,b,[a.id,b.id].filter(Boolean));if(row.query==='distance')return distance;if(row.query==='sight')return clear;if(row.query==='reachable')return !!actor&&!!findHexPath108(scene,a,b,actor.id)?.length;if(row.query==='visible')return clear&&distance<=tokenVisionCells(actor,scene);const weapon=actor&&weaponForToken105(actor),range=weapon?num(weapon.range,actor.attackRange):num(actor?.attackRange);if(row.query==='fire')return clear&&distance<=range;if(row.query==='attack'){if(!actor||!other||num(actor.hpCurrent)<=0||withdrawn194(actor)||conditionStateV138(actor).stunned||conditionStateV138(actor).unconscious||conditionStateV138(actor).dying||!weapon||weaponMalfunction122(actor,weapon)||itemBrokenV138(actor,weapon))return false;const magazine=magazineState118(actor,weapon);return clear&&distance<=range&&(magazine.size===0||magazine.loaded>=ammoPerShot118(weapon));}return false;}
  async function request204(request,context){
    if(request.kind==='request_check204'){
      const unit=tokenById119(request.unitId)||context.caster,opponent=tokenById119(request.opponentId),attribute=String(request.attribute||'will');
      if(!unit||!['strength','dexterity','endurance','intelligence','will','glory'].includes(attribute))throw Error('RequestCheck: неверная характеристика');
      const bonus=abilityScore229(unit,attribute)-checkPenalty199(unit)+num(request.bonus),otherBonus=opponent?abilityScore229(opponent,attribute)-checkPenalty199(opponent):0;
      const rolls=[{unit,type:'check',attribute,purpose:request.purpose||'check',bonus,dc:opponent?null:request.dc,context}];if(opponent)rolls.push({unit:opponent,type:'check',attribute,purpose:request.purpose||'check',bonus:otherBonus,context});
      await rollEvents225('BeforeRoll',rolls);
      const value=await combatModalBase225({automatic:npcFields(rolls,['natural','opposed']),title:request.title||'Проверка',subtitle:request.purpose||attribute,body:`<label>Натуральный d20<input class="input" name="natural" type="number" min="1" max="20" required></label>${opponent?'<label>Натуральный d20 противника<input class="input" name="opposed" type="number" min="1" max="20" required></label>':''}`,confirm:'ПРИНЯТЬ',decline:'ОТМЕНИТЬ',read:form=>({natural:Number(form.elements.natural.value),opposed:opponent?Number(form.elements.opposed.value):null}),validate:row=>[row.natural,...(opponent?[row.opposed]:[])].every(v=>Number.isInteger(v)&&v>=1&&v<=20)?'':'Введите натуральные d20 от 1 до 20'});
      if(value===null)return null;
      rolls[0].value=value.natural;if(opponent){rolls[1].value=value.opposed;rolls[0].dc=value.opposed+otherBonus;rolls[1].dc=value.natural+bonus;rolls[0].opposedId=rolls[1].id;rolls[1].opposedId=rolls[0].id;}
      await rollEvents225('AfterRoll',rolls);
      const result=Runtime312.resultRoll(rolls[0]);if(opponent){const other=Runtime312.resultRoll(rolls[1]);result.opponent={natural:other.natural,bonus:other.bonus+other.bonusDelta,total:other.total,rollId:other.id};result.dc=other.total;result.success=result.total>other.total;}
      return {rollId:result.id,natural:result.natural,bonus:result.bonus+result.bonusDelta,total:result.total,success:result.success,dc:result.dc,opponent:result.opponent||null};
    }
    const kind=request.kind;if(kind==='request_point204'){const origin=tokenById119(request.origin)||tokenById119(request.originId)||context.caster;return chooseAbilityPoint125({castRange:num(request.radius??request.range,999999),areaRadius:0},origin,{name:request.title||'Выберите точку'});}
    const options=list(request.options).map((row,index)=>typeof row==='object'?{id:String(row.id??row.value??index),label:String(row.label??row.name??row.id??index)}:{id:String(row),label:String(row)});
    const multiple=kind==='request_checklist204',confirm=kind==='request_confirm204';
    const body=`<p style="white-space:pre-wrap">${html(request.text||'')}</p>${confirm?'':`<label class="field">${html(request.label||'Выбор')}<select class="select" name="answer204" ${multiple?'multiple':''}>${options.map(row=>`<option value="${html(row.id)}">${html(row.label)}</option>`).join('')}</select></label>`}<div data-lua-modal-error-v119></div>`;
    return combatModal119({title:request.title||'Решение ДМа',subtitle:context.sourceName||'',body,confirm:confirm?'ПОДТВЕРДИТЬ':'ВЫБРАТЬ',decline:'ОТМЕНИТЬ',read:form=>confirm?true:multiple?Array.from(form.elements.answer204.selectedOptions).map(row=>row.value):form.elements.answer204.value,validate:value=>multiple&&(value.length<num(request.min)||value.length>num(request.max,options.length))?'Проверьте количество выбранных вариантов.':''});
  }
  let equipmentBaseline311=false,equipmentSignature311='';
  const equipmentHooks311=['ModifyCalculatedStat','ModifyEquipmentBaseStat','ModifyEquipmentEffectiveStat','BeforeAberrationApply'];
  function equipmentPlan311(token,slot,item,context={}){
    const entity=entityForTokenBase311(token)||{},copy=itemRuntimeStateV138(token,item,slot);
    return window.GRPGEquipmentStatsV311.plan(item,copy,slot,token.id,{...context,entity,inCombat:true,firstShot:context.attacker?.id===token.id&&typeof context.firstShot==='boolean'?context.firstShot:!token.burstStateV122||num(token.burstStateV122.nextShot,1)===1,weaponId:context.weapon?.id||item.id,weaponCategory:context.weapon?.weaponCategory||item.weaponCategory,incomingWeaponCategory:context.weapon?.weaponCategory,incomingDamageType:context.damageType,damageType:context.damageType});
  }
  async function refreshEquipment311(context={}){
    if(!window.GRPGEquipmentStatsV311)return;
    const tokens=list(Combat.getRuntime()?.tokens);
    const sources=await prepareSources228(collectLuaSources(tokens,token=>scriptSourcesForToken119(token).filter(source=>source.mode==='automatic')));
    const selected=sources.filter(source=>equipmentHooks311.some(hook=>handlesHook228(source,hook)));
    if(!selected.length){equipmentSignature311='';for(const token of tokens)calculated312.delete(token);for(const token of tokens)window.GRPGEquipmentStatsV311.set(token,[]);return;}
    let input;equipmentBaseline311=true;
    try{input=luaInput119(selected[0],{...context,event:'EquipmentCalculation'});}finally{equipmentBaseline311=false;}
    input.params.eventId204='';input.params.parentEventId204='';
    input.equipmentItems311=tokens.filter(token=>selected.some(source=>source.ownerToken.id===token.id)).flatMap(token=>equippedEntriesV138(token).map(({slot,item})=>equipmentPlan311(token,slot,item,context)));
    input.statItems312=tokens.filter(token=>selected.some(source=>source.ownerToken.id===token.id&&handlesHook228(source,'ModifyCalculatedStat'))).map(token=>{equipmentBaseline311=true;let movement;try{movement=movementState198(token,Combat.getScene());}finally{equipmentBaseline311=false;}return {unitId:token.id,stat:'movement',value:movement.baseSpeed,injuryDegree:injurySeverity129(token),equipmentContributions:equipmentContributions312(token),restrictions:{grappled:conditionStateV138(token).grappled,locked:token.locked,overloadFactor:movement.factor,noMovement:restriction312(token,'no_movement'),stunned:conditionStateV138(token).stunned,unconscious:conditionStateV138(token).unconscious,dying:conditionStateV138(token).dying,turret:isTurretToken129(token),rooted:token.aberrationControl287?.rootUntil>=num(token.ownTurnV199)}};});
    const equipmentSources=selected.map(source=>({script:source.script,source:{id:source.id,name:source.name,kind:source.kind,ownerId:String(source.ownerToken.id),tags:list(source.raw?.tags),state204:clone(source.ownerToken?.luaState204?.[source.kind+':'+source.id]||{})}}));
    // Pure stat callbacks depend on the snapshot, not roll UI bookkeeping or replay receipts.
    for(const row of input.units)if(row.combat312){delete row.combat312.receipts;delete row.combat312.pendingBatches;}
    input.params={event:'EquipmentCalculation',attackerId:input.params.attackerId,targetId:input.params.targetId,damageType:input.params.damageType,weapon:input.params.weapon,weaponSlot:input.params.weaponSlot};
    const signature=JSON.stringify({input,equipmentSources});
    if(signature===equipmentSignature311&&input.equipmentItems311.every(row=>window.GRPGEquipmentStatsV311.get(tokens.find(token=>String(token.id)===row.unitId),row.slot)))return;
    const result=await callLua331({mode:'equipment',input,equipmentSources});
    if(!result?.ok)throw Error('Расчёт снаряжения Lua: '+(result?.message||'worker недоступен'));
    // Commit atomically, after all hooks have succeeded. WeakMap data is never serialized.
    for(const token of tokens)window.GRPGEquipmentStatsV311.set(token,list(result.equipment).filter(row=>row.unitId===String(token.id)));
    for(const token of tokens){const row=list(result.calculatedStats).find(row=>row.unitId===String(token.id));if(row)calculated312.set(token,row);else calculated312.delete(token);}
    equipmentSignature311=signature;
  }
  function equipmentIds311(token,slot,copy){
    const row=equipmentBaseline311?null:window.GRPGEquipmentStatsV311?.get(token,slot);
    return row?list(row.appliedAberrations).map(effect=>effect.id):list(copy?.aberration252?.effects);
  }
  async function emitMovementEvent323(hook,unit,context,state){
    // Each physical transition is a new event, not a replay of its parent ability.
    return emit204(hook,unit,{...context,eventId204:makeId('movement-event'),parentEventId204:context.eventId204||context.parentEventId204||eventStack204.at(-1)||''},state);
  }
  let routeDepth312=0;
  function routeAllowed312(unit,additional=false){
    const c=conditionStateV138(unit);return num(unit.hpCurrent)>0&&!unit.dead229&&!unit.locked&&!isTurretToken129(unit)&&!c.dying&&!c.unconscious&&!c.stunned&&!c.grappled&&!restriction312(unit,'no_movement')&&movementState198(unit,Combat.getScene()).factor>0&&(!isControlledDevice200(unit)||droneLinkState129(unit).ok)&&!(unit.aberrationControl287?.rootUntil>=num(unit.ownTurnV199))&&(additional||canMechanicalMove108(unit));
  }
  function movementStepCost312(scene,point,unit){
    return terrainCostAt122(scene,point)*(unit?.luaCombat312?.grapple?.role==='holder'?2:1);
  }
  function jointStep312(unit,next,scene){
    const g=unit.luaCombat312?.grapple,other=g?.role==='holder'?tokenById119(g.otherId):null;
    if(other){
      const before=centerOf(unit),origin=centerOf(other),point={x:origin.x+next.x-before.x,y:origin.y+next.y-before.y},old=unit.blockMovement;unit.blockMovement=false;
      let blocked;try{blocked=!window.GRPGUnitSizeV184.inBounds(other.unitSize,scene,point)||movementSegmentBlocked(scene,origin,point,other.id,hexMetrics107().tokenSize*.18,true);}finally{unit.blockMovement=old;}
      if(blocked)return false;fitTokenToHex107(other,scene,point);
    }
    fitTokenToHex107(unit,scene,next);return true;
  }
  async function routeMove312(command,context={},state={effects:[]}){
    if(routeDepth312>=4)throw Error('Превышена глубина маршрутных перемещений');routeDepth312++;
    try{
      const scene=Combat.getScene();let unit=tokenById119(command.unitId);if(!unit)throw Error('MoveRoute: участник не найден');
      const path=findHexPath108(scene,centerOf(unit),nearestHexCenter107(scene,{x:command.x,y:command.y}),unit.id);if(!path)throw Error('MoveRoute: маршрут недоступен');
      const budget=command.additional?Math.floor(Math.max(0,num(command.budget))*movementState198(unit,scene).factor):Math.min(Math.max(0,num(command.budget,Infinity)),Math.max(0,tokenMoveBudget198(unit,scene)-num(unit.movedThisTurn)));
      if(command.additional&&command.budget==null)throw Error('Для дополнительного перемещения нужен явный бюджет');
      if(context.caster&&command.receipt312)Runtime312.remember(context.caster,command.receipt312,'route-started');
      let spent=0,steps=0;const route={id:makeId('route'),additional:command.additional===true,budget,spent:0,steps:0};
      const effects={damage:0,effects:[],route312:route};
      await emitMovementEvent323('OnMoveStart',unit,{...context,unit,attacker:unit,target:unit,route312:route,movementKind204:command.additional?'additional':'normal'},effects);
      for(const next of path.slice(1,513)){
        if(effects.stopRoute312||steps===0&&dist(centerOf(unit),path[0])>.001)break;
        unit=tokenById119(command.unitId);if(!unit||!routeAllowed312(unit,command.additional))break;
        const before=centerOf(unit),step={...route,next,previous:before};effects.stopRoute312=false;
        try{await emitMovementEvent323('BeforeMoveStep',unit,{...context,unit,attacker:unit,target:unit,route312:step,movementKind204:command.additional?'additional':'normal',newPosition204:next,oldPosition204:before},effects);}catch(error){if(effects.cancelled204)break;throw error;}
        unit=tokenById119(command.unitId);if(effects.stopRoute312||!unit||!routeAllowed312(unit,command.additional)||dist(before,centerOf(unit))>.001)break;
        const cost=movementStepCost312(scene,next,unit);if(spent+cost>budget||!command.additional&&inBattle191()&&cost>tokenMoveBudget198(unit,scene)-num(unit.movedThisTurn))break;
        if(inBattle191()&&!unit.disengagedV122){const result=await resolveOpportunityAttacks122(unit,[before,next]);if(!result.alive)break;}
        if(!routeAllowed312(unit,command.additional)||dist(before,centerOf(unit))>.001||movementSegmentBlocked(scene,before,next,unit.id,hexMetrics107().tokenSize*.18,true))break;
        const carried=unit.luaCombat312?.grapple?.role==='holder'?tokenById119(unit.luaCombat312.grapple.otherId):null,carriedBefore=carried?centerOf(carried):null;
        if(!jointStep312(unit,next,scene))break;
        spent+=cost;steps++;route.spent=spent;route.steps=steps;if(!command.additional)unit.movedThisTurn=num(unit.movedThisTurn)+cost;
        await positionEvents204(unit,before,command.additional?'additional':'normal',effects,{...context,route312:route,movementSourceId323:context.caster?.id||''});
        if(carried)await positionEvents204(carried,carriedBefore,'dragged',effects,{route312:route});
        await emitMovementEvent323('OnMoveStep',unit,{...context,unit,attacker:unit,target:unit,route312:route,movementKind204:command.additional?'additional':'normal',oldPosition204:before,newPosition204:centerOf(unit)},effects);
        await sealOperation194('Подтверждён шаг Lua-маршрута');
        if(effects.stopRoute312||dist(centerOf(unit),next)>.001)break;
      }
      await emitMovementEvent323('OnMoveEnd',unit,{...context,unit,attacker:unit,target:unit,route312:route,movementKind204:command.additional?'additional':'normal'},effects);state.effects.push(...effects.effects);return route;
    }finally{routeDepth312--;}
  }
  function solidAssetCrossing323(scene,a,b,padding=0){
    return list(scene.assets).some(asset=>{
      if(!asset.blockMovement||asset.imageMeta?.alphaMask)return false;
      const angle=-num(asset.rotation)*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),cx=num(asset.x)+num(asset.w,1)/2,cy=num(asset.y)+num(asset.h,1)/2;
      const local=p=>({x:(p.x-cx)*c-(p.y-cy)*s,y:(p.x-cx)*s+(p.y-cy)*c}),start=local(a),end=local(b);let low=0,high=1;
      for(const [axis,half] of [['x',num(asset.w,1)/2+padding],['y',num(asset.h,1)/2+padding]]){const delta=end[axis]-start[axis];if(Math.abs(delta)<1e-10){if(Math.abs(start[axis])>half)return false;continue;}const u=(-half-start[axis])/delta,v=(half-start[axis])/delta;low=Math.max(low,Math.min(u,v));high=Math.min(high,Math.max(u,v));if(low>high)return false;}
      return high>1e-8&&low<1;
    });
  }
  // Physical displacement follows a straight hex line; it never searches around walls.
  async function displaceUnit323(command,context={},state={effects:[]}){
    if(routeDepth312>=4)throw Error('Превышена глубина перемещений');routeDepth312++;
    try{
      const scene=Combat.getScene(),unit=tokenById119(command.unitId);if(!unit)throw Error('DisplaceUnit: участник не найден');
      const origin=centerOf(unit),destination={x:num(command.x),y:num(command.y)};
      if(!window.GRPGUnitSizeV184.inBounds(unit.unitSize,scene,destination))throw Error('DisplaceUnit: точка за пределами карты');
      const distance=hexDistancePoints109(scene,origin,destination);if(distance>512)throw Error('DisplaceUnit: более 512 шагов');
      const route={id:makeId('displacement'),forced:true,additional:false,budget:distance,spent:0,steps:0};
      const effects={damage:0,effects:[],route312:route},base={...context,unit,attacker:unit,target:unit,route312:route,movementKind204:'forced',movementSourceId323:context.caster?.id||context.attacker?.id||''};
      if(context.caster&&command.receipt312)Runtime312.remember(context.caster,command.receipt312,'displacement-started');
      await emitMovementEvent323('OnMoveStart',unit,base,effects);
      for(let i=1;i<=distance;i++){
        const before=centerOf(unit),next=hexEndpointAtRange109(scene,origin,destination,i);
        if(unit.dead229||withdrawn194(unit)||effects.stopRoute312||i===1&&dist(centerOf(unit),origin)>.001||i>1&&num(unit.hpCurrent)<=0)break;
        effects.stopRoute312=false;
        try{await emitMovementEvent323('BeforeMoveStep',unit,{...base,route312:{...route,next,previous:before},oldPosition204:before,newPosition204:next},effects);}catch(error){if(effects.cancelled204)break;throw error;}
        if(effects.stopRoute312||dist(before,centerOf(unit))>.001||unit.dead229||withdrawn194(unit))break;
        if(command.checkCollision204!==false&&(movementSegmentBlocked(scene,before,next,unit.id,hexMetrics107().tokenSize*.18)||solidAssetCrossing323(scene,before,next,hexMetrics107().tokenSize*.18)))break;
        if(!window.GRPGUnitSizeV184.inBounds(unit.unitSize,scene,next))break;
        if(unit.luaCombat312?.grapple)releaseGrapple312(unit);
        fitTokenToHex107(unit,scene,next);route.steps++;route.spent++;
        await positionEvents204(unit,before,'forced',effects,base);
        await emitMovementEvent323('OnMoveStep',unit,{...base,oldPosition204:before,newPosition204:centerOf(unit)},effects);
        await sealOperation194('Подтверждён шаг принудительного смещения');
        if(effects.stopRoute312||unit.dead229||num(unit.hpCurrent)<=0||dist(centerOf(unit),next)>.001)break;
      }
      await emitMovementEvent323('OnMoveEnd',unit,base,effects);state.effects.push(...effects.effects);return route;
    }finally{routeDepth312--;}
  }
  function deviceContext312(unit){
    if(!unit)return null;const device=isControlledDevice200(unit)?unit:null,operator=device?operatorForDrone129(device):unit,command=device?device.droneCommandV129:null;
    return {operatorId:operator?.id||'',deviceId:device?.id||'',commandId:command?.id312||'',kind:command?.kindV200||'',movementRemaining:device?Math.max(0,tokenMoveBudget198(device,Combat.getScene())-num(device.movedThisTurn)):0,operationRemaining:command?window.GRPGCombatDevicesV200.operationAllowed(device,command):false,completed:command?.completed===true};
  }
  async function notifyDevice312(device,context={},state={effects:[]}){
    const command=device?.droneCommandV129;if(!isControlledDevice200(device)||!command||!command.moduleUsed&&!command.completed||command.notified312)return;
    command.notified312=true;command.id312 ||=makeId('device-command');const operator=operatorForDrone129(device)||device;
    await emit204('OnDeviceCommandFinished',operator,{...context,caster:operator,attacker:device,deviceCommand312:{...deviceContext312(device),completed:command.completed===true,operationCompleted:command.moduleUsed===true}},state);
  }
  function signalJammed312(point,scene,runtime){
    return list(runtime?.thinkersV125).some(zone=>zone.data204?.jamRadio===true
      &&hexDistancePoints109(scene,thinkerPoint125(zone,runtime),point)<=num(zone.radius));
  }
  function reportPicket312(thinker,scene,runtime){
    const origin=thinkerPoint125(thinker,runtime);
    const candidates=[...list(runtime.tokens).filter(token=>isControlledDevice200(token)&&num(token.hpCurrent)>0&&!withdrawn194(token)),
      ...list(scene.assets).filter(asset=>asset.sensorSignal312==='active')];
    for(const device of candidates){
      const point=centerOf(device),tags=list(equipmentItem105(device.equipmentItemId)?.tags);
      if(device.sensorShielded312===true||tags.some(tag=>/экранирован|shielded/i.test(tag)))continue;
      if(hexDistancePoints109(scene,origin,point)>num(thinker.radius)||signalJammed312(point,scene,runtime))continue;
      const hex=nearestHexNode108(scene,point);
      appendCombatLog105(runtime,`Picket: ${device.name} · гекс ${hex.col+1}, ${hex.row+1}.`);
    }
  }
  function deviceSuppressed312(token){
    const item=equipmentItem105(token?.equipmentItemId);
    if(list(item?.tags).some(tag=>/экранирован|shielded/i.test(tag)))return false;
    const position=centerOf(token);
    return list(Combat.getRuntime()?.thinkersV125).some(zone=>zone.data204?.deviceSuppression===true
      &&hexDistancePoints109(Combat.getScene(),thinkerPoint125(zone),position)<=num(zone.radius));
  }
  function sensorDefinitions312(drone){
    if(deviceSuppressed312(drone))return [];
    const defs=[{id:'visual',range:tokenVisionCells(drone,Combat.getScene())},...list(equipmentItem105(drone.equipmentItemId)?.combatSensors),...Object.values(drone.luaCombat312?.sensors||{})];return [...new Map(defs.map(sensor=>[sensor.id,sensor])).values()];
  }
  // The target's geometry is independent of the sensor. Build it lazily:
  // dead, hidden and out-of-range targets need no cover or sight checks.
  function sensorTargetGeometry312(scene,drone,target,readBlockers){
    let distance,concealment,blocked;
    return {
      distance:()=>distance??=window.GRPGUnitSizeV184.distance(drone,target),
      concealed:()=>concealment??=Boolean(coverBetween120(scene,centerOf(drone),centerOf(target),true).concealment),
      blocked:()=>blocked??=sightSegmentBlocked105(scene,centerOf(drone),centerOf(target),[drone.id,target.id],readBlockers)
    };
  }
  function sensorResult312(drone,target,sensorId,sensor,linked,geometry){
    const range=Math.max(0,num(sensor?.range));
    const detected=Boolean(sensor&&linked&&num(drone?.hpCurrent)>0&&num(target?.hpCurrent)>0
      &&(!target.hidden||sensor.revealsHidden===true)&&geometry.distance()<=range
      &&(sensor.ignoreConcealment===true||!geometry.concealed())&&!geometry.blocked());
    return {detected,droneId:drone?.id||'',targetId:target?.id||'',sensorId,range};
  }
  function sensorDetection312(drone,target,sensorId='visual'){
    const scene=Combat.getScene();
    const sensor=drone&&sensorDefinitions312(drone).find(row=>row.id===sensorId);
    const linked=Boolean(drone&&target&&sensor&&isDroneToken129(drone)&&droneLinkState129(drone,undefined,scene).ok);
    return sensorResult312(drone,target,sensorId,sensor,linked,sensorTargetGeometry312(scene,drone,target));
  }
  function sensorSnapshot312(unit,runtime=Combat.getRuntime(),scene=Combat.getScene(),linked=undefined){
    if(!isDroneToken129(unit))return{};
    const sensors=sensorDefinitions312(unit);
    // Each Lua snapshot observes current operator, positions and obstacles.
    // Reuse link and target geometry only within this synchronous snapshot.
    const connected=linked??droneLinkState129(unit,undefined,scene).ok;
    let blockers;
    const readBlockers=()=>blockers??=sightBlockers105(scene,runtime);
    const targets=list(runtime?.tokens).map(target=>({target,geometry:sensorTargetGeometry312(scene,unit,target,readBlockers)}));
    return Object.fromEntries(sensors.map(sensor=>[sensor.id,Object.fromEntries(targets.map(({target,geometry})=>
      [target.id,sensorResult312(unit,target,sensor.id,sensor,connected,geometry)]
    ))]));
  }
  function sharedDetection312(ally,target){return target&&list(ally.luaCombat312?.shares).some(row=>row.targetId===target.id&&row.uses>0&&sensorDetection312(tokenById119(row.droneId),target,row.sensorId).detected);}
  async function disarm312(unit,slot){
    const entry=equippedEntryV138(unit,slot);if(!entry||entry.item.type!=='weapon')throw Error('Disarm: в слоте нет оружия');
    const owner=tokenInventoryOwner120(unit),copy=itemRuntimeStateV138(unit,entry.item,entry.slot),row=list(owner.rows).find(row=>row.itemId===entry.item.id&&row.instancesV215?.some(value=>value.id===copy.id));
    if(!row)throw Error('Disarm: экземпляр не найден в инвентаре');
    const saved=window.GRPGAberrationInstances.snapshot(copy),position=centerOf(unit),magazine=clone(magazineState118(unit,entry.item,entry.slot));saved.magazine312=magazine;saved.slot='';
    const asset=normalizeCombatAsset({id:makeId('dropped-item'),name:entry.item.name,x:position.x,y:position.y,w:.5,h:.5,blockMovement:false,visibleToPlayers:true});
    asset.lootStateV118={searched:true,items:[{itemId:entry.item.id,qty:1,copiesV287:[saved],aberrations:[saved.aberration252||{}]}]};
    // Validate everything before the synchronous transfer; never clone an item into both owners.
    const index=row.instancesV215.findIndex(value=>value.id===copy.id);window.GRPGItemInstancesV215.remove(row,index);if(!row.qty)owner.set(owner.rows.filter(value=>value!==row));
    if(unit.playerId){App.state.users[unit.playerId].inventory=owner.entity.inventory;App.state.users[unit.playerId].equipmentSlots[entry.slot]='';}else if(unit.npcGearV287)unit.npcGearV287.equipmentSlots[entry.slot]='';
    if(unit.lootStateV118?.items)unit.lootStateV118.items=unit.lootStateV118.items.map(loot=>{if(!loot.copiesV287?.some(value=>value.id===copy.id))return loot;const keep=loot.copiesV287.map((value,index)=>({value,index})).filter(pair=>pair.value.id!==copy.id);return {...loot,qty:keep.length,copiesV287:keep.map(pair=>pair.value),aberrations:keep.map(pair=>loot.aberrations?.[pair.index]||{})};}).filter(loot=>loot.qty>0);
    if(!row.qty){delete unit.weaponMagazinesV118?.[entry.item.id];if(unit.playerId)delete App.state.users[unit.playerId].weaponMagazines?.[entry.item.id];}
    if(unit.weaponId===entry.item.id)unit.weaponId='';Combat.getScene().assets.push(asset);return asset;
  }
  async function triggerPrepared312(hook,context,state){
    if(hook==='OnPreparedAction'||hook==='OnActionFinished')return;
    for(const owner of [...list(Combat.getRuntime()?.tokens)])for(const row of [...list(owner.luaCombat312?.prepared)]){
      if(row.executed||row.trigger!==hook||row.triggerUnitId&&row.triggerUnitId!==(context.unit||context.attacker)?.id||!reactionAvailable195(owner))continue;
      const preparedSource=scriptSourcesForToken119(owner).find(source=>source.id===row.sourceId&&source.kind===row.sourceKind);
      if(row.action==='script'){if(!preparedSource)continue;const check=await runLuaSource119(preparedSource,'OnPreparedAction',{...context,caster:owner,prepared312:row},'check');if(!check.hasHook||!check.eligible)continue;}
      row.executed=true; // Reentrant events cannot fire this preparation a second time.
      const accepted=await combatModalBase225({title:'Подготовленное действие',subtitle:owner.name,body:`<p>${html(row.action)} · ${html(row.trigger)}</p>`,confirm:'ИСПОЛНИТЬ И ПОТРАТИТЬ РЕАКЦИЮ',decline:'ПРОПУСТИТЬ'});
      if(accepted!==true){row.executed=false;continue;}
      await spendReaction204(owner);Runtime312.state(owner).prepared=owner.luaCombat312.prepared.filter(other=>other!==row);
      await sealOperation194('Сработала заготовка');
      if(row.action==='attack')await performLuaStandardAttackV138({attackerId:owner.id,targetId:row.targetId||context.attacker?.id,slot:row.slot,mode312:row.mode,consumeAction:false,source312:'prepared:'+row.id},context,state);
      else if(row.action==='move')await routeMove312({unitId:owner.id,x:row.position?.x,y:row.position?.y,budget:row.budget,additional:true},context,state);
      else await runInteractiveLuaHookV138(preparedSource,'OnPreparedAction',{...context,caster:owner,attacker:owner,prepared312:row},state);
    }
  }
  async function commandRuntime312(command,context,state){
    const unit=tokenById119(command.unitId);
    if(unit&&restriction312(unit,'no_reactions')&&(command.kind==='spend_reaction'||command.kind==='spend_resource204'&&command.key==='reaction'))throw Error('Реакции запрещены действующим эффектом');
    switch(command.kind){
      case 'roll_bonus312':if(!state.currentRoll312||state.currentRoll312.finalized)throw Error('AddRollBonus разрешён только в событии броска');state.currentRoll312.bonusDelta=num(state.currentRoll312.bonusDelta)+num(command.amount);return true;
      case 'reroll312':if(!state.currentRoll312||state.currentRoll312.finalized)throw Error('RequestReroll разрешён только в событии броска');if(!state.currentRoll312.rerolled){state.currentRoll312.rerollRequested=true;state.currentRoll312.reason=command.reason;}return true;
      case 'cover312':{
        const base=state.cover312||context.cover312||coverContext312(context.attacker,context.target,context.weapon),old=base.bonus,original=base.originalBonus??base.bonus;
        const ignore=command.ignore===true||base.ignore===true,added=command.ignore?0:num(base.added)+num(command.amount),effectiveRawBonus=Math.max(0,(ignore?0:num(base.rawBonus))+added),next=Math.max(0,effectiveRawBonus-num(base.shieldBonus));
        state.defenseBonus=num(state.defenseBonus)+next-old;state.cover312={...base,bonus:next,originalBonus:original,ignore,added,effectiveRawBonus};return true;
      }
      case 'add_primary_damage312': {
        const parts=list(state.damagePartsV138);
        if(!parts.length)parts.push({amount:Math.max(0,num(state.damage)),absorptionSource:'all'});
        const before=num(parts[0].amount),after=Math.max(0,before+num(command.amount));
        parts[0].amount=after;state.damage=Math.max(0,num(state.damage)+after-before);state.damagePartsV138=parts;
        return true;
      }
      case 'prepare_weapon312': {
        const entry=unit&&equippedEntryV138(unit,command.slot);
        if(!entry||entry.item.type!=='weapon')throw Error('Подготовка требует экипированного оружия');
        if(unit.weaponMalfunctionsV122?.[entry.item.id])delete unit.weaponMalfunctionsV122[entry.item.id];
        else reloadUnitV138(unit,entry.slot);
        return true;
      }
      case 'consume_inventory312':
        if(!unit||!consumeInventoryItem129(unit,command.itemId,command.amount))throw Error('Предмет отсутствует в инвентаре');
        return true;
      case 'consume_loaded312': {
        const entry=unit&&equippedEntryV138(unit,command.itemId);
        if(!entry)throw Error('Оружие должно быть экипировано');
        const magazine=magazineState118(unit,entry.item,entry.slot);
        if(magazine.loaded<1||magazine.ammoTypeId!==command.ammoId)throw Error('Нет подходящего заряженного боеприпаса');
        magazine.loaded--;writeMagazineState118(unit,entry.item,magazine,entry.slot);
        return true;
      }
      case 'repair_item312': {
        if(!unit)throw Error('Владелец предмета не найден');
        const {state:copy}=mutateItemStateV138(unit,command.slot,'inspect');
        if(copy.broken||copy.durability<=0||copy.durability>=copy.durabilityMax)throw Error('Нужен повреждённый предмет с ненулевой Прочностью');
        copy.durability++;updatePlayerHp105(unit);
        return true;
      }
      case 'lose_health312': {
        if(!unit||unit.dead229)return true;
        const amount=Math.min(Math.max(0,num(unit.hpCurrent)),Math.max(0,num(command.amount)));
        if(!amount)return true;
        const before=clone(conditionStateV138(unit));
        const result=applyDamage195(unit,amount,context.sourceName||'Потеря HP');
        if(command.lockHealing){
          const id='grpg_locked_health',rows=unit.timedModifiersV122||=[];
          const row=rows.find(value=>value.id===id);
          if(row)row.data204.amount+=result.applied;
          else rows.push({id,name:'HP нельзя восстановить до конца боя',data204:{amount:result.applied},duration204:Lua204.duration({scope:'battle'},epochContext204(unit)),remainingTurns:1});
        }
        updatePlayerHp105(unit);
        await conditionEvents225(unit,before,{reason204:'Потеря HP'},state);
        return true;
      }
      case 'replace_defense_roll312':
        if(context.event!=='BeforeDefenseReroll')throw Error('ReplaceDefenseRoll разрешён только при перебросе Активной брони');
        state.defenseRoll312=clamp104(Math.trunc(num(command.natural)),1,20);return true;
      case 'shield_block312':shieldBlock312(unit,command.slot,command.amount,state,command.damageType);return true;
      case 'route312':await routeMove312(command,context,state);return true;
      case 'displace323':await displaceUnit323(command,context,state);return true;
      case 'stop_route312':state.stopRoute312=true;return true;
      case 'grapple312':setGrapple312(unit,tokenById119(command.targetId));return true;
      case 'release_grapple312':if(unit)releaseGrapple312(unit);return true;
      case 'restriction312':{
        if(!unit)throw Error('Цель ограничения отсутствует');const s=Runtime312.state(unit),id=command.id||command.receipt312||makeId('effect');s.effects=s.effects.filter(e=>e.id!==id);s.effects.push({id,kind:command.effectKind,uses:command.uses,duration:effectDuration312(command.duration312,unit)});return true;
      }
      case 'prepare312':{
        if(!unit||actionSpent191(unit)||!canCombatAct129(unit))throw Error('Для подготовки нужно Действие');
        if(!['OnActionDeclared','OnAttackDeclared','BeforeAttackRoll','AfterAttackRoll','OnAttackResolved','OnMiss','OnDamageApplied','AfterArmor','AfterShieldBlock','OnMoveStart','BeforeMoveStep','OnMoveStep','OnMoveEnd','OnPositionChanged','OnForcedMove','OnUnitEnter','OnUnitLeave','OnTurnStart','OnTurnEnd','OnRoundStart','OnRoundEnd','OnConditionChanged'].includes(command.trigger))throw Error('Неподдерживаемый триггер заготовки');
        const row={...clone(command),sourceKind:context.scriptSource?.kind||'',sourceId:context.scriptSource?.id||'',id:command.id||command.receipt312||makeId('prepared'),uses:1,duration:effectDuration312(command.duration312,unit)};Runtime312.state(unit).prepared=Runtime312.state(unit).prepared.filter(previous=>previous.id!==row.id);Runtime312.state(unit).prepared.push(row);unit.actionUsed=true;return true;
      }
      case 'device312':{
        const device=tokenById119(command.deviceId);if(!unit||!device||operatorForDrone129(device)?.id!==unit.id||!droneLinkState129(device,unit).ok||!canCombatAct129(unit))throw Error('CommandDevice: нет действующего оператора или связи');
        if(deviceSuppressed312(device))throw Error('Активные операции устройства подавлены');
        if(!['attack','reload','none'].includes(command.operation))throw Error('Неизвестная операция устройства');
        droneActions225(unit);const reason=window.GRPGCombatDevicesV200.reason(unit,device,'complex',deviceEpoch200(unit),deviceCommandPolicy312(unit,device));if(reason)throw Error(reason);
        if(context.caster&&command.receipt312)Runtime312.remember(context.caster,command.receipt312,'device-issued');
        await issueDeviceCommand312(unit,device,'complex');device.droneCommandV129.id312=makeId('device-command');
        if(command.position)await routeMove312({unitId:device.id,x:command.position.x,y:command.position.y,additional:false},context,state);
        const emp=list(device.timedModifiersV122).find(row=>row.id==='grpg_emp_skip_operation');
        if(emp&&command.operation!=='none'){
          device.timedModifiersV122=device.timedModifiersV122.filter(row=>row!==emp);
        }else if(command.operation==='attack')await performLuaStandardAttackV138({attackerId:device.id,targetId:command.targetId,slot:command.slot,mode312:command.mode312,consumeAction:false,source312:'device:'+device.droneCommandV129.id312},context,state);
        else if(command.operation==='reload')reloadUnitV138(device,command.slot);
        completeDroneModule129(device,command.operation==='reload');if(command.operation!=='reload')device.droneCommandV129.completed=true;
        await notifyDevice312(device,context,state);return true;
      }
      case 'disarm312':if(!unit)throw Error('Участник не найден');await disarm312(unit,command.slot);return true;
      case 'sensor_define312':{if(!unit||!isDroneToken129(unit))throw Error('Сенсор требует дрона');const sensors=Runtime312.state(unit).sensors||={};sensors[Lua204.key(command.id)]={id:command.id,range:command.range,revealsHidden:command.revealsHidden,ignoreConcealment:command.ignoreConcealment};return true;}
      case 'sensor_share312':{
        const ally=tokenById119(command.allyId),target=tokenById119(command.targetId),detection=sensorDetection312(unit,target,command.sensor);if(!ally||!detection.detected||tokenTeam122(ally)!==tokenTeam122(operatorForDrone129(unit)||unit))throw Error('Сенсор не обнаруживает цель или адресат не союзник');Runtime312.state(ally).shares.push({droneId:unit.id,targetId:target.id,sensorId:command.sensor,uses:command.shots,duration:effectDuration312(command.duration312,ally)});return true;
      }
      default:return false;
    }
  }
  function settleCover312(state,current){
    const old=state.cover312;if(!old)return;
    const previousDelta=old.bonus-old.originalBonus,effectiveRawBonus=Math.max(0,(old.ignore?0:current.rawBonus)+num(old.added)),bonus=Math.max(0,effectiveRawBonus-num(current.shieldBonus));
    state.defenseBonus=num(state.defenseBonus)+bonus-current.bonus-previousDelta;state.cover312={...current,ignore:old.ignore,added:old.added,bonus,originalBonus:current.bonus,effectiveRawBonus};
  }
  function coverContext312(attacker,target,weapon){
    if(!attacker||!target)return {bonus:0,rawBonus:0,source:'none'};
    const cover=coverBetween120(Combat.getScene(),centerOf(attacker),centerOf(target),weapon?.weaponCategory!=='melee'),defense=incomingDefense119(target,weapon?.weaponCategory||'light',cover,damageType202(weapon));
    return {bonus:Math.max(0,num(cover.armorBonus)-num(defense.shieldArmorClass)),rawBonus:num(cover.armorBonus),shieldBonus:defense.shieldArmorClass,hardness:num(cover.hardness),source:'physical-map-cover',sources:list(cover.assets).map(row=>({id:row.id||'elevation',name:row.name,type:row.type,bonus:row.armorBonus})),from:centerOf(attacker),to:centerOf(target)};
  }

  const Runtime312=window.GRPGCombatRuntimeV312,calculated312=new WeakMap();
  function restriction312(unit,kind){return Runtime312.restriction(unit,kind);}
  function equipmentContributions312(unit){
    const rows={},entity=entityForTokenBase311(unit)||{},options={kind:unit.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(unit)},baseline=num(window.GRPGStatsV113.compute(entity,options).values.movement);
    for(const {slot,item} of equippedEntriesV138(unit)){
      const copy=itemRuntimeStateV138(unit,item,slot),without={...entity,equipmentSlots:{...(entity.equipmentSlots||{})},implantSlots:list(entity.implantSlots).slice(),installedImplantIds:list(entity.installedImplantIds).slice()};
      if(slot.startsWith('implant:')){const index=Number(slot.slice(8));without.implantSlots[index]='';without.installedImplantIds=without.implantSlots.slice();}else without.equipmentSlots[slot]='';
      rows[slot]={itemId:item.id,instanceId:copy.id,heavy:itemIsHeavyArmor122(item),movement:baseline-num(window.GRPGStatsV113.compute(without,options).values.movement)};
    }return rows;
  }
  function commandKey312(context,index){return context.eventId204&&context.scriptSource?`${context.eventId204}:${context.scriptSource.kind}:${context.scriptSource.id}:${context.event||''}:${context.rollContext312?.id||''}:${index}`:'';}
  function effectDuration312(spec,unit){return Lua204.duration(spec,epochContext204(unit));}
  function expireRuntime312(hook,actor){
    const ctx=epochContext204(actor);for(const unit of list(Combat.getRuntime()?.tokens)){
      Runtime312.expire(unit,hook,actor,ctx);
      const g=unit.luaCombat312?.grapple;
      if(g){const other=tokenById119(g.otherId),holder=g.role==='holder'?unit:other;if(!other||unit.dead229||other.dead229||!holder||num(holder.hpCurrent)<=0||conditionStateV138(holder).unconscious||conditionStateV138(holder).dying||conditionStateV138(holder).prone||window.GRPGUnitSizeV184.distance(unit,other)>1)releaseGrapple312(unit);}
    }
  }
  function releaseGrapple312(unit){const s=Runtime312.state(unit),other=tokenById119(s.grapple?.otherId);const previous=s.grapple;if(previous?.role==='holder')setConditionV138(unit,'handsBusy',previous.previousHandsBusy===true);delete s.grapple;setConditionV138(unit,'grappled',false);if(other){const prior=Runtime312.state(other).grapple;if(prior?.role==='holder')setConditionV138(other,'handsBusy',prior.previousHandsBusy===true);delete Runtime312.state(other).grapple;setConditionV138(other,'grappled',false);}}
  function setGrapple312(holder,target){
    if(!holder||!target||holder.id===target.id||num(holder.hpCurrent)<=0||conditionStateV138(holder).unconscious||holder.dead229||target.dead229||window.GRPGUnitSizeV184.distance(holder,target)>1)throw Error('Захват: участники должны быть живы и рядом');
    releaseGrapple312(holder);releaseGrapple312(target);
    Runtime312.state(holder).grapple={otherId:target.id,role:'holder',previousHandsBusy:conditionStateV138(holder).handsBusy};Runtime312.state(target).grapple={otherId:holder.id,role:'target'};
    setConditionV138(target,'grappled',true);
    if(window.GRPGUnitSizeV184.normalize(holder.unitSize)===window.GRPGUnitSizeV184.normalize(target.unitSize))conditionStateV138(holder).handsBusy=true;
  }
  function actionContext312(context={}){
    const actor=context.attacker||context.caster,action=context.action312||(!actor?.weaponAction312?.finished?actor?.weaponAction312:null);
    return {action312:action?{id:action.id,ownerId:action.ownerId,mode:action.mode,source:action.source,plannedShots:action.plannedShots,actualShots:action.shots.length,finished:action.finished,shots:action.shots}:null,shot312:context.shot312||(action?actor?.currentShot312:null)||null,activeUnitId312:String(currentTurnToken129()?.id||''),ownTurn312:num(actor?.ownTurnV199)};
  }
  function startWeaponAction312(actor,weapon,spec={}){
    const action=Runtime312.action(makeId('weapon-action'),actor,{...spec,plannedShots:spec.mode==='weapon'?rapidFireShots122(weapon,actor):1});actor.weaponAction312=action;return action;
  }
  function beginShot312(actor,weapon,action,index=1,context={}){
    actor.currentShot312={id:makeId('shot'),attackId:makeId('attack'),actionId:action.id,index,mode:action.mode,plannedShots:action.plannedShots,source:action.source,weaponId:weapon.id,instanceId:itemRuntimeStateV138(actor,weapon,context.weaponSlot||equippedEntriesV138(actor).find(r=>r.item.id===weapon.id)?.slot||'').id,seriesPenalty:window.GRPGCombatRulesV119.burstPenalty(index,0,actor.brace229?.weaponId===weapon.id),targetSwitchPenalty:-Math.max(0,num(context.targetSwitches)),injuryPenalty:-checkPenalty199(actor)};
    return actor.currentShot312;
  }
  async function finishWeaponAction312(actor,context={}){
    const action=actor?.weaponAction312;if(!action||action.finished)return;
    action.finished=true;if(!action.shots.length)return;const effects={damage:0,effects:[]};
    await emit204('OnActionFinished',actor,{...context,attacker:actor,action204:'weapon',action312:action},effects);flushLuaEffects119(effects);
  }
  function actualShot312(actor,context={}){
    const action=actor.weaponAction312,shot=actor.currentShot312;if(action&&shot&&action.shots.some(row=>row.id===shot.id)){Object.assign(action.shots.find(row=>row.id===shot.id),{hit:context.hit===true,targetId:context.target?.id||''});return;}if(action&&shot){Runtime312.shot(action,{...shot,hit:context.hit===true,targetId:context.target?.id||'',ammoSpent:num(context.ammoSpent)});}
    if(restriction312(actor,'next_attack_disadvantage'))Runtime312.consume(actor,'next_attack_disadvantage');
    for(const row of list(actor.luaCombat312?.shares))if(row.targetId===context.target?.id&&row.uses>0)row.uses--;
  }
  async function physicalReroll312(roll){
    if(autoNpc(roll.unit)){
      const value=npcDice(roll.dice??'d20',roll.disadvantage);
      if(value!==null)return value;
    }
    const value=await combatModalBase225({title:'Обязательный физический переброс',subtitle:roll.reason||'',body:`<label class="field">Новый натуральный результат<input class="input" required name="reroll312" type="number" min="${num(roll.min,1)}" ${Number.isFinite(roll.max)?`max="${roll.max}"`:''}></label>`,confirm:'ПРИНЯТЬ',decline:'ОТМЕНИТЬ ПРОВЕРКУ',read:form=>Number(form.elements.reroll312.value),validate:v=>Number.isInteger(v)&&v>=num(roll.min,1)&&(!Number.isFinite(roll.max)||v<=roll.max)?'':'Некорректный результат'});
    if(value===null)throw Error('Обязательный переброс отменён; последствия не применены');return value;
  }
  function rollContext312(roll){return {id:roll.id,natural:roll.natural,bonus:num(roll.bonus)+num(roll.bonusDelta),total:roll.natural==null?null:num(roll.natural)+num(roll.bonus)+num(roll.bonusDelta),attribute:roll.attribute||'',purpose:roll.purpose||roll.type,unitId:roll.unit?.id||'',sourceId:roll.context?.caster?.id||roll.unit?.id||'',targetId:roll.context?.target?.id||'',dc:roll.dc??null,opposedId:roll.opposedId||'',preliminarySuccess:roll.natural==null||roll.dc==null?null:roll.type==='defense'?num(roll.natural)+num(roll.bonus)+num(roll.bonusDelta)>roll.dc:num(roll.natural)+num(roll.bonus)+num(roll.bonusDelta)>=roll.dc,rerolled:roll.rerolled===true,rerollPending:roll.rerollRequested===true,finalized:roll.finalized===true};}
  async function finalizeRoll312(roll,state){
    if(roll.rerollRequested&&!roll.rerolled){roll.rerolled=true;roll.natural=await physicalReroll312(roll);roll.rerollRequested=false;}
    roll.finalized=true;
    await emit204('OnRollFinalized',roll.unit,{...roll.context,rollingUnit225:roll.unit,rollType225:roll.type,roll225:roll.natural,rollContext312:rollContext312(roll)},state);
    return roll;
  }
  async function damageStages312(target,state,reduction,context={}){
    const pending={damage:reduction.applied,effects:state.effects||[],damagePartsV138:[{amount:reduction.applied,absorptionSource:'none'}],damageStage312:'after_armor',shieldBlocked312:0,shieldRemainingByType312:{...reduction.byType}};
    const explosion312=context.explosion312?{...context.explosion312,packages:list(state.damagePartsV138).map((part,index)=>({id:context.explosion312.packetId+':'+index,damageType:part.damageType258||context.damageType,amount:part.amount}))}:null;
    const data={stage:'after_armor',byType:pending.shieldRemainingByType312,raw:reduction.raw,afterArmor:reduction.applied,absorbed:reduction.absorbed,sources:reduction.sources312||{},armorDurabilityBlocked:reduction.explosiveArmorBlocked};
    await emit204('AfterArmor',target,{...context,target,targets:[target],damage:pending.damage,explosion312,damageStage312:data},pending);
    pending.damageStage312='after_shield';data.stage='after_shield';data.shieldBlocked=pending.shieldBlocked312;data.shieldBlocks=pending.shieldBlocks312||[];data.remaining=pending.damage;
    await emit204('AfterShieldBlock',target,{...context,target,targets:[target],damage:pending.damage,explosion312,damageStage312:data},pending);
    state.effects=pending.effects;reduction.afterShield=pending.damage;return pending.damage;
  }
  function shieldBlock312(unit,slot,amount,state,damageType){
    if(state.damageStage312!=='after_armor')throw Error('Блок щита разрешён только в AfterArmor');
    const entry=equippedEntryV138(unit,slot),item=entry?.item;
    if(!itemIsPhysicalShield122(item||{}))throw Error('Для Блока нужен физический щит');
    const copy=itemRuntimeStateV138(unit,item,entry.slot);if(copy.broken||copy.durabilityMax<=0||copy.durability<1)throw Error('Для Блока нужен щит с положительной Прочностью');
    const blockValue=window.GRPGEquipmentStatsV311.get(unit,entry.slot)?.effectiveStats?.shieldBlock??num(item.shieldBlock);
    const typed=damageType?num(state.shieldRemainingByType312?.[damageType]):Infinity;
    const block=Math.min(Math.max(0,blockValue),Math.max(0,num(amount,blockValue)),Math.max(0,num(state.damage)),typed);
    if(block>0&&damageType)state.shieldRemainingByType312[damageType]-=block;
    if(block>0){if(copy.durabilityMax>0){copy.durability--;copy.broken=copy.durability===0;}state.damage-=block;state.shieldBlocked312+=block;(state.shieldBlocks312||=[]).push({unitId:unit.id,instanceId:copy.id,itemId:item.id,amount:block});}
  }

  // Distances depend only on the footprint and position. Keep HP, modifiers,
  // inventory and all other Lua-visible values live for each execution.
  function luaDistanceEntry(cache, token) {
    const geometry = [token.x, token.y, token.w, token.h, token.unitSize, token.footprintV184];
    const existing = cache.get(token);
    if (existing && geometry.every((value, index) => value === existing.geometry[index])) return existing;
    const entry = { geometry, pairs: new WeakMap() };
    cache.set(token, entry);
    return entry;
  }

  function populateLuaDistances(rows, tokens, scene) {
    const cache = operation194 && window.GRPGUnitSizeV184.distance ? (operation194.luaDistances ??= new WeakMap()) : null;
    const entries = cache ? tokens.map(token => luaDistanceEntry(cache, token)) : [];
    for (let i = 0; i < rows.length; i++) {
      const a = rows[i];
      a.distances[a.id] = 0;
      for (let j = i + 1; j < rows.length; j++) {
        const b = rows[j];
        const from = entries[i], to = entries[j];
        let distance = from && to ? from.pairs.get(to) : undefined;
        if (distance === undefined) {
          distance = window.GRPGUnitSizeV184.distance?.(tokens[i], tokens[j]) ?? hexDistancePoints109(scene, a, b);
          if (from && to) {
            from.pairs.set(to, distance);
            to.pairs.set(from, distance);
          }
        }
        a.distances[b.id] = distance;
        b.distances[a.id] = distance;
      }
    }
  }

  // A native equipment plan only reads these values. Durability, ammo and
  // charges are projected separately from the live instance on every hook.
  function luaNativeEquipment(token, slot, item, entity) {
    const api = window.GRPGEquipmentStatsV311;
    const copy = itemRuntimeStateV138(token,item,slot);
    const firstShot = !token.burstStateV122 || num(token.burstStateV122.nextShot,1) === 1;
    const plan = () => api.native(api.plan(item,copy,slot,token.id,{
      entity,inCombat:true,firstShot,weaponId:item.id,weaponCategory:item.weaponCategory
    }));
    // World's aberration overrides can change while a hook awaits input.
    if (!operation194 || list(copy?.aberration252?.effects).length) return plan();
    const cache = operation194.luaNativeEquipment ??= new WeakMap();
    let slots = cache.get(token);
    if (!slots) { slots = new Map(); cache.set(token,slots); }
    const key = JSON.stringify([
      item.id,item.type,item.damage,item.damageReduction,item.defense,item.armorClass,
      item.shieldBlock,item.shieldCoverBonus,item.coverBonus,item.weaponCategory,item.modifiers,
      copy?.id,copy?.broken,copy?.attachments,firstShot,entity.skills,entity.equipmentSlots,
      entity.implantSlots,entity.stats?.hpCurrent,entity.stats?.hpMax
    ]);
    const previous = slots.get(slot);
    if (previous?.key === key) {
      if (turnTiming331) turnTiming331.luaNativeEquipmentHits=(turnTiming331.luaNativeEquipmentHits||0)+1;
      return previous.result;
    }
    if (turnTiming331) turnTiming331.luaNativeEquipmentMisses=(turnTiming331.luaNativeEquipmentMisses||0)+1;
    const result = plan();
    slots.set(slot,{key,result});
    return result;
  }

  function luaUnitRows119(runtime,scene) {
    return withLuaEquipmentCatalog(()=>buildLuaUnitRows(runtime,scene));
  }

  function withLuaEquipmentCatalog(project) {
    // Only synchronous reads. Release before a Lua command can change equipment or stats.
    const previousEntities=projectionEntities;
    projectionEntities=new WeakMap();
    const previous = luaEquipmentCatalog;
    luaEquipmentCatalog = new Map();
    try {
      const withEquipmentCache = window.GRPGStatsV113?.withProjectionEquipmentCache;
      return withEquipmentCache ? withEquipmentCache(project) : project();
    } finally { luaEquipmentCatalog = previous; projectionEntities=previousEntities; }
  }

  // Compare inputs by value: combat commands can edit an inventory instance
  // in place, so comparing the token or profile object by reference is unsafe.
  function luaProjectionRecordKey(record) {
    if (!record) return '';
    const {image,...data}=record;
    return JSON.stringify(data);
  }

  function luaUnitProjectionInputs(token,scene,definitions,basicSkills,aberrations,equipmentRows,calculatedSpeed) {
    const source=token.playerId ? App.state?.users?.[token.playerId] || PLAYER_TEMPLATES?.[token.playerId]
      : token.npcId ? Data.getNpc(token.npcId) : token.faunaId ? Data.getFauna?.(token.faunaId) || FAUNA?.[token.faunaId] : null;
    const originFields=[
      Data.socialOrigins?.[source?.socialOriginId] || worldData?.socialOrigins?.SOCIAL_ORIGINS?.[source?.socialOriginId],
      Data.geographicOrigins?.[source?.geographicOriginId] || worldData?.geographicOrigins?.GEOGRAPHIC_ORIGINS?.[source?.geographicOriginId]
    ];
    const skills=new Set([
      ...list(source?.skills || source?.skillIds).map(skill=>String(skill?.id || skill?.skillId || skill?.key || skill || '').trim()),
      ...(token.playerId ? basicSkills : []),
      ...originFields.flatMap(origin=>list(origin?.grantedSkillIds))
    ]);
    const itemIds=new Set([token.equipmentItemId,...Object.values(source?.equipmentSlots || {}),...Object.values(source?.loadout || {}),
      ...Object.values(token.npcGearV287?.equipmentSlots || {}),...list(source?.implantSlots),...list(source?.installedImplantIds),
      ...[...list(source?.inventory),...list(token.combatInventoryV120)].map(row=>row?.itemId),
      ...Object.values(token.weaponMagazinesV118 || {}).map(row=>row?.ammoTypeId),
      ...Object.values(source?.weaponMagazines || {}).map(row=>row?.ammoTypeId)
    ].filter(Boolean).map(id=>String(id).trim()));
    const definitionKey=record=>{
      if(!record)return '';
      if(typeof record!=='object')return JSON.stringify(record);
      if(!definitions.has(record))definitions.set(record,luaProjectionRecordKey(record));
      return definitions.get(record);
    };
    // Spent movement and spent actions belong to the live Lua row. They do
    // not change the movement budget or the equipment stats. Burst state
    // stays in the key because first-shot modifiers read it.
    const {
      image,x,y,w,h,luaState204,luaResources204,luaCombat312,droneActions,
      movedThisTurn,actionUsed,reactionUsedV119,weaponAction312,currentShot312,...localState
    }=token;
    return [
      JSON.stringify(localState),luaProjectionRecordKey(source),inBattle191(scene),local.store?.session193?.battleId,
      restriction312(token,'no_movement'),aberrations,calculatedSpeed,
      equipmentRows.length ? JSON.stringify(equipmentRows) : '',
      ...originFields.map(definitionKey),skills.size,
      ...[...skills].map(id=>definitionKey(Data.skills?.[id] || worldData?.skills?.SKILLS?.[id])),
      ...[...itemIds].flatMap(id=>{
        const item=Data.getItem(id),statsItem=EQUIPMENT?.[id];
        return [definitionKey(item),definitionKey(statsItem)];
      })
    ];
  }

  function projectLuaUnit(token,scene){
    const entity=timedSync331('luaEntityMs',()=>entityForToken(token))||{};
    const computed=timedSync331('luaStatsMs',()=>window.GRPGStatsV113?.compute?.(entity,{kind:token.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(token)}))||{};
    const defense=timedSync331('luaDefenseMs',()=>incomingDefense119(token,'light'));
    const stats={...(computed.abilities||{}),...(computed.values||{}),hpCurrent:num(token.hpCurrent),hpMax:num(token.hpMax),max_hp:num(token.hpMax),armorClass:defense.defenseBonus,armor_class:defense.defenseBonus,baseArmorClass:defense.baseArmorClass,shieldArmorClass:defense.shieldArmorClass,absorption:defense.damageReduction,baseAbsorption:defense.baseAbsorption,armorAbsorption:defense.armorAbsorption,shieldAbsorption:defense.shieldAbsorption,coverAbsorption:defense.coverAbsorption,initiative_bonus:initiativeBonus195(token),defense:defense.damageReduction};
    const inventory=timedSync331('luaInventoryMs',()=>list(tokenInventoryOwner120(token).rows).map(entry=>{
      const item=equipmentItem105(entry?.itemId)||{};
      const state=itemRuntimeStateV138(token,item,item.id);
      const itemId=String(entry?.itemId||'');
      return {
        id:itemId,instanceId:String(state.id||''),itemId,name:String(item.name||itemId),
        type:String(item.type||'gear'),qty:Math.max(0,Math.trunc(num(entry?.qty,0))),
        tags:list(item.tags).map(String),durability:state.durability,durabilityMax:state.durabilityMax,
        broken:state.broken,charges:state.charges,chargesMax:state.chargesMax
      };
    }).filter(row=>row.id&&row.qty>0));
    const equipped=timedSync331('luaEquippedMs',()=>equippedEntriesV138(token).map(({slot,item})=>{
      const state=itemRuntimeStateV138(token,item,slot);
      const magazine=item.type==='weapon' ? magazineState118(token,item) : {loaded:0,size:0,ammoTypeId:''};
      const calculated=(!equipmentBaseline311&&window.GRPGEquipmentStatsV311.get(token,slot))
        ||luaNativeEquipment(token,slot,item,entity);
      return {
        needsPreparation:item.type==='weapon'&&weaponMalfunction122(token,item,slot),shieldBlock:Math.max(0,num(item.shieldBlock)),baseStats:calculated.baseStats,
        effectiveStats:calculated.effectiveStats,aberrations:calculated.aberrations,
        appliedAberrations:calculated.appliedAberrations,attachments:calculated.attachments,
        modifiers:clone(list(item.modifiers)),id:String(item.id),instanceId:String(state.id||''),
        rarity:String(state.rarity||item.rarity||''),itemId:String(item.id),name:String(item.name||item.id),
        type:String(item.type||'gear'),slot:String(slot),tags:list(item.tags).map(String),
        ammo:magazine.loaded,magazineSize:magazine.size,ammoTypeId:magazine.ammoTypeId,
        durability:state.durability,durabilityMax:state.durabilityMax,broken:state.broken,
        charges:state.charges,chargesMax:state.chargesMax
      };
    }));
    const itemIds=unique([...inventory.map(row=>row.itemId),...equipped.map(row=>row.itemId)]);
    const trained=unique([...list(entity.trainedSkills),...list(entity.trained),...Object.entries(entity.skillTraining||{}).filter(([,value])=>value===true||num(value)>0).map(([id])=>id),...Object.entries(entity.skillLevels||{}).filter(([,value])=>num(value)>0).map(([id])=>id)]);
    const movement=timedSync331('luaMovementMs',()=>movementState198(token,scene)),movementTotal=movement.budget;
    stats.movement=movement.speed;if(movement.carries)stats.carryCapacity=movement.capacity;
    return {stats,inventory,equipped,itemIds,trained,abilities:unique(entity.skills),movementTotal,
      droneCapacity:Math.max(0,Math.trunc(num(computed.values?.droneActions)))};
  }

  function buildLuaUnitRows(runtime,scene){
    const tokens=list(runtime?.tokens),combat=inBattle191(scene);
    // Keep the cache only for this action. Reloading the world replaces the
    // definitions, and the next action starts with a new cache.
    const operation=operation194;
    if(operation && operation.luaProjectionWorld!==worldData){
      operation.luaProjectionWorld=worldData;
      operation.luaUnitProjections=new WeakMap();
      operation.luaBaselineProjections=new WeakMap();
    }
    const cache=operation ? (operation.luaUnitProjections ??= new WeakMap()) : null;
    const baseCache=operation ? (operation.luaBaselineProjections ??= new WeakMap()) : null;
    const definitions=new WeakMap();
    const basicSkills=cache ? Object.values(Data.skills || {}).filter(skill=>skill?.isBasic===true).map(skill=>skill.id) : [];
    const aberrations=cache ? window.GRPGAberrationWeapons?.projectionKey?.() : '';
    const rows=timedSync331('luaUnitStateMs', () => tokens.map(token=>{
      // A drone's movement also depends on its operator and scene geometry.
      // Keep that calculation live until those dependencies can be tracked.
      const equipmentRows=window.GRPGEquipmentStatsV311?.rows(token)||[];
      const calculatedSpeed=calculated312.get(token)?.final;
      // Equipment hooks read native stats, while other hooks read the Lua
      // result. Both views can stay cached, and units without overrides share
      // one row across the two views.
      const native=equipmentBaseline311&&(equipmentRows.length>0||calculatedSpeed!==undefined);
      const selectedCache=native ? baseCache : cache;
      const key=selectedCache && !isControlledDevice200(token)
        ? timedSync331('luaProjectionInputsMs',()=>luaUnitProjectionInputs(token,scene,definitions,basicSkills,aberrations,
          equipmentBaseline311 ? [] : equipmentRows,equipmentBaseline311 ? undefined : calculatedSpeed))
        : null;
      const previous=key===null ? null : selectedCache.get(token);
      let projection;
      if(previous && previous.key.length===key.length && key.every((part,index)=>part===previous.key[index])){
        projection=previous.projection;
        if(turnTiming331)turnTiming331.luaUnitProjectionHits=(turnTiming331.luaUnitProjectionHits||0)+1;
      }else{
        projection=projectLuaUnit(token,scene);
        // Record the inputs from before the calculation. Some legacy items
        // are normalized during a build and must be checked on the next read.
        if(key!==null)selectedCache.set(token,{key,projection});
        if(turnTiming331)turnTiming331.luaUnitProjectionBuilds=(turnTiming331.luaUnitProjectionBuilds||0)+1;
      }
      const {stats,inventory,equipped,itemIds,trained,abilities,movementTotal}=projection;
      const movementSpent=Math.max(0,num(token.movedThisTurn));
      let detections312={},droneShareVision=false;
      if(isDroneToken129(token)){
        detections312=timedSync331('luaSensorSnapshotMs',()=>{
          const linked=droneLinkState129(token,undefined,scene).ok;
          droneShareVision=Boolean(token.sharesVisionWithPlayers&&linked);
          return sensorSnapshot312(token,runtime,scene,linked);
        });
      }
      return timedSync331('luaLiveUnitFieldsMs',()=>{
        const conditions=conditionStateV138(token),epoch=epochContext204(token,runtime,scene),resources=resources204(token,epoch);
        const trauma=Trauma195.ensure(token),injury=injuryEffects129(token);
        const withdrawn=combat&&memberOut194(token),position=centerOf(token);
        const reactionEligible=!isControlledDevice200(token)
          &&reactionEligible195(token,conditions,injury.noReaction||restriction312(token,'no_reactions'),withdrawn);
        return {
          combat312:clone(Runtime312.state(token)),ownTurn312:num(token.ownTurnV199),
          detections312,droneActions225:droneActions225(token,projection.droneCapacity),
          droneActionsMax225:Math.max(0,num(token.droneActions)),droneShareVision225:droneShareVision,
          resources204:resources,modifierData204:clone(list(token.timedModifiersV122)),
          operatorId204:String(token.operatorTokenIdV129||''),reactionDebt204:num(token.reactionDebt204),
          withdrawn204:withdrawn,injuryPoints:trauma.injuryPoints,
          injuryDegree:trauma.degree,checkPenalty:injury.checkPenalty,
          checkDisadvantage:injury.disadvantage,heavyWeaponRestricted:injury.noHeavyWeapon,
          id:String(token.id),name:String(token.name||token.id),kind:isDroneToken129(token)?'drone':isTurretToken129(token)?'turret':token.playerId?'player':token.npcId?'npc':'unit',
          teamId:tokenTeam122(token),
          hpCurrent:num(token.hpCurrent),hpMax:num(token.hpMax),dead:token.dead229===true||token.destroyedV200===true,healthRecoveryBlocked:window.GRPGCombatStateV291.cannotHeal(token)||list(token.timedModifiersV122).some(row=>row.states322?.blockHealthRecovery===true),linkedDevice:isControlledDevice200(token)&&droneLinkState129(token).ok,x:position.x,y:position.y,
          stats,abilities,trained,items:itemIds,inventory,equipped,
          modifiers:list(token.timedModifiersV122).map(row=>String(row.id)),
          reactionEligible204:reactionEligible,actionAvailable:!(combat&&token.actionUsed)&&canCombatAct129(token),
          reactionAvailable:reactionEligible&&reactionReady195(token,resources.reaction,epoch),
          movementSpent,movementRemaining:Math.max(0,movementTotal-movementSpent),
          conditions:{...conditions},movementMode:String(token.movementModeV138||'ground'),distances:{}
        };
      });
    }));
    timedSync331('luaDistancesMs', () => populateLuaDistances(rows,tokens,scene));
    return rows;
  }
  function luaInput119(...args){return timedSync331('snapshotMs',()=>luaInputBase331(...args));}
  function luaInputBase331(source,context={},readUnits){
    const runtime=Combat.getRuntime(),scene=Combat.getScene(),targets=list(context.targets).filter(Boolean);
    const compactEntity=value=>value?{id:String(value.id||''),name:String(value.name||''),type:String(value.type||''),weaponCategory:String(value.weaponCategory||''),damageType:damageType202(value),damage:String(value.damage||''),damageBonus:num(value.damageBonus),hitBonus:num(value.hitBonus),range:num(value.range),behavior:normalizeAbilityBehavior125(value.abilityBehavior||value.behavior),castRange:num(value.castRange),areaRadius:num(value.areaRadius??value.aoeRadius),thinkerDuration:num(value.thinkerDuration??value.durationRounds),thinkerInterval:num(value.thinkerInterval??value.intervalRounds,1),tags:list(value.tags).map(String)}:{};
    const raw=source.raw||{},position=context.position&&typeof context.position==='object'?{x:num(context.position.x),y:num(context.position.y)}:null,thinker=context.thinker&&typeof context.thinker==='object'?clone(context.thinker):null;
    return {session204:{...epochContext204(source.ownerToken),mode:inBattle191()?'combat':'normal'},objects204:list(scene?.assets).map(row=>({id:row.id,name:row.name,...centerOf(row)})),source:{costMode204:source.costMode204||'legacy',state204:clone(source.ownerToken?.luaState204?.[source.kind+':'+source.id]||{}),id:source.id,name:source.name,kind:source.kind,ownerId:String(source.ownerToken?.id||source.ownerId||''),behavior:normalizeAbilityBehavior125(raw.abilityBehavior||raw.behavior),castRange:num(raw.castRange),areaRadius:num(raw.areaRadius??raw.aoeRadius),thinkerDuration:num(raw.thinkerDuration??raw.durationRounds),thinkerInterval:num(raw.thinkerInterval??raw.intervalRounds,1),tags:list(raw.tags).map(String)},units:readUnits?readUnits():luaUnitRows119(runtime,scene),params:{...actionContext312(context),initiativeBatch312:context.initiativeBatch312,rollContext312:context.rollContext312,cover312:context.cover312||coverContext312(context.attacker,context.target,context.weapon),damageStage312:context.damageStage312,explosion312:context.explosion312,deviceCommand312:context.deviceCommand312||deviceContext312(context.caster||source.ownerToken),prepared312:context.prepared312,route312:context.route312,rollType225:context.rollType225,roll225:context.roll225,rollingUnitId225:String(context.rollingUnit225?.id||''),condition225:context.condition225,enabled225:context.enabled225,answers204:context.answers204||{},geometry204:context.geometry204||{},eventId204:context.eventId204||'',parentEventId204:context.parentEventId204||'',unitId204:String(context.unit?.id||context.attacker?.id||''),action204:context.action204||'',movementKind204:context.movementKind204||'',movementSourceId323:context.movementSourceId323||'',oldPosition204:context.oldPosition204,newPosition204:context.newPosition204,hpLost204:context.hpLost204,rawDamage204:context.rawDamage204,absorbed204:context.absorbed204,reason204:context.reason204,event:String(context.event||''),attackerId:String(context.attacker?.id||''),targetId:String(context.target?.id||targets[0]?.id||''),targetIds:targets.map(row=>String(row.id)),casterId:String(context.caster?.id||source.ownerToken?.id||source.ownerId||''),damage:num(context.damage),damageType:window.GRPGDamageTypesV202.normalize(context.damageType)||damageType202(context.weapon||context.ability||raw),attackBonus:num(context.attackBonus),defenseBonus:num(context.defenseBonus),attackRoll:context.attackRoll,defenseRoll:context.defenseRoll,attackTotal:context.attackTotal,defenseTotal:context.defenseTotal,attackMargin:context.attackMargin,hit:context.hit===true,critical:context.critical===true,toggled:context.toggled===true,position,thinker,inputs:context.inputs&&typeof context.inputs==='object'?context.inputs:{},targetRequests:context.targetRequests&&typeof context.targetRequests==='object'?context.targetRequests:{},weapon:{...compactEntity(context.weapon),instanceId:context.attacker&&context.weapon?equippedEntryV138(context.attacker,context.weaponSlot||context.weapon.id)?itemRuntimeStateV138(context.attacker,context.weapon,context.weaponSlot||equippedEntryV138(context.attacker,context.weapon.id).slot).id:'':''},ammo:compactEntity(context.ammo),ammoSpent:context.ammoSpent,weaponSlot:context.weaponSlot,ability:compactEntity(context.ability)}};
  }
  async function runLuaSource119(source,hook,context={},mode='execute'){
    await policy204(source);
    if(!handlesHook228(source,hook))return {ok:true,hasHook:false,eligible:false,commands:[]};
    const input=luaHookInput119(source,hook,context);
    return runLuaHookInput119(source,hook,mode,input);
  }
  function luaHookInput119(source,hook,context){
    const geometry204={...(context.geometry204||{})};
    return luaInput119(source,{...context,event:hook,geometry204},context.readUnits);
  }
  async function runLuaHookInput119(source,hook,mode,input,result){
    const geometry=input.params.geometry204;
    for(let pass=0;pass<32;pass++){
      result??=await callLua331({mode,hook,script:source.script,input});
      if(!result?.ok)throw new Error(`${source.name}: ${result?.message||'ошибка Lua'}`);
      const queries=list(result.commands).filter(row=>row.kind==='query_geometry204'&&!Object.hasOwn(geometry,row.key));
      if(!queries.length)return result;
      for(const row of queries)geometry[row.key]=geometryQuery204(row);
      result=undefined;
    }
    throw Error('Lua: превышен лимит пространственных запросов');
  }

  async function checkLuaReactions119(sources,hook,context){
    const candidates=[];
    for(let offset=0;offset<sources.length;offset+=4){
      const group=sources.slice(offset,offset+4);
      const inputs=group.map(source=>luaHookInput119(source,hook,{...context,caster:source.ownerToken}));
      let results;
      if(group.length>1){
        const {units,objects204}=inputs[0];
        const checks=group.map((source,index)=>{
          const {source:snapshot,params,session204}=inputs[index];
          return {script:source.script,input:{source:snapshot,params,session204}};
        });
        // Both IPC requests and worker jobs remain bounded. If the combined
        // request exceeds a limit or fails, retry each read-only check alone.
        let response;
        try{response=await callLua331({mode:'check-batch',hook,input:{units,objects204},checks});}
        catch{ /* A rejected transport takes the same path as an error reply. */ }
        if(response?.ok&&Array.isArray(response.checksResult)&&response.checksResult.length===group.length
            &&response.checksResult.every(result=>typeof result?.ok==='boolean')){
          results=response.checksResult;
        }
        if(turnTiming331){
          const key=results ? 'luaReactionBatches' : 'luaReactionBatchFallbacks';
          turnTiming331[key]=(turnTiming331[key]||0)+1;
          if(results)turnTiming331.luaBatchedReactionChecks=(turnTiming331.luaBatchedReactionChecks||0)+group.length;
        }
      }
      for(let index=0;index<group.length;index++){
        const source=group[index];
        // Only checks requesting geometry need another trip. Effects are
        // applied later, after choosing one of the eligible sources.
        const result=await runLuaHookInput119(source,hook,'check',inputs[index],results?.[index]);
        if(result.hasHook&&result.eligible)candidates.push(source);
      }
    }
    return candidates;
  }

  function tokenById119(id){return list(Combat.getRuntime()?.tokens).find(row=>String(row.id)===String(id))||null;}
  function emitParticle119(command){
    const scene=Combat.getScene(),stage=document.getElementById('combat-stage');if(!scene||!stage)return;const token=tokenById119(command.unitId),point=token?centerOf(token):{x:num(command.x,scene.width/2),y:num(command.y,scene.height/2)};
    const node=document.createElement('i');node.className=`scene-lua-particle-v119 effect-${String(command.effectId||'pulse').replace(/[^a-z0-9_-]/gi,'')}`;node.style.left=`${point.x/scene.width*100}%`;node.style.top=`${point.y/scene.height*100}%`;node.style.setProperty('--particle-color',String(command.color||'#7df9ff'));node.style.setProperty('--particle-duration',`${clamp104(command.duration,100,5000)}ms`);stage.appendChild(node);setTimeout(()=>node.remove(),clamp104(command.duration,100,5000)+80);
  }
  function flushLuaEffects119(state={}){for(const command of list(state.effects)){if(command.kind==='sound')audioApi()?.play?.(command.soundId,{volume:num(command.volume,1)});if(command.kind==='particle')emitParticle119(command);}state.effects=[];}
  function absorptionSourceV138(value='all'){const source=String(value||'all').toLowerCase();return['none','all','base','armor','shield','cover'].includes(source)?source:'all';}
  function absorptionAmountV138(defense={},source='all'){
    source=absorptionSourceV138(source);if(source==='none')return 0;if(source==='all')return Math.max(0,num(defense.damageReduction,0));return Math.max(0,num(defense[`${source}Absorption`],0));
  }
  function applyAbsorptionV138(state={},defense={},typedDefense=null){
    const total=Math.max(0,num(state.damage,0)),parts=list(state.damagePartsV138).length?list(state.damagePartsV138):[{amount:total,absorptionSource:'all'}];
    const partsTotal=parts.reduce((sum,row)=>sum+Math.max(0,num(row?.amount,0)),0);if(Math.abs(partsTotal-total)>.001){parts.length=0;parts.push({amount:total,absorptionSource:'all'});}
    const portions=new Map();
    const sources312={base:0,armor:0,shield:0,cover:0,gas:0,energy:0};
    let absorbed=0,explosiveArmorBlocked=0,explosiveHit=false;
    for(const part of parts){
      const raw=Math.max(0,num(part.amount,0));
      if(!raw)continue;
      let currentDefense=part.damageType258&&typedDefense?typedDefense(part.damageType258):defense;
      if(part===parts[0]&&!part.damageType258&&num(state.weaponPenetration287)>0){
        const ignored=Math.min(num(state.weaponPenetration287),Math.max(0,num(currentDefense.armorAbsorption)));
        currentDefense={...currentDefense,damageReduction:Math.max(0,currentDefense.damageReduction-ignored),armorAbsorption:Math.max(0,currentDefense.armorAbsorption-ignored),wornArmorAbsorption:Math.max(0,currentDefense.wornArmorAbsorption-ignored)};
      }
      const type=currentDefense.damageType||part.damageType258||'kinetic';
      if(!part.damageType258&&type!=='gas'&&absorptionSourceV138(part.absorptionSource)==='all'){
        const ignored=Math.min(Math.max(0,num(currentDefense.armorAbsorption)),Math.max(0,num(state.absorptionRulesV138?.armor?.penetration)));
        if(ignored)currentDefense={...currentDefense,damageReduction:Math.max(0,num(currentDefense.damageReduction)-ignored),
          armorAbsorption:Math.max(0,num(currentDefense.armorAbsorption)-ignored),wornArmorAbsorption:Math.max(0,num(currentDefense.wornArmorAbsorption)-ignored)};
      }
      if(type==='explosive')explosiveHit=true;
      const portion=portions.get(type)||{damage:0,delta:num(currentDefense.typedArmorDelta),immune:currentDefense.typedArmorImmune};
      portions.set(type,portion);
      if(currentDefense.typedArmorImmune){absorbed+=raw;continue;}
      const source=absorptionSourceV138(part.absorptionSource);
      const rule=state.absorptionRulesV138?.[source]||state.absorptionRulesV138?.all||{};
      const base=absorptionAmountV138(currentDefense,source);
      const penetration=Math.max(0,num(part.penetration)>0?num(part.penetration):num(rule.penetration));
      const flat=Math.max(0,num(part.ignoreAbsorption)>0?num(part.ignoreAbsorption):num(rule.flat));
      const percent=clamp104(num(part.ignorePercent)>0?num(part.ignorePercent):num(rule.percent),0,100);
      if(type==='gas'){
        const gasOnly=source==='all'||source==='base';
        const factor=1-percent/100;
        const gasFlat=gasOnly?Math.max(0,num(currentDefense.gasProtectionFlat)-penetration-flat)*factor:0;
        const gasPercent=gasOnly?clamp104(num(currentDefense.gasProtectionPercent),0,100)*factor:0;
        const remaining=Math.max(0,raw-gasFlat);
        const blocked=remaining*gasPercent/100;
        const afterGas=remaining-Math.floor(blocked+Math.min(1e-9,Number.EPSILON*Math.max(1,blocked)*8));
        absorbed+=raw-afterGas;sources312.gas+=raw-afterGas;
        portion.damage+=afterGas;
        continue;
      }
      const effective=Math.max(0,base-penetration-flat)*(1-percent/100);
      let taken=Math.min(raw,Math.max(0,Math.round(effective)));
      if(type==='energy'&&(source==='all'||source==='base')){
        const protection=clamp104(num(currentDefense.energyProtectionPercent),0,100)*(1-percent/100);
        taken+=Math.floor((raw-taken)*protection/100);
      }
      absorbed+=taken;
      if(source!=='none'){if(source!=='all')sources312[source]=num(sources312[source])+taken;else{let left=taken;for(const key of ['cover','base','armor','shield']){const amount=Math.min(left,Math.max(0,num(currentDefense[key+'Absorption'])));sources312[key]+=amount;left-=amount;}if(left>0)sources312.energy+=left;}}
      if(type==='explosive'&&(source==='all'||source==='armor')&&currentDefense.wornArmorAbsorption>0){
        const withoutArmor=Math.max(0,base-currentDefense.wornArmorAbsorption-penetration-flat)*(1-percent/100);
        explosiveArmorBlocked+=Math.max(0,taken-Math.min(raw,Math.round(withoutArmor)));
      }
      portion.damage+=raw-taken;
    }
    let applied=0;const byType={};
    for(const [type,portion] of portions){
      if(portion.immune)continue;
      const remaining=Math.max(0,portion.damage+portion.delta);
      if(portion.delta<0)absorbed+=portion.damage-remaining;
      byType[type]=remaining;applied+=remaining;
    }
    return{sources312,byType,raw:total,absorbed:Math.min(total,absorbed),applied:Math.max(0,Math.round(applied)),explosiveArmorBlocked,explosiveHit};
  }
  function wearArmorFromBlast093(target,reduction){
    const blocked=Math.floor(num(reduction.explosiveArmorBlocked));
    if(blocked<=0)return;
    const armor=equipmentItem105(entityForToken(target)?.equipmentSlots?.armor);
    if(!armor)return;
    const copy=itemRuntimeStateV138(target,armor,'armor');
    if(copy.broken||!copy.durabilityMax)return;
    const loss=Math.min(copy.durability,blocked);
    if(loss<=0)return;
    copy.durability-=loss;
    copy.broken=copy.durability===0;
    appendCombatLog105(Combat.getRuntime(),`${target.name}: «${armor.name||armor.id}» остановила ${blocked} взрывного урона, −${loss} прочности (${copy.durability}/${copy.durabilityMax}).`);
  }
  function blastShockResult093(total,damage){
    const dc=10+Math.max(0,Math.floor(num(damage)));
    return {dc, reaction:total<=dc, action:total<=dc/2};
  }
  async function resolveBlastShock093(target,reduction,damage){
    if(!reduction.explosiveHit||target.dead229)return;
    const entity=entityForToken(target)||{},computed=window.GRPGStatsV113?.compute?.(entity,{kind:target.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(target)});
    const will=num(computed?.abilities?.will),penalty=checkPenalty199(target),help=helpFor229(target,'check');
    const dc=blastShockResult093(Infinity,damage).dc;
    const body=`<p>d20 + Воля ${will} − штрафы ${penalty}${help?` + Помощь ${help.bonus}`:''}. СЛ ${dc}.${injuryDisadvantage129(target)?' Помеха: бросьте два d20 и введите меньший.':''}</p><label class="field">Результат физического броска<input class="input" name="blastWill093" type="number" required min="1" max="20" step="1"></label>`;
    const roll=await combatModal119({title:'Ошеломление от взрыва',subtitle:target.name,body,rolls225:[{unit:target,type:'check',disadvantage:injuryDisadvantage129(target),attribute:'will',purpose:'blast_shock',bonus:will-penalty+num(help?.bonus),dc}],read:form=>Number(form.elements.blastWill093.value),validate:value=>Number.isInteger(value)&&value>=1&&value<=20?'':'Введите число от 1 до 20'});
    if(roll==null)throw Error('Проверка Воли от взрыва отменена');
    const live=tokenById119(target.id)||target;
    consumeHelp229(live,'check',help);
    const total=roll+will-penalty+num(help?.bonus),outcome=blastShockResult093(total,damage);
    if(outcome.reaction&&reactionAvailable195(live))await spendReaction204(live);
    if(outcome.action)live.loseNextAction093=true;
    appendCombatLog105(Combat.getRuntime(),`${live.name}: Воля ${total} / СЛ ${dc} · ${outcome.action?'потеря Реакции и следующего Действия':outcome.reaction?'потеря Реакции':'успех'}.`);
  }
  function weaponForSlotV138(token,slotOrId=''){
    const entry=equippedEntryV138(token,slotOrId);if(entry?.item?.type==='weapon')return{...entry};
    const item=equipmentItem105(slotOrId);if(item?.type==='weapon')return{slot:equippedEntriesV138(token).find(row=>row.item.id===item.id)?.slot||'',item};
    const fallback=weaponForToken105(token);return fallback?{slot:equippedEntriesV138(token).find(row=>row.item.id===fallback.id)?.slot||'',item:fallback}:null;
  }
  function reloadUnitV138(token,slotOrId=''){
    const selected=weaponForSlotV138(token,slotOrId);if(!token||!selected?.item)throw new Error('Reload: оружие не найдено');
    const weapon=selected.item,state=magazineState118(token,weapon);if(state.size<=0)throw new Error(`Reload: у «${weapon.name||weapon.id}» нет магазина`);
    const jam=jamState258(token,weapon,selected.slot);
    if(jam?.jammed){jam.jammed=false;return{loaded:0,state,weapon};}
    const need=Math.max(0,state.size-state.loaded);if(!need)return{loaded:0,state,weapon};
    if(token.npcId&&!list(tokenInventoryOwner120(token).rows).length){state.loaded=state.size;state.ammoTypeId=state.ammoTypeId||String(weapon.ammoTypeId||weapon.ammunitionId||'');writeMagazineState118(token,weapon,state);return{loaded:need,state,weapon};}
    const ammo=compatibleAmmo120(token,weapon,{availableOnly:true,loadedTypeId:state.loaded>0?state.ammoTypeId:''}).find(row=>String(row.id)===String(state.ammoTypeId||weapon.ammoTypeId||''))||compatibleAmmo120(token,weapon,{availableOnly:true,loadedTypeId:state.loaded>0?state.ammoTypeId:''})[0];
    if(!ammo)throw new Error(`Reload: для «${weapon.name||weapon.id}» нет совместимых патронов`);
    const loaded=consumeAmmoInventory118(token,ammo.id,need);if(!loaded)throw new Error('Reload: не удалось списать патроны');state.loaded+=loaded;state.ammoTypeId=ammo.id;writeMagazineState118(token,weapon,state);return{loaded,state,weapon,ammo};
  }
  function mutateItemStateV138(token,slotOrId,kind,amount=1){
    let entry=equippedEntryV138(token,slotOrId);
    let instanceId='';
    if(!entry){
      const owned=list(tokenInventoryOwner120(token).rows).find(row=>num(row?.qty)>0&&
        (String(row.itemId)===String(slotOrId)||row.instancesV215?.some(copy=>copy.id===slotOrId)));
      const item=owned&&equipmentItem105(owned.itemId);
      if(item){
        const copy=owned.instancesV215?.find(copy=>copy.id===slotOrId);
        instanceId=copy?.id||'';
        entry={slot:copy?.slot||'',item};
      }
    }
    if(!entry)throw new Error(`Предмет «${slotOrId}» не найден`);
    const state=itemRuntimeStateV138(token,entry.item,entry.slot,instanceId);
    if(kind==='spend_charges'){const take=Math.max(1,Math.trunc(num(amount,1)));if(state.chargesMax<=0)throw new Error(`У «${entry.item.name||entry.item.id}» нет зарядов`);if(state.charges<take)throw new Error(`Недостаточно зарядов: ${state.charges} / ${take}`);state.charges-=take;}
    if(kind==='damage_item'){if(state.durabilityMax<=0)throw new Error(`У «${entry.item.name||entry.item.id}» не задана прочность`);state.durability=Math.max(0,state.durability-Math.max(0,num(amount,1)));if(state.durability<=0)state.broken=true;}
    if(kind==='break_item'){if(state.durabilityMax>0)state.durability=0;state.broken=true;}
    return{entry,state};
  }
  async function applyLuaCommands119(commands=[],context={},state={damage:num(context.damage),effects:[]}){
    const runtime=Combat.getRuntime(),scene=Combat.getScene(),rules=window.GRPGCombatRulesV119,requests=[],numberRequests=[];let statsChanged=false;state.effects=state.effects||[];
    for(const [index312,command] of list(commands).entries()){
      const receipt312=commandKey312(context,index312),receiptOwner312=context.caster||context.scriptSource?.ownerToken;
      if(receiptOwner312&&Runtime312.receipt(receiptOwner312,receipt312))continue;
      command.receipt312=receipt312;
      if(await commandRuntime312(command,context,state)){state.applied204=true;if(receiptOwner312)Runtime312.remember(receiptOwner312,receipt312);continue;}
      const kind=String(command?.kind||'');if(kind&&!kind.startsWith('request_')&&!['query_geometry204','particle','sound','log'].includes(kind))state.applied204=true;
      if(['define_resource204','spend_resource204','restore_resource204'].includes(kind)){const unit=tokenById119(command.unitId);if(!unit)throw Error('Ресурс: юнит не найден');const rows=unit.luaResources204||={},ctx=epochContext204(unit);if(kind==='define_resource204')Lua204.define(rows,command.key,command,ctx);else if(kind==='spend_resource204')Lua204.spend(rows,command.key,command.amount,ctx);else Lua204.restore(rows,command.key,command.amount,ctx);}
      else if(kind==='source_data204'){const unit=tokenById119(command.unitId);if(!unit)throw Error('Lua data: юнит не найден');const rows=unit.luaState204||={};const values=rows[Lua204.key(command.source)]||={};if(command.value==null)delete values[Lua204.key(command.key)];else values[Lua204.key(command.key)]=Lua204.data(command.value);}
      else if(kind==='thinker_data204'){const thinker=list(runtime.thinkersV125).find(row=>String(row.id)===String(command.thinkerId));if(thinker){const values=thinker.data204||={};if(command.value==null)delete values[Lua204.key(command.key)];else values[Lua204.key(command.key)]=Lua204.data(command.value);}}
      else if(kind==='reaction_debt204'){const unit=tokenById119(command.unitId);if(!unit)throw Error('Реакция: юнит не найден');unit.reactionDebt204=num(unit.reactionDebt204)+Math.max(1,num(command.amount));}
      else if(kind==='cancel_event204'){state.cancelled204=true;throw Error(command.reason||'Событие отменено Lua');}
      else if(kind==='reduce_damage'){
        const before=num(state.damage);let remaining=Math.max(0,num(command.amount));
        state.damagePartsV138=list(state.damagePartsV138).length?state.damagePartsV138:[{amount:before,absorptionSource:'all'}];
        for(const part of state.damagePartsV138){const removed=Math.min(remaining,num(part.amount));part.amount-=removed;remaining-=removed;if(!remaining)break;}
        state.damage=Math.max(0,before-Math.max(0,num(command.amount)));
      }
      else if(kind==='add_damage'){const amount=Math.max(0,num(command.amount));state.damage=Math.max(0,num(state.damage)+amount);(state.damagePartsV138||=[]).push({amount,absorptionSource:absorptionSourceV138(command.absorptionSource),penetration:Math.max(0,num(command.penetration)),ignoreAbsorption:Math.max(0,num(command.ignoreAbsorption)),ignorePercent:clamp104(command.ignorePercent,0,100)});}
      else if(kind==='set_damage'){state.damage=Math.max(0,num(command.amount));state.damagePartsV138=[{amount:state.damage,absorptionSource:'all'}];}
      else if(kind==='add_attack_bonus')state.attackBonus=num(state.attackBonus)+num(command.amount);
      else if(kind==='add_defense_bonus')state.defenseBonus=num(state.defenseBonus)+num(command.amount);
      else if(kind==='set_armor_penetration'||kind==='ignore_absorption'){const source=absorptionSourceV138(command.absorptionSource),rules=state.absorptionRulesV138||={},prior=rules[source]||{};rules[source]={...prior,penetration:kind==='set_armor_penetration'?Math.max(0,num(command.amount)):Math.max(0,num(prior.penetration)),flat:kind==='ignore_absorption'?Math.max(0,num(command.amount)):Math.max(0,num(prior.flat)),percent:kind==='ignore_absorption'?clamp104(command.percent,0,100):clamp104(prior.percent,0,100)};state.absorptionRulesV138=rules;}
      else if(kind==='apply_modifier'){
        const target=tokenById119(command.targetId);if(!target)continue;const id=String(command.modifierId||makeId('lua_modifier')),row={id,name:String(command.name||id),sourceId:String(command.sourceId||context.caster?.id||''),stacks204:Math.max(1,num(command.stacks204,1)),data204:Lua204.data(command.data204||{}),duration204:command.duration204?Lua204.duration(command.duration204,epochContext204(target)):null,remainingTurns:Math.max(1,Math.min(100,Math.trunc(num(command.duration,1)))),states322:{cannotHeal:command.states322?.cannotHeal===true,ignoreInjury:command.states322?.ignoreInjury===true,blockHealthRecovery:command.states322?.blockHealthRecovery===true},effects:list(command.effects).map(effect=>({property:String(effect?.property||effect?.target||''),operation:String(effect?.operation||effect?.op||'add'),value:num(effect?.value),statRef:String(effect?.statRef||'')})).filter(effect=>effect.property),onTurnStartDamage:Math.max(0,num(command.onTurnStartDamage)),onTurnStartHeal:Math.max(0,num(command.onTurnStartHeal))};target.timedModifiersV122=list(target.timedModifiersV122).filter(existing=>String(existing.id)!==id);target.timedModifiersV122.push(row);statsChanged=true;refreshRuntimeSources122(scene?.id);await emit204('OnModifierChanged',target,{...context,target,unit:target,reason204:'applied:'+id});appendCombatLog105(runtime,`${context.sourceName||'Lua'}: на ${target.name} наложен эффект «${row.name}» на ${row.remainingTurns} ход.`);
      }else if(kind==='remove_modifier'){
        const target=tokenById119(command.targetId);if(target){target.timedModifiersV122=list(target.timedModifiersV122).filter(row=>String(row.id)!==String(command.modifierId||''));statsChanged=true;refreshRuntimeSources122(scene?.id);await emit204('OnModifierChanged',target,{...context,target,unit:target,reason204:'removed:'+String(command.modifierId)});}
      }else if(kind==='damage'||kind==='heal'){
        const target=tokenById119(command.targetId),damageSource204=tokenById119(command.casterId)||context.caster||context.attacker;
        if(!target)continue;
        let amount=Math.max(0,num(command.amount)),absorbed=0,damageType;
        if(kind==='damage'){
          damageType=window.GRPGDamageTypesV202.normalize(command.damageType)||window.GRPGDamageTypesV202.normalize(context.damageType)||damageType202(context.weapon||context.ability||context.scriptSource?.raw);
          const pending={damage:amount,damagePartsV138:[{amount,absorptionSource:command.absorptionSource,penetration:command.penetration,ignoreAbsorption:command.ignoreAbsorption,ignorePercent:command.ignorePercent}],effects:[]};
          await emit204('BeforeDamage',target,{...context,attackTotal:undefined,defenseTotal:undefined,attackMargin:undefined,caster:damageSource204,attacker:damageSource204,target,targets:[target],damage:amount,damageType},pending);
          state.effects.push(...pending.effects);
          const defenseFor=type=>incomingDefense119(target,context.weapon?.weaponCategory||'light',null,type);
          const reduced=applyAbsorptionV138(pending,defenseFor(damageType),defenseFor);
          amount=await damageStages312(target,pending,reduced,{...context,attacker:damageSource204,target,damageType});absorbed=reduced.absorbed;state.blastReduction312=reduced;
        }
        if(receiptOwner312)Runtime312.remember(receiptOwner312,receipt312,'hp-committed');
        const critical321=kind==='heal'&&command.preserveCritical321?{conditions:clone(target.conditionsV138||{}),critical:clone(target.critical229)}:null;
        const result=kind==='damage'?await applyHit199(target,amount,context.sourceName||'Lua',damageSource204,{damageType,rawDamage:command.amount,absorbed,blastReduction093:state.blastReduction312}):rules?.applyHeal?.(target,amount);
        if(critical321){target.conditionsV138=critical321.conditions;target.critical229=critical321.critical;}
        updatePlayerHp105(target);
        if(kind==='heal'&&num(result?.applied)>0)await emit204('OnHealApplied',target,{...context,target,targets:[target],damage:Math.max(0,num(result?.after)-num(result?.before))});
        appendCombatLog105(runtime,`${context.sourceName||'Lua'}: ${kind==='damage'?'урон':'лечение'} ${target.name} ${num(result?.before)} → ${num(result?.after)}${absorbed?` (поглощено ${absorbed})`:''}.`);
      }else if(['heal_injury','heal_injury_points','add_injury_points','set_injury_points'].includes(kind)){
        const target=tokenById119(command.targetId);if(!target)throw Error('HealInjury: цель не найдена');if(window.GRPGCombatStateV291.cannotHeal(target)&&(kind.startsWith('heal_')||kind==='add_injury_points'&&command.amount<0||kind==='set_injury_points'&&command.amount<Trauma195.ensure(target).injuryPoints)){appendCombatLog105(runtime,`${target.name}: лечение травм запрещено действующим эффектом.`);continue;}const change=kind==='heal_injury'?Trauma195.treat(target,command.amount):kind==='heal_injury_points'?Trauma195.healPoints(target,command.amount):kind==='add_injury_points'?Trauma195.add(target,command.amount):Trauma195.setPoints(target,command.amount);syncTraumaProfile195(target);appendCombatLog105(runtime,`${context.sourceName||'Lua'}: травма ${target.name}, пункты ${change.beforePoints} → ${change.afterPoints}/10, степень ${change.before} → ${change.after}.`);
      }else if(kind==='move_to'){
        if(command.movementKind204==='forced'){await displaceUnit323(command,context,state);continue;}
        const unit=tokenById119(command.unitId);if(!unit)throw Error('SetAbsOrigin: юнит не найден');const point={x:num(command.x),y:num(command.y)},before=centerOf(unit);if(point.x<0||point.y<0||point.x>scene.width||point.y>scene.height||command.checkCollision204!==false&&movementBlockedAt(scene,point.x,point.y,unit.id,hexMetrics107().tokenSize*.18))throw Error('SetAbsOrigin: точка заблокирована');const size=window.GRPGUnitSizeV184.info(unit.unitSize);if(!window.GRPGUnitSizeV184.inBounds(unit.unitSize,scene,point))throw Error('SetAbsOrigin: размер юнита выходит за карту');unit.x=point.x-(unit.footprintV184?size.ox:num(unit.w)/2);unit.y=point.y-(unit.footprintV184?size.oy:num(unit.h)/2);await positionEvents204(unit,before,command.movementKind204||'placement',state,context);
      }else if(kind==='move_between'){
        const caster=tokenById119(command.casterId),attacker=tokenById119(command.attackerId),target=tokenById119(command.targetId);if(caster&&attacker&&target){const before204=centerOf(caster),point=hexEndpointAtRange109(scene,centerOf(target),centerOf(attacker),Math.max(0,num(command.distance,1)));await routeMove312({unitId:caster.id,x:point.x,y:point.y,additional:true,budget:hexDistancePoints109(scene,before204,point),receipt312:command.receipt312},context,state);}
      }else if(kind==='create_cover321'){createCover321(command,context);
      }else if(kind==='create_thinker'){
        const thinker=createThinker125(command,context);
        if(thinker?.data204?.picketScan===true)reportPicket312(thinker,scene,runtime);
        if(thinker?.data204?.clearsOpticalLocks===true){
          const blockers=sightBlockers105(scene,runtime);
          for(const observer of list(runtime?.tokens)){
            const lock=observer.luaState204?.['implant:implant_deadeye_neurooptic'];
            if(!lock?.deadeye_target)continue;
            const target=tokenById119(lock.deadeye_target);
            if(!target||sightSegmentBlocked105(scene,centerOf(observer),centerOf(target),[observer.id,target.id],blockers))delete lock.deadeye_target;
          }
        }
      }else if(kind==='destroy_thinker'){
        await destroyThinkers125(command,context);
      }else if(kind==='set_thinker_vision'){
        const wanted=String(command.thinkerId||'');for(const thinker of list(runtime?.thinkersV125))if(String(thinker.id)===wanted||String(thinker.thinkerId)===wanted)thinker.allowVision=command.allowVision!==false;
      }else if(kind==='spend_reaction'){
        const unit=tokenById119(command.unitId);if(!unit)throw new Error('SpendReaction: юнит не найден');if(scripted204(context.scriptSource)&&!reactionAvailable195(unit))throw Error('Реакция недоступна');await spendReaction204(unit);
      }else if(kind==='restore_reaction'){
        const unit=tokenById119(command.unitId);if(!unit)throw new Error('RestoreReaction: юнит не найден');unit.reactionUsedV119=false;unit.reactionWithheld204='';if(resources204(unit).reaction)Lua204.restore(unit.luaResources204,'reaction',null,epochContext204(unit));
      }else if(kind==='spend_action'||kind==='restore_action'){
        const unit=tokenById119(command.unitId);if(!unit)throw new Error(`${kind==='spend_action'?'SpendAction':'RestoreAction'}: юнит не найден`);if(kind==='spend_action'&&scripted204(context.scriptSource)&&actionSpent191(unit))throw Error('Действие уже потрачено');unit.actionUsed=kind==='spend_action';
      }else if(kind==='spend_movement'||kind==='restore_movement'){
        const unit=tokenById119(command.unitId);if(!unit)throw new Error(`${kind==='spend_movement'?'SpendMovement':'RestoreMovement'}: юнит не найден`);const current=Math.max(0,num(unit.movedThisTurn));if(kind==='spend_movement'&&scripted204(context.scriptSource)&&num(command.amount)>Math.max(0,tokenMoveBudget198(unit,scene)-current))throw Error('Недостаточно движения');unit.movedThisTurn=kind==='spend_movement'?current+Math.max(0,num(command.amount)):command.all===true?0:Math.max(0,current-Math.max(0,num(command.amount)));
      }else if(kind==='set_condition'){
        const unit=tokenById119(command.unitId),before=unit&&clone(conditionStateV138(unit));
        if(unit&&command.name==='prone'&&command.enabled!==false&&!before.prone&&!await canKnockDown312(unit,context))continue;
        if(!unit||!setConditionV138(unit,String(command.name||''),command.enabled!==false))throw new Error(`SetCondition: неизвестное состояние «${command.name||''}»`);statsChanged=true;await conditionEvents225(unit,before,{...context,reason204:String(command.name)},state);
      }else if(kind==='set_movement_mode'){
        const unit=tokenById119(command.unitId),mode=String(command.mode||'ground');if(!unit||!['ground','flight','swim','climb'].includes(mode))throw new Error('SetMovementMode: допустимы ground, flight, swim, climb');unit.movementModeV138=mode;
      }else if(kind==='reload'){
        const unit=tokenById119(command.unitId);if(!unit)throw new Error('Reload: юнит не найден');const result=reloadUnitV138(unit,command.slot);appendCombatLog105(runtime,`${context.sourceName||'Lua'}: ${unit.name} перезаряжает «${result.weapon.name||result.weapon.id}» (${result.state.loaded} / ${result.state.size}).`);statsChanged=true;
      }else if(kind==='spend_charges'||kind==='damage_item'||kind==='break_item'){
        const unit=tokenById119(command.unitId);if(!unit)throw new Error('Предмет: юнит не найден');const result=mutateItemStateV138(unit,command.slot,kind,command.amount);appendCombatLog105(runtime,`${context.sourceName||'Lua'}: «${result.entry.item.name||result.entry.item.id}» — ${result.state.broken?'сломано':kind==='spend_charges'?`заряды ${result.state.charges} / ${result.state.chargesMax}`:`прочность ${result.state.durability} / ${result.state.durabilityMax}`}.`);statsChanged=true;
      }else if(kind==='standard_attack'){
        if(receiptOwner312)Runtime312.remember(receiptOwner312,receipt312,'attack-started');
        await performLuaStandardAttackV138(command,context,state);
      }else if(kind==='add_credits'){
        const unit=tokenById119(command.unitId),amount=Math.trunc(num(command.amount));if(!unit?.playerId)throw new Error('AddCredits: деньги можно выдать только персонажу игрока');if(amount<=0)throw new Error('AddCredits: сумма должна быть положительной');const externalId=String(command.operationId||'')||(operation194?operation194.record.id+':credit:'+String(operation194.externalSeq=(operation194.externalSeq||0)+1):undefined);
        if(operation194){operation194.record.externalJob={id:externalId,playerId:unit.playerId,amount};const actor=context.caster;if(!scripted204(context.scriptSource)&&context.scriptSource?.mode==='reaction'){if(actor)actor.reactionUsedV119=true;}else if(!scripted204(context.scriptSource)&&['Активный навык','Активное снаряжение'].includes(operation194.record.label)){const active=selectedToken104();if(active)active.actionUsed=true;}await sealOperation194('Подтверждение внешней выдачи денег');}
        const combatProfiles=profiles194();let result;try{result=await window.GRPGCombatAPIv138?.grantCredits?.(unit.playerId,amount,{operationId:externalId,reason:context.sourceName||'Lua'});}finally{applyProfiles194(combatProfiles);}if(!result?.ok){if(operation194){operation194.persistenceFailed=true;recovery194=operation194.record;}throw new Error(result?.message||'Не удалось выдать деньги');}
        if(operation194){delete operation194.record.externalJob;await sealOperation194('Внешняя выдача денег подтверждена');}
      }else if(kind==='show_area'){
        const caster=tokenById119(command.centerId)||tokenById119(command.casterId)||context.caster||context.attacker,start=centerOf(caster||{x:0,y:0,w:0,h:0}),toward=centerOf(context.target||context.targets?.[0]||caster||{x:start.x+1,y:start.y,w:0,h:0}),length=Math.max(0,num(command.length||command.radius,1)),end=hexEndpointAtRange109(scene,start,toward,length),shape=['circle','cone','measure'].includes(String(command.shape))?String(command.shape):'circle';local.preview={kind:shape,sourceTokenId:String(caster?.id||''),start,end,radius:length*hexStepDistance109(),hexes:length,label:`${context.sourceName||'Lua'}: область ${length} гекс.`};
      }else if(kind==='request_targets')requests.push(command);
      else if(kind==='request_number')numberRequests.push(command);
      else if(kind==='particle'||kind==='sound')state.effects.push(command);
      else if(kind==='log'&&String(command.text||'').trim())appendCombatLog105(runtime,`${context.sourceName||'Lua'}: ${String(command.text).trim()}`);
      if(receiptOwner312)Runtime312.remember(receiptOwner312,receipt312);
    }
    if(statsChanged)refreshRuntimeSources122(scene?.id);for(const token of list(runtime?.tokens))if(token.playerId)updatePlayerHp105(token);Combat.syncInitiative?.(scene?.id,false);
    return {state,requests,numberRequests};
  }
  async function processTimedModifiers122(token,phase,state={effects:[]}){
    const rules=window.GRPGCombatRulesV119,runtime=Combat.getRuntime();token.timedModifiersV122=list(token.timedModifiersV122);
    if(phase==='start')for(const modifier of token.timedModifiersV122){if(num(modifier.onTurnStartDamage)>0){const hp=await applyHit199(token,modifier.onTurnStartDamage,modifier.name,tokenById119(modifier.sourceId),{damageType:modifier.damageType||'kinetic'});updatePlayerHp105(token);appendCombatLog105(runtime,`${modifier.name}: периодический урон ${token.name} ${hp.before} → ${hp.after}.`);}if(num(modifier.onTurnStartHeal)>0){const hp=rules?.applyHeal?.(token,modifier.onTurnStartHeal);updatePlayerHp105(token);if(num(hp?.applied)>0)await emit204('OnHealApplied',token,{target:token,damage:Math.max(0,num(hp?.after)-num(hp?.before))});appendCombatLog105(runtime,`${modifier.name}: периодическое лечение ${token.name} ${hp.before} → ${hp.after}.`);}}
    if(phase==='end'){
      if(token.aberrationControl287){
        if(num(token.ownTurnV199)>=num(token.aberrationControl287.rootUntil,Infinity))delete token.aberrationControl287.rootUntil;
        if(num(token.ownTurnV199)>=num(token.aberrationControl287.slowUntil,Infinity)){delete token.aberrationControl287.slowUntil;delete token.aberrationControl287.slow;}
        if(!Object.keys(token.aberrationControl287).length)delete token.aberrationControl287;
      }
      const before=token.timedModifiersV122.length;
      token.timedModifiersV122=token.timedModifiersV122.map(row=>row.duration204?row:({...row,remainingTurns:Math.max(0,Math.trunc(num(row.remainingTurns,1))-1)})).filter(row=>{if(row.duration204||row.remainingTurns>0)return true;appendCombatLog105(runtime,`Эффект «${row.name||row.id}» на ${token.name} завершён.`);return false;});
      if(token.timedModifiersV122.length!==before){refreshRuntimeSources122(Combat.getSceneIdForView?.());updatePlayerHp105(token);}
    }
    Combat.syncInitiative?.(Combat.getSceneIdForView?.(),false);return state;
  }
  function candidateTargets119(request={},context={}){
    const runtime=Combat.getRuntime(),scene=Combat.getScene(),origin=tokenById119(request.originId)||context.caster||context.attacker,originPoint=centerOf(origin||{x:0,y:0,w:0,h:0}),relation=String(request.relation||'any');
    return list(runtime?.tokens).filter(token=>{if(token.id===origin?.id&&request.includeSelf!==true)return false;if(request.alive!==false&&num(token.hpCurrent)<=0)return false;if(token.playerId&&request.players===false)return false;if(token.npcId&&request.npcs===false)return false;if(!token.playerId&&!token.npcId&&request.units!==true)return false;if(hexDistancePoints109(scene,originPoint,centerOf(token))>num(request.radius,999999))return false;const same=tokenTeam122(token)===tokenTeam122(origin||{});if(relation==='ally'&&!same)return false;if(relation==='enemy'&&same)return false;if(relation==='self'&&token.id!==origin?.id)return false;return true;});
  }
  async function chooseTargets119(request,context={}){
    const rows=candidateTargets119(request,context),minimum=Math.max(0,Math.trunc(num(request.min,1))),maximum=Math.max(1,Math.trunc(num(request.max,1)));
    if(!rows.length){Toast.show('Для навыка нет подходящих целей','info');return null;}
    const body=`<div class="scene-lua-targets-v119">${rows.map(row=>`<label><input type="checkbox" name="target" value="${html(row.id)}"/><span><b>${html(row.name)}</b><small>${row.playerId?'Игрок':'NPC'} · HP ${num(row.hpCurrent)} / ${num(row.hpMax)}</small></span></label>`).join('')}</div><div class="small-note">Можно выбрать от ${minimum} до ${maximum}. Показаны только цели, прошедшие условия области и типа.</div><div class="scene-lua-modal-error-v119" data-lua-modal-error-v119></div>`;
    return combatModal119({title:String(request.title||'Выберите цели'),subtitle:context.sourceName||'',body,confirm:'ВЫБРАТЬ',decline:'ОТМЕНИТЬ НАВЫК',read:form=>Array.from(form.querySelectorAll('input[name="target"]:checked')).map(input=>tokenById119(input.value)).filter(Boolean),validate:value=>value.length<minimum||value.length>maximum?`Выберите от ${minimum} до ${maximum} целей.`:''});
  }
  async function requestLuaNumber119(request={},context={}){
    const unit=tokenById119(request.unitId)||context.caster,help=request.rollType&&request.rollType!=='damage'?helpFor229(unit,request.rollType):null;
    let confirmedHelp=false;
    const min=Number.isFinite(Number(request.min))?Number(request.min):null,max=Number.isFinite(Number(request.max))?Number(request.max):null,initial=Number.isFinite(Number(request.default))?Number(request.default):'';
    const body=`${injuryReminder195(context.caster)}<div class="scene-lua-participants-v119"><b>${html(context.caster?.name||'Юнит')}</b><span>·</span><b>${html(context.sourceName||'Lua')}</b></div><div class="field"><label>${html(request.label||request.name||'Значение')}</label><input class="input" type="number" step="any" name="luaNumber" ${min!==null?`min="${min}"`:''} ${max!==null?`max="${max}"`:''} value="${initial}" ${request.required!==false?'required':''}/></div><div class="small-note">Введите итог физического броска или другое значение, запрошенное скриптом. Броски НПС автоматические.</div>${help?`<label><input type="checkbox" name="helpCounted229"/> ДМ учёл Помощь +${help.bonus} в этой проверке. В поле d20 введите натуральный результат.</label>`:''}`;
    const notation=String(request.label||request.name||'').match(/(?:^|[^\w])((?:\d*)[dдк]\d+(?:\s*[-+]\s*(?:\d*[dдк])?\d+)*)(?!\w|\s*[-+])/i)?.[1];
    const dice=notation||(min===1&&Number.isInteger(max)&&max>=2?'d'+max:null);
    const value=await combatModal119({autoField:'luaNumber',automatic:!request.rollType&&notation?npcFields([{unit,dice}],['luaNumber']):{},rolls225:request.rollType?[{unit:tokenById119(request.unitId)||context.caster,type:request.rollType,dice:dice||(request.rollType==='damage'?'manual':'d20'),attribute:request.attribute,purpose:request.purpose,bonus:request.bonus,dc:request.dc}]:undefined,title:'Ввод значения для навыка',subtitle:request.name||'value',body,confirm:'ПЕРЕДАТЬ В СКРИПТ',decline:'ОТМЕНИТЬ НАВЫК',read:form=>{confirmedHelp=Boolean(form.elements.helpCounted229?.checked);return num(form.elements.luaNumber?.value,0);}});
    if(value!==null&&confirmedHelp)consumeHelp229(unit,request.rollType,help);
    return value;
  }
  async function runInteractiveLuaHookV138(source,hook,context={},state={damage:num(context.damage),effects:[]}){
    const previousBatch312=context.eventId204&&`batch:${context.eventId204}:${source.kind}:${source.id}:${hook}:${context.rollContext312?.id||''}`;
    if(previousBatch312&&Runtime312.receipt(source.ownerToken,previousBatch312))return{cancelled:false,result:{ok:true,commands:[],replayed:true},context};
    const interactive={...context,eventId204:context.eventId204||makeId('event'),scriptSource:source,event:hook,sourceName:source.name,inputs:{...(context.inputs||{})},targetRequests:{...(context.targetRequests||{})},answers204:{...(context.answers204||{})}};
    const pending312=Runtime312.state(source.ownerToken).pendingBatches||={};pending312[interactive.eventId204]=true;
    for(let pass=0;pass<32;pass++){
      const result=await runLuaSource119(source,hook,{...interactive,damage:state.damage,cover312:state.cover312||interactive.cover312,rollContext312:state.currentRoll312?rollContext312(state.currentRoll312):interactive.rollContext312},'execute');
      if(!result.hasHook||!result.eligible){delete pending312[interactive.eventId204];return{cancelled:false,result,context:interactive};}
      const request=list(result.commands).find(row=>row.kind==='request_targets'?!Object.hasOwn(interactive.targetRequests,String(row.key||'')):row.kind==='request_number'?!Object.hasOwn(interactive.inputs,String(row.key||row.name||'')):row.kind?.startsWith('request_')&&row.kind.endsWith('204')&&!Object.hasOwn(interactive.answers204,row.key));
      if(!request){if(context.prepareOnly321){delete pending312[interactive.eventId204];return{cancelled:false,result,context:interactive};}await applyLuaCommands119(result.commands,interactive,state);if(list(result.commands).some(command=>!command.kind?.startsWith('request_')&&command.kind!=='query_geometry204'))Runtime312.remember(source.ownerToken,previousBatch312||`batch:${interactive.eventId204}:${source.kind}:${source.id}:${hook}:${context.rollContext312?.id||''}`);delete pending312[interactive.eventId204];return{cancelled:false,result,context:interactive};}
      const value=request.kind==='request_targets'?await chooseTargets119(request,interactive):request.kind==='request_number'?await requestLuaNumber119(request,interactive):await request204(request,interactive);
      if(value===null){delete pending312[interactive.eventId204];return{cancelled:true,result,context:interactive};}
      if(request.kind==='request_targets')interactive.targetRequests[String(request.key||'targets')]=value.map(row=>String(row.id));else if(request.kind==='request_number')interactive.inputs[String(request.key||request.name||'value')]=value;else interactive.answers204[request.key]=value;
    }throw new Error(`${source.name}: превышен лимит интерактивных проходов Lua`);
  }

  let dispatchDepth204=0,reactionDepth204=0;const eventStack204=[];
  async function runAutomaticHooks119(owner,hook,context={},state={damage:num(context.damage),effects:[]}){
    expireRuntime312(hook,owner);
    await refreshEquipment311({...context,event:hook});
    if(dispatchDepth204>=12)throw Error('Lua: превышена глубина событий');dispatchDepth204++;
    context.eventId204 ||=makeId('event');context={...context,unit:context.unit||owner};
    try{
      const actors=list(Combat.getRuntime()?.tokens).filter(actor=>!withdrawn194(actor)&&(!context.lifecycle204||actor.id===owner?.id));
      const sources=await prepareSources228(collectLuaSources(actors,actor=>scriptSourcesForToken119(actor,(hook==='OnShotFired'||hook==='OnHit')&&actor.id===owner?.id&&actor.id===context.attacker?.id?context.ammo:null).filter(source=>source.mode!=='reaction')));
      for(const source of sources){
        if(context.areaSource323&&source.id===context.areaSource323.id&&source.kind===context.areaSource323.kind&&source.ownerToken.id===context.areaSource323.ownerId)continue;
        if(!handlesHook228(source,hook))continue;
        const owns=source.ownerToken.id===owner?.id;
        if(hook==='OnShotFired'&&['weapon','grenade'].includes(String(source.raw?.type||'').toLowerCase())&&(!owns||source.id!==context.weapon?.id))continue;
        if(owns){
          const isOtherWeapon=['OnAttackDeclared','BeforeAttackStart','OnHit'].includes(hook)
            && context.attacker?.id===owner?.id && context.weapon?.id
            && ['weapon','grenade'].includes(String(source.raw?.type||'').toLowerCase())
            && source.id!==String(context.weapon.id);
          if(!scripted204(source)&&(source.mode!=='automatic'||isOtherWeapon))continue;
        }else if(source.eventScope204!=='scene')continue;
        const execution=await runInteractiveLuaHookV138(source,hook,{...context,caster:source.ownerToken,sourceName:source.name,scriptSource:source,damage:state.damage},state);
        if(execution.cancelled)throw Error('Ввод отменён');
      }
      const runtime=Combat.getRuntime();for(const id of list(runtime?.thinkersV125).map(row=>row.id)){const thinker=runtime.thinkersV125.find(row=>row.id===id);if(!thinker||context.skipThinkers204||context.onlyThinker323&&context.onlyThinker323!==thinker.id||!list(thinker.events204).includes(hook))continue;const source=sourceForThinker125(thinker);if(source){const execution=await runInteractiveLuaHookV138(source,hook,{...thinkerContext125(thinker),...context,caster:source.ownerToken,thinker:thinkerContext125(thinker).thinker,scriptSource:source},state);if(execution.cancelled)throw Error('Ввод отменён');}}
      await expire204(hook,owner,state);return state;
    }finally{dispatchDepth204--;}
  }
  async function chooseReaction119(hook,context={},state={damage:num(context.damage),effects:[]}){
    if(!inBattle191())return state;if(reactionDepth204>=12)throw Error('Lua: превышена глубина реакций');reactionDepth204++;try{const handled=new Set();
    for(let pass=0;pass<64;pass++){
      // Checks run in read-only mode. Rebuild the snapshot on the next pass
      // after a selected reaction can change the state.
      let units;
      const readUnits=()=>units??=luaUnitRows119(Combat.getRuntime(),Combat.getScene());
      const sources=await prepareSources228(collectLuaSources(list(Combat.getRuntime()?.tokens).filter(actor=>num(actor.hpCurrent)>0&&!withdrawn194(actor)),
        actor=>scriptSourcesForToken119(actor).filter(source=>source.mode==='reaction')));
      const eligibleSources=sources.filter(source=>{
        const actor=source.ownerToken,id=actor.id;
        if(context.areaSource323&&source.id===context.areaSource323.id&&source.kind===context.areaSource323.kind&&id===context.areaSource323.ownerId)return false;
        if(restriction312(actor,'no_reactions')||handled.has(id)||!handlesHook228(source,hook)||(!reactionAvailable195(actor)&&!scripted204(source)))return false;
        return true;
      });
      const candidates=await checkLuaReactions119(eligibleSources,hook,{...context,damage:state.damage,readUnits});
      if(!candidates.length)return state;
      const body=`<div class="scene-lua-participants-v119"><b>${html(context.attacker?.name||'—')}</b><span>→</span><b>${html(context.target?.name||'—')}</b></div><div class="scene-lua-reactions-v119">${candidates.map((source,index)=>`<label><input type="radio" name="reaction" value="${index}" ${index===0?'checked':''}/><span><b>${html(source.reactionLabel||source.name)}</b><small>${html(source.ownerToken?.name||'Юнит')} · ${html(source.name)}</small></span></label>`).join('')}</div>`;
      const choice=await combatModal119({title:'Доступна реакция',subtitle:'После применения условия остальных реакций проверяются заново',body,confirm:'ИСПОЛЬЗОВАТЬ РЕАКЦИЮ',decline:'ОТКЛОНИТЬ ОСТАЛЬНЫЕ',read:form=>candidates[Math.max(0,Math.trunc(num(form.elements.reaction?.value,0)))]||null});if(!choice)return state;
      handled.add(choice.ownerToken.id);
      const beforeReaction204=resources204(choice.ownerToken).reaction?.value;const executed=await runInteractiveLuaHookV138(choice,hook,{...context,caster:choice.ownerToken,sourceName:choice.name,scriptSource:choice,damage:state.damage},state);if(executed.cancelled)continue;
      if(!scripted204(choice)&&reactionAvailable195(choice.ownerToken)&&beforeReaction204===resources204(choice.ownerToken).reaction?.value)await spendReaction204(choice.ownerToken);
      appendCombatLog105(Combat.getRuntime(),`${choice.ownerToken.name} использует реакцию «${choice.reactionLabel||choice.name}» (${hook}).`);await sealOperation194('Подтверждена реакция: '+(choice.reactionLabel||choice.name));
    }throw Error('Lua: превышен лимит реакций');}finally{reactionDepth204--;}
  }
  async function lifecycle204(hook,state={damage:0,effects:[]}){if(['OnBattleStart','OnSceneStart'].includes(hook))await expire204(hook,Combat.getCurrentTurnToken(),state);const actors=list(Combat.getRuntime()?.tokens).filter(row=>!withdrawn194(row));for(const [index,actor] of actors.entries())await runAutomaticHooks119(actor,hook,{unit:actor,lifecycle204:true,skipThinkers204:index>0},state);if(actors[0])await chooseReaction119(hook,{unit:actors[0]},state);flushLuaEffects119(state);}
  async function expire204(hook,actor,state){const runtime=Combat.getRuntime(),ctx=epochContext204(actor);const expired=duration=>{if(!duration)return false;const phase=hook.endsWith('Start')?'start':'end';if(duration.scope==='manual')return false;if(duration.scope==='scene')return duration.createdScene!==ctx.sceneId;if(duration.scope==='battle')return duration.createdBattle!==ctx.battleId;if(duration.phase!==phase)return false;if(duration.scope==='turn'&&(!['OnTurnStart','OnTurnEnd'].includes(hook)||duration.unitId!==String(actor?.id)))return false;if(duration.scope==='round'&&!['OnRoundStart','OnRoundEnd'].includes(hook))return false;const stamp=hook+':'+Lua204.epoch(duration.scope,ctx);if(duration.last204===stamp)return false;duration.last204=stamp;duration.remaining--;return duration.remaining<=0;};for(const unit of list(runtime?.tokens)){const before=list(unit.timedModifiersV122).length;unit.timedModifiersV122=list(unit.timedModifiersV122).filter(row=>!expired(row.duration204));if(unit.timedModifiersV122.length!==before){refreshRuntimeSources122(Combat.getSceneIdForView?.());updatePlayerHp105(unit);}}for(const thinker of [...list(runtime?.thinkersV125)])if(expired(thinker.duration204)){runtime.thinkersV125=runtime.thinkersV125.filter(row=>row.id!==thinker.id);const source=sourceForThinker125(thinker);if(source)await runInteractiveLuaHookV138(source,'OnThinkerDestroyed',{...thinkerContext125(thinker),reason204:'expired',scriptSource:source},state);}}
  async function emit204(hook,...args){return timedTurn331(hook+'Ms',()=>emitBase331(hook,...args));}
  async function emitBase331(hook,actor,context={},state={damage:0,effects:[]}){if(hook==='OnTurnEnd')await finishWeaponAction312(actor,context);if(eventStack204.length>=12)throw Error('Lua: превышена глубина событий');const event={...context,unit:context.unit||actor,eventId204:context.eventId204||makeId('event'),parentEventId204:context.parentEventId204||eventStack204.at(-1)||''};eventStack204.push(event.eventId204);try{await runAutomaticHooks119(actor,hook,event,state);await chooseReaction119(hook,event,state);await triggerPrepared312(hook,event,state);return state;}finally{eventStack204.pop();}}
  async function canKnockDown312(unit,context={}){
    const state={damage:0,effects:[]};
    await runAutomaticHooks119(unit,'BeforeKnockdown',{...context,lifecycle204:true,unit,target:unit},state);
    flushLuaEffects119(state);
    return !state.stopRoute312;
  }
  async function conditionEvents225(unit,before,context={},state={damage:0,effects:[]}){
    const after=clone(conditionStateV138(unit));
    for(const name of CONDITION_NAMES_V138){
      if(Boolean(before[name])===Boolean(after[name]))continue;
      const event={...context,unit,target:unit,targets:[unit],condition225:name,enabled225:after[name],reason204:context.reason204||name};
      await emit204('OnConditionChanged',unit,event,state);
      if(name==='prone')await emit204(after[name]?'OnKnockedDown':'OnStandUp',unit,event,state);
    }
  }
  function areaTransitions323(g,before,after,kind){
    const start=Lua204.contains(g,before),finish=Lua204.contains(g,after);
    // Placement/teleport does not cross the intervening terrain.
    if(['placement','teleport'].includes(kind))return start===finish?[]:[finish?'OnUnitEnter':'OnUnitLeave'];
    const dx=after.x-before.x,dy=after.y-before.y,cuts=[0,1];
    const add=t=>{if(t>1e-8&&t<1-1e-8)cuts.push(t);};
    if(g.shape==='circle'){
      const x=before.x-g.x,y=before.y-g.y,a=dx*dx+dy*dy,b=2*(x*dx+y*dy),c=x*x+y*y-g.radius*g.radius,d=b*b-4*a*c;
      if(a>0&&d<=1e-10&&!start&&!finish)return [];
      if(a>0&&d>0){add((-b-Math.sqrt(d))/(2*a));add((-b+Math.sqrt(d))/(2*a));}
    }else{
      const points=Lua204.outline(g);
      for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length],ex=b.x-a.x,ey=b.y-a.y,den=dx*ey-dy*ex;if(Math.abs(den)<1e-10)continue;const t=((a.x-before.x)*ey-(a.y-before.y)*ex)/den,u=((a.x-before.x)*dy-(a.y-before.y)*dx)/den;if(u>=0&&u<=1)add(t);}
    }
    cuts.sort((a,b)=>a-b);let inside=start;const events=[];
    for(let i=1;i<cuts.length;i++){if(cuts[i]-cuts[i-1]<1e-8)continue;const t=(cuts[i]+cuts[i-1])/2,next=Lua204.contains(g,{x:before.x+dx*t,y:before.y+dy*t});if(next!==inside){events.push(next?'OnUnitEnter':'OnUnitLeave');inside=next;}}
    if(finish!==inside)events.push(finish?'OnUnitEnter':'OnUnitLeave');return events;
  }
  async function positionEvents204(unit,before,kind,state={damage:0,effects:[]},extra={}){
    const runtime=Combat.getRuntime(),after=centerOf(unit),context={...extra,caster:unit,attacker:unit,target:unit,targets:[unit],unit,movementKind204:kind,oldPosition204:before,newPosition204:after};
    if(dist(before,after)<.000001)return;
    clearMovementStance312(unit);
    for(const actor of list(runtime?.tokens))expireAim229(actor);
    for(const id of list(runtime?.thinkersV125).map(row=>row.id)){
      const thinker=runtime.thinkersV125.find(row=>row.id===id);if(!thinker||thinker.visualOnly204)continue;
      const g=thinker.geometry204?{...thinker.geometry204,...thinkerPoint125(thinker,runtime)}:Lua204.geometry({...thinker,...thinkerPoint125(thinker,runtime)},hexStepDistance109());
      for(const hook of areaTransitions323(g,before,after,kind)){
        if(!runtime.thinkersV125.some(t=>t.id===id)||dist(centerOf(unit),after)>.001)break;
        // Emit even when the area's own script has no handler: preparations and
        // scene observers can independently watch the geometric transition.
        await emitMovementEvent323(hook,unit,{...thinkerContext125(thinker),...context,onlyThinker323:id,areaSource323:{id:thinker.sourceId,kind:thinker.sourceKind,ownerId:thinker.casterId}},state);
      }
    }
    await emitMovementEvent323('OnPositionChanged',unit,context,state);
    if(['forced','dragged'].includes(kind))await emitMovementEvent323('OnForcedMove',unit,context,state);
  }
  async function performLuaStandardAttackV138(command={},parentContext={},parentState={}){
    const actor=tokenById119(command.attackerId),selected=actor&&weaponForSlotV138(actor,command.slot||command.weaponId);if(!selected?.item)throw Error('StandardAttack: оружие не найдено');
    const parentAction=actor.weaponAction312,parentShot=actor.currentShot312,action=startWeaponAction312(actor,selected.item,{mode:command.mode312||'single',source:command.source312||parentContext.scriptSource?.id||'Lua'});
    let result,lastTarget312='',switches312=0;
    try{
      for(let index=1;index<=action.plannedShots;index++){
        if(index>1&&(num(actor.hpCurrent)<=0||itemBrokenV138(actor,selected.item,selected.slot)||magazineState118(actor,selected.item,selected.slot).size>0&&magazineState118(actor,selected.item,selected.slot).loaded<ammoPerShot118(selected.item)))break;
        const targetId312=command.targetIds312?.[index-1]||command.targetId;if(lastTarget312&&targetId312!==lastTarget312)switches312++;lastTarget312=targetId312;
        beginShot312(actor,selected.item,action,index,{weaponSlot:selected.slot,targetSwitches:switches312});
        result=await performLuaSingleAttack312({...command,targetId:targetId312,targetSwitches312:switches312,shotIndex312:index,consumeAction:command.consumeAction!==false&&index===1},parentContext,parentState);
        if(result?.fumble)break;
      }
      return result;
    }finally{
      if(action.shots.length)await finishWeaponAction312(actor,parentContext);else{action.finished=true;action.cancelled=true;}
      if(parentAction&&!parentAction.finished){actor.weaponAction312=parentAction;actor.currentShot312=parentShot;}
    }
  }
  async function performLuaSingleAttack312(command={},parentContext={},parentState={}){
    const shotIndex312=Math.max(1,num(command.shotIndex312,1));
    const depth=Math.max(0,Math.trunc(num(parentState.standardAttackDepthV138,0)));if(depth>=4)throw new Error('StandardAttack: превышена глубина вложенных атак');
    const scene=Combat.getScene(),rules=window.GRPGCombatRulesV119;
    let attacker,target;
    // Rendering a physical-roll window may normalize tokens. Never apply a result to a detached copy.
    const refresh=()=>{attacker=tokenById119(command.attackerId);target=tokenById119(command.targetId);if(!scene||!rules||!attacker||!target)throw new Error('StandardAttack: атакующий или цель не найдены');};refresh();
    const selected=weaponForSlotV138(attacker,command.slot||command.weaponId),weapon=selected?.item;if(!weapon)throw new Error('StandardAttack: оружие не найдено');
    const validateWeapon=()=>{if(isControlledDevice200(attacker)&&inBattle191()&&!droneLinkState129(attacker).ok)throw Error('StandardAttack: устройство не имеет связи с действующим оператором');if(weaponMalfunction122(attacker,weapon,selected.slot))throw new Error('StandardAttack: требуется перезарядка или устранение отказа оружия');if(heavyBlocked195(attacker)&&isHeavyWeapon129(weapon))throw Error('StandardAttack: травма 3-й степени запрещает тяжёлое оружие');if(itemBrokenV138(attacker,weapon,selected.slot))throw new Error(`StandardAttack: «${weapon.name||weapon.id}» сломано`);};validateWeapon();
    const distance=window.GRPGUnitSizeV184.distance(attacker,target),range=shotRange229(attacker,weapon,selected.slot),cover=attackCover287(attacker,weapon,coverBetween120(scene,centerOf(attacker),centerOf(target),weapon.weaponCategory!=='melee'),selected.slot);if(distance>Math.floor(range+1e-6))throw new Error(`StandardAttack: цель вне дальности (${hexLabel109(distance)} / ${hexLabel109(range)})`);if(cover.blocksAttack||sightSegmentBlocked105(scene,centerOf(attacker),centerOf(target),[attacker.id,target.id]))throw new Error('StandardAttack: линия огня перекрыта');
    const shotCost=ammoPerShot118(weapon),validateMagazine=()=>{const value=magazineState118(attacker,weapon,selected.slot);if(value.size>0&&value.loaded<shotCost)throw new Error(`StandardAttack: магазин пуст (${value.loaded} / ${value.size})`);return value;};validateMagazine();
    const ammo=loadedAmmo238(attacker,weapon,selected.slot),shotDamageType=damageType202(weapon,ammo,attacker,selected.slot);
    await refreshEquipment311({...parentContext,event:'BeforeAttackCalculation',attacker,target,weapon,ammo,weaponSlot:selected.slot,damageType:shotDamageType,firstShot:shotIndex312===1});
    const entity=entityForToken(attacker)||{},attack=window.GRPGStatsV113?.weaponAttack?.(entity,weapon,{kind:attacker.npcId?'npc':'player',inCombat:true,weaponSlot:selected.slot,firstShot:shotIndex312===1,damageType:shotDamageType,temporaryModifiers:shotModifiers238(attacker,ammo)})||{},damageBonus=num(attack.damageBonus),baseHit=isControlledDevice200(attacker)?operatorIntelligence129(operatorForDrone129(attacker))+num(weapon.hitBonus)-checkPenalty199(operatorForDrone129(attacker)||attacker):num(attack.bonus??weapon.hitBonus)-checkPenalty199(attacker)+postureAttack229(target,weapon),defense=incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType);defense.defenseBonus+=postureDefense229(attacker,target,weapon)-checkPenalty199(target);
    const actionProcs312=attacker.weaponAction312.procs312||={critical:false,hit:false,finisher:false};let firstHit312=false;
    const resolvedAttack={};
    const context=extra=>({...resolvedAttack,attacker,target,caster:attacker,targets:[target],weapon,ammo,weaponSlot:selected.slot,damageType:shotDamageType,firstShot:shotIndex312===1,sourceName:`StandardAttack: ${weapon.name||weapon.id}`,...extra});
    const burstPenalty312=window.GRPGCombatRulesV119.burstPenalty(shotIndex312,num(command.targetSwitches312),attacker.brace229?.weaponId===weapon.id);
    const declared={damage:0,attackBonus:baseHit+burstPenalty312,defenseBonus:defense.defenseBonus,effects:[],standardAttackDepthV138:depth+1};await runAutomaticHooks119(attacker,'OnAttackDeclared',context(),declared);refresh();await chooseReaction119('OnAttackDeclared',context(),declared);refresh();validateWeapon();validateMagazine();assertShotAmmo238(attacker,weapon,ammo,selected.slot);Object.assign(cover,validateShot197(attacker,target,weapon,scene));const settledDefense=incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType);settledDefense.defenseBonus+=postureDefense229(attacker,target,weapon)-checkPenalty199(target);declared.defenseBonus+=settledDefense.defenseBonus-defense.defenseBonus;
    const entered=await requestAttackRolls119({attacker,target,weapon:{...weapon,damage:attack.damage??weapon.damage},ammo,weaponSlot:selected.slot,shotIndex:shotIndex312,targetSwitches:num(command.targetSwitches312),burstPenalty:burstPenalty312,attackBonus:declared.attackBonus,defenseBonus:declared.defenseBonus,damageBonus,attackDisadvantage:longRangeDisadvantage229(attacker,target,weapon,selected.slot)||(cover.concealment&&!ignoresConcealment122(attacker,target))||injuryDisadvantage129(isControlledDevice200(attacker)?operatorForDrone129(attacker)||attacker:attacker)||weaponDisadvantage229(attacker,weapon),defenseDisadvantage:injuryDisadvantage129(target)});if(!entered)throw new Error('StandardAttack: атака отменена');
    refresh();validateWeapon();assertShotAmmo238(attacker,weapon,ammo,selected.slot);const magazine=validateMagazine();
    const rolls={attackRoll:entered.attackRoll,defenseRoll:entered.defenseRoll},before={damage:0,attackBonus:declared.attackBonus,defenseBonus:declared.defenseBonus,effects:declared.effects,cover312:declared.cover312,standardAttackDepthV138:depth+1};
    await runAutomaticHooks119(attacker,'BeforeAttackStart',context(rolls),before);refresh();await chooseReaction119('BeforeAttackStart',context(rolls),before);refresh();
    Object.assign(cover,validateShot197(attacker,target,weapon,scene));
    const lateDefense312=incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType);lateDefense312.defenseBonus+=postureDefense229(attacker,target,weapon)-checkPenalty199(target);before.defenseBonus+=lateDefense312.defenseBonus-settledDefense.defenseBonus;settleCover312(before,coverContext312(attacker,target,weapon));
    validateWeapon();assertShotAmmo238(attacker,weapon,ammo,selected.slot);Object.assign(magazine,validateMagazine());
    if(command.consumeAction!==false)attacker.actionUsed=true;
    if(magazine.size>0){magazine.loaded-=shotCost;writeMagazineState118(attacker,weapon,magazine,selected.slot);}
    actualShot312(attacker,{target,ammoSpent:magazine.size>0?shotCost:0});
    if(entered.attackRoll===1)await applyWeaponFumble196(attacker,weapon);
    const result=await resolveAttackWithReactions312({attackRoll:entered.attackRoll,defenseRoll:entered.defenseRoll,attackBonus:before.attackBonus+num(entered.attackBonusDelta204),defenseBonus:before.defenseBonus+num(entered.defenseBonusDelta204),damageRoll:entered.damageRoll,damageBonus,criticalRange:shotIndex312===1?weaponAberration254(attacker,weapon,'weapon-3',selected.slot):0,criticalBonus:actionProcs312.critical?0:weaponAberration254(attacker,weapon,'weapon-4',selected.slot),damageReduction:0}, context(rolls), before.effects, entered);
    rolls.defenseRoll=entered.defenseRoll;
    if(result.critical)actionProcs312.critical=true;
    Object.assign(resolvedAttack,attackTotals119(result));
    if(!cancelImmuneAttack263(target,weapon,result)){
      jamOnHit258(attacker,weapon,result,selected.slot);
      meleeOutcome256(attacker,weapon,target,result,entered.damageRoll,selected.slot);
    }
    if(!result.cancelled263)await emit204('OnAttackResolved',attacker,context({hit:result.hit,critical:result.critical}),before);if(!result.hit&&!result.cancelled263){await emit204('OnMiss',attacker,context({hit:false}));refresh();recoil255(attacker,weapon,selected.slot);}let applied=0,absorbed=0,hp={before:num(target.hpCurrent),after:num(target.hpCurrent),applied:0};const primaryDamage=primaryShotDamage093(result,attacker,target,weapon,shotDamageType,selected.slot);
    const effects={damage:primaryDamage,damagePartsV138:result.hit?[{amount:primaryDamage,absorptionSource:'all'}]:[],effects:before.effects,standardAttackDepthV138:depth+1,weaponPenetration287:weaponAberration254(attacker,weapon,'weapon-59',selected.slot)};
    if(result.hit){
      if(shotIndex312===1)elementalPacket287(attacker,weapon,effects,selected.slot);
      firstHit312=!actionProcs312.hit;actionProcs312.hit=true;
      if(firstHit312){await bonusDie258(attacker,weapon,effects,shotDamageType,selected.slot);refresh();}
      const hit={...rolls,hit:true,critical:result.critical};
      await runAutomaticHooks119(attacker,'OnHit',context({...hit,damage:effects.damage}),effects);refresh();await chooseReaction119('OnHit',context({...hit,damage:effects.damage}),effects);refresh();
      await runAutomaticHooks119(target,'BeforeDamage',context({...hit,damage:effects.damage}),effects);refresh();await chooseReaction119('BeforeDamage',context({...hit,damage:effects.damage}),effects);refresh();
      if(!actionProcs312.finisher)actionProcs312.finisher=finisher255(attacker,weapon,target,effects,selected.slot);
      const reduced=applyAbsorptionV138(effects,incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType),type=>incomingDefense119(target,weapon.weaponCategory||'light',cover,type));absorbed=reduced.absorbed;const afterBlock312=await damageStages312(target,effects,reduced,context({...hit,damage:reduced.applied}));applied=result.defenseCritical?Math.floor(afterBlock312/2):afterBlock312;hp=await applyWeaponHit261(target,applied,attacker,weapon,result,{damageType:shotDamageType,rawDamage:effects.damage,absorbed,blastReduction093:reduced});updatePlayerHp105(target);
      await runAutomaticHooks119(target,'OnTakeDamage',context({...hit,damage:applied}),effects);refresh();await chooseReaction119('OnTakeDamage',context({...hit,damage:applied}),effects);refresh();
    }
    if(result.hit&&firstHit312){await secondaryHit258(attacker,weapon,target,shotDamageType,selected.slot);refresh();}
    await emitShot238(attacker,context({...rolls,hit:result.hit,critical:result.critical,cancelled263:result.cancelled263}),magazine.size>0?shotCost:0,effects);
    refresh();
    if(command.consumeAction!==false)attacker.actionUsed=true;
    appendCombatLog105(Combat.getRuntime(),`${attacker.name} выполняет стандартную атаку «${weapon.name||weapon.id}» (${damageLabel202(shotDamageType)}) по ${target.name}: ${result.hit?`${applied} урона${absorbed?` (поглощено ${absorbed})`:''}, HP ${hp.before} → ${hp.after}`:result.cancelled263?'попадание отменено бронёй':result.fumble?weapon.isUnarmedV122?'натуральная 1: падение и потеря реакции':'натуральная 1: износ оружия':'промах'}.`);
    parentState.effects=[...list(parentState.effects),...list(effects.effects)];updatePlayerHp105(target);return{hit:result.hit,damage:applied,target,fumble:result.fumble};
  }
  async function chooseDeviceItem129(rows,title){if(!rows.length)return null;if(rows.length===1)return rows[0];const body=`<div class="scene-lua-reactions-v119">${rows.map((item,index)=>`<label><input type="radio" name="deviceItem" value="${html(item.id)}" ${index===0?'checked':''}/><span><b>${html(item.name||item.id)}</b><small>В инвентаре: ${Math.max(1,num(item.ownedQty,1))}</small></span></label>`).join('')}</div>`;const id=await combatModal119({title,subtitle:'Выберите тип устройства',body,confirm:'ВЫБРАТЬ',decline:'ОТМЕНИТЬ',read:form=>String(form.elements.deviceItem?.value||'')});return rows.find(row=>String(row.id)===id)||null;}
  async function beginDeployDevice129(type){const operator=selectedToken104(),runtime=Combat.getRuntime();if(!operator||!runtime||!canCombatAct129(operator)||isControlledDevice200(operator)||actionSpent191(operator)||operator.burstStateV122){Toast.show('Размещение сейчас недоступно','info');return;}const rows=deviceInventory129(operator,type);if(!rows.length){Toast.show(type==='drone'?'В инвентаре нет дрона':'В инвентаре нет турели','info');return;}if(type==='drone'&&linkedDrones129(operator,runtime).length>=operatorIntelligence129(operator)){Toast.show('Предел связанных дронов равен Интеллекту оператора','info');return;}const item=await chooseDeviceItem129(rows,type==='drone'?'Выпустить дрона':'Разместить турель');if(!item)return;local.ui.pendingPlacement={kind:'deploy-device-v129',entityId:item.id,instanceIdV215:item.instanceIdV215||'',deviceType:type,operatorTokenId:operator.id};Toast.show('Выберите соседний гекс для размещения устройства','info');}
  function consumeInventoryItem129(token,itemId,qty=1,instanceId=''){
    const owner=tokenInventoryOwner120(token);
    const entry=list(owner.rows).find(row=>String(row?.itemId)===String(itemId));
    const take=Math.max(1,Math.trunc(num(qty,1)));
    if(!entry||num(entry.qty)<take)return false;
    const selected=entry.instancesV215?.findIndex(copy=>copy.id===instanceId)??-1;
    if(instanceId&&entry.instancesV215?.length&&selected<0)return false;
    const copies=window.GRPGItemInstancesV215;
    for(let i=0;i<take;i++)copies.remove(entry,i===0&&selected>=0?selected:entry.qty-1);
    if(entry.qty<=0)owner.set(owner.rows.filter(row=>row!==entry));
    if(token.playerId&&owner.entity){
      App.state.users[token.playerId]=owner.entity;
      PLAYER_TEMPLATES[token.playerId]=clone(owner.entity);
    }
    return true;
  }
  async function deployDeviceAt129(pending,point){const scene=Combat.getScene(),runtime=Combat.getRuntime(),operator=list(runtime?.tokens).find(row=>String(row.id)===String(pending?.operatorTokenId));if(!scene||!runtime||!operator)return;if(!canCombatAct129(operator)||isControlledDevice200(operator)||actionSpent191(operator)||operator.burstStateV122){Toast.show('Ход оператора уже завершён','info');local.ui.pendingPlacement=null;return;}const item=deviceInventory129(operator,pending.deviceType).find(row=>String(row.id)===String(pending.entityId)&&(!pending.instanceIdV215||row.instanceIdV215===pending.instanceIdV215));if(!item){Toast.show('Предмет уже отсутствует в инвентаре','err');local.ui.pendingPlacement=null;return;}if(pending.deviceType==='drone'&&linkedDrones129(operator,runtime).length>=operatorIntelligence129(operator)){Toast.show('Достигнут предел связанных дронов','info');local.ui.pendingPlacement=null;return;}const deviceCopy=clone(itemRuntimeStateV138(operator,item,'',pending.instanceIdV215));if(deviceCopy.broken){Toast.show('Нельзя развернуть сломанное устройство','info');return;}const token=createEquipmentUnit105(item.id);if(token)fitTokenToHex107(token,scene,nearestHexCenter107(scene,point));if(token&&window.GRPGUnitSizeV184.distance(operator,token)>1){Toast.show('Устройство размещается в соседнем гексе','info');return;}if(!token||!window.GRPGUnitSizeV184.inBounds(token.unitSize,scene,centerOf(token))||window.GRPGUnitSizeV184.probes(token,centerOf(token)).some(p=>movementBlockedAt(scene,p.x,p.y,token.id,0,true))||!consumeInventoryItem129(operator,item.id,1,deviceCopy.id)){Toast.show('Не удалось развернуть устройство','err');return;}token.operatorTokenIdV129=operator.id;token.deployedItemIdV129=item.id;token.sharesVisionWithPlayers=Boolean(operator.playerId);fitTokenToHex107(token,scene,nearestHexCenter107(scene,point));token.itemInstanceIdV215=deviceCopy.id;token.itemStateV138={[item.id]:deviceCopy};token.weaponMagazinesV118={[item.id]:clone(magazineState118(operator,item))};if(deviceCopy.droneState231){token.hpCurrent=clamp104(deviceCopy.droneState231.hpCurrent,0,token.hpMax);token.weaponMagazinesV118=clone(deviceCopy.droneState231.magazines||{});}token.teamId=tokenTeam122(operator);token.color=factionColor(operator);runtime.tokens.push(token);operator.actionUsed=true;local.ui.pendingPlacement=null;Combat.selectedObject={kind:'token',id:token.id};Combat.syncInitiative(scene.id,false);appendCombatLog105(runtime,`${operator.name} ${pending.deviceType==='drone'?'выпускает дрона':'размещает турель'} «${item.name}», расходуя действие.`);Combat.render();await checkpointCombat120('Сцена: размещение устройства',true);}
  function shepherdRetask312(operator,device,kind){
    const active=activeDroneCommand129(device);
    if(!active||!hasShepherd312(operator)||!isDroneToken129(device))return null;
    if(active.kindV200===kind)return 'Выберите другой тип команды';
    if(kind==='simple'||active.kindV200==='simple'||active.moduleUsed||device.burstStateV122)return 'Эта команда уже ограничена выполненной операцией';
    if(!reactionAvailable195(operator))return 'Для изменения приказа нужна Реакция';
    const epoch=epochContext204(operator);
    if(operator.droneControlV200?.retaskRound312===epoch.battleId+':'+epoch.round)return 'Приказ уже менялся в этом раунде';
    return '';
  }
  function deviceCommandReason200(operator,device,kind){
    if(!canCombatAct129(operator)||isControlledDevice200(operator)||operator.burstStateV122)return 'Команду отдаёт действующий оператор без незаконченной очереди';
    if(!device||String(device.operatorTokenIdV129)!==String(operator.id))return 'Устройство принадлежит другому оператору';
    const link=droneLinkState129(device,operator);if(!link.ok)return link.reason;
    const unfinished=linkedDevices200(operator).find(row=>row.id!==device.id&&activeDroneCommand129(row)&&row.burstStateV122);
    if(unfinished)return 'Сначала завершите очередь другого устройства';
    const retask=shepherdRetask312(operator,device,kind);if(retask!==null)return retask;
    droneActions225(operator);
    return window.GRPGCombatDevicesV200.reason(operator,device,kind,deviceEpoch200(operator),deviceCommandPolicy312(operator,device));
  }
  function deviceCommandPolicy312(operator,device){
    if(!isDroneToken129(device)||!hasDroneImplant312(operator,'rule_implant_drone_neural_interface'))return {};
    return {neural:true,shepherd:hasShepherd312(operator),reaction:reactionAvailable195(operator)};
  }
  async function issueDeviceCommand312(operator,device,kind){
    const command=window.GRPGCombatDevicesV200.issue(operator,device,kind,deviceEpoch200(operator),Combat.getRuntime().round,deviceCommandPolicy312(operator,device));
    if(command.costV225==='reaction')await spendReaction204(operator);
    return command;
  }
  async function commandDrone129(){
    const operator=selectedToken104();if(!inBattle191()||!operator||!canCombatAct129(operator)||isControlledDevice200(operator))return;
    const devices=linkedDevices200(operator);if(!devices.length)return;
    const body=`<div class="field"><label>Устройство</label><select class="select" name="device200">${devices.map(d=>`<option value="${html(d.id)}">${html(d.name)} · ${html(droneLinkState129(d,operator).reason)}</option>`).join('')}</select></div><div class="field"><label>Команда</label><select class="select" name="command200"><option value="complex">Сложная — DroneAction или Действие: движение и одна операция</option><option value="simple">Простая — бесплатно: только движение другого дрона</option><option value="dash">Рывок — DroneAction или Действие: двойное движение</option></select></div><p class="small-note">Движение разрешено до или после операции. Сначала расходуется дополнительный DroneAction, затем собственное Действие оператора. Одному устройству доступна одна сложная команда за ход оператора. Команда не пополняет запас движения. Турель неподвижна. Простая и сложная команды направляются разным устройствам.</p><p class="small-note" data-command-reason200></p>`;
    const pending= combatModal119({title:'Управление устройствами',subtitle:`${operator.name} · DroneActions: ${droneActions225(operator)}`,body,confirm:'ОТДАТЬ КОМАНДУ',decline:'ОТМЕНИТЬ',read:form=>({id:String(form.elements.device200.value),kind:String(form.elements.command200.value)}),validate:value=>deviceCommandReason200(tokenById119(operator.id),tokenById119(value.id),value.kind)});
    const form=document.querySelector('.scene-lua-overlay-v119 form');const update=()=>{if(!form)return;const reason=deviceCommandReason200(tokenById119(operator.id),tokenById119(form.elements.device200.value),form.elements.command200.value);form.querySelector('[data-command-reason200]').textContent=reason||'Команда доступна';form.querySelector('button[type=submit]').disabled=Boolean(reason);};form?.addEventListener('change',update);update();
    const response=await pending;if(!response)return;
    const liveOperator=tokenById119(operator.id),device=tokenById119(response.id);
    if(!liveOperator||!device)return;
    const problem=deviceCommandReason200(liveOperator,device,response.kind);if(problem){Toast.show(problem,'info');return;}
    if(shepherdRetask312(liveOperator,device,response.kind)===''){
      await spendReaction204(liveOperator);
      const epoch=epochContext204(liveOperator);
      liveOperator.droneControlV200.retaskRound312=epoch.battleId+':'+epoch.round;
      device.droneCommandV129.kindV200=response.kind;
    }else{
      await issueDeviceCommand312(liveOperator,device,response.kind);
    }
    const emp=list(device.timedModifiersV122).find(row=>row.id==='grpg_emp_skip_operation');
    if(response.kind==='complex'&&emp){
      device.timedModifiersV122=device.timedModifiersV122.filter(row=>row!==emp);
      completeDroneModule129(device);await notifyDevice312(device);
    }
    Combat.selectedObject={kind:'token',id:device.id};local.ui.action=isTurretToken129(device)?'attack':'move';
    appendCombatLog105(Combat.getRuntime(),`${liveOperator.name}: ${response.kind==='simple'?'простая бесплатная команда':device.droneCommandV129.costV225==='droneAction'?'команда за DroneAction':device.droneCommandV129.costV225==='reaction'?'команда Shepherd за Реакцию':'команда за Действие'} — ${device.name}.`);
    await checkpointCombat120('Команда устройству',false);Combat.render();
  }
  async function finishDeviceCommand200(){
    let token=selectedToken104();if(!activeDroneCommand129(token))return;
    if(token.burstStateV122){token.burstStateV122=null;token.actionUsed=true;completeDroneModule129(token);await notifyDevice312(token);}
    token.droneCommandV129.completed=true;
    const operator=operatorForDrone129(token);if(operator)Combat.selectedObject={kind:'token',id:operator.id};
    await checkpointCombat120('Завершение команды устройства',false);Combat.render();
  }
  async function useActiveEquipment129(itemId){const runtime=Combat.getRuntime(),token=selectedToken104(),source=activeEquipmentForToken129(token).find(row=>String(row.id)===String(itemId));if(!runtime||!token||!source)return;if(source.raw?.type==='weapon'&&heavyBlocked195(token)&&isHeavyWeapon129(source.raw)){Toast.show('Травма 3-й степени запрещает использование тяжёлого оружия','info');return;}await policy204(source);if(!canCombatAct129(token)||(actionSpent191(token)&&!scripted204(source))){Toast.show('Активное использование сейчас недоступно','info');return;}if(token.burstStateV122){Toast.show('Сначала завершите скорострельную очередь','info');return;}if(local.lua119.busy)return;local.lua119.busy=true;try{const item=source.raw||equipmentItem105(source.id)||{},state={damage:0,effects:[]},context={caster:token,attacker:token,target:null,targets:[],ability:item,sourceName:source.name,scriptSource:source,inputs:{},targetRequests:{}};const phase=await runInteractiveLuaHookV138(source,'OnAbilityPhaseStart',context,state);if(phase.cancelled)return;Object.assign(context,{inputs:phase.context.inputs,targetRequests:phase.context.targetRequests,answers204:phase.context.answers204});refreshPreviewDom104();const requestedIds=unique(Object.values(context.targetRequests||{}).flat()),targets=requestedIds.map(tokenById119).filter(Boolean);context.targets=targets;context.target=targets[0]||null;if(context.target)context.position=centerOf(context.target);const shotBefore=shotSequence247;const executed=await runInteractiveLuaHookV138(source,'OnAbilityExecuted',context,state);if(executed.cancelled)return;if(isControlledDevice200(token)&&!droneLinkState129(token).ok)throw Error('Управление устройством потеряно');if(!phase.result.hasHook&&!executed.result.hasHook)throw new Error('В скрипте нет OnAbilityPhaseStart или OnAbilityExecuted');if(item.shotSoundId247&&shotBefore===shotSequence247)audioApi()?.play?.(item.shotSoundId247);if(isControlledDevice200(token)&&state.applied204){completeDroneModule129(token,shotBefore===shotSequence247);await notifyDevice312(token);}else if(!isControlledDevice200(token)&&!scripted204(source))token.actionUsed=true;appendCombatLog105(runtime,`${token.name} использует «${item.activeUseLabel||source.name}»${targets.length?` по целям: ${targets.map(row=>row.name).join(', ')}`:''}.`);Combat.render();flushLuaEffects119(state);await checkpointCombat120('Сцена: активное снаряжение',true);}catch(error){operationFailure194(error);console.error('SCENE_ACTIVE_EQUIPMENT_V129',error);Toast.show(String(error?.message||error),'err');}finally{local.lua119.busy=false;updateOperation191();if(UI.activeModuleId==='combat')Combat.render();}}
  async function reloadWeapon118(){
    const initial=reloadAvailability120(),scene=Combat.getScene();
    if(!initial.enabled){Toast.show(initial.reason||'Перезарядка недоступна','info');return;}
    if(!canCombatAct129(initial.token)){Toast.show('Сейчас не ход этого юнита','info');return;}
    const transaction=beginCombatTransaction120('reload',scene?.id,initial.token.id);if(!transaction)return;
    try{
      let {runtime,attacker:token}=combatTransactionRefs120(transaction),weapon=weaponForToken105(token),magazine=magazineState118(token,weapon);
      const jam=jamState258(token,weapon);
      if(jam?.jammed){
        jam.jammed=false;token.actionUsed=true;completeDroneModule129(token);await notifyDevice312(token);
        appendCombatLog105(runtime,`${token.name} перезаряжает «${weapon.name}». Заклинивание снято, в магазине ${magazine.loaded} / ${magazine.size}.`);
        Combat.render();await checkpointCombat120('Сцена: перезарядка заклинившего оружия',true);return;
      }
      let choices=compatibleAmmo120(token,weapon,{availableOnly:true,loadedTypeId:magazine.loaded>0?magazine.ammoTypeId:''});
      if(!choices.length)throw new Error('В инвентаре нет совместимых патронов');
      let ammo=choices.find(row=>String(row.id)===String(magazine.ammoTypeId||weapon.ammoTypeId||''))||choices[0];
      if(choices.length>1&&magazine.loaded===0){
        const body=`<div class="scene-lua-reactions-v119">${choices.map(row=>`<label><input type="radio" name="reloadAmmo" value="${html(row.id)}" ${String(row.id)===String(ammo.id)?'checked':''}/><span><b>${html(row.name||row.id)}</b><small>${html(ammoFamily120(row)||'без калибра')} · в инвентаре ${row.ownedQty}</small></span></label>`).join('')}</div>`;
        const selectedId=await combatModal119({title:'Перезарядка',subtitle:`Выберите боеприпасы для «${weapon.name||'оружия'}»`,body,confirm:'ЗАРЯДИТЬ',decline:'ОТМЕНИТЬ',read:form=>String(form.elements.reloadAmmo?.value||'')});
        if(!selectedId)return;
        ({runtime,attacker:token}=combatTransactionRefs120(transaction));weapon=weaponForToken105(token);magazine=magazineState118(token,weapon);choices=compatibleAmmo120(token,weapon,{availableOnly:true,loadedTypeId:magazine.loaded>0?magazine.ammoTypeId:''});ammo=choices.find(row=>String(row.id)===selectedId);if(!ammo)throw new Error('Выбранные патроны уже отсутствуют в инвентаре');
      }
      const loaded=consumeAmmoInventory118(token,ammo.id,magazine.size-magazine.loaded);if(!loaded)throw new Error('Не удалось списать патроны из инвентаря');
      magazine.loaded+=loaded;magazine.ammoTypeId=ammo.id;writeMagazineState118(token,weapon,magazine);token.actionUsed=true;completeDroneModule129(token);await notifyDevice312(token);
      appendCombatLog105(runtime,`${token.name} перезаряжает «${weapon.name}» патронами «${ammo.name||ammo.id}»: ${magazine.loaded} / ${magazine.size}. Из запаса израсходовано ${loaded}.`);
      Combat.render();Toast.show('Оружие перезаряжено','ok');await checkpointCombat120('Сцена: перезарядка оружия',true);
    }catch(error){operationFailure194(error);console.error('SCENE_RELOAD_V120_FAILED',error);Toast.show(String(error?.message||error),'err');}
    finally{finishCombatTransaction120(transaction);}
  }
  async function disengage122(){const token=selectedToken104();if(!token||!Combat.canActWithToken?.(token)||actionSpent191(token)||token.burstStateV122)return;token.actionUsed=true;token.disengagedV122=true;appendCombatLog105(Combat.getRuntime(),`${token.name} выполняет Отход: перемещение этого хода не вызывает атаку по возможности.`);Combat.render();await checkpointCombat120('Сцена: Отход',false);}
  async function finishBurst122(){const token=selectedToken104();if(!token?.burstStateV122)return;token.burstStateV122=null;token.aim229=null;token.actionUsed=true;completeDroneModule129(token);await notifyDevice312(token);await finishWeaponAction312(token);appendCombatLog105(Combat.getRuntime(),`${token.name} завершает скорострельную очередь.`);Combat.render();await checkpointCombat120('Сцена: завершение очереди',false);}
  async function clearMalfunction122(){const token=selectedToken104(),weapon=weaponForToken105(token);if(!token||!weapon||!token.weaponMalfunctionsV122?.[weapon.id]||actionSpent191(token)||!canCombatAct129(token))return;token.weaponMalfunctionsV122={...(token.weaponMalfunctionsV122||{})};delete token.weaponMalfunctionsV122[weapon.id];token.actionUsed=true;completeDroneModule129(token);await notifyDevice312(token);appendCombatLog105(Combat.getRuntime(),`${token.name} тратит действие и устраняет отказ «${weapon.name}».`);Combat.render();await checkpointCombat120('Сцена: устранение отказа',false);}
  function abilityScore229(token,key){
    const entity=entityForToken(token)||{};
    return num(window.GRPGStatsV113?.compute?.(entity,{kind:token.npcId?'npc':'player',inCombat:true,temporaryModifiers:timedStatModifiers122(token)})?.abilities?.[key]??entity.abilityBase?.[key]);
  }
  function accessible229(source,target,range){
    const scene=Combat.getScene();
    return source.id!==target.id&&!withdrawn194(target)&&!target.dead229
      &&window.GRPGUnitSizeV184.distance(source,target)<=range
      &&!sightSegmentBlocked105(scene,centerOf(source),centerOf(target),[source.id,target.id]);
  }
  function aimAvailable229(token,target,weapon){
    return Boolean(weapon)&&weapon.weaponCategory!=='melee'&&!target.hidden&&accessible229(token,target,tokenVisionCells(token,Combat.getScene()));
  }
  function expireAim229(token){
    const aim=token.aim229;if(!aim)return;
    const weapon=weaponForToken105(token),target=tokenById119(aim.targetId);
    if(!target||weapon?.id!==aim.weaponId||itemBrokenV138(token,weapon)||!aimAvailable229(token,target,weapon))token.aim229=null;
  }
  function clearStance229(token){token.aim229=null;token.brace229=null;}
  function clearMovementStance312(token){
    token.brace229=null;
    if(token.aim229&&!list(entityForTokenBase311(token)?.skills).includes('skill_grpg_mercury_trace_v5'))token.aim229=null;
  }
  function helpFor229(token,type){
    const help=token?.help229;
    return help&&(help.type==='any'||help.type===type)?help:null;
  }
  function consumeHelp229(token,type,expected){
    if(expected&&helpFor229(token,type)?.id===expected.id)token.help229=null;
  }
  async function chooseBasicTarget229(token,skill,targets,extra='',readExtra=()=>({})){
    if(!targets.length){Toast.show('Нет доступной цели','info');return null;}
    return combatModal119({title:skill.name,body:`<label class="field">Цель<select class="select" name="basicTarget229">${targets.map(row=>`<option value="${html(row.id)}">${html(row.name)}</option>`).join('')}</select></label>${extra}`,read:form=>({id:form.elements.basicTarget229.value,...readExtra(form)})});
  }
  async function useBasicSkill229(token,skill){
    const brace=skill.id==='skill_brace';
    if(!canCombatAct129(token)||token.burstStateV122||(!brace&&actionSpent191(token)))return;
    const runtime=Combat.getRuntime(),rules=window.GRPGCombatRulesV119,weapon=weaponForToken105(token),rows=list(runtime.tokens);
    if(brace){
      if(!weapon||weapon.weaponCategory==='melee')return Toast.show('Выберите стрелковое оружие','info');
      if(token.brace229?.weaponId===weapon.id)token.brace229=null;
      else{
        const support=await combatModal119({title:skill.name,body:'<label class="field">Физическая опора<select class="select" name="support229"><option>Подходящее укрытие или предмет</option><option>Сошки</option><option>Земля</option></select></label>',confirm:'ПОДТВЕРДИТЬ УПОР',read:form=>form.elements.support229.value});
        if(!support)return;
        token.brace229={weaponId:weapon.id,support};
      }
    }else if(skill.id==='skill_766282'){
      if(!weapon||weapon.weaponCategory==='melee')return Toast.show('Выберите стрелковое оружие','info');
      const selection=await chooseBasicTarget229(token,skill,rows.filter(row=>aimAvailable229(token,row,weapon)));
      if(!selection)return;
      const previous=token.aim229,same=previous?.weaponId===weapon.id&&previous.targetId===selection.id&&(!inBattle191()||previous.turn+1===token.ownTurnV199);
      token.aim229={weaponId:weapon.id,targetId:selection.id,bonus:same?Math.min(3,previous.bonus+1):1,turn:token.ownTurnV199};
      token.actionUsed=true;
    }else if(skill.id==='skill_378845'){
      token.usage193||={};token.usage193.scene||={};
      if(token.usage193.scene.help229)return Toast.show('Помощь уже использована в этой сцене','info');
      const selection=await chooseBasicTarget229(token,skill,rows.filter(row=>row.id!==token.id&&!row.dead229&&!withdrawn194(row)&&!row.help229),'<label class="field">Проверка<select class="select" name="helpType229"><option value="any">Следующая проверка</option><option value="attack">Атака</option><option value="defense">Активная броня</option><option value="stabilization">Стабилизация</option><option value="initiative">Инициатива</option><option value="grenade">Бросок гранаты</option><option value="manual">Проверка на столе</option></select></label>',form=>({type:form.elements.helpType229.value}));
      if(!selection)return;
      const bonus=1+abilityScore229(token,'will');
      if(selection.type!=='manual')tokenById119(selection.id).help229={id:makeId('help'),source:token.name,bonus,type:selection.type};
      token.usage193.scene.help229=true;token.actionUsed=true;
      appendCombatLog105(runtime,`${token.name} помогает ${tokenById119(selection.id).name}: +${bonus} к выбранной проверке.`);
      Toast.show(`Помощь: +${bonus}`,'info');
    }else{
      const selection=await chooseBasicTarget229(token,skill,rows.filter(row=>row.conditionsV138?.dying&&accessible229(token,row,1)));
      if(!selection)return;
      const target=tokenById119(selection.id),help=helpFor229(token,'stabilization'),bonus=abilityScore229(token,'intelligence')-checkPenalty199(token)+(help?.bonus||0),dc=rules.stabilizationDifficulty(target);
      const roll=await combatModal119({rolls225:[{unit:token,type:'stabilization',disadvantage:injuryDisadvantage129(token),attribute:'intelligence',purpose:'stabilization',bonus,dc}],title:skill.name,subtitle:`${target.name} · d20 + (${bonus}) против ${dc}${injuryDisadvantage129(token)?' · ПОМЕХА':''}`,body:'<label class="field">Физический d20<input class="input" required type="number" min="1" max="20" name="stabilize229"/></label>',read:form=>Number(form.elements.stabilize229.value),validate:roll=>roll<1||roll>20?'Введите d20 от 1 до 20.':''});
      if(roll===null)return;
      token.actionUsed=true;consumeHelp229(token,'stabilization',help);
      const before=clone(conditionStateV138(target)),success=(token.lastRoll312?.purpose==='stabilization'?token.lastRoll312.natural:roll)!==1&&roll+bonus>=rules.stabilizationDifficulty(target)&&rules.stabilize(target);
      if(success)await conditionEvents225(target,before,{caster:token,reason204:'stabilization'});
      appendCombatLog105(runtime,`${target.name}: стабилизация ${success?'успешна':'не удалась'} (${roll+bonus} против ${dc}).`);
    }
    await checkpointCombat120('Сцена: '+skill.name,false);
  }
  function renderCriticalAdvance229(){
    const token=selectedToken104();
    if(!activeMap193()||!token?.conditionsV138?.dying)return '';
    const turns=Math.min(5,Math.max(0,num(token.ownTurnV199)-num(token.critical229?.fallTurn,token.ownTurnV199)+num(token.critical229?.manualIntervals)));
    return `<div class="scene-critical-note-v294">${html(token.name)} · критическое состояние ${turns}/5 · УКС ${num(token.critical229?.damage)} <button type="button" class="secondary" data-critical-advance229>ЗАВЕРШИТЬ ИНТЕРВАЛ</button></div>`;
  }
  async function advanceCritical229(){
    const token=selectedToken104();
    if(!activeMap193()||inBattle191()||!token?.conditionsV138?.dying)return;
    token.critical229||={damage:0,fallTurn:num(token.ownTurnV199),unconsciousAlready:false};
    token.critical229.manualIntervals=num(token.critical229.manualIntervals)+1;
    await processCriticalTurn229(token,'start');
    await processCriticalTurn229(token,'end');
    await checkpointCombat120('Интервал критического состояния',true);
  }
  async function useActiveSkill118(skillId){
    const runtime=Combat.getRuntime(),token=selectedToken104(),skill=activeSkillsForToken118(token).find(row=>String(row.id)===String(skillId));
    if(!runtime||!token||!skill)return;
    if(skill.native229)return useBasicSkill229(token,skill);
    if(!Combat.canActWithToken?.(token)){Toast.show('Сейчас не ход этого юнита','info');return;}
    const activeSource204=scriptSourcesForToken119(token).find(row=>row.kind==='skill'&&row.id===String(skill.id));if(activeSource204)await policy204(activeSource204);
    if(actionSpent191(token)&&!scripted204(activeSource204)){Toast.show('Действие этого юнита уже потрачено','info');return;}
    if(token.burstStateV122){Toast.show('Сначала завершите скорострельную очередь','info');return;}
    if(local.lua119.busy)return;local.lua119.busy=true;
    try{
      const source=scriptSourcesForToken119(token).find(row=>row.kind==='skill'&&row.id===String(skill.id));
      if(source){
        const state={damage:0,effects:[]},meta=await resolvedAbilityMetadata125(source,skill,token),selection=await resolveAbilityTargets125(meta,token,skill);if(selection===null)return;
        const context={caster:token,attacker:token,target:selection.target,targets:selection.targets,position:selection.position,toggled:selection.toggled,ability:skill,sourceName:source.name,scriptSource:source,inputs:{},targetRequests:{}};
        const phase=await runInteractiveLuaHookV138(source,'OnAbilityPhaseStart',context,state);if(phase.cancelled)return;Object.assign(context,{inputs:phase.context.inputs,targetRequests:phase.context.targetRequests,answers204:phase.context.answers204});
        refreshPreviewDom104();
        let targets=unique([...list(selection.targets).map(row=>row.id),...Object.values(context.targetRequests||{}).flat()]).map(tokenById119).filter(Boolean);
        context.targets=targets;context.target=targets[0]||null;if(!context.position&&context.target)context.position=centerOf(context.target);
        if(['aura','persistent_area','toggle_aura'].includes(meta.behavior)){
          const result=await toggleOrCreateBehaviorThinker125(meta,source,context);context.toggled=result.toggled;context.thinker=result.thinker?thinkerContext125(result.thinker).thinker:null;
        }
        const executed=await runInteractiveLuaHookV138(source,'OnAbilityExecuted',context,state);if(executed.cancelled)return;
        if(!phase.result.hasHook&&!executed.result.hasHook)Toast.show('В скрипте нет OnAbilityPhaseStart или OnAbilityExecuted','info');
        if(!scripted204(source))token.actionUsed=true;
        appendCombatLog105(runtime,`${token.name} применяет активный навык «${skill.name||skill.id}»${context.toggled===false?' и отключает его':targets.length?` по целям: ${targets.map(row=>row.name).join(', ')}`:''}.`);
        Combat.render();flushLuaEffects119(state);await checkpointCombat120('Сцена: Lua-навык',true);
        return;
      }
      token.actionUsed=true;
      const description=String(skill.description||'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
      appendCombatLog105(runtime,`${token.name} применяет активный навык «${skill.name||skill.id}»${description?`: ${description}`:'.'} Механический результат определяется описанием навыка и применяется ДМом.`);
      Combat.render();Toast.show(`Применён навык: ${skill.name||skill.id}`,'ok');await checkpointCombat120('Сцена: активный навык',false);
    }catch(error){operationFailure194(error);console.error('SCENE_LUA_SKILL_V119',error);Toast.show(String(error?.message||error),'err');}
    finally{local.lua119.busy=false;updateOperation191();if(UI.activeModuleId==='combat')Combat.render();}
  }
  function lootRows118(value){
    if(window.GRPGFeaturePackV118?.normalizeLootTable)return window.GRPGFeaturePackV118.normalizeLootTable(value);
    return list(value).map(row=>({itemId:String(row?.itemId||''),chance:clamp104(row?.chance,0,100),minQty:Math.max(1,Math.trunc(num(row?.minQty,1))),maxQty:Math.max(1,Math.trunc(num(row?.maxQty,row?.minQty||1)))})).filter(row=>row.itemId);
  }
  const lootBusyV137=new Set();
  let lootReveal252=null;
  const lootSourceQueueV137=window.GRPGPlayerSyncCoreV135.createQueue();
  function scenePlayersV137(sceneId){
    return unique(list(Combat.getRuntime(sceneId)?.tokens).map(token=>token.playerId)).map(id=>App.state.users[id])
      .filter(user=>user&&String(user.role||'player').toLowerCase()==='player')
      .sort((a,b)=>String(a.displayName||a.name||a.id).localeCompare(String(b.displayName||b.name||b.id),'ru'));
  }
  function pendingLootV137(token){return Object.keys(token?.lootStateV118?.pendingTransfersV137||{}).length>0;}
  function transferLootV137(sceneId,tokenId,itemId,playerId){
    if(!activeMap193(sceneId))return Promise.resolve({ok:false,message:'Участник находится на другой карте'});
    return lootSourceQueueV137.run(JSON.stringify([sceneId,tokenId]),()=>performLootTransferV137(sceneId,tokenId,itemId,playerId));
  }
  function lootHolder287(sceneId,id){return list(Combat.getRuntime(sceneId)?.tokens).find(row=>row.id===id)||list(COMBAT_SCENES[sceneId]?.assets).find(row=>row.id===id);}
  async function performLootTransferV137(sceneId,tokenId,itemId,playerId){
    if(!Combat.isDm()||!activeMap193(sceneId))return{ok:false,status:'forbidden'};
    const key=JSON.stringify([sceneId,tokenId,itemId]);
    if(lootBusyV137.has(key))return{ok:false,status:'busy'};
    const getToken=()=>lootHolder287(sceneId,tokenId);
    let token=getToken(),state=token?.lootStateV118;
    if(!token||!state?.searched)return{ok:false,status:'missing'};
    const pending=state.pendingTransfersV137||{},prior=pending[itemId];
    if(prior&&prior.playerId!==playerId)return{ok:false,status:'pending'};
    if(!prior&&!scenePlayersV137(sceneId).some(user=>user.id===playerId))return{ok:false,status:'missing-player'};
    const qty=list(state.items).filter(row=>row.itemId===itemId).reduce((sum,row)=>sum+row.qty,0);
    if(!qty||(!prior&&!EQUIPMENT[itemId]))return{ok:false,status:'missing-item'};
    const remote=PlayerSync.shouldIsolateUsersFromSnapshot();
    if(prior&&(prior.remote!==remote||(prior.remote&&prior.campaignId!==String(Sync.config?.campaignId||'')))){Toast.show('Для завершения передачи восстановите прежний режим синхронизации.','err');return{ok:false,status:'pending'};}
    const job=prior||{operationId:window.GRPGPlayerSyncCoreV135.operationId(),playerId,itemId,qty,source:JSON.stringify([sceneId,tokenId]),remote,campaignId:String(Sync.config?.campaignId||'')};
    if(!prior){
      const lootItem=equipmentItem105(itemId),danger=entityForToken(token)?.dangerLevel;
      const rolls=list(state.items).filter(row=>row.itemId===itemId).flatMap(row=>Array.from({length:row.qty},(_,index)=>{
        const existing=row.aberrations?.[index];
        return existing??rollLootCopy258(lootItem,danger);
      }));
      if(rolls.some(Boolean))job.aberrations=rolls;
      const matched=list(state.items).filter(row=>row.itemId===itemId);
      if(matched.some(row=>row.copiesV287?.length)){
        let offset=0;
        job.copiesV287=matched.flatMap(row=>Array.from({length:row.qty},(_,index)=>{
          const roll=rolls[offset++];
          return clone(row.copiesV287?.[index]||window.GRPGAberrationInstances.create(lootItem,roll,()=>makeId('item')));
        }));
      }
    }
    lootBusyV137.add(key);
    try{
      // Persist intent BEFORE granting. Retrying after an unknown response reuses this ID.
      if(!prior){
        const check=window.GRPGInventoryV113.canAdd(App.state.users[playerId],itemId,qty,job.aberrations);
        if(!check.ok){Toast.show(check.reason,'info');return{ok:false,status:'capacity'};}
        state.pendingTransfersV137={...pending,[itemId]:clone(job)};
      }
      const saved=await saveStoreNow();
      if(!saved?.ok){Toast.show('Не удалось сохранить передачу. Добыча оставлена на месте.','err');return{ok:false,status:'local-save-failed'};}
      const result=await PlayerSync._queueV135.run(playerId,async()=>{
        let response;
        if(job.remote){
          const request={playerId,operationId:job.operationId,lootTransferV137:{itemId,qty:job.qty,source:job.source,campaignId:job.campaignId,...(job.aberrations?{aberrations:job.aberrations}:{}),...(job.copiesV287?{copiesV287:job.copiesV287}:{})},updatedBy:activeSyncActorLabel()};
          for(let attempt=0;attempt<3;attempt++){
            try{response=await window.electronAPI.patchPlayer(request);}catch(error){response={ok:false,status:'error',message:error.message};}
            if(response?.ok&&(!['committed','replayed'].includes(response.status)||String(response.row?.playerId||response.row?.player_id||'')!==playerId))response={ok:false,status:'error',message:'Сервер не подтвердил выдачу. Проверьте подключение и повторите передачу.'};
            if(response?.ok||response?.status!=='error')break;
          }
          if(response?.ok&&response.row)PlayerSync.applyRemoteRow(response.row);
          else if(response?.remote)PlayerSync.applyRemoteRow(response.remote);
        }else{
          const user=App.state.users[playerId];
          if(!user)return{ok:false,status:'rejected',message:'Игрок удалён.'};
          if(!user.__lootReceiptsV137?.[job.operationId]){
            const check=window.GRPGInventoryV113.canAdd(user,itemId,job.qty,job.aberrations);
            if(!check.ok)return{ok:false,status:'capacity',message:check.reason};
            const next=clone(user);let row=list(next.inventory).find(entry=>entry.itemId===itemId);
            if(!row){row={itemId,qty:0,positions:[]};(next.inventory||=[]).push(row);}
            const offset=row.qty;
            if(job.copiesV287){window.GRPGAberrationInstances.append(next,equipmentItem105(itemId),job.copiesV287);}else window.GRPGItemInstancesV215.add(row,job.qty,equipmentItem105(itemId),()=>crypto.randomUUID());
            for(const [index,roll] of (job.copiesV287?[]:job.aberrations||[]).entries()){
              const copy=row.instancesV215?.[offset+index];
              window.GRPGItemInstancesV215.storeAberration(copy,equipmentItem105(itemId),roll);
            }
            next.__lootReceiptsV137={...next.__lootReceiptsV137,[job.operationId]:true};
            App.state.users[playerId]=normalizePlayerProfileV2(next);PLAYER_TEMPLATES[playerId]=clone(App.state.users[playerId]);
          }
          response={ok:true,status:'local'};
        }
        if(response?.ok){
          const mirrored=await App.writeLocalMirrors();
          if(mirrored?.ok===false)throw new Error('Не удалось сохранить профиль игрока.');
        }
        return response||{ok:false,status:'error'};
      });
      token=getToken();state=token?.lootStateV118;
      if(!state)throw new Error('Сцена изменилась; повторите обыск для проверки передачи.');
      if(!result.ok){
        if(['capacity','rejected','unsupported','conflict'].includes(result.status)){
          delete state.pendingTransfersV137[itemId];await saveStoreNow();
        }
        Toast.show(result.message||'Ответ не получен. Повторите передачу тому же игроку: предмет не будет выдан дважды.','err');
        return result;
      }
      const before=clone(state),beforeInventory=clone(token.combatInventoryV120||null),beforeGear=clone(token.npcGearV287||null);
      let remaining=job.qty;
      state.items=list(state.items).map(row=>{if(row.itemId!==itemId)return row;const taken=Math.min(row.qty,remaining);remaining-=taken;return{...row,qty:row.qty-taken};}).filter(row=>row.qty>0);
      if(token.npcId&&token.npcGearV287?.stackLoot?.[itemId]){
        const row=list(token.combatInventoryV120).find(r=>r.itemId===itemId);
        if(row)row.qty=Math.max(0,row.qty-job.qty);
        token.combatInventoryV120=list(token.combatInventoryV120).filter(r=>r.qty>0);
        delete token.npcGearV287.stackLoot[itemId];
      }
      if(job.copiesV287&&token.npcId){
        const ids=new Set(job.copiesV287.map(copy=>copy.id));
        for(const row of list(token.combatInventoryV120))for(let index=list(row.instancesV215).length-1;index>=0;index--)if(ids.has(row.instancesV215[index].id)){const slot=row.instancesV215[index].slot;if(slot)token.npcGearV287.equipmentSlots[slot]='';window.GRPGItemInstancesV215.remove(row,index);}
        token.combatInventoryV120=list(token.combatInventoryV120).filter(row=>row.qty>0);
        if(!token.combatInventoryV120.some(row=>row.itemId===token.weaponId))token.weaponId='';
        for(const id of ids){delete token.aberrationJams258?.[id];delete token.armorTriggers261?.[id];}
      }
      delete state.pendingTransfersV137[itemId];
      const completed=await saveStoreNow();
      if(!completed?.ok){token.lootStateV118=before;if(beforeInventory)token.combatInventoryV120=beforeInventory;if(beforeGear)token.npcGearV287=beforeGear;throw new Error('Передача подтверждена, но сцена не сохранена. Повторите передачу для завершения.');}
      appendCombatLog105(Combat.getRuntime(sceneId),`${App.state.users[playerId]?.displayName||playerId} получает ${equipmentItem105(itemId)?.name||itemId} ×${job.qty} при обыске ${token.name}.`);
      lootReveal252={id:job.operationId,sceneId,at:Date.now(),name:equipmentItem105(itemId)?.name||itemId,
        recipient:App.state.users[playerId]?.displayName||playerId,qty:job.qty,
        items:lootDetails258(job.aberrations,equipmentItem105(itemId))};
      queueStoreSave();broadcastScene104();
      if(Combat.getSceneIdForView()===sceneId){if(document.querySelector('[data-map-loot]'))showMapLoot();else showLootOverlay118(token);}
      Toast.show('Добыча передана в инвентарь.','ok');return result;
    }catch(error){Toast.show(String(error?.message||error),'err');return{ok:false,status:'error'};}
    finally{lootBusyV137.delete(key);}
  }
  function lootInventory(sceneId,tokenId,itemId,playerId,qty,rolls,received=false){
    const api=window.GRPGInventoryV113,menu=window.GRPGInventoryMenuV142,core=window.GRPGPlayerSyncCoreV135;
    const base=clone(sceneInventoryProfile(App.state.users[playerId]));
    let draft=normalizePlayerProfileV2(clone(App.state.users[playerId])),busy=false;
    const dialog=document.createElement('dialog');
    dialog.className='loot-inventory';
    dialog.oncancel=e=>{if(busy)e.preventDefault();};
    dialog.onclose=()=>dialog.remove();
    function draw(){
      const layout=api.layout(draft),check=received?{ok:true}:api.canAdd(draft,itemId,qty,rolls);
      let moving=null;
      dialog.innerHTML=`<h3>${html(draft.displayName||playerId)} · ${html(api.item(itemId).name)} ×${qty}</h3>
        <p>Ячейки ${layout.usedCells} / ${layout.total} · Вес ${layout.weight.toFixed(1)} / ${draft.carryWeightMax} кг</p>
        <div class="loot-columns"><div><b>Надето</b><section></section></div>
        <div><b>Инвентарь</b><div class="loot-grid"></div><section></section></div></div>
        <p role="status">${html(check.reason||(received?'Предмет получен. Можно изменить размещение.':'Перетащите предмет или выберите его и нажмите на ячейку.'))}</p>
        <footer><button class="ghost">${received?'Закрыть':'Отмена'}</button><button class="primary">${received?'Сохранить размещение':'Сохранить и передать'}</button></footer>`;
      const [worn,bag]=dialog.querySelectorAll('section');
      const [cancel,accept]=dialog.querySelectorAll('button');
      const error=e=>dialog.querySelector('p[role]').textContent=e.message;
      cancel.onclick=()=>dialog.close();
      accept.disabled=!check.ok;
      accept.onclick=async()=>{
        if(busy)return;
        busy=true;
        dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
        try{
          const user=App.state.users[playerId];
          if(!Combat.isDm()||!user||!activeMap193(sceneId)||!core.equal(base,sceneInventoryProfile(user))||
            (!received&&!list(lootHolder287(sceneId,tokenId)?.lootStateV118?.items).some(row=>row.itemId===itemId)))
            throw Error('Данные изменились. Откройте предмет повторно.');
          const patch=core.diff(base,sceneInventoryProfile(draft));
          if(Object.keys(patch).length){
            if(PlayerSync.shouldIsolateUsersFromSnapshot()){
              const saved=await PlayerSync.pushPlayerPatch(playerId,patch,{rerender:false,sceneInventorySync:true});
              if(!saved?.ok||saved.status==='disabled')throw Error(saved?.message||'Инвентарь не сохранён');
            }else{
              App.state.users[playerId]=normalizePlayerProfileV2({...user,...patch});
              PLAYER_TEMPLATES[playerId]=clone(App.state.users[playerId]);
              if((await App.writeLocalMirrors())?.ok===false){
                App.state.users[playerId]=user;PLAYER_TEMPLATES[playerId]=clone(user);
                throw Error('Инвентарь не сохранён');
              }
            }
            refreshSceneInventory();
          }
          dialog.close();
          if(received)return;
          const result=await transferLootV137(sceneId,tokenId,itemId,playerId);
          if(result?.ok&&Combat.getSceneIdForView()===sceneId)lootInventory(sceneId,tokenId,itemId,playerId,qty,rolls,true);
        }catch(e){busy=false;error(e);cancel.disabled=false;}
      };
      function row(parent,label,source){
        const line=document.createElement('div'),title=document.createElement('span');
        title.textContent=label;line.append(title);parent.append(line);
        function button(text,action){
          const b=document.createElement('button');b.className='secondary';b.textContent=text;
          b.onclick=()=>{try{action();}catch(e){error(e);}};line.append(b);
        }
        const change=target=>{
          draft=menu.change(draft,source,target,{...api,normalize:normalizePlayerProfileV2,accepts:api.slotAccepts});
          draw();
        };
        if(source.source==='slot'){
          if(source.itemId){
            button('Снять',()=>change(null));
            line.draggable=true;
            line.ondragstart=e=>{moving=source;e.dataTransfer.setData('text/plain',source.itemId);};
          }
          line.ondragover=e=>e.preventDefault();
          line.ondrop=e=>{
            e.preventDefault();
            if(!moving||busy)return;
            try{
              draft=menu.change(draft,moving,source,{...api,normalize:normalizePlayerProfileV2,accepts:api.slotAccepts});
              draw();
            }catch(err){error(err);}
          };
          return;
        }
        for(const target of menu.choices(draft,api.item(source.itemId),api.slotAccepts))button(target.label,()=>change(target));
        button('Удалить 1',()=>{
          const entry=draft.inventory.find(r=>r.itemId===source.itemId);
          if(entry.instancesV215?.[source.unitIndex]?.attachments?.length)throw Error('Сначала снимите модификации в профиле.');
          button('Подтвердить удаление',()=>{
            window.GRPGItemInstancesV215.remove(entry,source.unitIndex);
            if(!entry.qty)draft.inventory=draft.inventory.filter(r=>r!==entry);
            draft=normalizePlayerProfileV2(draft);draw();
          });
          line.querySelectorAll('button').forEach(b=>{if(b.textContent==='Удалить 1')b.disabled=true;});
        });
      }
      const slotRow=(slot,label,id,index=-1)=>row(worn,label+' · '+(id?api.item(id).name:'—'),{source:'slot',slot,index,itemId:id});
      for(const [slot,label] of Object.entries({primaryWeapon:'Основное',secondaryWeapon:'Вторичное',armor:'Броня',backpack:'Рюкзак'}))
        slotRow(slot,label,draft.equipmentSlots[slot]);
      list(draft.implantSlots).forEach((id,i)=>slotRow('implant','Имплант '+(i+1),id,i));
      const grid=dialog.querySelector('.loot-grid');
      grid.innerHTML=api.gridMarkup(draft);
      // The profile drag handlers write to the logged-in user. Only edit this recipient's draft.
      const tiles=grid.querySelectorAll('[data-inv113-drag-grid]');
      grid.querySelector('[data-inv113-grid]').removeAttribute('data-inv113-grid');
      function select(instance,tile){
        moving={source:'grid',itemId:instance.itemId,unitIndex:instance.unitIndex};
        tiles.forEach(t=>t.classList.toggle('picked',t===tile));
        bag.querySelector('[data-selection]')?.remove();
        row(bag,instance.item.name,moving);
        bag.lastElementChild.dataset.selection='';
      }
      tiles.forEach((tile,index)=>{
        const instance=layout.instances[index];
        for(const attr of ['data-inv113-drag-grid','data-entity','data-id'])tile.removeAttribute(attr);
        tile.tabIndex=0;
        tile.onclick=()=>select(instance,tile);
        tile.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(instance,tile);}};
        tile.ondragstart=e=>{select(instance,tile);e.dataTransfer.setData('text/plain',instance.itemId);};
        tile.ondragover=e=>e.preventDefault();
        tile.ondrop=e=>{e.preventDefault();place(instance.pos.y*5+instance.pos.x,instance);};
      });
      function place(index,swap){
        if(!moving||busy)return;
        try{
          const next=moving.source==='slot'
            ?menu.change(draft,moving,null,{...api,normalize:normalizePlayerProfileV2,accepts:api.slotAccepts}):clone(draft);
          const items=api.layout(next).instances;
          const instance=items.find(r=>r.itemId===moving.itemId&&(moving.source==='slot'||r.unitIndex===moving.unitIndex));
          if(!instance)throw Error('Предмет не помещается.');
          const x=index%5,y=Math.floor(index/5);
          const target=swap&&items.find(r=>r.itemId===swap.itemId&&r.unitIndex===swap.unitIndex);
          if(target&&moving.source==='slot')throw Error('Для снятия выберите свободное место.');
          const desired=obj=>obj===instance?{x,y}:obj===target?instance.pos:obj.pos;
          for(const obj of items){
            const entry=next.inventory.find(r=>r.itemId===obj.itemId);
            (entry.positions||=[])[obj.unitIndex]=desired(obj);
          }
          const after=api.layout(next);
          if(after.overflow.length||items.some((obj,i)=>{
            const pos=after.instances[i]?.pos,expected=desired(obj);
            return !pos||pos.x!==expected.x||pos.y!==expected.y;
          }))throw Error('Для предмета здесь не хватает свободных ячеек.');
          draft=next;draw();
        }catch(err){error(err);}
      }
      grid.querySelectorAll('.inventory-grid-cell-v1067').forEach((cell,index)=>{
        cell.onclick=()=>place(index);
        cell.ondragover=e=>e.preventDefault();
        cell.ondrop=e=>{e.preventDefault();place(index);};
      });
      for(const extra of [...layout.text,...layout.overflow]){
        row(bag,extra.item.name+' ×'+extra.qty,{source:'grid',itemId:extra.entry.itemId,unitIndex:extra.unitIndex||0});
      }
      const focus=layout.instances.findIndex(obj=>obj.itemId===itemId);
      if(tiles.length)select(layout.instances[Math.max(0,focus)],tiles[Math.max(0,focus)]);
    }
    draw();document.body.append(dialog);dialog.showModal();
  }
  function lootContextMenuV137(event,row){
    event.preventDefault();event.stopImmediatePropagation();
    if(!Combat.isDm())return;
    document.querySelector('.scene-loot-menu-v137')?.remove();
    const {lootSceneV137:sceneId,lootTokenV137:tokenId,lootItemV137:itemId}=row.dataset;
    const token=lootHolder287(sceneId,tokenId),job=token?.lootStateV118?.pendingTransfersV137?.[itemId];
    const qty=list(token?.lootStateV118?.items).filter(r=>r.itemId===itemId).reduce((sum,r)=>sum+r.qty,0);
    const rolls=list(token?.lootStateV118?.items).filter(row=>row.itemId===itemId)
      .flatMap(row=>list(row.aberrations));
    const players=job?[App.state.users[job.playerId]].filter(Boolean):scenePlayersV137(sceneId);
    const menu=document.createElement('div');menu.className='scene-context-v104 scene-loot-menu-v137';
    menu.innerHTML=`<b>${job?'Завершить передачу':'Передать игроку'} · ×${qty}</b>`;
    for(const player of players){
      const check=job?{ok:true}:window.GRPGInventoryV113.canAdd(player,itemId,qty,rolls),button=document.createElement('button');button.type='button';
      button.textContent=(player.displayName||player.name||player.id)+(check.ok?'':` — ${check.reason}`);button.title=check.reason||'Открыть инвентарь';
      button.addEventListener('click',event=>{event.preventDefault();event.stopImmediatePropagation();menu.remove();if(job)void transferLootV137(sceneId,tokenId,itemId,player.id);else lootInventory(sceneId,tokenId,itemId,player.id,qty,rolls);});menu.appendChild(button);
    }
    if(!players.length){const empty=document.createElement('span');empty.textContent='На сцене нет игроков.';menu.appendChild(empty);}
    document.body.appendChild(menu);
    menu.style.left=Math.max(8,Math.min(event.clientX,window.innerWidth-menu.offsetWidth-8))+'px';
    menu.style.top=Math.max(8,Math.min(event.clientY,window.innerHeight-menu.offsetHeight-8))+'px';
    setTimeout(()=>document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))menu.remove();},{once:true,capture:true}),0);
  }

  function closeLootOverlay118(){document.querySelector('.scene-loot-menu-v137')?.remove();document.querySelector('.scene-loot-overlay-v118')?.remove();}
  function rollLootCopy258(item,danger){
    return (window.GRPGItemInstancesV215.aberrationCategory(item)||window.GRPGItemInstancesV215.hasEnergyShield(item))?window.GRPGAberrationWeapons?.roll(danger,item)||null:null;
  }
  function lootDetails258(rolls,item){
    const groups=new Map();
    for(const entry of list(rolls)){
      const roll=window.GRPGItemInstancesV215.typeBonusDamage(entry,item);
      const rarity=roll?.rarity||'common';
      const effects=list(roll?.effects).map(id=>window.GRPGAberrationWeapons?.describe(id)).filter(Boolean);
      const presentation=window.GRPGAberrationPresentation.model({aberration252:roll}).effects;
      const key=JSON.stringify([rarity,presentation]),prior=groups.get(key);
      if(prior)prior.qty++;
      else groups.set(key,{rarity,effects,presentation,qty:1});
    }
    return [...groups.values()];
  }
  function showMapLoot(){
    if(!Combat.isDm()||!activeMap193())return;
    const fallen=list(Combat.getRuntime()?.tokens).filter(t=>t.npcId&&!t.playerId&&num(t.hpCurrent,1)<=0);
    for(const t of fallen)searchNpc118(t.id,true);
    if(fallen.length){queueStoreSave();broadcastScene104();Combat.render();}
    showLootOverlay118({name:'Добыча со всей карты'},fallen);
  }
  function lootRowsHtml(token){
    const state=token?.lootStateV118||{items:[]};
    const grouped=new Map();
    for(const row of list(state.items)){
      const group=grouped.get(row.itemId)||{qty:0,rolls:[]};
      group.qty+=row.qty;
      group.rolls.push(...list(row.aberrations));
      grouped.set(row.itemId,group);
    }
    const names={common:'Обычное',uncommon:'Необычное',rare:'Редкое',epic:'Эпическое',legendary:'Легендарное'};
    const rows=Array.from(grouped,([itemId,row])=>{
      const item=equipmentItem105(itemId);
      const details=lootDetails258(row.rolls,item).map(detail=>{
        const description=[names[detail.rarity],...detail.effects].join(' · ');
        return detail.presentation.length
          ?window.GRPGAberrationPresentation.markup({rarity:detail.rarity,effects:detail.presentation,qty:detail.qty})
          :`<small data-rarity="${html(detail.rarity)}">${html(description)}${detail.qty>1?` ×${detail.qty}`:''}</small>`;
      }).join('');
      return `<div class="scene-loot-result-row-v118" tabindex="0" role="button" title="Нажмите, чтобы передать игроку" data-loot-scene-v137="${html(Combat.getSceneIdForView())}" data-loot-token-v137="${html(token.id)}" data-loot-item-v137="${html(itemId)}">${item?.image?`<img src="${html(item.image)}" alt=""/>`:'<span>▣</span>'}<div><b>${html(item?.name||itemId)}</b>${details}</div><strong>×${row.qty}</strong></div>`;
    }).join('');
    return rows;
  }
  function showLootOverlay118(token,fallen=null){
    closeLootOverlay118();
    const rows=fallen?fallen.map(t=>{
      const items=lootRowsHtml(t);
      return items?`<b>${html(t.name)}</b>${items}`:'';
    }).join(''):lootRowsHtml(token);
    const overlay=document.createElement('div');overlay.className='scene-loot-overlay-v118';
    if(fallen)overlay.dataset.mapLoot='true';
    overlay.innerHTML=`<div class="scene-loot-window-v118"><div class="scene-loot-scan-v118"><i></i><span>ОБЫСК...</span></div><div class="scene-loot-results-v118"><div><span class="tiny-label">РЕЗУЛЬТАТ ОБЫСКА</span><h3>${html(token?.name||'NPC')}</h3></div><div class="small-note">Нажмите на предмет, чтобы передать его игроку на сцене.</div>${rows||'<div class="scene-loot-empty-v118">Ничего не найдено.</div>'}<button class="primary" type="button" data-scene-loot-close-v118>ЗАКРЫТЬ</button></div></div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(()=>overlay.classList.add('running'));setTimeout(()=>overlay.classList.add('complete'),780);
  }
  function searchNpc118(tokenId,batch=false){
    if(!activeMap193()){Toast.show('Обыск доступен на действующей карте','info');return;}
    const runtime=Combat.getRuntime(),token=lootHolder287(Combat.getSceneIdForView(),tokenId);if(!runtime||!token)return;
    if(!token.npcId){if(token.lootStateV118)showLootOverlay118(token);return;}
    if(num(token.hpCurrent,0)>0){Toast.show('Обыск доступен только для NPC с 0 HP','info');return;}
    if(!token.lootStateV118?.searched){
      ensureNpcGear287(token);
      const items=[];
      for(const row of list(token.combatInventoryV120)){
        const copies=list(row.instancesV215).filter(copy=>copy.lootGuaranteed);
        const qty=Math.min(row.qty,token.npcGearV287?.stackLoot?.[row.itemId]||0);
        if(copies.length)items.push({itemId:row.itemId,qty:copies.length,copiesV287:copies.map(window.GRPGAberrationInstances.snapshot),aberrations:copies.map(copy=>copy.aberration252||{rarity:'common',budget:0,effects:[]})});
        else if(qty>0)items.push({itemId:row.itemId,qty});
      }
      token.lootStateV118={searched:true,searchedAt:new Date().toISOString(),items};
      appendCombatLog105(runtime,`${token.name} обыскан. Найдено: ${items.length?items.map(row=>`${equipmentItem105(row.itemId)?.name||row.itemId} ×${row.qty}`).join(', '):'ничего'}.`);
      if(!batch){queueStoreSave();broadcastScene104();Combat.render();}
    }
    if(!batch)showLootOverlay118(token);
  }
  async function commitAttack105(targetId) {
    if(local.commandBusy191){Toast.show(operationReason191(),'info');return;}
    const scene = Combat.getScene(), runtime = Combat.getRuntime(), selectedAttacker = selectedToken104();
    const selectedTarget = list(runtime?.tokens).find(t => String(t.id) === String(targetId));
    if (!scene || !runtime || !selectedAttacker || !selectedTarget || selectedAttacker.id === selectedTarget.id) return;
    if(selectedTarget.dead229)return;
    if (!canCombatAct129(selectedAttacker)) { Toast.show('Сейчас не ход этого юнита или дрон не получил команду', 'info'); return; }
    if (actionSpent191(selectedAttacker)&&!selectedAttacker.burstStateV122) { Toast.show('Действие этого юнита уже потрачено', 'info'); return; }
    const selectedWeapon = weaponForToken105(selectedAttacker);
    if (!selectedWeapon) { Toast.show('У юнита не выбрано оружие', 'info'); return; }
    if(itemBrokenV138(selectedAttacker,selectedWeapon)){Toast.show('Выбранное оружие сломано','info');return;}
    if(heavyBlocked195(selectedAttacker)&&isHeavyWeapon129(selectedWeapon)){Toast.show('Травма 3-й степени не позволяет использовать тяжёлое оружие','info');return;}
    if(weaponMalfunction122(selectedAttacker,selectedWeapon)){Toast.show(jamState258(selectedAttacker,selectedWeapon)?.jammed?'Оружие заклинило. Перезарядите его.':'Оружие отказало. Сначала устраните отказ отдельным действием.','info');return;}
    const activeBurst=selectedAttacker.burstStateV122;
    let usedFinisher=activeBurst?.aberrationFinisher255===true;
    const hadHit=activeBurst?.aberrationHit258===true;
    const immuneTargets=list(activeBurst?.immuneTargets263).slice();
    const alreadyCritical=activeBurst?.aberrationCritical254===true,shotIndex=activeBurst&&String(activeBurst.weaponId)===String(selectedWeapon.id)?activeBurst.nextShot:1,maxShots=inBattle191()?(activeBurst?.maxShots||rapidFireShots122(selectedWeapon,selectedAttacker)):1,targetSwitches=Math.max(0,num(activeBurst?.targetSwitches))+(activeBurst?.lastTargetId&&String(activeBurst.lastTargetId)!==String(selectedTarget.id)?1:0),burstPenalty=window.GRPGCombatRulesV119.burstPenalty(shotIndex,targetSwitches,selectedAttacker.brace229?.weaponId===selectedWeapon.id);
    const from = centerOf(selectedAttacker), to = centerOf(selectedTarget), max = shotRange229(selectedAttacker,selectedWeapon), distance = window.GRPGUnitSizeV184.distance(selectedAttacker,selectedTarget);
    local.preview = makeRoutePreview104(to, true); refreshPreviewDom104();
    if (distance > Math.floor(max + 1e-6)) { Toast.show(`Цель вне дальности: ${hexLabel109(distance)} / ${hexLabel109(max)}`, 'info'); return; }
    const initialCover=coverBetween120(scene,from,to,selectedWeapon.weaponCategory!=='melee');
    if(initialCover.blocksAttack||sightSegmentBlocked105(scene, from, to, [selectedAttacker.id, selectedTarget.id])) { Toast.show('Прямая атака невозможна: между юнитами полное укрытие', 'info'); return; }
    const rules=window.GRPGCombatRulesV119;
    if(!rules){Toast.show('Модуль ручного расчёта боя не загружен','err');return;}
    // Validate ammunition before opening a transaction. An early return after
    // beginCombatTransaction120 used to leave the whole combat UI permanently busy.
    const initialMagazine=magazineState118(selectedAttacker,selectedWeapon),shotCost=ammoPerShot118(selectedWeapon);
    if(initialMagazine.size>0&&initialMagazine.loaded<shotCost){Toast.show(`Магазин пуст: ${initialMagazine.loaded} / ${initialMagazine.size}. Требуется перезарядка.`,'info');return;}
    const transaction=beginCombatTransaction120('attack',scene.id,selectedAttacker.id,[selectedTarget.id]);if(!transaction)return;
    try{
      await refreshEquipment311({event:'BeforeAttackCalculation',weapon:selectedWeapon,attacker:selectedAttacker,target:selectedTarget,firstShot:shotIndex===1,damageType:damageType202(selectedWeapon,loadedAmmo238(selectedAttacker,selectedWeapon),selectedAttacker)});
      let {attacker,target}=combatTransactionRefs120(transaction),weapon=weaponForToken105(attacker);
      const weaponAction312=shotIndex===1||!attacker.weaponAction312||attacker.weaponAction312.finished?startWeaponAction312(attacker,weapon,{mode:'weapon',source:'native'}):attacker.weaponAction312;
      beginShot312(attacker,weapon,weaponAction312,shotIndex,{targetSwitches});
      let magazine=magazineState118(attacker,weapon);
      const ammo=loadedAmmo238(attacker,weapon);
      const entity = entityForToken(attacker) || {};
      const temporaryModifiers=shotModifiers238(attacker,ammo);
      const attack = window.GRPGStatsV113?.weaponAttack?.(entity, weapon, { kind: attacker.npcId ? 'npc' : 'player', inCombat:true, damageType:damageType202(weapon,ammo,attacker), firstShot:shotIndex===1, temporaryModifiers });
      const operator=isControlledDevice200(attacker)?operatorForDrone129(attacker):null;
      expireAim229(attacker);
      if(attacker.aim229?.targetId!==target.id)attacker.aim229=null;
      const aimBonus=attacker.aim229?.bonus||0;
      const hitBonus = (operator?operatorIntelligence129(operator)+num(weapon.hitBonus):num(attack?.bonus??weapon.hitBonus,0))-checkPenalty199(operator||attacker)+burstPenalty+postureAttack229(target,weapon);
      const damageBonus=num(attack?.damageBonus,0),damageExpression=String(attack?.damage||weapon.damage||'1d6');
      let cover=initialCover,defense=incomingDefense119(target,weapon.weaponCategory||'light',cover,attackDamageType202(attacker,weapon));defense.defenseBonus+=postureDefense229(attacker,target,weapon)-checkPenalty199(target);const attackDisadvantage=longRangeDisadvantage229(attacker,target,weapon)||(cover.concealment&&!ignoresConcealment122(attacker,target))||injuryDisadvantage129(operator||attacker),defenseDisadvantage=injuryDisadvantage129(target);
      const declaredContext={attacker,target,caster:attacker,targets:[target],weapon,ammo,damageType:damageType202(weapon,ammo,attacker),sourceName:weapon.name||'Атака',firstShot:shotIndex===1},declaredState={damage:0,attackBonus:hitBonus,defenseBonus:defense.defenseBonus,effects:[]};
      await runAutomaticHooks119(attacker,'OnAttackDeclared',declaredContext,declaredState);await chooseReaction119('OnAttackDeclared',declaredContext,declaredState);
      ({attacker,target}=combatTransactionRefs120(transaction));weapon=weaponForToken105(attacker);if(!target||!weapon)throw new Error('Атака изменилась во время реакции на объявление');magazine=magazineState118(attacker,weapon);assertShotAmmo238(attacker,weapon,ammo);if(magazine.size>0&&magazine.loaded<shotCost)throw new Error('После объявления атаки оружие всё ещё не заряжено');
      if(String(weapon.id)!==String(selectedWeapon.id))throw Error('Выбранное оружие изменилось во время реакции');
      const shotDamageType=attackDamageType202(attacker,weapon);cover=attackCover287(attacker,weapon,validateShot197(attacker,target,weapon,scene));const updatedDefense=incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType);updatedDefense.defenseBonus+=postureDefense229(attacker,target,weapon)-checkPenalty199(target);declaredState.defenseBonus=num(declaredState.defenseBonus)-defense.defenseBonus+updatedDefense.defenseBonus;defense=updatedDefense;
      const entered=await requestAttackRolls119({attacker,target,weapon:{...weapon,damage:damageExpression},ammo,attackBonus:num(declaredState.attackBonus,hitBonus),defenseBonus:num(declaredState.defenseBonus,defense.defenseBonus),damageBonus,attackDisadvantage:longRangeDisadvantage229(attacker,target,weapon)||(cover.concealment&&!ignoresConcealment122(attacker,target))||injuryDisadvantage129(operator||attacker)||weaponDisadvantage229(attacker,weapon),defenseDisadvantage:injuryDisadvantage129(target),shotIndex,targetSwitches,burstPenalty,aimBonus,allowDeferAim:shotIndex<maxShots&&(magazine.size===0||magazine.loaded>=2*shotCost)});if(!entered)return;
      ({attacker,target}=combatTransactionRefs120(transaction));weapon=weaponForToken105(attacker);
      if(!target)throw new Error('Цель больше не находится на сцене');
      if(!weapon||String(weapon.id)!==String(selectedWeapon.id))throw new Error('Выбранное оружие изменилось во время атаки');
      assertShotAmmo238(attacker,weapon,ammo);
      cover=attackCover287(attacker,weapon,validateShot197(attacker,target,weapon,scene));
      const context={attacker,target,caster:attacker,targets:[target],weapon,ammo,damageType:shotDamageType,attackRoll:entered.attackRoll,defenseRoll:entered.defenseRoll,sourceName:weapon.name||'Атака'};
      const beforeState={damage:0,attackBonus:num(declaredState.attackBonus,hitBonus),defenseBonus:num(declaredState.defenseBonus,defense.defenseBonus),effects:declaredState.effects,cover312:declaredState.cover312};await runAutomaticHooks119(attacker,'BeforeAttackStart',{...context,damage:0,attackBonus:beforeState.attackBonus,defenseBonus:beforeState.defenseBonus},beforeState);await chooseReaction119('BeforeAttackStart',{...context,damage:0,attackBonus:beforeState.attackBonus,defenseBonus:beforeState.defenseBonus},beforeState);
      ({attacker,target}=combatTransactionRefs120(transaction));
      // Reactions can move the target. Revalidate before committing the shot and its costs.
      if(entered.attackRoll!==1)cover=attackCover287(attacker,weapon,validateShot197(attacker,target,weapon,scene));
      const rollDefense=incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType);rollDefense.defenseBonus+=postureDefense229(attacker,target,weapon)-checkPenalty199(target);beforeState.defenseBonus=num(beforeState.defenseBonus)-defense.defenseBonus+rollDefense.defenseBonus;settleCover312(beforeState,coverContext312(attacker,target,weapon));defense=rollDefense;
      assertShotAmmo238(attacker,weapon,ammo);const paymentMagazine312=magazineState118(attacker,weapon);if(paymentMagazine312.size>0&&paymentMagazine312.loaded<shotCost)throw Error('Патрон больше недоступен');
      attacker.actionUsed=true;
      if(entered.aimApplied229)attacker.aim229=null;
      const plannedContinuation=entered.attackRoll!==1&&shotIndex<maxShots&&(magazine.size===0||magazine.loaded-shotCost>=shotCost);
      attacker.burstStateV122=plannedContinuation?{weaponId:weapon.id,nextShot:shotIndex+1,maxShots,lastTargetId:String(target.id),targetSwitches,aberrationCritical254:alreadyCritical,aberrationFinisher255:usedFinisher,aberrationHit258:hadHit,immuneTargets263:immuneTargets}:null;if(!plannedContinuation)completeDroneModule129(attacker);
      if(magazine.size>0){const currentMagazine=magazineState118(attacker,weapon);if(currentMagazine.loaded<shotCost)throw new Error('Патроны были израсходованы другим действием');currentMagazine.loaded-=shotCost;writeMagazineState118(attacker,weapon,currentMagazine);magazine.loaded=currentMagazine.loaded;magazine.ammoTypeId=currentMagazine.ammoTypeId;}
      actualShot312(attacker,{target,ammoSpent:magazine.size>0?shotCost:0});
      if(entered.attackRoll===1)await applyWeaponFumble196(attacker,weapon);
      const result=await resolveAttackWithReactions312({attackRoll:entered.attackRoll,defenseRoll:entered.defenseRoll,attackBonus:num(beforeState.attackBonus,hitBonus)+num(entered.attackBonusDelta204),defenseBonus:num(beforeState.defenseBonus,defense.defenseBonus)+num(entered.defenseBonusDelta204),damageRoll:entered.damageRoll,damageBonus:damageBonus+num(entered.aimApplied229),criticalRange:shotIndex===1?weaponAberration254(attacker,weapon,'weapon-3'):0,criticalBonus:alreadyCritical?0:weaponAberration254(attacker,weapon,'weapon-4'),damageReduction:0}, {...context,attacker,target,weapon}, beforeState.effects, entered);
      context.defenseRoll=entered.defenseRoll;
      Object.assign(context,attackTotals119(result));
      const cancelled=cancelImmuneAttack263(target,weapon,result,immuneTargets);
      if(!cancelled&&jamOnHit258(attacker,weapon,result)){
        attacker.burstStateV122=null;completeDroneModule129(attacker);
      }
      if(!cancelled)meleeOutcome256(attacker,weapon,target,result,entered.damageRoll);
      if(!cancelled)await emit204('OnAttackResolved',attacker,{...context,hit:result.hit,critical:result.critical},beforeState);if(!result.hit&&!result.cancelled263)await emit204('OnMiss',attacker,{...context,hit:false});
      ({attacker,target}=combatTransactionRefs120(transaction));if(!target)throw new Error('Цель больше не находится на сцене');
      let hpChange={before:num(target.hpCurrent),after:num(target.hpCurrent),applied:0},finalDamage=result.damageApplied,absorptionV138={absorbed:0,applied:result.damageApplied};
      // Begin OnHit/BeforeDamage with the damage left after the entered roll,
      // critical additions and armor. The pre-attack state normally starts at
      // zero and previously caused every ordinary weapon hit to deal 0 damage.
      const primaryDamage=primaryShotDamage093(result,attacker,target,weapon,shotDamageType);
      const effectState={damage:primaryDamage,damagePartsV138:result.hit?[{amount:primaryDamage,absorptionSource:'all'}]:[],effects:beforeState.effects,weaponPenetration287:weaponAberration254(attacker,weapon,'weapon-59')};
      if(result.hit){
        if(shotIndex===1)elementalPacket287(attacker,weapon,effectState);
        if(!hadHit){
          if(attacker.burstStateV122)attacker.burstStateV122.aberrationHit258=true;
          await bonusDie258(attacker,weapon,effectState,shotDamageType);
          ({attacker,target}=combatTransactionRefs120(transaction));
          if(!target)throw new Error('Цель больше не находится на сцене');
        }
        let hitContext={...context,attacker,target,caster:attacker,targets:[target],hit:true,critical:result.critical,damage:effectState.damage};
        await runAutomaticHooks119(attacker,'OnHit',hitContext,effectState);await chooseReaction119('OnHit',{...hitContext,damage:effectState.damage},effectState);
        ({attacker,target}=combatTransactionRefs120(transaction));if(!target)throw new Error('Цель больше не находится на сцене');hitContext={...hitContext,attacker,target,caster:attacker,targets:[target]};
        await runAutomaticHooks119(target,'BeforeDamage',{...hitContext,damage:effectState.damage},effectState);await chooseReaction119('BeforeDamage',{...hitContext,damage:effectState.damage},effectState);
        ({attacker,target}=combatTransactionRefs120(transaction));if(!target)throw new Error('Цель больше не находится на сцене');
        if(!usedFinisher)usedFinisher=finisher255(attacker,weapon,target,effectState);
        const finalDefense=incomingDefense119(target,weapon.weaponCategory||'light',cover,shotDamageType);absorptionV138=applyAbsorptionV138(effectState,finalDefense,type=>incomingDefense119(target,weapon.weaponCategory||'light',cover,type));finalDamage=await damageStages312(target,effectState,absorptionV138,hitContext);if(result.defenseCritical)finalDamage=Math.floor(finalDamage/2);
        
        hpChange=await applyWeaponHit261(target,finalDamage,attacker,weapon,result,{damageType:shotDamageType,rawDamage:effectState.damage,absorbed:absorptionV138.absorbed,blastReduction093:absorptionV138});updatePlayerHp105(target);
        const afterContext={...hitContext,attacker,target,caster:attacker,targets:[target],damage:finalDamage};
        await runAutomaticHooks119(target,'OnTakeDamage',afterContext,effectState);await chooseReaction119('OnTakeDamage',afterContext,effectState);
        ({target}=combatTransactionRefs120(transaction));hpChange.after=num(target?.hpCurrent,hpChange.after);hpChange.applied=Math.max(0,hpChange.before-hpChange.after);if(target){updatePlayerHp105(target);}
      }
      ({attacker,target}=combatTransactionRefs120(transaction));
      if(result.hit&&!hadHit)await secondaryHit258(attacker,weapon,target,shotDamageType);
      ({attacker,target}=combatTransactionRefs120(transaction));
      if(!result.hit&&!cancelled&&attacker)recoil255(attacker,weapon);
      await emitShot238(attacker,{...context,attacker,target,hit:result.hit,critical:result.critical,cancelled263:cancelled},magazine.size>0?shotCost:0,effectState);
      ({attacker,target}=combatTransactionRefs120(transaction));magazine=magazineState118(attacker,weapon);
      const continues=!jamState258(attacker,weapon)?.jammed&&!result.fumble&&!itemBrokenV138(attacker,weapon)&&shotIndex<maxShots&&(magazine.size===0||magazine.loaded>=shotCost);
      if(!continues){attacker.aim229=null;await finishWeaponAction312(attacker,context);}
      if(continues){attacker.burstStateV122={weaponId:weapon.id,nextShot:shotIndex+1,maxShots,lastTargetId:String(target.id),targetSwitches,aberrationCritical254:alreadyCritical||result.critical,aberrationFinisher255:usedFinisher,aberrationHit258:hadHit||result.hit,immuneTargets263:immuneTargets};attacker.actionUsed=true;}else{attacker.burstStateV122=null;attacker.actionUsed=true;completeDroneModule129(attacker);}
      const attackRoll=`${result.attackDie}${result.attackBonus?` ${result.attackBonus>=0?'+':'−'} ${Math.abs(result.attackBonus)}`:''} = ${result.attackTotal}`;
      const defenseRoll=`${result.defenseDie}${result.defenseBonus?` ${result.defenseBonus>=0?'+':'−'} бонус ${Math.abs(result.defenseBonus)}`:''} = ${result.defenseTotal}`;
      const magazineText=magazine.size>0?`; магазин ${magazine.loaded} / ${magazine.size}`:'';
      const refs=combatTransactionRefs120(transaction);attacker=refs.attacker;target=refs.target;const runtimeNow=refs.runtime;
      const coverText=cover.assets.length?`; защита между юнитами «${cover.label}»${cover.armorBonus?` (+${cover.armorBonus})`:''}${cover.hardness?`, Твёрдость ${cover.hardness}`:''}${attackDisadvantage?', помеха':''}`:'';
      if(result.hit){const reductionText=absorptionV138.absorbed?`, заблокировано ${absorptionV138.absorbed}`:'';const criticalText=result.defenseCritical?' (натуральная 20 Активной брони)':'';appendCombatLog105(runtimeNow,`${attacker.name} атакует ${target.name} из «${weapon.name||'оружия'}» (${damageLabel202(shotDamageType)})${ammo?` патронами «${ammo.name||ammo.id}»`:''}: атака d20 ${attackRoll} против Активной брони ${defenseRoll} — попадание${result.critical?' (критическое попадание)':''}${result.defenseFumble?' (натуральная 1 Активной брони, +1 урон)':''}; основной урон ${result.damageApplied}, до Защиты ${effectState.damage}${reductionText}, итоговый урон ${finalDamage}${criticalText}; HP ${hpChange.before} → ${hpChange.after}${coverText}${magazineText}.`);}else if(!cancelled)appendCombatLog105(runtimeNow,`${attacker.name} атакует ${target.name} из «${weapon.name||'оружия'}» (${damageLabel202(shotDamageType)})${ammo?` патронами «${ammo.name||ammo.id}»`:''}: атака d20 ${attackRoll} против Активной брони ${defenseRoll} — промах${result.fumble?weapon.isUnarmedV122?' (натуральная 1: падение и потеря реакции)':' (натуральная 1: износ оружия и конец очереди)':''}${coverText}${magazineText}.`);
      local.preview={...local.preview,effect:result.hit?'shot':'miss',targetId:target.id,label:result.hit?`${weapon.name}: ${finalDamage} урона · HP ${hpChange.before} → ${hpChange.after}`:cancelled?'Попадание отменено бронёй':`${weapon.name}: промах · ${result.attackTotal} против ${result.defenseTotal}`};
      Combat.syncInitiative(scene.id,false);Combat.render();flushLuaEffects119(effectState);await checkpointCombat120(result.hit?'Сцена: атака и урон':'Сцена: атака',true);
      setTimeout(()=>{if(['shot','miss'].includes(local.preview?.effect)&&local.preview?.targetId===target.id){local.preview=null;refreshPreviewDom104();}},1100);
    }catch(error){operationFailure194(error);console.error('SCENE_ATTACK_V119_FAILED',error);Toast.show(String(error?.message||error),'err');}
    finally{finishCombatTransaction120(transaction);}
  }
  function consumeGrenade105(token,itemId){
    const owner=tokenInventoryOwner120(token),entity=owner.entity;if(!entity)return false;
    const row=list(owner.rows).find(v=>String(v?.itemId||'')===String(itemId));if(!row||num(row.qty,0)<=0)return false;
    window.GRPGItemInstancesV215.remove(row,row.qty-1);if(row.qty<=0)owner.set(owner.rows.filter(v=>v!==row));
    if(token?.playerId&&App.state?.users?.[token.playerId])App.state.users[token.playerId]=normalizePlayerProfileV2(entity);
    return true;
  }
  async function grenadeImpact229(attacker,point,scene){
    const help=helpFor229(attacker,'grenade'),bonus=abilityScore229(attacker,'dexterity')-checkPenalty199(attacker)+(help?.bonus||0);
    const roll=await combatModal119({rolls225:[{unit:attacker,type:'grenade',disadvantage:injuryDisadvantage129(attacker)}],title:'Бросок гранаты',subtitle:`d20 + (${bonus}) против 10${injuryDisadvantage129(attacker)?' · ПОМЕХА':''}`,body:'<label class="field">Физический d20<input class="input" type="number" min="1" max="20" name="grenadeRoll229"/></label><label><input type="checkbox" name="grenadeOverride229"/> Карточка гранаты задаёт другую проверку. ДМ уже определил точку взрыва.</label>',read:form=>({die:Number(form.elements.grenadeRoll229.value),override:form.elements.grenadeOverride229.checked}),rollValue225:value=>value.die,validate:value=>!value.override&&(value.die<1||value.die>20)?'Введите d20 от 1 до 20.':''});
    if(!roll)return null;
    if(roll.override)return point;
    consumeHelp229(attacker,'grenade',help);
    const total=roll.die+bonus,scatter=window.GRPGCombatRulesV119.grenadeScatter(roll.die,total);
    if(!scatter)return point;
    const start=nearestHexNode108(scene,point),directions=hexNeighbours108(scene,start);
    const target=await combatModal119({title:`Отклонение гранаты на ${scatter} гекс.`,subtitle:'ДМ определяет направление. Стрелка показывает первый гекс.',body:`<label class="field">Направление<select class="select" name="scatter229">${directions.map((node,i)=>`<option value="${i}">${node.x<start.x?'←':node.x>start.x?'→':''}${node.y<start.y?'↑':node.y>start.y?'↓':''}</option>`).join('')}</select></label>`,read:form=>directions[Number(form.elements.scatter229.value)]});
    if(!target)return null;
    const startAxial=hexAxial229(start),endAxial=hexAxial229(target);
    let impact=target;
    for(let step=2;step<=scatter;step++){
      const col=startAxial.q+(endAxial.q-startAxial.q)*step,axialRow=startAxial.r+(endAxial.r-startAxial.r)*step;
      const node=hexNode108(scene,col,axialRow+Math.floor(col/2));
      if(!node)break;
      impact=node;
    }
    return impact;
  }
  function hexAxial229(node){return {q:node.col,r:node.row-Math.floor(node.col/2)};}
  function blastReachesTarget093(scene,impact,target,radius){
    if(window.GRPGUnitSizeV184.distance(target,{x:impact.x,y:impact.y,w:0,h:0})>radius)return false;
    const center=centerOf(target);
    if(coverBetween120(scene,impact,center).blocksAttack||window.GRPGCombatVisionV225.elevationBlocksSight(scene,impact,center))return false;
    const geometry={tokens:[],moving:null,assets:list(scene.assets),zones:list(scene.templates)};
    const steps=Math.max(2,Math.ceil(dist(impact,center)/.08));
    for(let i=1;i<steps;i++){
      const t=i/steps,x=impact.x+(center.x-impact.x)*t,y=impact.y+(center.y-impact.y)*t;
      if(movementBlockedAt(scene,x,y,'',0,true,false,geometry))return false;
    }
    return true;
  }
  function coverAssets321(runtime=Combat.getRuntime()){
    const round=num(runtime?.round,1);return list(runtime?.tokens).filter(t=>t.cover321&&num(t.hpCurrent)>0&&round<t.cover321.expiresRound).map(t=>({id:t.id,name:t.name,x:t.x,y:t.y,w:t.w,h:t.h,rotation:0,coverType:'partial',coverArmorBonus:t.cover321.armorBonus,coverHardness:t.cover321.hardness,coverPenetrable:false}));
  }
  function expireCovers321(runtime=Combat.getRuntime()){
    if(!runtime)return;const round=num(runtime.round,1),gone=new Set(list(runtime.tokens).filter(t=>t.cover321&&(num(t.hpCurrent)<=0||round>=t.cover321.expiresRound)).map(t=>t.id));
    runtime.tokens=list(runtime.tokens).filter(t=>!gone.has(t.id));runtime.initiativeOrder=list(runtime.initiativeOrder).filter(id=>!gone.has(id));
  }
  function createCover321(spec,context){
    const runtime=Combat.getRuntime(),scene=Combat.getScene(),origin=spec.position||context.position;
    if(!origin)throw Error('CreateCoverSegments: нужна точка');
    expireCovers321(runtime);
    const size=hexMetrics107().tokenSize*.9,first=nearestHexNode108(scene,origin);
    const candidates=[first],seen=new Set([first.col+':'+first.row]);
    // Search the actual impact area, including the second ring when its center is occupied.
    for(let i=0;i<candidates.length;i++)for(const n of hexNeighbours108(scene,candidates[i])){
      const key=n.col+':'+n.row;
      if(!seen.has(key)&&hexDistancePoints109(scene,origin,n)<=num(spec.radius,2)){
        seen.add(key);candidates.push(n);
      }
    }
    const allowed=candidates.filter(n=>!movementBlockedAt(scene,n.x,n.y,'',size/2,true));
    const used=[];
    for(const n of allowed){
      if(used.length>=num(spec.count,2))break;
      if(used.length&&!hexNeighbours108(scene,used.at(-1)).some(p=>p.col===n.col&&p.row===n.row))continue;
      const token=normalizeCombatToken({id:makeId('cover'),type:'object',name:spec.name||'Укрытие',hpCurrent:spec.hp,hpMax:spec.hp,w:size,h:size,x:n.x-size/2,y:n.y-size/2,locked:true,visibleToPlayers:true,showNameToPlayers:true,sharesVisionWithPlayers:false,blockMovement:true,blockSight:false,armorClass:0,armorClassOverrideV120:true,defense:spec.hardness,defenseOverrideV120:true,moveRange:0,visionRange:0,color:spec.color,cover321:{armorBonus:spec.armorBonus,hardness:spec.hardness,expiresRound:num(runtime.round,1)+num(spec.durationRounds,2)}});
      token.image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="4" y="10" width="92" height="80" rx="8" fill="#292925" stroke="#d6ac68" stroke-width="5"/><path d="M20 25h60v12H20zm0 23h60v12H20zm0 23h60v12H20z" fill="#d6ac68"/></svg>');runtime.tokens.push(token);used.push(n);
    }
    appendCombatLog105(runtime,`${context.sourceName||'Lua'}: создано сегментов укрытия ${used.length}.`);return used;
  }
  async function prepareGrenade321(grenade,attacker,targets,position,eventId){
    if(!grenade.luaEnabled||!String(grenade.luaScript||'').trim())return null;
    const source={id:grenade.id,name:grenade.name,kind:'equipment',ownerToken:attacker,raw:grenade,script:grenade.luaScript,mode:'active',costMode204:'native'};
    const state={damage:0,effects:[]},meta=await resolvedAbilityMetadata125(source,grenade,attacker),context={caster:attacker,attacker,target:targets[0]||null,targets,position,weapon:grenade,ability:grenade,eventId204:eventId,scriptSource:source,sourceName:grenade.name,prepareOnly321:true,inputs:{},targetRequests:{}};
    const phase=await runInteractiveLuaHookV138(source,'OnAbilityPhaseStart',context,state);if(phase.cancelled)return false;
    const executed=await runInteractiveLuaHookV138(source,'OnAbilityExecuted',{...phase.context,eventId204:eventId+':executed'},state);if(executed.cancelled)return false;
    return{source,meta,phase,executed,state};
  }
  async function commitGrenade105(point){
    if(local.commandBusy191){Toast.show(operationReason191(),'info');return;}
    const scene=Combat.getScene(),runtime=Combat.getRuntime(),selectedAttacker=selectedToken104(),selectedGrenade=grenadeForToken105(selectedAttacker);
    if(!scene||!runtime||!selectedAttacker)return;
    if(!Combat.canActWithToken?.(selectedAttacker)){Toast.show('Сейчас не ход этого юнита','info');return;}
    if(!selectedGrenade){Toast.show('В инвентаре персонажа нет гранаты','info');return;}
    if(selectedAttacker.burstStateV122){Toast.show('Сначала завершите скорострельную очередь','info');return;}
    if(actionSpent191(selectedAttacker)){Toast.show('Действие этого юнита уже потрачено','info');return;}
    const preview=makeGrenadePreview105(point);if(!preview)return;
    if(preview.limited){local.preview=preview;refreshPreviewDom104();Toast.show('Точка броска вне дальности — граната не израсходована','info');return;}
    const rules=window.GRPGCombatRulesV119;
    if(!rules){Toast.show('Модуль ручного расчёта боя не загружен','err');return;}
    const impact=await grenadeImpact229(selectedAttacker,preview.end,scene);if(!impact)return;
    const radiusHexes=Math.max(0,num(preview.radiusHexes,grenadeRadiusCells105(selectedGrenade,scene))),targetIds=[];
    for(const target of list(runtime.tokens))if(blastReachesTarget093(scene,impact,target,radiusHexes))targetIds.push(String(target.id));
    const transaction=beginCombatTransaction120('grenade',scene.id,selectedAttacker.id,targetIds);if(!transaction)return;
    try{
      let refs=combatTransactionRefs120(transaction),attacker=refs.attacker,targets=refs.targets,grenade=grenadeForToken105(attacker);
      if(!grenade)throw new Error('Граната уже отсутствует в инвентаре');
      const declaredContext={attacker,caster:attacker,target:null,targets,weapon:grenade,damage:0,damageType:damageType202(grenade),hit:false,sourceName:grenade.name},declaredState={damage:0,effects:[]};await runAutomaticHooks119(attacker,'OnAttackDeclared',declaredContext,declaredState);await chooseReaction119('OnAttackDeclared',declaredContext,declaredState);
      const entered=!['','0'].includes(String(grenade.damage||'').trim())||num(grenade.damageBonus)>0?await requestDamageRoll119({title:`Граната: ${grenade.name} · ${damageLabel202(damageType202(grenade))}`,source:attacker,expression:String(grenade.damage||''),damageBonus:num(grenade.damageBonus,0),targets}):{damageRoll:0};if(!entered)return;
      const plan321=await prepareGrenade321(grenade,attacker,targets,impact,'grenade:'+transaction.id+':'+makeId('event'));if(plan321===false)return;
      refs=combatTransactionRefs120(transaction);attacker=refs.attacker;targets=refs.targets;grenade=grenadeForToken105(attacker);
      if(plan321)transaction.effectSnapshot321={runtime:clone(refs.runtime),scene:clone(refs.scene),users:clone(App.state.users)};
      if(!grenade||String(grenade.id)!==String(selectedGrenade.id)||!consumeGrenade105(attacker,selectedGrenade.id))throw new Error('Граната отсутствует в инвентаре персонажа');
      attacker.actionUsed=true;
      if(plan321){for(const execution of [plan321.phase,plan321.executed])await applyLuaCommands119(execution.result.commands,{...execution.context,prepareOnly321:false},plan321.state);if(['aura','persistent_area','toggle_aura'].includes(plan321.meta.behavior))await toggleOrCreateBehaviorThinker125(plan321.meta,plan321.source,plan321.executed.context);declaredState.effects.push(...plan321.state.effects);}
      delete transaction.effectSnapshot321;
      const rolledTotal=Math.max(0,Math.round(num(entered.damageRoll)+num(grenade.damageBonus,0))),affected=[],allEffects={effects:[]};
      const incomingCategory=damageType202(grenade),explosionId312=makeId('explosion');
      let beforeContext={explosion312:{id:explosionId312},attacker,caster:attacker,target:null,targets,weapon:grenade,damage:rolledTotal,damageType:incomingCategory,hit:true,sourceName:grenade.name};
      const preState={damage:rolledTotal,damagePartsV138:[{amount:rolledTotal,absorptionSource:'all'}],effects:declaredState.effects};await runAutomaticHooks119(attacker,'BeforeAttackStart',beforeContext,preState);await chooseReaction119('BeforeAttackStart',{...beforeContext,damage:preState.damage},preState);allEffects.effects=preState.effects;
      for(const targetId of transaction.targetIds){
        refs=combatTransactionRefs120(transaction);attacker=refs.attacker;const target=list(refs.runtime.tokens).find(row=>String(row.id)===String(targetId));if(!target)continue;
        if(!blastReachesTarget093(refs.scene,impact,target,radiusHexes))continue;
        const state={damage:preState.damage,damagePartsV138:clone(preState.damagePartsV138),absorptionRulesV138:clone(preState.absorptionRulesV138||{}),effects:allEffects.effects};let context={...beforeContext,explosion312:{id:explosionId312,packetId:explosionId312+':'+target.id,targetId:target.id},attacker,caster:attacker,target,targets:[target],damage:state.damage};
        await runAutomaticHooks119(attacker,'OnHit',context,state);await chooseReaction119('OnHit',{...context,damage:state.damage},state);
        refs=combatTransactionRefs120(transaction);const currentTarget=list(refs.runtime.tokens).find(row=>String(row.id)===String(targetId));if(!currentTarget)continue;attacker=refs.attacker;context={...context,attacker,caster:attacker,target:currentTarget,targets:[currentTarget]};
        await runAutomaticHooks119(currentTarget,'BeforeDamage',{...context,damage:state.damage},state);await chooseReaction119('BeforeDamage',{...context,damage:state.damage},state);
        refs=combatTransactionRefs120(transaction);const damageTarget=list(refs.runtime.tokens).find(row=>String(row.id)===String(targetId));if(!damageTarget||!blastReachesTarget093(refs.scene,impact,damageTarget,radiusHexes))continue;
        const defenseFor=type=>incomingDefense119(damageTarget,grenade.weaponCategory||'heavy',null,type);
        const reduced=applyAbsorptionV138(state,defenseFor(incomingCategory),defenseFor),finalDamage=await damageStages312(currentTarget,state,reduced,context);
        
        const hp=await applyHit199(damageTarget,finalDamage,grenade.name,refs.attacker,{defer:true,origin:impact,explosion312:context.explosion312,damageType:incomingCategory,rawDamage:state.damage,absorbed:reduced.absorbed,blastReduction093:reduced});updatePlayerHp105(damageTarget);
        context={...context,attacker:refs.attacker,caster:refs.attacker,target:damageTarget,targets:[damageTarget],damage:finalDamage};
        await runAutomaticHooks119(damageTarget,'OnTakeDamage',context,state);await chooseReaction119('OnTakeDamage',context,state);
        refs=combatTransactionRefs120(transaction);const finalTarget=list(refs.runtime.tokens).find(row=>String(row.id)===String(targetId));const after=num(finalTarget?.hpCurrent,hp.after),applied=Math.max(0,hp.before-after);if(finalTarget){updatePlayerHp105(finalTarget);}
        affected.push({name:finalTarget?.name||damageTarget.name,damage:applied,rawDamage:state.damage,finalDamage,absorbed:reduced.absorbed,before:hp.before,after});allEffects.effects=state.effects;
      }
      refs=combatTransactionRefs120(transaction);attacker=refs.attacker;attacker.actionUsed=true;
      const affectedText=affected.length?affected.map(row=>`${row.name}: до Защиты ${row.rawDamage}${row.absorbed?`, заблокировано ${row.absorbed}`:''}, итоговый урон ${row.finalDamage}, −${row.damage} HP (${row.before} → ${row.after})`).join('; '):'нет целей';
      appendCombatLog105(refs.runtime,`${attacker.name} бросает «${grenade.name}» (${damageLabel202(incomingCategory)}): введённый урон ${entered.damageRoll}${num(grenade.damageBonus)?` + ${num(grenade.damageBonus)} = ${rolledTotal}`:''}, радиус ${hexLabel109(radiusHexes)}. ${affectedText}.`);
      local.preview={...preview,end:impact,effect:'grenade',label:`${grenade.name}: базовый урон ${rolledTotal} · целей ${affected.length}`};
      Combat.syncInitiative(scene.id,false);Combat.render();flushLuaEffects119(allEffects);await checkpointCombat120('Сцена: граната и урон',true);
      setTimeout(()=>{if(local.preview?.effect==='grenade'){local.preview=null;refreshPreviewDom104();}},1300);
    }catch(error){if(transaction.effectSnapshot321){const saved=transaction.effectSnapshot321;Object.assign(Combat.getRuntime(transaction.sceneId),saved.runtime);Object.assign(COMBAT_SCENES[transaction.sceneId],saved.scene);App.state.users=saved.users;delete transaction.effectSnapshot321;}operationFailure194(error);console.error('SCENE_GRENADE_V119_FAILED',error);Toast.show(String(error?.message||error),'err');}
    finally{finishCombatTransaction120(transaction);}
  }
  function beginPan105(event,viewport){
    if(!viewport)return;
    const sceneId=Combat.getSceneIdForView?.()||Combat.getScene()?.id||'';
    const view=Combat.getViewState?.(sceneId)||{panX:0,panY:0};
    Combat.viewDragState={sceneId,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,panX:num(view.panX),panY:num(view.panY),moved:false};
    viewport.setPointerCapture?.(event.pointerId);
    viewport.classList.add('is-panning');
    local.draw={kind:'pan',pointerId:event.pointerId,viewport};
  }
  function startBoardPointer104(event){
    hover228=null;hoverResult228=null;
    if(recovery194||(operation194&&!operation194.executing))return;
    if(local.draw?.kind==='asset-transform')return;
    const stage=event.target.closest?.('#combat-stage'),viewport=event.target.closest?.('#combat-stage-viewport');if(!stage)return;const scene=Combat.getScene();if(!scene)return;
    if(local.lua119.pointPicker&&event.button===0){event.preventDefault();event.stopImmediatePropagation();const picker=local.lua119.pointPicker,point=nearestHexCenter107(scene,scenePointFromEvent(event,stage,scene)),caster=tokenById119(picker.casterId),distance=hexDistancePoints109(scene,centerOf(caster||{x:point.x,y:point.y,w:0,h:0}),point);if(distance>picker.castRange){Toast.show(`Точка вне дальности: ${hexLabel109(distance)} при максимуме ${hexLabel109(picker.castRange)}`,'info');return;}local.lua119.pointPicker=null;local.preview={kind:'grenade',sourceTokenId:picker.casterId,start:centerOf(caster||{x:point.x,y:point.y,w:0,h:0}),end:point,radius:Math.max(.08,picker.areaRadius*hexStepDistance109()),hexes:picker.castRange,label:`${picker.label}: точка выбрана`};refreshPreviewDom104();picker.resolve(point);return;}
    if(event.button===1||local.ui.action==='pan'||(local.spaceDown&&event.button===0)){event.preventDefault();beginPan105(event,viewport||stage.closest('#combat-stage-viewport'));return;}
    if(operation194)return;
    if(event.button!==0)return;const point=scenePointFromEvent(event,stage,scene),object=event.target.closest?.('[data-scene-kind-v104]');
    const assetHandle=event.target.closest?.('[data-asset-transform-v133]');
    if(assetHandle&&local.ui.action==='select'){
      const asset=list(scene.assets).find(a=>a.id===object?.dataset.sceneIdV104);
      if(asset&&!asset.locked){
        event.preventDefault();event.stopImmediatePropagation();
        local.draw={kind:'asset-transform',pointerId:event.pointerId,sceneId:scene.id,id:asset.id,
          mode:assetHandle.dataset.assetTransformV133,start:point,original:clone(asset),node:object};
        stage.setPointerCapture?.(event.pointerId);
      }
      return;
    }
    const resizeHandle=event.target.closest?.('[data-zone-resize-v107]');
    if(resizeHandle){const zone=list(scene.templates).find(z=>z.id===resizeHandle.dataset.zoneResizeV107);if(zone&&!zone.locked){event.preventDefault();event.stopPropagation();local.draw={kind:'zone-resize',pointerId:event.pointerId,id:zone.id,ox:num(zone.x),oy:num(zone.y),ow:Math.max(.2,num(zone.w,1)),oh:Math.max(.2,num(zone.h,1)),points:clone(zone.points||[])};stage.setPointerCapture?.(event.pointerId);}return;}
    if(local.ui.pendingPlacement){const p=local.ui.pendingPlacement;if(p.kind==='participant193'){void runCommand191(()=>placeParticipant193(p.entityId,point));return;}if(p.kind==='asset')placeLibraryAsset104(p.libraryId,point);else if(['player','npc','equipment-unit','fauna-unit'].includes(p.kind))void runCommand191(()=>placeUnit104(p.kind,p.entityId,point));else if(p.kind==='deploy-device-v129')void deployDeviceAt129(p,point);else if(p.kind==='zone')placeZone104(p.shape,point);return;}
    if(local.ui.action==='select'){
      if(object){Combat.selectedObject={kind:object.dataset.sceneKindV104,id:object.dataset.sceneIdV104};const sel=selectedObject104();if(sel&&!sel.obj.locked){local.draw={kind:'drag',pointerId:event.pointerId,start:point,objectKind:sel.kind,id:sel.obj.id,ox:num(sel.obj.x),oy:num(sel.obj.y),points:clone(sel.obj.points||[]),node:object,duplicateRequested:event.shiftKey&&sel.kind==='token',moved:false,sceneId:scene.id};stage.setPointerCapture?.(event.pointerId);}else Combat.render();}
      else{Combat.selectedObject=null;Combat.render();}return;
    }
    if(local.ui.action==='move'){event.preventDefault();event.stopImmediatePropagation();local.preview=makeRoutePreview104(point,false,object?.dataset.sceneKindV104==='token'?object.dataset.sceneIdV104:'');refreshPreviewDom104();commitMove104();return;}
    if(local.ui.action==='attack'){event.preventDefault();event.stopImmediatePropagation();const targetEl=object?.dataset.sceneKindV104==='token'?object:null;local.preview=makeRoutePreview104(targetEl?centerOf(list(Combat.getRuntime()?.tokens).find(t=>t.id===targetEl.dataset.sceneIdV104)||{x:point.x,y:point.y,w:0,h:0}):point,true);refreshPreviewDom104();if(targetEl)void commitAttack105(targetEl.dataset.sceneIdV104);return;}
    if(local.ui.action==='grenade'){event.preventDefault();event.stopImmediatePropagation();local.preview=makeGrenadePreview105(point);refreshPreviewDom104();void commitGrenade105(point);return;}
    if(['measure','circle','cone'].includes(local.ui.action)){const snapped=nearestHexCenter107(scene,point);local.draw={kind:local.ui.action,pointerId:event.pointerId,start:snapped};local.preview={kind:local.ui.action,start:snapped,end:snapped,hexes:0,radius:0,label:hexLabel109(0)};stage.setPointerCapture?.(event.pointerId);refreshPreviewDom104();return;}
    if(['wall','area','height'].includes(local.ui.action)){const kind=local.ui.action==='height'?'area':local.ui.action;local.draw={kind,elevation233:local.ui.action==='height'?local.ui.elevation233:undefined,pointerId:event.pointerId,points:[point],last:point};local.preview={kind,points:[point]};stage.setPointerCapture?.(event.pointerId);refreshPreviewDom104();}
  }
  let hover228=null,hoverFrame228=0,hoverResult228=null,hoverMirrorTimer228=0;
  function queueBoardHover228(event,stage,scene){
    if(!event.target.closest?.('#combat-stage-viewport')||operationReason191())return;
    hover228={stage,scene,action:local.ui.action,targetId:event.target.closest?.('[data-scene-kind-v104=token]')?.dataset.sceneIdV104||'',clientX:event.clientX,clientY:event.clientY};
    if(hoverFrame228)return;
    hoverFrame228=requestAnimationFrame(()=>{
      hoverFrame228=0;
      const pending=hover228;
      hover228=null;
      if(!pending||!pending.stage.isConnected||pending.scene!==Combat.getScene()
        ||pending.action!==local.ui.action||local.draw||local.lua119.pointPicker||operationReason191())return;
      const point=scenePointFromEvent(pending,pending.stage,pending.scene);
      const hex=nearestHexCenter107(pending.scene,point),token=selectedToken104();
      const previous=hoverResult228;
      if(pending.action!=='attack'&&previous?.stage===pending.stage&&previous.action===pending.action
        &&previous.token===token&&previous.targetId===pending.targetId&&previous.preview===local.preview&&previous.x===hex.x&&previous.y===hex.y)return;
      local.preview=pending.action==='grenade'?makeGrenadePreview105(point):makeRoutePreview104(point,pending.action==='attack',pending.targetId);
      hoverResult228={stage:pending.stage,action:pending.action,token,targetId:pending.targetId,preview:local.preview,x:hex.x,y:hex.y};
      const layer=pending.stage.querySelector('.scene-preview-layer-v104');
      if(layer)layer.innerHTML=previewMarkup(pending.scene);
      if(!hoverMirrorTimer228)hoverMirrorTimer228=setTimeout(()=>{hoverMirrorTimer228=0;broadcastScene104();},100);
    });
  }
  function moveBoardPointer104(event){
    const stage=document.getElementById('combat-stage'),scene=Combat.getScene();if(!stage||!scene)return;const d=local.draw;
    if(d?.kind==='pan'){Combat.updateViewDrag?.(event,d.viewport);return;}
    if(!d&&!local.lua119.pointPicker){
      if(['move','attack','grenade'].includes(local.ui.action))queueBoardHover228(event,stage,scene);
      return;
    }
    const point=scenePointFromEvent(event,stage,scene);
    if(local.lua119.pointPicker){const picker=local.lua119.pointPicker,caster=tokenById119(picker.casterId),snapped=nearestHexCenter107(scene,point),start=centerOf(caster||{x:snapped.x,y:snapped.y,w:0,h:0}),distance=hexDistancePoints109(scene,start,snapped);local.preview={kind:'grenade',sourceTokenId:picker.casterId,start,end:snapped,radius:Math.max(.08,picker.areaRadius*hexStepDistance109()),limited:distance>picker.castRange,label:`${picker.label}: ${hexLabel109(distance)} / ${hexLabel109(picker.castRange)}`};refreshPreviewDom104();return;}
    if(!d)return;
    if(d.kind==='asset-transform'){
      if(event.pointerId!==d.pointerId||scene.id!==d.sceneId)return;
      const asset=list(scene.assets).find(a=>a.id===d.id);if(!asset)return;
      Object.assign(asset,window.GRPGAssetTransformV133.transform(d.original,d.start,point,d.mode,event.shiftKey));
      d.node.style.left=`${asset.x/scene.width*100}%`;d.node.style.top=`${asset.y/scene.height*100}%`;
      d.node.style.width=`${asset.w/scene.width*100}%`;d.node.style.height=`${asset.h/scene.height*100}%`;
      d.node.style.transform=`rotate(${asset.rotation}deg)`;
      broadcastScene104();return;
    }
    if(d.kind==='drag'){
      if(event.pointerId!==d.pointerId||scene.id!==d.sceneId)return;
      let sel=selectedObject104();if(!sel)return;const dx=point.x-d.start.x,dy=point.y-d.start.y;
      if(!d.moved&&Math.hypot(dx,dy)<.08)return;
      if(!d.moved&&d.duplicateRequested){
        if(Object.keys(sel.obj.lootStateV118?.pendingTransfersV137||{}).length){Toast.show('Сначала завершите передачу добычи этого юнита.','info');return;}
        const copy=normalizeCombatToken({...clone(sel.obj),id:makeId('token')});
        if(copy.npcGearV287){const rekey=instance=>{instance.id=makeId('item');for(const mod of list(instance.attachments))rekey(mod.copy);};for(const row of list(copy.combatInventoryV120))for(const instance of list(row.instancesV215))rekey(instance);copy.lootStateV118={searched:false,items:[],pendingTransfersV137:{}};}
        Combat.getRuntime(scene.id).tokens.push(copy);d.originalId=sel.obj.id;d.id=copy.id;d.cloned=true;
        Combat.selectedObject={kind:'token',id:copy.id};sel={kind:'token',obj:copy};
        const node=d.node.cloneNode(true);node.dataset.sceneIdV104=copy.id;
        node.querySelectorAll('[data-scene-search-v118]').forEach(el=>el.dataset.sceneSearchV118=copy.id);
        d.node.parentNode.appendChild(node);d.node=node;
      }
      d.moved=true;
      if(sel.kind==='token'){const c=nearestHexCenter107(scene,{x:d.ox+(sel.obj.footprintV184?window.GRPGUnitSizeV184.info(sel.obj.unitSize).ox:num(sel.obj.w,1)/2)+dx,y:d.oy+(sel.obj.footprintV184?window.GRPGUnitSizeV184.info(sel.obj.unitSize).oy:num(sel.obj.h,1)/2)+dy});fitTokenToHex107(sel.obj,scene,c);}
      else{sel.obj.x=clamp104(d.ox+dx,0,Math.max(0,scene.width-num(sel.obj.w,1)));sel.obj.y=clamp104(d.oy+dy,0,Math.max(0,scene.height-num(sel.obj.h,1)));if(sel.kind==='zone'&&d.points?.length){const adx=sel.obj.x-d.ox,ady=sel.obj.y-d.oy;sel.obj.points=d.points.map(p=>({x:p.x+adx,y:p.y+ady}));}}
      if(d.node&&!['wall','polygon'].includes(sel.obj.shape)){d.node.style.left=`${sel.obj.x/scene.width*100}%`;d.node.style.top=`${sel.obj.y/scene.height*100}%`;}
      if(sel.kind==='zone'&&['wall','polygon'].includes(sel.obj.shape)){const vector=document.querySelector(`#combat-stage [data-scene-kind-v104="zone"][data-scene-id-v104="${CSS.escape(sel.obj.id)}"]`);vector?.setAttribute('points',sel.obj.points.map(p=>`${p.x},${p.y}`).join(' '));const handle=document.querySelector(`#combat-stage [data-zone-resize-v107="${CSS.escape(sel.obj.id)}"]`);if(handle){handle.style.left=`${(sel.obj.x+sel.obj.w)/scene.width*100}%`;handle.style.top=`${(sel.obj.y+sel.obj.h)/scene.height*100}%`;}}
      broadcastScene104();return;
    }
    if(d.kind==='zone-resize'){
      const zone=list(scene.templates).find(z=>z.id===d.id);if(!zone)return;const min=.25,newW=clamp104(point.x-d.ox,min,Math.max(min,scene.width-d.ox)),newH=clamp104(point.y-d.oy,min,Math.max(min,scene.height-d.oy));
      zone.w=newW;zone.h=newH;
      if(d.points?.length){const sx=newW/Math.max(.001,d.ow),sy=newH/Math.max(.001,d.oh);zone.points=d.points.map(p=>({x:d.ox+(p.x-d.ox)*sx,y:d.oy+(p.y-d.oy)*sy}));}
      const vector=document.querySelector(`#combat-stage [data-scene-kind-v104="zone"][data-scene-id-v104="${CSS.escape(zone.id)}"]`);if(vector&&zone.points?.length)vector.setAttribute('points',zone.points.map(p=>`${p.x},${p.y}`).join(' '));
      const node=document.querySelector(`#combat-stage .scene-zone-v104[data-scene-id-v104="${CSS.escape(zone.id)}"]`);if(node){node.style.width=`${zone.w/scene.width*100}%`;node.style.height=`${zone.h/scene.height*100}%`;}
      const handle=document.querySelector(`#combat-stage [data-zone-resize-v107="${CSS.escape(zone.id)}"]`);if(handle?.classList.contains('scene-zone-resize-absolute-v107')){handle.style.left=`${(zone.x+zone.w)/scene.width*100}%`;handle.style.top=`${(zone.y+zone.h)/scene.height*100}%`;}
      broadcastScene104();return;
    }
    if(['measure','circle','cone'].includes(d.kind)){const end=nearestHexCenter107(scene,point),hexes=hexDistancePoints109(scene,d.start,end),radius=hexes*hexStepDistance109();local.preview={kind:d.kind,start:d.start,end,hexes,radius,label:d.kind==='measure'?`Дистанция: ${hexLabel109(hexes)}`:`Радиус: ${hexLabel109(hexes)}`};refreshPreviewDom104();return;}
    if(['wall','area'].includes(d.kind) && dist(d.last,point)>.18){d.points.push(point);d.last=point;local.preview={kind:d.kind,points:d.points};refreshPreviewDom104();}
  }
  function endBoardPointer104(event){
    const d=local.draw;if(!d)return;
    if(event?.pointerId!=null&&event.pointerId!==d.pointerId)return;
    if(d.kind==='asset-transform'){
      if(event?.pointerId!=null&&event.pointerId!==d.pointerId)return;
      const scene=Combat.getScene(),asset=scene?.id===d.sceneId?list(scene.assets).find(a=>a.id===d.id):null;
      if(asset&&event?.type==='pointercancel')Object.assign(asset,d.original);
      local.draw=null;
      const stage=document.getElementById('combat-stage');
      if(stage?.hasPointerCapture?.(d.pointerId))stage.releasePointerCapture(d.pointerId);
      if(asset){if(event?.type!=='pointercancel')queueStoreSave();Combat.render();broadcastScene104();}
      return;
    }
    local.draw=null;
    if(d.kind==='pan'){Combat.endViewDrag?.();return;}
    if(d.kind==='drag'){
      if(event?.type==='pointercancel'){
        const runtime=Combat.getRuntime(d.sceneId);
        if(d.cloned){runtime.tokens=runtime.tokens.filter(t=>t.id!==d.id);Combat.selectedObject={kind:'token',id:d.originalId};}
        else{const sel=selectedObject104();if(sel){sel.obj.x=d.ox;sel.obj.y=d.oy;if(d.points?.length)sel.obj.points=clone(d.points);}}
      }else if(d.moved){
        const selected=selectedObject104();
        if(selected?.kind==='token'&&!d.cloned){
          const unit=selected.obj,destination={x:unit.x,y:unit.y};
          unit.x=d.ox;unit.y=d.oy;
          void runCommand191(()=>runOperation194('Принудительное перемещение',async()=>{
            const before=centerOf(unit);Object.assign(unit,destination);
            await positionEvents204(unit,before,'forced');
            await checkpointCombat120('Сдвиг участника',false);Combat.render();broadcastScene104();
          }));
        }else{if(d.cloned)Combat.syncInitiative(d.sceneId,false);queueStoreSave();}
      }
      Combat.render();broadcastScene104();return;
    }
    if(d.kind==='zone-resize'){queueStoreSave();Combat.render();broadcastScene104();return;}
    if(d.kind==='wall'&&d.points.length>1){const scene=Combat.getScene();const xs=d.points.map(p=>p.x),ys=d.points.map(p=>p.y);const zone=normalizeCombatTemplate({id:makeId('wall'),shape:'wall',name:'Стена',label:'',x:Math.min(...xs),y:Math.min(...ys),w:Math.max(.2,Math.max(...xs)-Math.min(...xs)),h:Math.max(.2,Math.max(...ys)-Math.min(...ys)),points:d.points,thickness:.18,color:'rgba(255,190,92,.75)',visibleToPlayers:false,blockSight:true,blockMovement:true});scene.templates.push(zone);Combat.selectedObject={kind:'zone',id:zone.id};local.preview=null;queueStoreSave();Combat.render();broadcastScene104();return;}
    if(d.kind==='area'&&d.points.length>2){const scene=Combat.getScene();const xs=d.points.map(p=>p.x),ys=d.points.map(p=>p.y);const zone=normalizeCombatTemplate({id:makeId('area'),shape:'polygon',name:d.elevation233==null?'Область':'Высота',label:'',elevation233:d.elevation233,x:Math.min(...xs),y:Math.min(...ys),w:Math.max(.2,Math.max(...xs)-Math.min(...xs)),h:Math.max(.2,Math.max(...ys)-Math.min(...ys)),points:d.points,color:d.elevation233==null?'rgba(255,190,92,.35)':'rgba(88,185,235,.28)',visibleToPlayers:d.elevation233==null,blockSight:false,blockMovement:false});scene.templates.push(zone);Combat.selectedObject={kind:'zone',id:zone.id};local.preview=null;if(d.elevation233!=null)local.ui.action='select';queueStoreSave();Combat.render();broadcastScene104();return;}
    refreshPreviewDom104();
  }

  function contextMenu104(event){
    const lootRow=event.target.closest?.("[data-loot-item-v137]");if(lootRow){lootContextMenuV137(event,lootRow);return;}
    const object=event.target.closest?.('[data-scene-kind-v104]');if(!object||!object.closest('#combat-stage'))return;event.preventDefault();Combat.selectedObject={kind:object.dataset.sceneKindV104,id:object.dataset.sceneIdV104};const sel=selectedObject104();if(!sel)return;closeContext104();const menu=document.createElement('div');menu.className='scene-context-v104';menu.style.left=`${event.clientX}px`;menu.style.top=`${event.clientY}px`;
    if(sel.kind==='token')menu.innerHTML=`<b>${html(sel.obj.name)}</b><label>HP <input type="number" data-context-hp-v104 value="${num(sel.obj.hpCurrent)}"/> / <input type="number" data-context-hpmax-v104 value="${num(sel.obj.hpMax,1)}"/></label><label>Инициатива <input type="number" data-context-init-v104 value="${num(sel.obj.initiative)}"/></label><button data-context-toggle-v104="visibleToPlayers" type="button">${sel.obj.visibleToPlayers!==false?'Скрыть от игроков':'Показать игрокам'}</button><button data-context-toggle-v104="sharesVisionWithPlayers" type="button">${sel.obj.sharesVisionWithPlayers?'Не давать обзор игрокам':'Даёт обзор игрокам'}</button><button data-context-toggle-v104="blockMovement" type="button">${sel.obj.blockMovement?'Не блокирует путь':'Блокирует путь'}</button><button data-context-delete-v104 type="button">Удалить</button>`;
    else menu.innerHTML=`<b>${html(sel.obj.name||sel.obj.label||'Объект')}</b><button data-context-toggle-v104="blockMovement" type="button">${sel.obj.blockMovement?'Не блокирует движение':'Блокирует движение'}</button><button data-context-toggle-v104="blockSight" type="button">${sel.obj.blockSight?'Просматривается насквозь':'Блокирует обзор'}</button><button data-context-toggle-v104="visibleToPlayers" type="button">${sel.obj.visibleToPlayers!==false?'Скрыть от игроков':'Показать игрокам'}</button><button data-context-delete-v104 type="button">Удалить</button>`;
    document.body.appendChild(menu);local.context=menu;
  }
  function closeContext104(){local.context?.remove();local.context=null;}

  function tokenNameVisibleToPlayers128(token){const entity=combatProfile(token)||(token.faunaId?Data.getFauna?.(token.faunaId):token.equipmentItemId?equipmentItem105(token.equipmentItemId):null);if(entity&&typeof entity.showNameToPlayers==='boolean')return entity.showNameToPlayers;return token?.showNameToPlayers!==false;}
  function previewVisibleToPlayers128(scene,runtime,preview){
    if(!preview)return false;const sourceId=String(preview.sourceTokenId||preview.movedTokenId||'');if(!sourceId)return true;
    const source=list(runtime?.tokens).find(token=>String(token.id)===sourceId);if(!source||source.hidden||source.visibleToPlayers===false)return false;
    if(scene.fogMode==='off'||scene.fogEnabled===false||source.playerId||source.sharesVisionWithPlayers)return true;
    const point=centerOf(source);return playerVisionSources112(scene,runtime).some(vision=>hexDistancePoints109(scene,vision.origin,point)<=vision.radius&&!sightSegmentBlocked105(scene,vision.origin,point,[vision.token.id,source.id]));
  }
  function buildCombatSnapshot104(sceneId=local.store?.publishedSceneId191){
    const scene=COMBAT_SCENES[sceneId];if(!scene)return null;const liveRuntime=Combat.getRuntime(scene.id)||{},runtime={round:liveRuntime.round,turnIndex:liveRuntime.turnIndex,initiativeOrder:liveRuntime.initiativeOrder};
    const step=hexStepDistance109();
    runtime.tokens=list(liveRuntime.tokens).map(t=>{
      const vision=tokenVisionCells(t,scene);
      // IPC serializes its arguments synchronously. Project only display fields.
      const {id,name,image,x,y,w,h,rotation,type,equipmentType,playerId,hidden,visibleToPlayers,sharesVisionWithPlayers,
        hpCurrent,hpMax,proneV122,unitSize,footprintV184,cover321,blockSight,blocksSight,blockVision}=t;
      return {id,name,image,x,y,w,h,rotation,type,equipmentType,playerId,hidden,visibleToPlayers,sharesVisionWithPlayers,
        hpCurrent,hpMax,proneV122,unitSize,footprintV184,cover321,blockSight,blocksSight,blockVision,color:factionColor(t),showNameToPlayers:tokenNameVisibleToPlayers128(t),droneShareVision225:droneShareVision225(t),resolvedVisionCells:vision,resolvedVisionRadius:vision*step};
    });
    runtime.playerCards227=list(liveRuntime.tokens).filter(token=>token.playerId&&!token.hidden&&token.visibleToPlayers!==false).map(token=>{
      const weapon=weaponForToken105(token),magazine=magazineState118(token,weapon),defense=incomingDefense119(token,'light'),movement=movementState198(token,scene);
      return{id:token.id,playerId:token.playerId,name:token.name,image:token.image||'',hpCurrent:num(token.hpCurrent),hpMax:Math.max(1,num(token.hpMax)),armorClass:defense.defenseBonus,defense:defense.damageReduction,movement:movement.remaining,action:!actionSpent191(token),reaction:reactionAvailable195(token),weapon:weapon?{name:weapon.name,image:weapon.image||weapon.imageLocal||(/^https?:\/\//i.test(weapon.imageStoragePath||'')?weapon.imageStoragePath:''),loaded:magazine.loaded,size:magazine.size}:null};
    });
    const current=list(liveRuntime.tokens).find(token=>token.id===liveRuntime.initiativeOrder?.[liveRuntime.turnIndex]);
    const angle=current?.playerId&&!current.hidden&&current.visibleToPlayers!==false&&inBattle191(scene)?scene.playerSides231?.[current.playerId]:0;
    runtime.playerDisplayAngle231=[90,180,270].includes(angle)?angle:0;
    const displayScene={...scene};delete displayScene.playerSides231;displayScene.showInitiativeToPlayers=inBattle191(scene);displayScene.assets=[...list(displayScene.assets),...coverAssets321(liveRuntime).map(a=>({...a,visibleToPlayers:true,opacity:0,color:'#d6ac68'}))];displayScene.templates=[...list(displayScene.templates),...thinkerZoneModels125(liveRuntime,scene).filter(row=>row.visibleToPlayers!==false)];
    const preview=Combat.getScene()?.id===scene.id&&previewVisibleToPlayers128(scene,liveRuntime,local.preview)?clone(local.preview):null;
    const shots=recentShots247.filter(shot=>shot.sceneId===scene.id&&Date.now()-shot.at<shot.duration+1500&&previewVisibleToPlayers128(scene,liveRuntime,shot)
      &&(!shot.targetTokenId||previewVisibleToPlayers128(scene,liveRuntime,{sourceTokenId:shot.targetTokenId})));
    return {version:4,scene:displayScene,runtime,preview,shots,lootReveal:lootReveal252?.sceneId===scene.id&&Date.now()-lootReveal252.at<16000?lootReveal252:null,sentAt:new Date().toISOString()};
  }
  // The local mirror is allowed to hold the full scene. The network receives
  // a separate projection with no local journal, hidden actors or sight blockers.
  function publicConditions(token){
    if(token.dead229)return ['Погиб'];
    const flags=token.conditionsV138||{};
    const labels={prone:'Лежит',stunned:'Оглушён',grappled:'Захвачен',unconscious:'Без сознания',dying:'Умирает',stabilized:'Стабилизирован',handsBusy:'Руки заняты'};
    return Object.keys(labels).filter(key=>flags[key]||(key==='prone'&&token.proneV122)).map(key=>labels[key]);
  }
  function buildWebBattleFrame(sceneId){
    const scene=COMBAT_SCENES[sceneId];
    if(!scene)return null;
    const runtime=Combat.getRuntime(scene.id);
    const fogMode=scene.fogEnabled===false?'off':scene.fogMode;
    const sources=fogMode==='off'?[]:playerVisionSources112(scene,runtime);
    const blockers=fogMode==='off'?null:sightBlockers105(scene,runtime),readBlockers=()=>blockers;
    const visibleCells=fogMode!=='cover'?[]:visibleHexCells112(scene,runtime,sources,readBlockers).map(({x,y})=>({x,y}));
    const visible=(point,id)=>fogMode==='off'||sources.some(source=>
      hexDistancePoints109(scene,source.origin,point)<=source.radius&&!sightSegmentBlocked105(scene,source.origin,point,[source.token.id,id],readBlockers));
    const visibleTokens=list(runtime.tokens).filter(token=>!token.hidden&&token.visibleToPlayers!==false&&
      (token.playerId||token.sharesVisionWithPlayers||window.GRPGUnitSizeV184.cells(token).some(point=>visible(point,token.id))));
    const ids=new Set(visibleTokens.map(token=>token.id));
    const combat=inBattle191(scene),showNames=scene.showTokenNames322!==false;
    const currentId=combat?list(runtime.initiativeOrder)[runtime.turnIndex]:'';
    const tokens=visibleTokens.map(token=>({
      id:token.id,name:showNames&&tokenNameVisibleToPlayers128(token)?token.name:'',
      states:publicConditions(token),
      image:token.image||'',color:factionColor(token),x:token.x,y:token.y,w:token.w,h:token.h,unitSize:token.unitSize,
      footprintV184:token.footprintV184===true,rotation:token.rotation,prone:token.proneV122===true,
      player:Boolean(token.playerId),...(token.playerId?{hp:num(token.hpCurrent),maxHp:Math.max(1,num(token.hpMax,1))}:{})
    }));
    const assets=list(scene.assets).filter(asset=>asset.visibleToPlayers!==false&&visible(centerOf(asset),asset.id))
      .map(({id,x,y,w,h,rotation,opacity,image})=>({id,x,y,w,h,rotation,opacity,image}));
    const zones=[...list(scene.templates),...thinkerZoneModels125(runtime,scene)].filter(zone=>
      zone.visibleToPlayers!==false&&(list(zone.points).length?zone.points.every(point=>visible(point,zone.id)):visible(centerOf(zone),zone.id)))
      .map(({id,x,y,w,h,points,shape,color,rotation})=>({id,x,y,w,h,points:list(points).map(p=>({x:p.x,y:p.y})),shape,color,rotation}));
    return {
      scene:{id:scene.id,name:scene.name,width:scene.width,height:scene.height,fogMode,mode:combat?'combat':'standard',
        backgroundColor:scene.backgroundColor,backgroundImage:scene.backgroundImage,assets,zones},
      runtime:{tokens,round:Math.max(1,num(runtime.round,1)),
        currentId:ids.has(currentId)?currentId:null,hiddenTurn:Boolean(currentId&&!ids.has(currentId)),
        initiative:combat&&scene.showWebOrder!==false?list(runtime.initiativeOrder).filter(id=>ids.has(id)):[]},
      visibleCells
    };
  }
  function updateWebBattleControl(){
    for(const button of document.querySelectorAll('[data-battle-live-toggle]')){
      button.textContent=webBattle?.current?'ОСТАНОВИТЬ САЙТ':'ПОКАЗАТЬ НА САЙТЕ';
      button.disabled=Boolean(webBattle?.current?.stopping);
      button.title=webBattle?.status||'Трансляция для игроков кампании';
    }
    for(const node of document.querySelectorAll('[data-battle-live-status]')){
      node.textContent=webBattle?.status||'';
      node.hidden=!webBattle?.status;
    }
  }
  const webBattle=window.GRPGCombatLivePublisher?.(
    (token,data)=>measureDiagnostic('combat.webRequest',()=>window.electronAPI.playerAuthV212({action:'battle-live/publish',token,data})),updateWebBattleControl
  );
  function webBattleCampaign(){
    return String(App.activeCampaignId||Sync.config?.campaignId||'main');
  }
  function renderWebBattleControl(){
    return '<button class="secondary" type="button" data-battle-live-toggle>ПОКАЗАТЬ НА САЙТЕ</button><small class="scene-live-status" role="status" data-battle-live-status hidden></small>';
  }
  function publishWebBattleStep(){
    try{queueWebBattleStep();}catch(error){console.warn('SCENE_WEB_BATTLE_FRAME_FAILED',error);}
  }
  function queueWebBattleStep(){
    const current=webBattle?.current;
    if(!current||current.stopping)return;
    if(!Combat.isDm()||current.token!==playerSessionV212||current.campaign!==webBattleCampaign()){
      webBattle.stop();return;
    }
    const sceneId=current.followActiveMap?local.store?.session193?.activeMapId||current.sceneId:current.sceneId;
    const frame=measureDiagnostic('combat.webProjection',()=>buildWebBattleFrame(sceneId));
    if(frame)measureDiagnostic('combat.webQueue',()=>webBattle.add(frame));else webBattle.stop();
  }
  function toggleWebBattle(){
    if(webBattle?.current){webBattle.stop();return;}
    const scene=Combat.getScene();
    if(!scene||!Combat.isDm())return;
    if(!webBattle||!window.electronAPI?.playerAuthV212||!Sync.config?.enabled||!playerSessionV212){
      Toast.show('Для трансляции войдите как ДМ с настроенной синхронизацией PocketBase','info');return;
    }
    try{
      webBattle.start(scene.id,webBattleCampaign(),playerSessionV212,buildWebBattleFrame(scene.id));
      webBattle.current.followActiveMap=activeMap193(scene.id);
    }catch(error){Toast.show(error?.message||'Карта недоступна для трансляции','err');}
  }
  Combat.broadcastPlayerDisplayMirror = function(){
    if(!this.isDm()||!this.displayWindowOpen||!window.electronAPI?.updatePlayerDisplayView)return;
    const id=local.store?.publishedSceneId191||'',scene=COMBAT_SCENES[id];
    if(UI.activeModuleId!=='combat'&&local.lastPublished191){return;}
    const payload={mode:'combat',eraTheme:document.documentElement?.dataset?.eraTheme||'technological',graphicsMode:document.documentElement?.dataset?.graphicsMode==='lite'?'lite':'full',activeSceneId:scene?.id||'',cameraByScene:clone(local.cameraRuntime||{}),combatSnapshot:scene?measureDiagnostic('combat.mirrorProjection',()=>withLuaEquipmentCatalog(()=>buildCombatSnapshot104(id))):null,activeRegionMapId:'',updatedAt:new Date().toISOString()};
    local.lastPublished191=payload;
    measureDiagnostic('combat.mirrorSend',()=>{window.electronAPI.updatePlayerDisplayView(payload).catch(()=>{});});
  };
  Combat.publishToPlayers191=async function(){
    const scene=this.getScene();if(!scene||!this.isDm())return;
    local.store.publishedSceneId191=scene.id;queueStoreSave();this.broadcastPlayerDisplayMirror();audioApi()?.startAmbient?.(scene.id);await saveStoreNow();
  };
  function broadcastScene104(){if(local.broadcastRaf)return;local.broadcastRaf=requestAnimationFrame(()=>{local.broadcastRaf=0;measureDiagnostic('combat.secondScreen',()=>Combat.broadcastPlayerDisplayMirror?.());});}

  async function exportArchive104(){
    const api=audioApi(),audioLibrary=clone(api?.state||{});
    list(audioLibrary?.sections).forEach(section=>list(section.sounds).forEach(sound=>{if(sound.file){sound.url=sound.file;sound.file=sound.file;}}));
    const payload={store:collectStoreFromRuntime(),audioLibrary,audioAmbient:clone(api?.state?.sceneAmbient||{})};
    if(window.electronAPI?.exportCombatArchive){const res=await window.electronAPI.exportCombatArchive(payload);if(res?.ok)Toast.show('Архив сцен, ассетов и звуков сохранён','ok');else if(!res?.canceled)Toast.show(`Экспорт не выполнен: ${res?.message||'unknown'}`,'err');return;}
    const blob=new Blob([JSON.stringify({format:'GRPGI_SCENE_ARCHIVE',version:2,payload},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='GRPGI-scenes.grpgscene';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  async function importArchive104(){
    let payload=null;
    if(window.electronAPI?.importCombatArchive){const res=await window.electronAPI.importCombatArchive();if(!res?.ok){if(!res?.canceled)Toast.show(`Импорт не выполнен: ${res?.message||'unknown'}`,'err');return;}payload=res.payload;}
    else payload=await new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept='.grpgscene,.json,application/json';input.onchange=async()=>{try{const parsed=JSON.parse(await input.files[0].text());resolve(parsed?.payload||parsed);}catch{resolve(null);}};input.click();});
    if(!payload)return;const incoming=normalizeStore(payload.store||payload);local.store=incoming;applyStore(incoming);const api=audioApi();if(payload.audioLibrary&&api){api.stopAll?.();const lib=clone(payload.audioLibrary);lib.sections=list(lib.sections).map(section=>({id:String(section.id||makeId('sound_section')),name:String(section.name||'Общее'),sounds:list(section.sounds).map(sound=>({id:String(sound.id||makeId('sound')),name:String(sound.name||'Звук'),url:String(sound.url||sound.file||''),file:String(sound.file||sound.url||''),createdAt:sound.createdAt||new Date().toISOString()})).filter(sound=>sound.url)}));if(!lib.sections.length)lib.sections=[{id:'general',name:'Общее',sounds:[]}];lib.sceneAmbient=lib.sceneAmbient&&typeof lib.sceneAmbient==='object'?lib.sceneAmbient:{};lib.sceneAmbientSections=lib.sceneAmbientSections&&typeof lib.sceneAmbientSections==='object'?lib.sceneAmbientSections:{};api.state=lib;api.save();}else if(payload.audioAmbient&&api){api.state.sceneAmbient={...api.state.sceneAmbient,...payload.audioAmbient};api.save();}local.loaded=true;await saveStoreNow();Combat.render();broadcastScene104();Toast.show('Архив сцен, ассетов и звуков импортирован','ok');
  }

  // Ambient v1.0.107: a scene may use one looping track or a whole section playlist.
  const api=audioApi();
  if(api){
    api.state.sceneAmbient=api.state.sceneAmbient&&typeof api.state.sceneAmbient==='object'?api.state.sceneAmbient:{};
    api.state.sceneAmbientSections=api.state.sceneAmbientSections&&typeof api.state.sceneAmbientSections==='object'?api.state.sceneAmbientSections:{};
    api._sectionAmbientState=api._sectionAmbientState||null;
    api._stopAmbientNode107=function(){
      if(this.ambientNode){try{this.ambientNode.onended=null;this.ambientNode.pause();this.ambientNode.currentTime=0;}catch{}}
      this.ambientNode=null;this.ambientKey='';this._sectionAmbientState=null;
    };
    api.stopAmbient=function(sceneId=''){
      const sid=String(sceneId||((UI.activeModuleId==='combat'&&Combat.getSceneIdForView?.())||'')).trim();
      if(sid){delete this.state.sceneAmbient[sid];delete this.state.sceneAmbientSections[sid];this.save();}
      if(!sid||local.store?.publishedSceneId191===sid)this._stopAmbientNode107();
    };
    api.stopAll=function(){if(local.hidingEditor191)return;this.stopSounds?.();this._stopAmbientNode107();};
    api.setAmbient=function(sceneId,soundId){
      const sid=String(sceneId||'').trim(),sound=String(soundId||'').trim();if(!sid)return;
      const same=this.state.sceneAmbient?.[sid]===sound&&!this.state.sceneAmbientSections?.[sid];
      if(!sound||same){this.stopAmbient(sid);Combat.render();return;}
      delete this.state.sceneAmbientSections[sid];this.state.sceneAmbient[sid]=sound;this.save();if(local.store?.publishedSceneId191===sid)this.startAmbient(sid,{restart:true});Combat.render();
    };
    api.setSectionAmbient=function(sceneId,sectionId,mode='sequential'){
      const sid=String(sceneId||'').trim(),section=this.sections.find(s=>s.id===String(sectionId||''));mode=mode==='random'?'random':'sequential';if(!sid||!section)return;
      const current=this.state.sceneAmbientSections?.[sid],same=current?.sectionId===section.id&&current?.mode===mode;
      if(same){this.stopAmbient(sid);Combat.render();return;}
      delete this.state.sceneAmbient[sid];this.state.sceneAmbientSections[sid]={sectionId:section.id,mode};if(local.store?.publishedSceneId191===sid)this._sectionAmbientState=null;this.save();if(local.store?.publishedSceneId191===sid)this.startAmbient(sid,{restart:true});Combat.render();
    };
    const deleteSectionBase107=api.deleteSection.bind(api);
    api.deleteSection=function(sectionId){
      const sid=String(sectionId||'');
      for(const [sceneId,cfg] of Object.entries(this.state.sceneAmbientSections||{})){if(cfg?.sectionId===sid)delete this.state.sceneAmbientSections[sceneId];}
      if(this._sectionAmbientState?.sectionId===sid)this._stopAmbientNode107();
      const result=deleteSectionBase107(sid);this.save();return result;
    };
    api._playSectionAmbient107=function(sceneId,sectionId,mode='sequential',index=0){
      const section=this.sections.find(s=>s.id===sectionId),sounds=list(section?.sounds).filter(s=>s?.url);if(!section||!sounds.length){this.stopAmbient(sceneId);return;}
      let nextIndex=index;
      if(mode==='random'){if(sounds.length>1){let candidate=Math.floor(Math.random()*sounds.length);if(this._sectionAmbientState?.index===candidate)candidate=(candidate+1)%sounds.length;nextIndex=candidate;}else nextIndex=0;}
      else nextIndex=((index%sounds.length)+sounds.length)%sounds.length;
      const sound=sounds[nextIndex],key=`${sceneId}:section:${sectionId}:${mode}:${sound.id}`;
      this._stopAmbientNode107();
      try{AudioManager.stopAmbient?.();const audio=new Audio(sound.url);audio.loop=false;audio.volume=.34;audio.preload='auto';this.ambientNode=audio;this.ambientKey=key;this._sectionAmbientState={sceneId,sectionId,mode,index:nextIndex};audio.onended=()=>{const cfg=this.state.sceneAmbientSections?.[sceneId];if(!cfg||cfg.sectionId!==sectionId||cfg.mode!==mode)return;this._playSectionAmbient107(sceneId,sectionId,mode,mode==='random'?nextIndex:nextIndex+1);};audio.play().catch(()=>{});}catch{}
    };
    api.startAmbient=function(sceneId,options={}){
      const sid=String(sceneId||'').trim(),cfg=this.state.sceneAmbientSections?.[sid];
      if(cfg?.sectionId){const keyPrefix=`${sid}:section:${cfg.sectionId}:${cfg.mode||'sequential'}:`;if(!options.restart&&this.ambientNode&&String(this.ambientKey||'').startsWith(keyPrefix))return;this._playSectionAmbient107(sid,cfg.sectionId,cfg.mode,0);return;}
      const soundId=String(this.state.sceneAmbient?.[sid]||'');
      if(!soundId){this._stopAmbientNode107();return;}
      const found=this.findSound(soundId);if(!found?.sound?.url){delete this.state.sceneAmbient[sid];this.save();this._stopAmbientNode107();return;}
      const key=`${sid}:sound:${soundId}`;if(!options.restart&&this.ambientNode&&this.ambientKey===key)return;
      this._stopAmbientNode107();
      try{AudioManager.stopAmbient?.();const audio=new Audio(found.sound.url);audio.loop=true;audio.volume=.34;audio.preload='auto';this.ambientNode=audio;this.ambientKey=key;audio.play().catch(()=>{});}catch{}
    };
  }

  // v1.0.108 combat stability mode: scenes are local-first and network/UI background work is suspended for the session.
  const syncCheckBefore108=Sync?.checkForRemoteUpdates?.bind(Sync),syncPushBefore108=Sync?.pushCurrentSnapshot?.bind(Sync),playerPullBefore108=PlayerSync?.pullUpdates?.bind(PlayerSync);
  const syncStartPollingBefore108=Sync?.startPolling?.bind(Sync),playerStartPollingBefore108=PlayerSync?.startPolling?.bind(PlayerSync),chatStartPollingBefore108=ChatSync?.startPolling?.bind(ChatSync),chatRealtimeBefore108=ChatSync?.initRealtimeBridge?.bind(ChatSync),worldScheduleBefore108=Sync?.scheduleWorldSnapshotPullV1015?.bind(Sync);
  const appSaveBefore108=App?.saveState?.bind(App);
  function enterCombatStability108(){
    if(local.stability.active)return;
    local.stability.generation=Math.max(0,num(local.stability.generation,0))+1;
    // Rehydrate App.state from the dedicated local store before any render or WC
    // source refresh. App.state itself deliberately does not persist combat data.
    if(local.loaded&&local.store)applyStore(clone(local.store));
    local.stability.active=true;local.stability.enteredAt=Date.now();local.stability.remotePending=false;local.combatProfileHashesV120.clear();document.body.classList.add('combat-stability-v108');
    try{Sync?.stopPolling?.();if(Sync?._pendingWorldSnapshotPullV1015){clearTimeout(Sync._pendingWorldSnapshotPullV1015);Sync._pendingWorldSnapshotPullV1015=null;}if(Sync?._worldSnapshotRealtimeUnsubV1015){Sync._worldSnapshotRealtimeUnsubV1015();Sync._worldSnapshotRealtimeUnsubV1015=null;}}catch{}
    try{PlayerSync?.stopPolling?.();}catch{}try{ChatSync?.stopPolling?.();ChatSync?.stopRealtimeBridge?.();}catch{}try{Combat.stopRuntimeSync?.();}catch{}
  }
  let combatEntry225=null,combatExit225=null;
  function mergeCombatInventory(base, localInventory, remote) {
    const core=window.GRPGPlayerSyncCoreV135;
    // Positions are stored in parallel to copies. Index both by the stable copy
    // ID because equipping an item can move its row to the front of the array.
    const encode=inventory=>inventory.map(row=>{
      if(!Array.isArray(row.instancesV215)||row.instancesV215.length!==row.qty||
        row.instancesV215.some(copy=>!copy?.id)||
        new Set(row.instancesV215.map(copy=>copy.id)).size!==row.qty)return row;
      const {instancesV215,positions,qty,...metadata}=row;
      return {...metadata,copiesById:Object.fromEntries(instancesV215.map((copy,index)=>
        ['copy:'+copy.id,{copy,position:positions?.[index]??null}]))};
    });
    const encodedLocal=encode(localInventory),encodedRemote=encode(remote);
    const {inventory}=core.mergePatch({inventory:encode(base)},{inventory:encodedLocal},{inventory:encodedRemote});
    const orderByItem=new Map();
    for(const row of [...encodedRemote,...encodedLocal]){
      if(!row.copiesById)continue;
      const ids=orderByItem.get(row.itemId)||new Set();
      for(const id of Object.keys(row.copiesById))ids.add(id);
      orderByItem.set(row.itemId,ids);
    }
    const occupiedSlots=new Set();
    return inventory.map(row=>{
      if(!row.copiesById)return row;
      const {copiesById,...metadata}=row;
      const pairs=Array.from(orderByItem.get(row.itemId)||[],id=>copiesById[id]).filter(Boolean);
      for(const {copy} of pairs){
        if(!copy.slot)continue;
        if(occupiedSlots.has(copy.slot))throw Error('inventory.slot');
        occupiedSlots.add(copy.slot);
      }
      return pairs.length?{...metadata,qty:pairs.length,instancesV215:pairs.map(pair=>pair.copy),positions:pairs.map(pair=>pair.position)}:null;
    }).filter(Boolean);
  }
  const sceneInventoryFields=['inventory','weaponMagazines','equipmentSlots','implantSlots','installedImplantIds','inventoryBaseSlots','carryBase','baseImplantSlots','inventorySize','carryWeightMax','implantSlotCount'];
  function sceneInventoryProfile(profile){
    return Object.fromEntries(sceneInventoryFields.filter(key=>profile[key]!==undefined).map(key=>[key,profile[key]]));
  }
  function recordInventoryConflict(playerId,key,base,draft,remote){
    const history=local.store.inventoryConflicts||={};
    const conflicts=history[playerId]||={};
    conflicts[key]={base:clone(base),draft:clone(draft),remote:clone(remote),at:new Date().toISOString()};
    Toast.show('Инвентарь '+playerId+': использованы данные профиля. Конфликтующее изменение сохранено в архиве сцены.','info');
  }
  function mergeCombatProfile225(base,localProfile,remote,playerId,resolveInventoryConflict=false){
    const equal=window.GRPGPlayerSyncCoreV135.equal,result={...remote};
    for(const key of Object.keys(localProfile)){
      if(key==='stats'){
        result.stats={...(remote.stats||{})};
        for(const field of Object.keys(localProfile.stats||{})){
          const b=base.stats?.[field],l=localProfile.stats[field],r=remote.stats?.[field];
          if(equal(b,l))continue;
          if(!equal(b,r)&&!equal(l,r))throw Error('Профиль '+playerId+' изменён вне сцены: '+field);
          result.stats[field]=clone(l);
        }
      }else if(!equal(base[key],localProfile[key])){
        if(!equal(base[key],remote[key])&&!equal(localProfile[key],remote[key])){
          if(key==='inventory'&&[base[key],localProfile[key],remote[key]].every(Array.isArray)){
            try{
              result[key]=mergeCombatInventory(base[key],localProfile[key],remote[key]);
              continue;
            }catch(error){
              if(!resolveInventoryConflict)throw Error('Профиль '+playerId+' изменён вне сцены: '+key,{cause:error});
            }
          }else if(key==='equipmentSlots'||key==='weaponMagazines'){
            try{
              result[key]=window.GRPGPlayerSyncCoreV135.mergePatch(base,{[key]:localProfile[key]},remote)[key];
              continue;
            }catch(error){
              if(!resolveInventoryConflict)throw Error('Профиль '+playerId+' изменён вне сцены: '+key,{cause:error});
            }
          }
          if(resolveInventoryConflict&&sceneInventoryFields.includes(key)){
            recordInventoryConflict(playerId,key,base[key],localProfile[key],remote[key]);
            continue;
          }
          throw Error('Профиль '+playerId+' изменён вне сцены: '+key);
        }
        result[key]=clone(localProfile[key]);
      }
    }
    return result;
  }
  function importCombatProfiles225(profiles){
    const session=ensureSession193(),drafts=local.store.profileDrafts225;
    const incoming=clone(profiles),base={};
    for(const [id,profile] of Object.entries(profiles))base[id]=combatProfilePatch120(profile);
    for(const [id,patch] of Object.entries(drafts?.profiles||{})){
      if(!incoming[id])continue;
      const merged=mergeCombatProfile225(drafts.base?.[id]||{},patch,base[id],id,true);
      incoming[id]=normalizePlayerProfileV2({...incoming[id],...merged});
    }
    local.stability.profileBase225=base;
    const importToken=token=>{
      const profile=incoming[token.playerId];
      if(!profile)return;
      const user=normalizePlayerProfileV2(profile);
      token.hpCurrent=clamp104(user.stats?.hpCurrent,0,Math.max(1,num(user.stats?.hpMax,token.hpMax)));
      token.hpMax=Math.max(1,num(user.stats?.hpMax,token.hpMax));
      token.traumaV195=clone(user.traumaV195?.schema===195?Trauma195.normalize(user.traumaV195):Trauma195.ensure({hpCurrent:token.hpCurrent,hpMax:token.hpMax,injuriesV129:user.injuriesV129}));
      restoreCombatState093(token,user.combatState093);
      if(token.hpCurrent>0&&token.conditionsV138?.stabilized&&!token.conditionsV138?.dying&&!token.critical229?.unconsciousAlready)conditionStateV138(token).unconscious=false;
      token.itemStateV138=clone(user.itemStateV138||{});
      token.weaponMagazinesV118=clone(user.weaponMagazines||{});
    };
    for(const [id,profile] of Object.entries(incoming))App.state.users[id]=clone(profile);
    for(const token of Object.values(session?.participants||{}))importToken(token);
    for(const token of list(Combat.getRuntime(session?.activeMapId)?.tokens))importToken(token);
    local.stability.profilesReady225=true;
    refreshRuntimeSources122(Combat.getSceneIdForView?.());
    collectStoreFromRuntime();
  }
  let inventoryPush;
  const applyProfileBeforeSceneInventory=PlayerSync.applyRemoteRow.bind(PlayerSync);
  PlayerSync.applyRemoteRow=function(row,options={}){
    const id=String(row?.playerId||row?.player_id||'');
    const base=local.stability.active&&local.stability.profilesReady225?local.stability.profileBase225?.[id]:null;
    const previous=base&&App.state.users[id]?combatProfilePatch120(App.state.users[id]):null;
    const applied=applyProfileBeforeSceneInventory(row,options);
    if(!applied||!previous||!App.state.users[id])return applied;
    const confirmed=normalizePlayerProfileV2({...this._confirmedV135.get(id),id});
    const incoming=combatProfilePatch120(confirmed);
    const sent=sceneInventoryProfile(options.sceneInventorySent||{});
    const merged=mergeCombatProfile225(sceneInventoryProfile({...base,...sent}),
      sceneInventoryProfile(previous),sceneInventoryProfile(incoming),id,true);
    const current=App.state.users[id];
    const untouched=Object.fromEntries(Object.entries(previous).filter(([key])=>!sceneInventoryFields.includes(key)));
    App.state.users[id]=normalizePlayerProfileV2({...current,...untouched,...merged});
    PLAYER_TEMPLATES[id]=clone(App.state.users[id]);
    Object.assign(base,sceneInventoryProfile(incoming));
    // A profile change to the weapon slots takes effect in the scene immediately.
    const next=App.state.users[id];
    const equal=window.GRPGPlayerSyncCoreV135.equal;
    const slotsChanged=!equal(previous.equipmentSlots,next.equipmentSlots);
    const magazinesChanged=!equal(previous.weaponMagazines,next.weaponMagazines);
    if(slotsChanged||magazinesChanged){
      const slots=next.equipmentSlots||{};
      const tokens=[...Object.values(local.store.session193?.participants||{}),...list(Combat.getRuntime()?.tokens)];
      for(const token of tokens){
        if(token.playerId!==id)continue;
        if(magazinesChanged)token.weaponMagazinesV118=clone(next.weaponMagazines||{});
        if(!slotsChanged)continue;
        const slot=['primaryWeapon','secondaryWeapon'].find(key=>slots[key]&&slots[key]!==previous.equipmentSlots?.[key]);
        if(slot)token.weaponId=slots[slot];
        else if(![slots.primaryWeapon,slots.secondaryWeapon].includes(token.weaponId))token.weaponId=slots.primaryWeapon||slots.secondaryWeapon||'';
        token.burstStateV122=null;
      }
    }
    return applied;
  };
  function refreshSceneInventory(){
    if(!local.stability.active||!local.stability.profilesReady225)return;
    refreshRuntimeSources122(Combat.getSceneIdForView?.());
    queueStoreSave();
    Combat.render?.();
    broadcastScene104();
  }
  function pushSceneInventory(){
    if(inventoryPush||!local.stability.active||!local.stability.profilesReady225||operation194||recovery194||combatExit225||
      !Sync.config?.enabled||!PlayerSync.shouldIsolateUsersFromSnapshot())return inventoryPush;
    const core=window.GRPGPlayerSyncCoreV135;
    collectStoreFromRuntime();
    const drafts=local.store.profileDrafts225;
    const jobs=Object.entries(drafts.profiles).flatMap(([id,profile])=>{
      const before=sceneInventoryProfile(drafts.base[id]);
      const patch=core.diff(before,sceneInventoryProfile(profile));
      return Object.keys(patch).length&&!PlayerSync._queueV135.pending(id)?[{id,before,patch}]:[];
    });
    if(!jobs.length)return;
    inventoryPush=(async()=>{
      const saved=await saveStoreNow();
      if(saved?.ok===false||!local.stability.active)return;
      const results=await Promise.allSettled(jobs.map(({id,before,patch})=>PlayerSync.pushPlayerPatch(id,patch,{
        basePlayer:{...PlayerSync.projectedPlayerV135(id),...before},sceneInventorySync:true,rerender:false,writeLocalMirrors:false
      })));
      if(results.some(result=>result.status==='fulfilled'&&result.value?.row))refreshSceneInventory();
      await App.writeLocalMirrors();
      await saveStoreNow();
    })().catch(error=>console.warn('SCENE_INVENTORY_SYNC',error)).finally(()=>{inventoryPush=null;});
    return inventoryPush;
  }
  window.GRPGSceneInventorySync={
    session:()=>local.stability.generation+':'+String(Sync.config?.campaignId||''),
    busy:()=>Boolean(operation194||recovery194||combatExit225||inventoryPush),
    refresh:refreshSceneInventory,
    pushPending:pushSceneInventory,
    retryClosedScene:retryClosedSceneInventory
  };
  let combatProfileSync228=null;
  function resumeCombatSync228(){
    try{Sync?.initWorldSnapshotRealtimeBridgeV1015?.();if(Sync?.config?.enabled)Sync?.startPolling?.();}catch{}
    try{if(Sync?.config?.enabled)PlayerSync?.startPolling?.();}catch{}
    try{if(Sync?.config?.enabled)ChatSync?.startPolling?.();}catch{}
  }
  async function exitCombatStability108(){
    if(!local.stability.active)return null;
    clearTimeout(local.saveTimer);local.saveTimer=0;
    const actors=new Map(Object.values(local.store?.session193?.participants||{}).filter(t=>t.playerId).map(t=>[t.playerId,t]));
    for(const token of list(Combat.getRuntime(local.store?.session193?.activeMapId)?.tokens))if(token.playerId)actors.set(token.playerId,token);
    for(const token of actors.values())updatePlayerHp105(token);
    const write=saveStoreNow();
    const drafts=clone(local.store.profileDrafts225||{base:{},profiles:{}});
    local.store.profileDrafts225=drafts;
    local.stability.profilesReady225=false;
    local.stability.active=false;
    local.stability.dirtyProfiles=false;
    local.stability.remotePending=false;
    document.body.classList.remove('combat-stability-v108');
    clearTimeout(local.stability.localPersistTimer);local.stability.localPersistTimer=0;
    const stored=await write;
    if(stored?.ok===false)throw Error(stored.message||'Боевая сцена не сохранена');
    return drafts;
  }
  async function flushCombatDrafts228(drafts){
    const ids=Object.keys(drafts?.profiles||{});
    if(!ids.length)return;
    const online=Sync?.config?.enabled&&PlayerSync.shouldIsolateUsersFromSnapshot();
    const campaign=String(Sync?.config?.campaignId||'');
    const core=window.GRPGPlayerSyncCoreV135;
    const results=await Promise.allSettled(ids.map(async id=>{
      if(!online)return id;
      const pulled=await window.electronAPI.pullPlayers({playerId:id,limit:1});
      const row=list(pulled?.rows).find(entry=>String(entry.playerId||entry.player_id)===id);
      if(!pulled?.ok||!row||row.deletedAt||row.deleted_at)throw Error(pulled?.message||'Профиль '+id+' недоступен');
      if(!Sync?.config?.enabled||String(Sync.config.campaignId||'')!==campaign)throw Error('Подключение к кампании изменилось');
      const remote=normalizePlayerProfileV2({...((row.player||row.player_json)??{}),id});
      const remotePatch=combatProfilePatch120(remote);
      const merged=mergeCombatProfile225(drafts.base[id],drafts.profiles[id],remotePatch,id,true);
      const patch=core.diff(remotePatch,merged);
      if(Object.keys(patch).length){
        const result=await PlayerSync.pushPlayerPatch(id,patch,{basePlayer:remote,notice:null,rerender:false,writeLocalMirrors:false});
        if(!result?.ok||result.status==='disabled')throw Error(result?.message||'Профиль '+id+' не отправлен');
      }
      return id;
    }));
    const saved=await App.writeLocalMirrors?.();
    if(saved?.ok===false)throw Error(saved.message||'Профили не записаны локально');
    for(const result of results){
      if(result.status==='fulfilled'){
        delete drafts.profiles[result.value];
        delete drafts.base[result.value];
      }
    }
    if(!Object.keys(drafts.profiles).length)delete local.store.profileDrafts225;
    const stored=await saveStoreNow();
    if(stored?.ok===false){local.store.profileDrafts225=drafts;throw Error(stored.message||'Не удалось обновить черновики профилей');}
    const failed=results.find(result=>result.status==='rejected');
    if(failed)throw failed.reason;
  }
  function retryClosedSceneInventory(){
    const drafts=local.store?.profileDrafts225;
    if(!Object.keys(drafts?.profiles||{}).length||combatEntry225||combatExit225||combatProfileSync228||
      local.stability.active||!Sync.config?.enabled||!PlayerSync.shouldIsolateUsersFromSnapshot())return;
    combatProfileSync228=flushCombatDrafts228(drafts)
      .catch(error=>console.warn('SCENE_PROFILE_SYNC_RETRY',error))
      .finally(()=>{combatProfileSync228=null;});
  }
  function leaveCombat225(navigate){
    if(combatExit225)return combatExit225;
    combatExit225=new Promise(resolve=>setTimeout(resolve,0)).then(()=>inventoryPush).then(()=>exitCombatStability108()).then(drafts=>{
      combatProfileSync228=flushCombatDrafts228(drafts)
        .catch(error=>Toast.show('Изменения профилей сохранены в сцене. Отправка будет повторена. '+(error.message||error),'err'))
        .finally(()=>{combatProfileSync228=null;resumeCombatSync228();});
    }).catch(error=>{resumeCombatSync228();Toast.show('Сцена закрыта. Локальная запись не завершена: '+(error.message||error),'err');})
      .finally(()=>{combatExit225=null;if(UI.activeModuleId==='combat')Combat.render?.();});
    const result=navigate();
    updateOperation191();
    return result;
  }
  if(syncStartPollingBefore108)Sync.startPolling=function(...args){if(local.stability.active)return;return syncStartPollingBefore108(...args);};
  if(playerStartPollingBefore108)PlayerSync.startPolling=function(...args){if(local.stability.active)return;return playerStartPollingBefore108(...args);};
  if(chatStartPollingBefore108)ChatSync.startPolling=function(...args){if(local.stability.active)return;return chatStartPollingBefore108(...args);};
  if(chatRealtimeBefore108)ChatSync.initRealtimeBridge=function(...args){if(local.stability.active)return;return chatRealtimeBefore108(...args);};
  if(worldScheduleBefore108)Sync.scheduleWorldSnapshotPullV1015=function(reason='world-snapshot-event',delayMs=350){if(local.stability.active){local.stability.remotePending=true;return;}return worldScheduleBefore108(reason,delayMs);};
  if(syncCheckBefore108)Sync.checkForRemoteUpdates=async function(reason='manual',options={}){if(local.stability.active){local.stability.remotePending=true;return {ok:true,status:'deferred-combat-session'};}return syncCheckBefore108(reason,options);};
  if(syncPushBefore108)Sync.pushCurrentSnapshot=async function(reason='manual',options={}){if(local.stability.active){local.stability.dirtyProfiles=true;return {ok:true,status:'deferred-combat-session'};}return syncPushBefore108(reason,options);};
  if(playerPullBefore108)PlayerSync.pullUpdates=async function(reason='manual',options={}){if(local.stability.active){local.stability.remotePending=true;return {ok:true,status:'deferred-combat-session',rows:[]};}return playerPullBefore108(reason,options);};
  if(appSaveBefore108)App.saveState=async function(notice='Данные сохранены'){if(!local.stability.active)return appSaveBefore108(notice);local.stability.dirtyProfiles=true;try{if(this.saveStateLocalOnly)return await this.saveStateLocalOnly(notice,{silentToast:true});await Persistence?.save?.(this.state);}catch(error){console.error('COMBAT_LOCAL_SAVE_FAILED',error);return {ok:false,status:'local-save-failed',message:error?.message||String(error)};}return {ok:true,status:'deferred-combat-session',localOnly:true};};

  window.GRPGRaidSceneExport290=()=>{
    const store=collectStoreFromRuntime();return Object.values(store.scenes).map(scene=>({...clone(scene),tokens:list(store.runtimes?.[scene.id]?.tokens).filter(t=>!t.playerId).map(t=>({...clone(t),x:t.x+num(t.w,1)/2,y:t.y+num(t.h,1)/2}))}));
  };
  // New module is DM-only; editor hiding preserves the presentation and audio (v191).
  async function closeDisplayQuiet104(){try{await window.electronAPI?.closePlayerDisplay?.();Combat.displayWindowOpen=false;}catch{}}
  function keepEditorVisible191(){
    const node=document.getElementById('mod-combat');if(!node||local.observedEditor191===node)return;
    local.editorObserver191?.disconnect();local.observedEditor191=node;
    // Legacy closeModule schedules display:none after its animation. A quick
    // reopen must not be hidden by that stale callback.
    local.editorObserver191=new MutationObserver(()=>{if(UI.activeModuleId==='combat'&&node.style.display==='none')node.style.display='block';});
    local.editorObserver191.observe(node,{attributes:true,attributeFilter:['style']});
  }
  const actionEntries194=[
    [()=>finishDeviceCommand200,fn=>finishDeviceCommand200=fn,'Завершение команды устройства'],
    [()=>dash198,fn=>dash198=fn,'Рывок'],
    [()=>treatInjury195,fn=>treatInjury195=fn,'Лечение травмы'],
    [()=>commitAttack105,fn=>commitAttack105=fn,'Атака'],[()=>commitGrenade105,fn=>commitGrenade105=fn,'Граната'],[()=>commitMove104,fn=>commitMove104=fn,'Перемещение'],
    [()=>reloadWeapon118,fn=>reloadWeapon118=fn,'Перезарядка'],[()=>useActiveSkill118,fn=>useActiveSkill118=fn,'Активный навык'],[()=>useActiveEquipment129,fn=>useActiveEquipment129=fn,'Активное снаряжение'],
    [()=>togglePosture128,fn=>togglePosture128=fn,'Положение'],[()=>disengage122,fn=>disengage122=fn,'Отход'],[()=>finishBurst122,fn=>finishBurst122=fn,'Завершение очереди'],[()=>clearMalfunction122,fn=>clearMalfunction122=fn,'Устранение отказа'],
    [()=>commandDrone129,fn=>commandDrone129=fn,'Команда дрону'],[()=>deployDeviceAt129,fn=>deployDeviceAt129=fn,'Размещение устройства'],[()=>lifecycleCommand193,fn=>lifecycleCommand193=fn,'Управление игровой сценой'],
    [()=>placeParticipant193,fn=>placeParticipant193=fn,'Размещение участника'],[()=>Combat.nextTurn,fn=>Combat.nextTurn=fn,'Следующий ход'],[()=>Combat.setBattleMode191,fn=>Combat.setBattleMode191=fn,'Режим боя']
  ];
  for(const [get,set,label] of actionEntries194){const original=get();set(function(...args){return runOperation194(label,()=>original.apply(this,args),label==='Следующий ход'&&args[0]?.ignoreCommand194===true);});}
  const openModuleBefore104=UI.openModule.bind(UI);
  UI.openModule=function(id,options={}){
    if(id!=='combat'&&this.activeModuleId==='combat'){
      return navigateFromCombat229(()=>{hideCombatEditor229();return openModuleBefore104(id,options);});
    }
    if(id!=='combat')return openModuleBefore104(id,options);
    if(!Combat.isDm()){Toast.show('Сцены доступны только ДМу','info');return;}
    if(combatExit225)return combatExit225.then(()=>UI.openModule(id,options));
    if(combatProfileSync228)return combatProfileSync228.then(()=>UI.openModule(id,options));
    if(combatEntry225)return combatEntry225;
    const open=()=>{
      const profiles=clone(App.state.users||{});
      enterCombatStability108();
      try{importCombatProfiles225(profiles);}
      catch(error){
        local.stability.active=false;local.stability.profilesReady225=false;
        document.body.classList.remove('combat-stability-v108');
        try{if(Sync?.config?.enabled){Sync?.startPolling?.();PlayerSync?.startPolling?.();ChatSync?.startPolling?.();}}catch{}
        throw error;
      }
      const result=openModuleBefore104(id,options);
      if(this.activeModuleId==='combat'){keepEditorVisible191();Combat.render?.();}
      return result;
    };
    if(local.stability.active)return openModuleBefore104(id,options);
    if(!Sync?.config?.enabled||!playerPullBefore108){try{return open();}catch(error){Toast.show(error.message,'err');return;}}
    combatEntry225=(async()=>{
      const result=await playerPullBefore108('combat-scene-enter',{forceFull:true,silent:true,rerender:false,limit:1000});
      if(result?.ok===false)throw Error(result.message||'Не удалось получить профили участников');
      return open();
    })().catch(error=>Toast.show('Вход в сцену отложен: '+(error.message||error),'err')).finally(()=>{combatEntry225=null;if(UI.activeModuleId==='combat')Combat.render?.();});
    return combatEntry225;
  };
  const closeModuleBefore104=UI.closeModule.bind(UI);
  UI.closeModule=function(...args){
    if(this.activeModuleId!=='combat')return closeModuleBefore104(...args);
    return navigateFromCombat229(()=>hideCombatEditor229(...args));
  };
  function navigateFromCombat229(navigate){
    if(deferNavigation194(()=>{if(UI.activeModuleId!=='combat')leaveCombat225(()=>{});}))return navigate();
    return leaveCombat225(navigate);
  }
  function hideCombatEditor229(...args){
    closeAbilityWindow192(false);closeLootOverlay118();closeCombatModal119(null);if(local.lua119.pointPicker)cancelAbilityPoint125();
    local.hidingEditor191=true;
    try{return closeModuleBefore104(...args);}finally{local.hidingEditor191=false;local.preview=null;}
  }
  const updateBootBefore104=App.updateBootView.bind(App);
  App.updateBootView=function(){const result=updateBootBefore104();ensureCombatModuleMarkup();const button=document.getElementById('open-combat');if(button){button.style.display=Combat.isDm()?'grid':'none';button.dataset.label='СЦЕНЫ';}return result;};
  window.addEventListener('focus',()=>{if(UI.activeModuleId==='combat')Combat.refreshPlayerDisplayStatus?.().catch?.(()=>{});});
  window.addEventListener('beforeunload',()=>{try{window.electronAPI?.closePlayerDisplay?.();}catch{}try{window.electronAPI?.saveLocalCombatScenes?.(unloadStore194());}catch{}});

  const initBefore104=App.init.bind(App);
  App.init=async function(){const result=await initBefore104();await loadLocalStore();ensureCombatModuleMarkup();const button=document.getElementById('open-combat');if(button){button.style.display=Combat.isDm()?'grid':'none';button.dataset.label='СЦЕНЫ';}return result;};
  const finishLoginBefore104=App.finishLogin.bind(App);
  App.finishLogin=function(){const result=finishLoginBefore104();ensureCombatModuleMarkup();const button=document.getElementById('open-combat');if(button){button.style.display=Combat.isDm()?'grid':'none';button.dataset.label='СЦЕНЫ';}return result;};
  const logoutBefore104=App.logout.bind(App);
  App.logout=function(){closeDisplayQuiet104();return logoutBefore104();};

  document.addEventListener('dragstart',event=>{
    const item=event.target.closest?.('[data-scene-drag-v104]');if(!item)return;const payload={kind:item.dataset.sceneDragV104,libraryId:item.dataset.sceneLibraryIdV104||'',entityId:item.dataset.sceneEntityIdV104||'',shape:item.dataset.sceneZoneShapeV104||''};const raw=JSON.stringify(payload);event.dataTransfer?.setData('application/x-grpgi-scene',raw);event.dataTransfer?.setData('text/plain',`GRPGI_SCENE:${raw}`);event.dataTransfer.effectAllowed='copy';
  });
  document.addEventListener('dragover',event=>{if(event.target.closest?.('#combat-stage')){event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='copy';}});
  document.addEventListener('drop',event=>{const stage=event.target.closest?.('#combat-stage');if(!stage)return;event.preventDefault();let payload=null;try{let raw=event.dataTransfer?.getData('application/x-grpgi-scene')||event.dataTransfer?.getData('text/plain')||'';if(raw.startsWith('GRPGI_SCENE:'))raw=raw.slice(12);payload=JSON.parse(raw||'{}');}catch{return;}const scene=Combat.getScene();if(!scene)return;const p=scenePointFromEvent(event,stage,scene);if(payload.kind==='asset')placeLibraryAsset104(payload.libraryId,p);if(['player','npc','equipment-unit','fauna-unit'].includes(payload.kind))void runCommand191(()=>placeUnit104(payload.kind,payload.entityId,p));if(payload.kind==='zone')placeZone104(payload.shape,p);});
  window.addEventListener('keydown',event=>{
    if(!abilityWindow192)return;
    if(!abilityWindow192.overlay.contains(event.target)){event.preventDefault();event.stopImmediatePropagation();abilityWindow192.overlay.querySelector('input')?.focus();}
  },true);
  document.addEventListener('pointerdown',startBoardPointer104,true);
  document.addEventListener('pointermove',moveBoardPointer104,true);
  document.addEventListener('pointerup',endBoardPointer104,true);
  document.addEventListener('pointercancel',endBoardPointer104,true);
  document.addEventListener('contextmenu',contextMenu104,true);
  document.addEventListener('click',event=>{
    const openButton=event.target.closest?.('#open-combat');
    if(openButton){event.preventDefault();event.stopImmediatePropagation?.();if(Combat.isDm())UI.openModule('combat');else Toast.show('Сцены доступны только ДМу','info');return;}
    const t=event.target.closest?.('#mod-combat [data-scene-search-v118],#mod-combat button,#mod-combat [data-scene-select-v104],.scene-context-v104 button,[data-loot-item-v137],[data-scene-loot-close-v118]');
    if(!t){if(local.context&&!event.target.closest('.scene-context-v104'))closeContext104();return;}
    if(t.hasAttribute('data-scene-close-v104')){UI.closeModule();return;}
    if(t.dataset.operationAck194){event.preventDefault();const row=list(journal194().history).find(r=>r.id===t.dataset.operationAck194);if(row)row.acknowledged194=true;queueStoreSave();Combat.render();return;}
    if(operation194){event.preventDefault();Toast.show(operationReason191(),'info');return;}
    if(recovery194&&!t.hasAttribute('data-operation-retry194')){event.preventDefault();Toast.show('Сначала сохраните подтверждённый результат','info');return;}
    if(t.hasAttribute('data-operation-retry194')){event.preventDefault();void retryOperation194();return;}
    if(t.hasAttribute('data-battle-tools226')){event.preventDefault();local.ui.battleTools226=!local.ui.battleTools226;Combat.render();return;}
    if(t.hasAttribute('data-battle-current226')||t.dataset.battleUnit226){event.preventDefault();const token=t.dataset.battleUnit226?tokenById119(t.dataset.battleUnit226):Combat.getCurrentTurnToken?.();if(token){Combat.selectedObject={kind:'token',id:token.id};local.preview=null;Combat.render();}return;}
    if(t.dataset.battleWeapon226){event.preventDefault();const token=selectedToken104(),row=battleWeaponRows226(token).find(row=>row.weapon.id===t.dataset.battleWeapon226);if(token&&row&&!token.burstStateV122&&!isControlledDevice200(token)){if(token.weaponId!==row.weapon.id)clearStance229(token);token.weaponId=row.weapon.id;local.preview=null;queueStoreSave();Combat.render();broadcastScene104();}return;}
    if(t.dataset.lifecycle193){event.preventDefault();void runCommand191(()=>lifecycleCommand193(t.dataset.lifecycle193));return;}
    if(t.dataset.abilitiesOpen192){event.preventDefault();openAbilityWindow192(t.dataset.abilitiesOpen192);return;}
    if(t.hasAttribute('data-battle-mode191')){event.preventDefault();void runCommand191(()=>Combat.setBattleMode191());return;}
    if(t.hasAttribute('data-battle-live-toggle')){event.preventDefault();toggleWebBattle();return;}
    if(t.hasAttribute('data-publish191')){event.preventDefault();void runCommand191(()=>Combat.publishToPlayers191());return;}
    if(t.id==='scene-new-v104'){event.preventDefault();addScene104();return;}
    if(t.dataset.sceneSelectV104){event.preventDefault();if(operationReason191()){Toast.show(operationReason191(),'info');return;}closeLootOverlay118();Combat.selectedSceneId=t.dataset.sceneSelectV104;Combat.selectedObject=null;local.preview=null;refreshRuntimeSources122(Combat.selectedSceneId);queueStoreSave();Combat.render();return;}
    if(t.dataset.scenePaletteV104){local.ui.palette=t.dataset.scenePaletteV104;Combat.render();return;}
    if(t.dataset.scenePlaceV105){event.preventDefault();event.stopPropagation();local.ui.pendingPlacement={kind:t.dataset.scenePlaceV105,libraryId:t.dataset.sceneLibraryIdV104||'',entityId:t.dataset.sceneEntityIdV104||'',shape:t.dataset.sceneZoneShapeV104||''};Toast.show('Кликни по карте, чтобы разместить объект','info');return;}
    if(t.id==='scene-import-asset-v104'){importAsset104();return;}
    if(t.id==='scene-add-asset-category-v104'){const input=document.getElementById('scene-new-asset-category-v104'),v=String(input?.value||'').trim();if(v&&!local.store.assetCategories.includes(v)){local.store.assetCategories.push(v);local.ui.assetCategory=v;queueStoreSave();Combat.render();}return;}
    if(t.dataset.sceneDeleteLibraryAssetV144){event.preventDefault();event.stopPropagation();const id=t.dataset.sceneDeleteLibraryAssetV144;const asset=local.store.assetLibrary.find(row=>row.id===id);if(asset&&confirm(`Удалить ассет «${asset.name}» из библиотеки?`)){local.store.assetLibrary=local.store.assetLibrary.filter(row=>row.id!==id);if(local.ui.pendingPlacement?.libraryId===id)local.ui.pendingPlacement=null;queueStoreSave();Combat.render();}return;}
    if(t.dataset.sceneFavoriteV104){const a=local.store.assetLibrary.find(x=>x.id===t.dataset.sceneFavoriteV104);if(a){a.favorite=!a.favorite;queueStoreSave();Combat.render();}return;}
    if(t.hasAttribute('data-scene-reload-v118')){event.preventDefault();void runCommand191(()=>reloadWeapon118());return;}
    if(t.hasAttribute('data-scene-posture-v128')){event.preventDefault();void runCommand191(()=>togglePosture128());return;}
    if(t.hasAttribute('data-scene-disengage-v122')){event.preventDefault();void runCommand191(()=>disengage122());return;}
    if(t.hasAttribute('data-scene-burst-finish-v122')){event.preventDefault();void runCommand191(()=>finishBurst122());return;}
    if(t.hasAttribute('data-scene-clear-malfunction-v122')){event.preventDefault();void runCommand191(()=>clearMalfunction122());return;}
    if(t.dataset.sceneSkillV118){event.preventDefault();void runCommand191(()=>useActiveSkill118(t.dataset.sceneSkillV118));return;}
    if(t.dataset.sceneEquipmentUseV129){event.preventDefault();void runCommand191(()=>useActiveEquipment129(t.dataset.sceneEquipmentUseV129));return;}
    if(t.dataset.sceneDeployV129){event.preventDefault();void runCommand191(()=>beginDeployDevice129(t.dataset.sceneDeployV129));return;}
    if(t.hasAttribute('data-scene-dash198')){event.preventDefault();void runCommand191(()=>dash198());return;}
    if(t.hasAttribute('data-device-operator200')){const operator=operatorForDrone129(selectedToken104());if(operator){Combat.selectedObject={kind:'token',id:operator.id};Combat.render();}return;}
    if(t.hasAttribute('data-device-finish200')){event.preventDefault();void runCommand191(()=>finishDeviceCommand200());return;}
    if(t.hasAttribute('data-scene-command-drone-v129')){event.preventDefault();void runCommand191(()=>commandDrone129());return;}
    if(t.hasAttribute('data-scene-treat-injury195')||t.hasAttribute('data-scene-clear-injuries-v129')){event.preventDefault();void runCommand191(()=>treatInjury195());return;}
    if(t.dataset.sceneSearchV118){event.preventDefault();searchNpc118(t.dataset.sceneSearchV118);return;}
    if(t.closest('[data-loot-item-v137]')){lootContextMenuV137(event,t.closest('[data-loot-item-v137]'));return;}
    if(t.hasAttribute('data-scene-loot-close-v118')){event.preventDefault();closeLootOverlay118();return;}
    if(t.dataset.sceneActionV104){const action=t.dataset.sceneActionV104;local.ui.pendingPlacement=null;if(action==='height'){void runCommand191(chooseElevation233);return;}if(action==='clear'){local.preview=null;refreshPreviewDom104();return;}if(['move','attack','grenade'].includes(action)){const current=Combat.getCurrentTurnToken?.();const selected=selectedToken104();if(current&&!selected)Combat.selectedObject={kind:'token',id:current.id};}local.ui.action=action;Combat.render();return;}
    if(t.id==='scene-initiative-toggle-v112'){local.ui.initiativeOpen=!local.ui.initiativeOpen;Combat.render();return;}
    if(t.hasAttribute?.('data-critical-advance229')){void runOperation194('Интервал критического состояния',advanceCritical229);return;}
    if(t.id==='scene-next-turn-v104'){void Combat.nextTurn?.();return;}
    if(t.hasAttribute('data-player-modifiers322')){void Combat.openModifierManager322(t.dataset.playerModifiers322).catch(error=>Toast.show(String(error.message||error),'err'));return;}
    if(t.hasAttribute('data-player-names322')){
      const scene=Combat.getScene();if(scene){scene.showTokenNames322=scene.showTokenNames322===false;queueStoreSave();Combat.render();broadcastScene104();}return;
    }
    if(t.hasAttribute('data-player-camera247')){
      const scene=Combat.getScene();
      if(scene){scene.playerCameraMode247=scene.playerCameraMode247==='full'?'mirror':'full';queueStoreSave();Combat.render();}
      return;
    }
    if(t.hasAttribute('data-player-sides231')){void runCommand191(editPlayerSides231);return;}
    if(t.id==='scene-center-v108'){Combat.resetViewState?.(Combat.getSceneIdForView?.(),{persist:true,render:false});return;}
    if(t.id==='scene-sounds-toggle-v104'){local.ui.soundsOpen=!local.ui.soundsOpen;Combat.render();return;}
    if(t.id==='scene-ambient-stop-v104'){audioApi()?.stopAmbient?.(Combat.getScene()?.id);Combat.render();return;}
    if(t.id==='scene-display-v104'){Combat.displayWindowOpen?Combat.closePlayerDisplay():Combat.openPlayerDisplay();return;}
    if(t.id==='scene-export-v104'){exportArchive104();return;}
    if(t.id==='scene-map-loot'){showMapLoot();return;}
    if(t.id==='scene-import-v104'){importArchive104();return;}
    if(t.id==='scene-background-v104'){requestLocalImage104(`scene_${Combat.getScene()?.id||'background'}`).then(image=>{if(image){Combat.getScene().backgroundImage=image;queueStoreSave();Combat.render();broadcastScene104();}});return;}
    if(t.id==='scene-background-clear-v104'){Combat.getScene().backgroundImage='';queueStoreSave();Combat.render();broadcastScene104();return;}
    if(t.id==='scene-duplicate-v104'){duplicateScene104(Combat.getScene()?.id);return;}
    if(t.id==='scene-delete-v104'){deleteScene104(Combat.getScene()?.id);return;}
    if(t.id==='scene-save-template-v104'){saveAssetTemplate104();return;}
    if(t.hasAttribute('data-unbind287')){void unbind287();return;}
    if(t.hasAttribute('data-forge-issue287')){void issueForge287().catch(error=>Toast.show(error.message,'err'));return;}
    if(t.dataset.sceneDeleteObjectV104){deleteSelected104();return;}
    if(t.dataset.sceneSoundSectionDeleteV144){audioApi()?.deleteSection?.(t.dataset.sceneSoundSectionDeleteV144);Combat.render();return;}
    if(t.id==='scene-sound-add-section-v104'){const input=document.getElementById('scene-sound-new-section-v104');audioApi()?.addSection?.(input?.value||'');return;}
    if(t.id==='scene-stop-all-v104'){audioApi()?.stopAll?.();return;}
    if(t.dataset.sceneSoundAddV104){audioApi()?.addSound?.(t.dataset.sceneSoundAddV104);return;}
    if(t.dataset.sceneSoundRandomV104){audioApi()?.playRandom?.(t.dataset.sceneSoundRandomV104);return;}
    if(t.dataset.sceneSoundPlayV104){audioApi()?.play?.(t.dataset.sceneSoundPlayV104);return;}
    if(t.dataset.sceneSoundStopV104){audioApi()?.stopSound?.(t.dataset.sceneSoundStopV104);return;}
    if(t.dataset.sceneSoundAmbientV104){audioApi()?.setAmbient?.(Combat.getScene()?.id,t.dataset.sceneSoundAmbientV104);return;}
    if(t.dataset.sceneSectionAmbientV107){audioApi()?.setSectionAmbient?.(Combat.getScene()?.id,t.dataset.sceneSectionAmbientV107,t.dataset.sceneSectionModeV107||'sequential');return;}
    if(t.dataset.sceneSoundDeleteV104){const [sectionId,soundId]=String(t.dataset.sceneSoundDeleteV104).split(':');audioApi()?.deleteSound?.(sectionId,soundId);return;}
    if(t.dataset.contextToggleV104){const sel=selectedObject104();if(sel){sel.obj[t.dataset.contextToggleV104]=!sel.obj[t.dataset.contextToggleV104];queueStoreSave();closeContext104();Combat.render();broadcastScene104();}return;}
    if(t.dataset.contextDeleteV104){closeContext104();deleteSelected104();return;}
  },true);
  document.addEventListener('change',event=>{
    const t=event.target;
    if((operation194||recovery194)&&t.closest?.('#mod-combat,.scene-context-v104')){event.preventDefault();Toast.show(operationReason191(),'info');return;}
    if(t.dataset.sceneSoundSectionRenameV144){const api=audioApi();if(!api?.renameSection?.(t.dataset.sceneSoundSectionRenameV144,t.value))t.value=api?.findSection(t.dataset.sceneSoundSectionRenameV144)?.name||'';Combat.render();return;}
    if(t.id==='scene-category-filter-v104'){local.ui.sceneCategory=t.value;Combat.render();return;}
    if(t.id==='scene-asset-category-v104'){local.ui.assetCategory=t.value;Combat.render();return;}
    if(t.id==='scene-ambient-v104'){const api=audioApi(),sid=Combat.getScene()?.id,value=String(t.value||'');if(!value)api?.stopAmbient?.(sid);else if(value.startsWith('sound:'))api?.setAmbient?.(sid,value.slice(6));else if(value.startsWith('section:')){const parts=value.split(':');api?.setSectionAmbient?.(sid,parts[1],parts[2]||'sequential');}return;}
    if(t.id==='scene-fog-mode-top-v112'){const scene=Combat.getScene();if(scene){scene.fogMode=['off','cover','objects'].includes(t.value)?t.value:'cover';scene.fogEnabled=scene.fogMode!=='off';queueStoreSave();Combat.render();broadcastScene104();}return;}
    if(t.id==='scene-show-initiative-top-v112'){const scene=Combat.getScene();if(scene){scene.showInitiativeToPlayers=t.checked;queueStoreSave();broadcastScene104();}return;}
    if(t.id==='scene-weapon-v105'){if(!activeMap193())return;const token=selectedToken104();if(token){if(token.weaponId!==String(t.value||''))clearStance229(token);token.weaponId=String(t.value||'');queueStoreSave();Combat.render();broadcastScene104();}return;}
    if(t.id==='scene-grenade-v105'){if(!activeMap193())return;const token=selectedToken104();if(token){token.grenadeId=String(t.value||'');queueStoreSave();Combat.render();}return;}
    if(t.matches?.('[data-context-hp-v104],[data-context-hpmax-v104],[data-context-init-v104]')){
      if(!activeMap193())return;const sel=selectedObject104(),menu=t.closest('.scene-context-v104');if(sel?.kind!=='token')return;
      const hp=menu.querySelector('[data-context-hp-v104]')?.value,max=menu.querySelector('[data-context-hpmax-v104]')?.value,initiative=menu.querySelector('[data-context-init-v104]')?.value;
      void runCommand191(()=>runOperation194('Ручное изменение HP',async()=>{const before=clone(conditionStateV138(sel.obj));editHp195(sel.obj,max,hp);await conditionEvents225(sel.obj,before,{reason204:'manual'});sel.obj.initiative=num(initiative,sel.obj.initiative);Combat.syncInitiative(Combat.getScene().id,false);updatePlayerHp105(sel.obj);await checkpointCombat120('Ручное изменение HP',true);Combat.render();}));return;
    }
  },true);
  document.addEventListener('input',event=>{if(event.target.id==='scene-sound-search-v104'){local.ui.soundSearch=event.target.value;clearTimeout(local._soundTimer);local._soundTimer=setTimeout(()=>Combat.render(),120);}if(event.target.id==='scene-unit-search-v104'){local.ui.unitSearch=event.target.value;clearTimeout(local._unitTimer);local._unitTimer=setTimeout(()=>Combat.render(),120);}});
  document.addEventListener('submit',event=>{if((operation194||recovery194)&&event.target.closest?.('#mod-combat')){event.preventDefault();return;}if(event.target.id==='scene-properties-form-v104'){event.preventDefault();applySceneForm104(event.target);return;}if(event.target.matches?.('[data-object-form-v104]')){event.preventDefault();const form=event.target;if(form.dataset.objectFormV104==='token')void runCommand191(()=>runOperation194('Изменение участника',()=>applyObjectForm104(form)));else void applyObjectForm104(form);}},true);
  document.addEventListener('wheel',event=>{const viewport=event.target.closest?.('#combat-stage-viewport');if(viewport){Combat.handleViewWheel?.(event,viewport);}}, {passive:false,capture:true});
  document.addEventListener('pointerdown',event=>{if(local.context&&!event.target.closest('.scene-context-v104'))closeContext104();},true);
  window.addEventListener('keydown',event=>{if(UI.activeModuleId==='combat'&&['Delete','Backspace'].includes(event.key)&&!event.target.closest?.('input,textarea,select,[contenteditable]')&&selectedObject104()?.kind==='asset'){event.preventDefault();deleteSelected104();return;}if(event.code==='Escape'&&document.querySelector('.scene-lua-overlay-v119')){event.preventDefault();closeCombatModal119(null);return;}if(event.code==='Escape'&&local.lua119.pointPicker){event.preventDefault();cancelAbilityPoint125();return;}if(event.code==='Space'&&UI.activeModuleId==='combat'&&!event.repeat){local.spaceDown=true;document.getElementById('combat-stage-viewport')?.classList.add('space-pan-v105');event.preventDefault();}});
  window.addEventListener('keyup',event=>{if(event.code==='Space'){local.spaceDown=false;document.getElementById('combat-stage-viewport')?.classList.remove('space-pan-v105');}});
  // Wrap the hot paths after their definitions so internal callers are covered.
  const pathsBeforeStatus = findHexPath108;
  findHexPath108 = function (...args) {
    const status = window.GRPGDmProcessStatus;
    return status ? status.sync('Бой · поиск пути', () => pathsBeforeStatus(...args)) : pathsBeforeStatus(...args);
  };
  const luaUnitsBeforeStatus = luaUnitRows119;
  luaUnitRows119 = function (...args) {
    const status = window.GRPGDmProcessStatus;
    return status ? status.sync('Бой · подготовка данных Lua', () => luaUnitsBeforeStatus(...args)) : luaUnitsBeforeStatus(...args);
  };
  const luaBeforeStatus = runLuaSource119;
  runLuaSource119 = async function (source, hook, context, mode) {
    const kind=mode==='check'?' · проверка':'';
    const owner=source.ownerToken?.name ? ' · '+source.ownerToken.name : '';
    const endStatus=window.GRPGDmProcessStatus?.begin('Lua · '+hook+' · '+source.name+kind+owner);
    try { return await luaBeforeStatus(source,hook,context,mode); } finally { endStatus?.(); }
  };

})();

/* v1.0.110 packaged-media hardening */
(function(){
  const api=window.CombatAudioV37;
  if(!api||api.__mediaV110)return;
  api.__mediaV110=true;
  api.addSound=async function(sectionId){
    const section=this.findSection(sectionId); if(!section)return;
    try{
      if(!window.electronAPI?.chooseCombatMedia||!window.electronAPI?.saveCombatSoundFile){
        throw new Error('Локальное файловое API недоступно');
      }
      const picked=await window.electronAPI.chooseCombatMedia({kind:'audio'});
      if(picked?.canceled)return;
      const paths=Array.isArray(picked?.filePaths)?picked.filePaths:[];
      if(!paths.length)throw new Error(picked?.message||'Файлы не выбраны');
      let added=0;
      for(const filePath of paths){
        const base=(String(filePath).split(/[\\/]/).pop()||'sound');
        const stem=base.replace(/\.[^.]+$/,'')||'sound';
        const result=await window.electronAPI.saveCombatSoundFile({filePath,preferredStem:stem});
        if(!result?.ok)throw new Error(result?.message||`Не удалось скопировать ${base}`);
        const url=String(result.fileUrl||result.url||result.localUrl||'');
        if(!url)throw new Error(`Не создан локальный URL: ${base}`);
        section.sounds.push({id:`sound_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,7)}`,name:stem,url,file:String(result.file||''),createdAt:new Date().toISOString()});
        added++;
      }
      this.save();
      if(window.UI?.activeModuleId==='combat')window.Combat?.render?.();
      window.Toast?.show?.(`Добавлено звуков: ${added}. Файлы скопированы в локальную папку приложения.`,'ok');
    }catch(error){
      console.error('COMBAT_SOUND_ADD_V110_FAILED',error);
      window.Toast?.show?.(`Ошибка добавления звука: ${error?.message||error}`,'err');
    }
  };

  api.migrateLegacyMediaV110=async function(){
    if(this.state?.mediaSchema===110)return;
    let changed=false;
    for(const section of (this.sections||[])){
      for(const sound of (section.sounds||[])){
        const current=String(sound.url||'');
        if(current.startsWith('file://'))continue;
        const source=String(sound.file||'');
        if(!source||!window.electronAPI?.saveCombatSoundFile)continue;
        try{
          const result=await window.electronAPI.saveCombatSoundFile({filePath:source,preferredStem:sound.name||'legacy_sound'});
          if(result?.ok&&(result.fileUrl||result.url)){
            sound.file=String(result.file||'');
            sound.url=String(result.fileUrl||result.url||result.localUrl||'');
            changed=true;
          }
        }catch{}
      }
    }
    this.state.mediaSchema=110;
    if(changed||this.state.mediaSchema!==110)this.save(); else this.save();
  };
  void api.migrateLegacyMediaV110();
})();
