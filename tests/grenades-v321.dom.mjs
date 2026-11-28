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
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8').replace('// New module is DM-only;', 'window.test312={positionEvents204,commitGrenade105,equipmentItem105,prepareGrenade321,processThinkers125,coverAssets321,expireCovers321,createCover321,buildCombatSnapshot104,sightSegmentBlocked105,coverBetween120,movementBlockedAt,beginCombatTransaction120,finishCombatTransaction120,coverContext312,hexNeighbours108,nearestHexNode108,updatePlayerHp105,centerOf,setConditionV138,createEquipmentUnit105,actualShot312,startWeaponAction312,beginShot312,local,applyStore,collectStoreFromRuntime,entityForToken,itemRuntimeStateV138,incomingDefense119,refreshEquipment311,movementState198,rollEvents225,requestAttackRolls119,applyLuaCommands119,runInteractiveLuaHookV138,runAutomaticHooks119,emit204,damageStages312,applyAbsorptionV138,applyHit199,wearArmorFromBlast093,routeMove312,setGrapple312,releaseGrapple312,conditionStateV138,reactionAvailable195,resources204,epochContext204,magazineState118,writeMagazineState118,disarm312,sensorDetection312,sensorSnapshot312,sharedDetection312,performLuaStandardAttackV138,startOwnTurn199,fitTokenToHex107,canCombatAct129,deviceContext312};\n// New module is DM-only;'),context,{filename:m[1]});
const {Worker}=await import('node:worker_threads');
w.electronAPI.runCombatLuaHook=payload=>new Promise((resolve,reject)=>{
 const worker=new Worker(path.join(root,'lua-sandbox-worker.cjs'));
 const timer=setTimeout(()=>{worker.terminate();reject(Error('Lua timeout'));},10000);
 worker.once('message',message=>{clearTimeout(timer);worker.terminate();resolve(message.ok?{ok:true,...message.result}:{ok:false,message:message.message});});
 worker.once('error',error=>{clearTimeout(timer);worker.terminate();reject(error);});
 worker.postMessage(payload);
});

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
const fixture=JSON.parse(fs.readFileSync('tests/fixtures/grenades-equipment9-v321.json','utf8'));
w.grenades321=fixture;
try{
 run(`applyWorldData({equipment:{EQUIPMENT:grenades321},players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm'},p:{id:'p',role:'player',displayName:'Thrower',abilityBase:{dexterity:3,endurance:8},stats:{hpCurrent:20,hpMax:20},inventory:Object.keys(grenades321).map(itemId=>({itemId,qty:4}))},q:{id:'q',role:'player',displayName:'Patient',abilityBase:{dexterity:3,endurance:8},stats:{hpCurrent:20,hpMax:20},inventory:[]}}}});App.state=makeDefaultState();App.currentUserId='gm';Sync.config={enabled:false};App.renderLive=()=>{};App.refreshAfterLocalWrite=()=>{};App.writeLocalMirrors=async()=>({ok:true});Persistence.save=async()=>({ok:true});Toast.show=()=>{};`);
 const a=w.test312;
 a.applyStore({rangeSchema:109,cameraSchema:109,scenes:{s:{id:'s',name:'Grenades',mode:'combat',width:30,height:20,assets:[],templates:[]}},runtimes:{s:{tokens:[]}},selectedSceneId:'s'});a.local.loaded=true;run("UI.openModule('combat')");
 run("Combat.getRuntime().tokens.push(createPlayerCombatToken('p'),createPlayerCombatToken('q'));Combat.getRuntime().initiativeOrder=Combat.getRuntime().tokens.map(t=>t.id);Combat.getRuntime().turnIndex=0;Combat.getRuntime().battleStarted191=true");
 const p=()=>run('Combat.getRuntime().tokens[0]'),q=()=>run('Combat.getRuntime().tokens[1]'),rt=()=>run('Combat.getRuntime()'),scene=()=>run('Combat.getScene()');
 a.fitTokenToHex107(p(),scene(),{x:4,y:4});a.fitTokenToHex107(q(),scene(),{x:7,y:4});
 w.thrower321=p();run("Combat.selectedObject={kind:'token',id:thrower321.id}");
 const qty=id=>run('App.state.users.p.inventory').find(i=>i.itemId===id)?.qty||0;
 const titles=[];
 const answer=form=>{titles.push(form.textContent);for(const select of form.querySelectorAll('select[multiple]'))for(const opt of select.options)opt.selected=true;};
 async function toss(id,custom=answer){p().actionUsed=false;p().grenadeId=id;await drive(a.commitGrenade105(a.centerOf(q())),custom);}
 const anchor='grenade_polar_anchor_grip',before=a.movementState198(q(),scene()).speed;
 await toss(anchor);assert.equal(qty(anchor),3,'one grenade consumed');assert(p().actionUsed);assert.equal(a.movementState198(q(),scene()).speed,Math.max(0,before-3),'Anchor movement penalty');
 assert.equal(q().timedModifiersV122.find(m=>m.name.includes('Полимер')).duration204.unitId,q().id);
 const smoke='grenade_smoke_ash_m8';await toss(smoke);assert.equal(rt().thinkersV125.length,1);assert(rt().thinkersV125[0].blockSight);assert(q().timedModifiersV122.some(m=>m.id.startsWith('smoke_vision_block:')));assert(a.sightSegmentBlocked105(scene(),{x:1,y:4},{x:12,y:4}));assert(a.buildCombatSnapshot104('s').scene.templates.some(t=>t.blockSight));
 const fort='grenade_ravelin_fortify';await toss(fort);const covers=rt().tokens.filter(t=>t.cover321);assert(covers.length>0&&covers.length<=2,'Fortress free segments '+JSON.stringify({errors,qty:qty(fort),log:rt().log,nodes:a.hexNeighbours108(scene(),a.nearestHexNode108(scene(),a.centerOf(q()))).map(n=>({...n,blocked:a.movementBlockedAt(scene(),n.x,n.y,'',.45,true)}))}));for(const c of covers){assert.equal(c.hpCurrent,3);assert.equal(c.defense,2);assert(c.image.startsWith('data:image/svg+xml'));assert(!rt().initiativeOrder.includes(c.id));assert(a.movementBlockedAt(scene(),...Object.values(a.centerOf(c))));}assert.equal(a.coverAssets321().length,covers.length);
 q().hpCurrent=8;a.updatePlayerHp105(q());const heal='grenade_solvaine_recovery';await toss(heal);assert.equal(q().hpCurrent,11,'Second Hand restores three HP');
 // A healing grenade also respects cannot-heal, while its declared action is still consumed.
 await a.runInteractiveLuaHookV138({id:'healing-lock322',kind:'skill',name:'Healing lock',mode:'active',ownerToken:p(),raw:{},script:'function OnAbilityExecuted(self,p) State_cannotHeal(p.target,true,{id="no-grenade-heal",duration={scope="manual"}}) end'},'OnAbilityExecuted',{caster:p(),target:q(),targets:[q()]},{damage:0,effects:[]});
 const lockedHp=q().hpCurrent;await toss(heal);assert.equal(q().hpCurrent,lockedHp);assert(p().actionUsed);
 await a.applyLuaCommands119([{kind:'remove_modifier',targetId:q().id,modifierId:'no-grenade-heal'}],{caster:p()},{effects:[]});
 q().hpCurrent=0;a.setConditionV138(q(),'dying',true);a.setConditionV138(q(),'unconscious',true);a.updatePlayerHp105(q());const critical=JSON.stringify(q().critical229);await toss(heal);assert.equal(q().hpCurrent,3);assert(a.conditionStateV138(q()).dying);assert(a.conditionStateV138(q()).unconscious);assert.equal(JSON.stringify(q().critical229),critical);
 const defense=a.incomingDefense119(q(),'heavy',null,'explosive');assert.equal(a.applyAbsorptionV138({damage:0,effects:[]},defense).explosiveHit,false);assert.equal(a.applyAbsorptionV138({damage:4,effects:[]},defense).explosiveHit,true);assert(!titles.some(t=>/ошеломлен/i.test(t)),'zero grenades never ask shock');
 const custom={...fixture[smoke],luaScript:'-- custom'};assert.equal(w.GRPGGrenadeCatalogV321.upgrade(custom).luaScript,'-- custom');
 // Cancelling the grenade-specific request preserves inventory, action and modifiers.
 const anchorQty=qty(anchor),mods=JSON.stringify(q().timedModifiersV122);p().actionUsed=false;
 await toss(anchor,form=>{if(form.elements.answer204?.multiple){form.querySelector('[data-lua-decline-v119]').click();return false;}answer(form);});assert.equal(qty(anchor),anchorQty);assert.equal(p().actionUsed,false);assert.equal(JSON.stringify(q().timedModifiersV122),mods);
 // Leaving and reentering the real smoke area runs the original saved thinker script.
 const inside=a.centerOf(q());a.fitTokenToHex107(q(),scene(),{x:15,y:4});await a.positionEvents204(q(),inside,'placement');assert(!q().timedModifiersV122.some(m=>m.id.startsWith('smoke_vision_block:')));
 const outside=a.centerOf(q());a.fitTokenToHex107(q(),scene(),inside);q().hpCurrent=3;await a.positionEvents204(q(),outside,'placement');assert(q().timedModifiersV122.some(m=>m.id.startsWith('smoke_vision_block:')));
 // Command receipts persist and prevent a worker batch from repeating HP or cover changes.
 const commands=[{kind:'heal',targetId:q().id,amount:1,preserveCritical321:true},{kind:'create_cover321',position:{x:12,y:10},count:1,radius:2,hp:3,armorBonus:2,hardness:2,durationRounds:2}];const ctx={caster:p(),eventId204:'replay321',scriptSource:{id:'replay',kind:'equipment',ownerToken:p()},sourceName:'Replay'};
 await a.applyLuaCommands119(commands,ctx,{effects:[]});const healed=q().hpCurrent,coverCount=a.coverAssets321().length;await a.applyLuaCommands119(commands,ctx,{effects:[]});assert.equal(q().hpCurrent,healed);assert.equal(a.coverAssets321().length,coverCount);
 const snapshot=a.buildCombatSnapshot104('s');assert(snapshot.runtime.tokens.some(t=>t.cover321&&t.image));assert(snapshot.scene.assets.some(t=>t.coverArmorBonus===2));
 const c=rt().tokens.find(t=>t.cover321);const mid=a.centerOf(c);assert.equal(a.coverBetween120(scene(),{x:mid.x-2,y:mid.y},{x:mid.x+2,y:mid.y}).armorBonus,2);c.hpCurrent=0;assert(!a.coverAssets321().some(row=>row.id===c.id));assert(!a.movementBlockedAt(scene(),mid.x,mid.y));
 const persisted=JSON.parse(JSON.stringify(a.collectStoreFromRuntime()));a.applyStore(persisted);assert(rt().tokens.some(t=>t.cover321));assert(rt().thinkersV125[0].blockSight);
 rt().round=10;await a.processThinkers125();assert.equal(rt().thinkersV125.length,0);assert.equal(a.coverAssets321().length,0);assert(!rt().tokens.some(t=>t.cover321));
 // A failing command after a heal rolls back the whole grenade ability application.
 w.savedFort321=run("Data.getItem('grenade_ravelin_fortify').luaScript");run("Data.getItem('grenade_ravelin_fortify').luaEnabled=true;Data.getItem('grenade_ravelin_fortify').luaScript='function OnAbilityExecuted(self,p) Heal(self:GetCaster(),p.targets[1],1);SetAbsOrigin(self:GetCaster(),Vector(-1,-1)) end'");
 const beforeFailure={hp:q().hpCurrent,qty:qty(fort)};await toss(fort);assert.equal(q().hpCurrent,beforeFailure.hp);assert.equal(qty(fort),beforeFailure.qty);assert.equal(p().actionUsed,false);assert(errors.some(e=>e.includes('SCENE_GRENADE_V119_FAILED')));errors.length=0;run("Data.getItem('grenade_ravelin_fortify').luaScript=savedFort321");
 // Native positive explosive damage retains its physical damage and shock dialogs.
 q().hpCurrent=20;a.setConditionV138(q(),'dying',false);a.setConditionV138(q(),'unconscious',false);a.updatePlayerHp105(q());
 const native='grenade_vector_needleburst';await toss(native,form=>{answer(form);if(form.elements.damageRoll)form.elements.damageRoll.value='3';});assert.equal(q().hpCurrent,17);assert.equal(qty(native),3);assert(titles.some(t=>/Ошеломление от взрыва/.test(t)));
 const blackout='grenade_ashfall_occlusion';await toss(blackout);assert(rt().thinkersV125.some(t=>t.blockSight));
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS grenade v321 native runtime and real Lua: Anchor, smoke, Fortress, healing, critical state, zero shock, save and expiry');
}finally{await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
