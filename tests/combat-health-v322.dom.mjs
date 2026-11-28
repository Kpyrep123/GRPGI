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
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8').replace('// New module is DM-only;', 'window.test312={modifierRows322,removePlayerModifier322,processTimedModifiers122,expire204,resetSession193,ensureSession193,refreshRuntimeSources122,beginCombatTransaction120,finishCombatTransaction120,coverContext312,hexNeighbours108,nearestHexNode108,updatePlayerHp105,centerOf,setConditionV138,createEquipmentUnit105,actualShot312,startWeaponAction312,beginShot312,local,applyStore,collectStoreFromRuntime,entityForToken,itemRuntimeStateV138,incomingDefense119,refreshEquipment311,movementState198,rollEvents225,requestAttackRolls119,applyLuaCommands119,runInteractiveLuaHookV138,runAutomaticHooks119,emit204,damageStages312,applyAbsorptionV138,applyHit199,wearArmorFromBlast093,routeMove312,setGrapple312,releaseGrapple312,conditionStateV138,reactionAvailable195,resources204,epochContext204,magazineState118,writeMagazineState118,disarm312,sensorDetection312,sensorSnapshot312,sharedDetection312,performLuaStandardAttackV138,startOwnTurn199,fitTokenToHex107,canCombatAct129,deviceContext312};\n// New module is DM-only;'),context,{filename:m[1]});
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
try{
 run(`applyWorldData({players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm'},p:{id:'p',role:'player',displayName:'Actor',abilityBase:{endurance:3},stats:{hpCurrent:10,hpMax:10}},q:{id:'q',role:'player',displayName:'Target',abilityBase:{endurance:3},stats:{hpCurrent:10,hpMax:10}}}}});App.state=makeDefaultState();App.currentUserId='gm';Sync.config={enabled:false};App.renderLive=()=>{};App.refreshAfterLocalWrite=()=>{};App.writeLocalMirrors=async()=>({ok:true});Persistence.save=async()=>({ok:true});Toast.show=()=>{};`);
 const a=w.test312;
 a.applyStore({rangeSchema:109,cameraSchema:109,scenes:{s:{id:'s',name:'Test',mode:'combat',width:30,height:20,fogMode:'off',assets:[],templates:[]}},runtimes:{s:{tokens:[]}},selectedSceneId:'s'});a.local.loaded=true;run("UI.openModule('combat')");
 run("Combat.getRuntime().tokens.push(createPlayerCombatToken('p'),createPlayerCombatToken('q'));Combat.getRuntime().initiativeOrder=Combat.getRuntime().tokens.map(t=>t.id);Combat.getRuntime().turnIndex=0;Combat.getRuntime().battleStarted191=true;Combat.render()");
 const p=()=>run('Combat.getRuntime().tokens[0]'),q=()=>run('Combat.getRuntime().tokens[1]'),rt=()=>run('Combat.getRuntime()');
 const execute=(code,event)=>a.runInteractiveLuaHookV138({id:'health322',name:'Health',kind:'skill',mode:'active',ownerToken:p(),raw:{},script:'function OnAbilityExecuted(self,p) '+code+' end'},'OnAbilityExecuted',{caster:p(),target:q(),targets:[q()],eventId204:event},{damage:0,effects:[]});
 run("Wiki.showEntity('player','q')");assert(w.document.querySelector('#wiki-detail [data-player-modifiers322]'),'archive player card exposes DM controls');
 const rules=w.GRPGCombatRulesV119,states=w.GRPGCombatStateV291;
 const trauma=JSON.stringify(q().traumaV195);await execute('TemporaryHealth(self:GetCaster(),p.target,-20,{id="health",duration={scope="manual"}})');assert.equal(q().hpMax,1);assert.equal(q().hpCurrent,1);assert.equal(JSON.stringify(q().traumaV195),trauma,'max changes are not damage');assert.equal(run('normalizePlayerProfileV2(App.state.users.q).stats.hpMax'),1);
 await execute('RemoveModifier(p.target,"health")');assert.equal(q().hpMax,10);assert.equal(q().hpCurrent,1,'restoring max HP does not heal current HP');
 await execute('TemporaryHealth(self:GetCaster(),p.target,5,{id="health",duration={scope="turn",unitId=p.target,count=1,phase="end"}})');assert.equal(q().hpMax,15);assert.equal(q().hpCurrent,1);await a.expire204('OnTurnEnd',q(),{effects:[]});assert.equal(q().hpMax,10);
 await execute('State_cannotHeal(p.target,true,{id="lock",duration={scope="manual"}});assert(p.target:CannotHeal());Heal(self:GetCaster(),p.target,7)');assert.equal(q().hpCurrent,1);assert(states.cannotHeal(q()));assert(states.cannotHeal(run('App.state.users.q')));assert(rules.applyHeal(q(),5).blocked);await execute('p.target:Heal(5,self:GetCaster())');assert.equal(q().hpCurrent,1);
 await execute('AddInjuryPoints(p.target,4);HealInjury(p.target,2);HealInjuryPoints(p.target,2);SetInjuryPoints(p.target,0)');assert.equal(q().traumaV195.injuryPoints,4,'all healing of injury is blocked too');
 await execute('ApplyModifier(self:GetCaster(),p.target,{id="regen",duration={scope="manual"},onTurnStartHeal=3})');await a.processTimedModifiers122(q(),'start',{effects:[]});assert.equal(q().hpCurrent,1,'periodic healing is blocked');
 // Independent sources cannot remove each other by disabling their own state.
 await execute('State_cannotHeal(p.target,true,{id="second",duration={scope="battle"}});State_cannotHeal(p.target,false,{id="lock"});assert(p.target:CannotHeal())');assert(states.cannotHeal(q()));
 await execute('State_cannotHeal(p.target,false,{id="second"});assert(p.target:CanHeal());Heal(self:GetCaster(),p.target,2)');assert.equal(q().hpCurrent,3);
 await execute('TemporaryHealth(self:GetCaster(),p.target,-99,{id="persistent",duration={scope="manual"}});State_cannotHeal(p.target,true,{id="persistent-lock",duration={scope="manual"}})');
 const modifiersBeforeCancel=JSON.stringify(q().timedModifiersV122);await drive(run("Combat.openModifierManager322('q')"),form=>{form.querySelector('[data-lua-decline-v119]').click();return false;});assert.equal(JSON.stringify(q().timedModifiersV122),modifiersBeforeCancel);
 const saved=JSON.parse(JSON.stringify(a.collectStoreFromRuntime()));a.applyStore(saved);assert.equal(q().hpMax,1);assert(states.cannotHeal(q()));assert(a.modifierRows322('q').some(r=>r.duration.includes('Бессрочно')));
 // DM command removes an indefinite modifier and persists it in scene and profile.
 await a.removePlayerModifier322('q','timed:persistent');assert.equal(q().hpMax,10);assert(!run('App.state.users.q.combatState093.lua204.modifiers').some(m=>m.id==='persistent'));
 await a.removePlayerModifier322('q','timed:persistent-lock');assert(!states.cannotHeal(q()));
 // The actual dialog removes the selected row and can then be closed.
 await execute('State_cannotHeal(p.target,true,{id="dialog-lock",duration={scope="manual"}})');let selected=false;
 await drive(run("Combat.openModifierManager322('q')"),form=>{const radio=form.querySelector('input[value="timed:dialog-lock"]');if(radio&&!selected){radio.checked=true;selected=true;return;}form.querySelector('[data-lua-decline-v119]').click();return false;});assert(selected);assert(!states.cannotHeal(q()));
 run("App.state.users.q.modifiers=[{id:'manual',target:'max_hp',op:'add',value:-99,enabled:true}]");a.refreshRuntimeSources122();assert.equal(q().hpMax,1);await a.removePlayerModifier322('q','personal:0');assert.equal(q().hpMax,10);
 // Profile-only character: removing an effect must work without a placed token.
 await execute('TemporaryHealth(self:GetCaster(),p.target,-99,{id="offscene",duration={scope="manual"}})');run('Combat.getRuntime().tokens.splice(1,1)');await a.removePlayerModifier322('q','timed:offscene');assert.equal(run('App.state.users.q.stats.hpMax'),10);
 // New battle clears battle effects, while merely pausing preserves them.
 const target=p();await a.runInteractiveLuaHookV138({id:'battle',name:'Battle',kind:'skill',mode:'active',ownerToken:target,raw:{},script:'function OnAbilityExecuted(self,p) TemporaryHealth(self:GetCaster(),self:GetCaster(),-99);State_cannotHeal(self:GetCaster(),true) end'},'OnAbilityExecuted',{caster:target},{damage:0,effects:[]});assert.equal(p().hpMax,1);assert(states.cannotHeal(p()));a.ensureSession193();a.resetSession193('battle');a.refreshRuntimeSources122();a.updatePlayerHp105(p());assert.equal(p().hpMax,10);assert(!states.cannotHeal(p()));
 await execute('TemporaryHealth(self:GetCaster(),self:GetCaster(),-99,{id="manual-preserved",duration={scope="manual"}})');a.resetSession193('battle');a.refreshRuntimeSources122();assert.equal(p().hpMax,1,'manual maximum survives a new battle until DM removal');await a.removePlayerModifier322('p','timed:manual-preserved');assert.equal(p().hpMax,10);
 run("App.currentUserId='p'");await assert.rejects(a.removePlayerModifier322('p','anything'),/ДМ/);run("App.currentUserId='gm'");
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS v322 health: signed max HP floor/expiry, cannot-heal state, real Lua readback, periodic/trauma healing, save/load, DM removal/dialog, profile-only removal, battle reset and permission');
}finally{await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
