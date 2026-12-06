// npm install --prefix /tmp/grpgi-test-dom happy-dom
// HAPPY_DOM_MODULE=/tmp/grpgi-test-dom/node_modules/happy-dom/lib/index.js node tests/combat-v225.dom.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const {Window}=await import(process.env.HAPPY_DOM_MODULE?pathToFileURL(process.env.HAPPY_DOM_MODULE):'happy-dom');
const root=process.cwd();
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'grpgi-v134-'));
const errors=[];
const w=new Window({url:'https://grpgi.test',settings:{disableJavaScriptFileLoading:true,disableCSSFileLoading:true,disableComputedStyleRendering:true}});
const context=vm.isContext(w)?w:vm.createContext(w);
const run=code=>vm.runInContext(code,context);
w.setInterval=()=>0;w.requestAnimationFrame=()=>0;
const windowAdd=w.addEventListener.bind(w),documentAdd=w.document.addEventListener.bind(w.document);
w.addEventListener=(type,...args)=>{if(type!=='load')return windowAdd(type,...args)};
w.document.addEventListener=(type,...args)=>{if(type!=='DOMContentLoaded')return documentAdd(type,...args)};
w.console={...console,log(){},debug(){},warn(...args){errors.push(args.map(String).join(' '))},error(...args){errors.push(args.map(String).join(' '))}};
w.electronAPI={appVersion:'1.0.134',debugLog:async()=>{},saveWorldData:async world=>{
 fs.writeFileSync(path.join(scratch,'world.json'),JSON.stringify(world));return{ok:true,world:JSON.parse(fs.readFileSync(path.join(scratch,'world.json'),'utf8'))};
},loadWorldData:async()=>({ok:true,world:JSON.parse(fs.readFileSync(path.join(scratch,'world.json'),'utf8'))}),saveWorldSection:async(type,payload)=>{
 const world=JSON.parse(fs.readFileSync(path.join(scratch,'world.json'),'utf8'));world[type]=payload;fs.writeFileSync(path.join(scratch,'world.json'),JSON.stringify(world));return{ok:true};
},exportWorldSectionJson:async(type,payload)=>{fs.writeFileSync(path.join(scratch,type+'.json'),JSON.stringify(payload));return{ok:true,fileName:type+'.json'}}};
const html=fs.readFileSync(path.join(root,'renderer/index.html'),'utf8');
w.document.write(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
// Every renderer script is evaluated unmodified, in index.html order, sharing
// browser-style lexical globals. Only OS/cloud/bootstrap boundaries are mocked.
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8').replace('// New module is DM-only;', 'window.test312={luaNativeEquipment,populateLuaDistances, luaUnitRows119,withEquipmentBaseline:fn=>{equipmentBaseline311=true;try{return fn();}finally{equipmentBaseline311=false;}},withOperationCache:fn=>{const before=operation194;operation194={};try{return fn();}finally{operation194=before;}},modifierRows322,removePlayerModifier322,processTimedModifiers122,expire204,resetSession193,ensureSession193,refreshRuntimeSources122,beginCombatTransaction120,finishCombatTransaction120,coverContext312,hexNeighbours108,nearestHexNode108,updatePlayerHp105,centerOf,setConditionV138,createEquipmentUnit105,actualShot312,startWeaponAction312,beginShot312,local,applyStore,collectStoreFromRuntime,entityForToken,itemRuntimeStateV138,incomingDefense119,refreshEquipment311,movementState198,rollEvents225,requestAttackRolls119,applyLuaCommands119,runInteractiveLuaHookV138,runAutomaticHooks119,emit204,damageStages312,applyAbsorptionV138,applyHit199,wearArmorFromBlast093,routeMove312,setGrapple312,releaseGrapple312,conditionStateV138,reactionAvailable195,resources204,epochContext204,magazineState118,writeMagazineState118,disarm312,sensorDetection312,sensorSnapshot312,sharedDetection312,performLuaStandardAttackV138,startOwnTurn199,fitTokenToHex107,canCombatAct129,deviceContext312};\n// New module is DM-only;'),context,{filename:m[1]});
const {CombatLuaPool331}=await import('../combat-lua-pool-v331.cjs');
const pool=new CombatLuaPool331(path.join(root,'lua-sandbox-worker.cjs'));
const timings=[];w.electronAPI.debugLog=async(label,payload)=>{if(label==='COMBAT_TURN_TIMING')timings.push(JSON.parse(JSON.stringify(payload)));};
const luaRequests=[];
let rejectReactionBatch=false;
w.electronAPI.runCombatLuaHook=async payload=>{
 luaRequests.push({mode:payload.mode,hook:payload.hook,source:payload.input?.source?.id,
   geometryKeys:Object.keys(payload.input?.params?.geometry204||{}).length,
   sharedUnits:payload.mode==='check-batch'&&payload.input.units.length,
   embeddedUnits:payload.checks?.some(check=>Object.hasOwn(check.input,'units'))});
 if(rejectReactionBatch&&payload.mode==='check-batch')return{ok:false,message:'simulated batch limit'};
 try{return{ok:true,...await pool.run(payload,2000)};}catch(error){return{ok:false,message:error.message};}
};

const pause=()=>new Promise(resolve=>setTimeout(resolve,8));
async function drive(promise,custom){
 let done=false,result,failure;promise.then(v=>{done=true;result=v},e=>{done=true;failure=e});let last;
 for(let count=0;!done&&count<1600;count++){
  const form=w.document.querySelector('.scene-lua-overlay-v119 form');
  if(form&&form!==last){last=form;if(custom&&custom(form)===false){await pause();continue;}
   for(const input of form.querySelectorAll('input[type=number]'))if(!input.value)input.value=input.name==='defenseRoll'?'2':input.name==='damageRoll'?'4':'20';
   form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  }await pause();
 }
 if(!done)throw Error('Modal sequence timed out');if(failure)throw failure;return result;
}
try{
 run(`applyWorldData({skills:{SKILLS:{turn:{id:'turn',name:'Turn hooks',activationType:'passive',luaEnabled:true,luaScript:"function GetCostMode() return 'scripted' end function OnTurnEnd(self,p) self:SetData('ends',self:GetData('ends',0)+1) end function OnTurnStart(self,p) self:SetData('starts',self:GetData('starts',0)+1);self:GetCaster():Heal(1) end"},reaction:{id:'reaction',name:'Turn reaction',activationType:'reaction',luaEnabled:true,luaScript:"function GetCostMode() return 'scripted' end function GetEventScope() return 'scene' end function OnTurnStart(self,p) SpendReaction(self:GetCaster());self:SetData('used',self:GetData('used',0)+1);self:SetData('seenHealth',p.target:GetHealth()) end"},watch:{id:'watch',name:'Spatial check',activationType:'reaction',luaEnabled:true,luaScript:"function CanOnTurnStart(self,p) local distance=DistanceBetween(self:GetCaster(),p.target,{mode='center'});return distance<0 end function OnTurnStart() error('unavailable reaction executed') end"}}},players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm'},p:{id:'p',role:'player',displayName:'Actor',skills:['turn','reaction'],abilityBase:{endurance:3},stats:{hpCurrent:10,hpMax:10}},q:{id:'q',role:'player',displayName:'Target',skills:['turn','watch'],abilityBase:{endurance:3},stats:{hpCurrent:10,hpMax:10}}}}});App.state=makeDefaultState();App.currentUserId='gm';Sync.config={enabled:false};App.renderLive=()=>{};App.refreshAfterLocalWrite=()=>{};App.writeLocalMirrors=async()=>({ok:true});Persistence.save=async()=>({ok:true});Toast.show=()=>{};`);
 const a=w.test312;
 a.applyStore({rangeSchema:109,cameraSchema:109,scenes:{s:{id:'s',name:'Turn',mode:'combat',width:30,height:20,fogMode:'off',assets:[],templates:[]}},runtimes:{s:{tokens:[]}},selectedSceneId:'s'});a.local.loaded=true;run("UI.openModule('combat')");
 run("Combat.getRuntime().tokens.push(createPlayerCombatToken('p'),createPlayerCombatToken('q'));Combat.getRuntime().initiativeOrder=Combat.getRuntime().tokens.map(t=>t.id);Combat.getRuntime().turnIndex=0;Combat.getRuntime().battleStarted191=true;Combat.getRuntime().round=1;Combat.getRuntime().tokens[1].hpCurrent=8;Combat.render()");
 // The same 23-unit geometry must build once. Moving or resizing a unit
 // invalidates only its pairs, and fresh Lua rows don't share distance objects.
 run(`(() => {
  const size=window.GRPGUnitSizeV184, original=size.distance;
  const tokens=Array.from({length:23},(_,i)=>({id:String(i),x:i,y:i%4,w:1,h:1,unitSize:i%3===0?'large':'normal',footprintV184:true}));
  let calls=0;
  size.distance=(...args)=>{calls++;return original(...args);};
  const rows=()=>{const result=tokens.map(t=>({id:t.id,distances:{}}));test312.populateLuaDistances(result,tokens,Combat.getScene());return result;};
  try {
   const expected=JSON.stringify(rows());calls=0;
   test312.withOperationCache(()=>{
    const first=rows();
    if(JSON.stringify(first)!==expected||calls!==253)throw Error('Initial distances differ');
    if(JSON.stringify(rows())!==expected||calls!==253)throw Error('Unchanged distances recalculated');
    tokens[0].x+=8;tokens[0].unitSize='huge';
    const moved=rows();
    if(calls!==275||moved[0].distances[1]!==original(tokens[0],tokens[1]))throw Error('Moved footprint cache is stale');
    if(first[0].distances[1]===moved[0].distances[1])throw Error('Prior snapshot was mutated');
   });
  } finally {size.distance=original;}
 })()`);
 // The scene contains non-acting objects as well as the two initiative actors.
 run(`for(let i=0;i<22;i++)Combat.getRuntime().tokens.push({id:'extra-'+i,name:'Fixture '+i,x:i,y:2,w:1,h:1,hpCurrent:0,hpMax:1})`);
 assert.equal(run('Combat.getRuntime().tokens.length'),24);
 // Native equipment reuse must preserve old snapshots and invalidate state
 // that the next Lua hook may observe.
 run(`(() => {
  const api=window.GRPGEquipmentStatsV311, test=test312;
  const token={id:'equipment-cache-test'}, item={id:'test-armor',type:'armor',durabilityMax:10,
    modifiers:[{target:'armor_class',op:'add',value:4,condition:'has_skill',conditionValue:'trained'}]};
  const entity={skills:['trained']};
  const read=()=>test.luaNativeEquipment(token,'armor',item,entity);
  const baseline=JSON.stringify(read());
  test.withOperationCache(()=>{
   const first=read();
   if(JSON.stringify(first)!==baseline||first!==read())throw Error('Native equipment was not reused');
   entity.skills=[];
   if(read().effectiveStats.armorClass!==0)throw Error('Skill condition is stale');
   entity.skills=['trained'];
   const copy=test.itemRuntimeStateV138(token,item,'armor');
   copy.durability=0;
   if(read().effectiveStats.armorClass!==0)throw Error('Broken armor is stale');
   if(JSON.stringify(first)!==baseline)throw Error('Earlier projection was mutated');
  });
 })()`);
 const rt=()=>run('Combat.getRuntime()');
 await drive(run('Combat.nextTurn()'));
 assert.equal(rt().turnIndex,1);assert.equal(rt().tokens[1].hpCurrent,9);
 assert.equal(rt().tokens[0].luaState204['skill:turn'].ends,1);assert.equal(rt().tokens[1].luaState204['skill:turn'].starts,1);
 assert.equal(rt().tokens[0].luaState204['skill:reaction'].used,1);
 assert.equal(rt().tokens[0].luaState204['skill:reaction'].seenHealth,9);
 const batches=luaRequests.filter(row=>row.mode==='check-batch');
 assert(batches.length>0&&batches.every(row=>row.sharedUnits===24&&!row.embeddedUnits));
 assert(luaRequests.some(row=>row.mode==='check'&&row.source==='watch'&&row.geometryKeys>0),'geometry is resolved only for the requesting check');
 const executedReaction=luaRequests.findIndex(row=>row.mode==='execute'&&row.source==='reaction');
 assert(executedReaction>=0&&luaRequests.slice(executedReaction+1).some(row=>row.mode==='check'&&row.source==='watch'),
  'unselected reactions are checked again after the chosen reaction');
 assert.equal(timings.length,1);assert(timings[0].luaCalls>0);assert(timings[0].luaStatsMs>0);assert(timings[0].luaDefenseMs>0);assert(timings[0].luaUnitProjectionHits>timings[0].luaUnitProjectionBuilds);assert(timings[0].OnTurnEndMs>=0);assert(timings[0].OnTurnStartMs>=0);assert(timings[0].checkpointMs>=0);
 assert(Number.isFinite(timings[0].modalWaitMs));assert.equal(timings[0].failed,false);
 assert(timings[0].luaBatchedReactionChecks>=2);
 rejectReactionBatch=true;
 await drive(run('Combat.nextTurn()'));
 assert(timings[1].luaReactionBatchFallbacks>=1);
 assert.equal(timings[1].failed,false);
 assert.equal(rt().turnIndex,0);assert.equal(rt().round,2);assert.equal(timings.length,2);
 assert.equal(rt().tokens[0].luaState204['skill:turn'].starts,1);assert.equal(rt().tokens[1].luaState204['skill:turn'].ends,1);
 // Compare incremental snapshots against the normal uncached path in a scene
 // where every token has equipment. Simulate changes between Lua inputs.
 const comparison=run(`(() => {
  const test=test312, runtime=Combat.getRuntime(),scene=Combat.getScene();
  const armor=EQUIPMENT.fixtureArmor={id:'fixtureArmor',name:'Test armor',type:'armor',durabilityMax:10,modifiers:[{id:'armor-defense',target:'defense',op:'add',value:3}]};
  const weapon=EQUIPMENT.fixtureWeapon={id:'fixtureWeapon',name:'Test weapon',type:'weapon',damage:'3',
    magazineSize:6,ammoTypeId:'fixtureAmmo'};
  EQUIPMENT.fixtureAmmo={id:'fixtureAmmo',name:'Test ammo',type:'ammo',mass:.1};
  const slots={armor:armor.id,primaryWeapon:weapon.id};
  const inventory=()=>[{itemId:armor.id,qty:1},{itemId:weapon.id,qty:1},{itemId:'fixtureAmmo',qty:9}];
  for(const token of runtime.tokens){
   if (token.playerId) {
    const profile={...(App.state.users[token.playerId] || PLAYER_TEMPLATES[token.playerId]),equipmentSlots:{...slots},inventory:inventory()};
    window.GRPGItemInstancesV215.normalize(profile,id=>EQUIPMENT[id]);
    App.state.users[token.playerId]=profile;
   } else {
    token.npcId='fixtureNpc';
    const owner={id:token.id,equipmentSlots:{...slots},inventory:inventory()};
    window.GRPGItemInstancesV215.normalize(owner,id=>EQUIPMENT[id]);
    token.npcGearV287={schema:1,equipmentSlots:owner.equipmentSlots};
    token.combatInventoryV120=owner.inventory;
   }
  }
  NPCS.fixtureNpc={id:'fixtureNpc',name:'Test NPC'};
  const read=()=>test.luaUnitRows119(runtime,scene);
  const measure=()=>{const start=performance.now();for(let i=0;i<35;i++)read();return performance.now()-start;};
  read();read();
  const uncachedMs=measure();
  return test.withOperationCache(()=>{
   const cachedMs=measure();
   const first=read(), same=read(), original=JSON.stringify(first);
   if(first[0].equipped!==same[0].equipped||first[1].stats!==same[1].stats)throw Error('Unchanged rows rebuilt');
   const [unit,other]=runtime.tokens;
   const statsApi=window.GRPGEquipmentStatsV311;
   const weaponRow=same[0].equipped.find(row=>row.slot==='primaryWeapon');
   // The equipment worker supplies one override. A movement or attack
   // alternates native and effective rows without changing either here.
   const override={...weaponRow,effectiveStats:{...weaponRow.effectiveStats,damage:12}};
   statsApi.set(unit,[override]);
   const effective=read(), baseline=test.withEquipmentBaseline(read);
   if(effective[0].equipped.find(row=>row.slot==='primaryWeapon').effectiveStats.damage!==12
     ||baseline[0].equipped.find(row=>row.slot==='primaryWeapon').effectiveStats.damage!==3)throw Error('Equipment views were mixed');
   if(read()[0].equipped!==effective[0].equipped||test.withEquipmentBaseline(read)[0].equipped!==baseline[0].equipped
     ||baseline[1].equipped!==effective[1].equipped)throw Error('Alternating equipment views caused rebuilds');
   statsApi.set(unit,[]);
   const beforeMovement=read();
   unit.movedThisTurn=(unit.movedThisTurn||0)+1;
   unit.actionUsed=true;
   const afterMovement=read();
   if(afterMovement[0].stats!==beforeMovement[0].stats||afterMovement[0].movementRemaining!==beforeMovement[0].movementRemaining-1
     ||afterMovement[0].actionAvailable)throw Error('Spent movement/actions did not update independently');
   const armorCopy=test.itemRuntimeStateV138(unit,armor,'armor');
   armorCopy.durability=0;
   const afterWear=read();
   if(!afterWear[0].equipped.find(row=>row.slot==='armor').broken||afterWear[0].stats.armorAbsorption!==0)throw Error('Armor break was not projected');
   if(afterWear[1].stats!==same[1].stats)throw Error('Unchanged unit rebuilt after wear');
   const profile=App.state.users[unit.playerId];
   profile.inventory.find(row=>row.itemId==='fixtureAmmo').qty=3;
   test.writeMagazineState118(unit,weapon,{loaded:2,ammoTypeId:'fixtureAmmo'},'primaryWeapon');
   unit.hpCurrent=3;
   unit.timedModifiersV122=[{id:'movement',effects:[{property:'movement',operation:'add',value:4}]}];
   const changed=read();
   if(changed[0].inventory.find(row=>row.itemId==='fixtureAmmo').qty!==3||changed[0].equipped.find(row=>row.slot==='primaryWeapon').ammo!==2
     ||changed[0].stats.hpCurrent!==3||changed[0].stats.movement<=afterWear[0].stats.movement)throw Error('In-place combat changes became stale');
   const settled=read();
   other.x+=8;
   const moved=read();
   if(moved[1].x===settled[1].x||moved[1].stats!==settled[1].stats)throw Error('Position must update independently');
   armor.modifiers[0].value=5;
   const final=read();
   if(final[1].stats.armorAbsorption!==5)throw Error('In-place catalog edit became stale');
   if(JSON.stringify(first)!==original)throw Error('Earlier projected rows were mutated');
   return {uncachedMs,cachedMs,last:JSON.stringify(final)};
  });
 })()`);
 assert.equal(comparison.last,run('JSON.stringify(test312.luaUnitRows119(Combat.getRuntime(),Combat.getScene()))'));
 console.log('35 Lua snapshots, 24 equipped tokens:',Math.round(comparison.uncachedMs),'ms uncached,',Math.round(comparison.cachedMs),'ms incremental');
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('PASS pooled real turn runtime: ordered end/start hooks, one heal/reaction, round wrap, durable checkpoints and timing report');
 console.log('TURN v331 fixture timings:',JSON.stringify(timings));
}finally{pool.close();await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
