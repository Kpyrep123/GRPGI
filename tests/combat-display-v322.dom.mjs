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
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8').replace('// New module is DM-only;', 'window.test312={installTurnProfiler322(){const rows=window.turnProfile322={};const wrap=(name,fn)=>function(...args){const start=performance.now();const end=()=>{const row=rows[name]||={calls:0,ms:0};row.calls++;row.ms+=performance.now()-start;};try{const result=fn.apply(this,args);if(result?.then)return result.finally(end);end();return result;}catch(e){end();throw e;}};luaUnitRows119=wrap("snapshot",luaUnitRows119);runLuaSource119=wrap("hook",runLuaSource119);refreshEquipment311=wrap("equipment",refreshEquipment311);writeOperation194=wrap("journal",writeOperation194);persistCombatProfiles105=wrap("profiles",persistCombatProfiles105);Combat.render=wrap("render",Combat.render);},buildCombatSnapshot104,playerNamesButton322,beginCombatTransaction120,finishCombatTransaction120,coverContext312,hexNeighbours108,nearestHexNode108,updatePlayerHp105,centerOf,setConditionV138,createEquipmentUnit105,actualShot312,startWeaponAction312,beginShot312,local,applyStore,collectStoreFromRuntime,entityForToken,itemRuntimeStateV138,incomingDefense119,refreshEquipment311,movementState198,rollEvents225,requestAttackRolls119,applyLuaCommands119,runInteractiveLuaHookV138,runAutomaticHooks119,emit204,damageStages312,applyAbsorptionV138,applyHit199,wearArmorFromBlast093,routeMove312,setGrapple312,releaseGrapple312,conditionStateV138,reactionAvailable195,resources204,epochContext204,magazineState118,writeMagazineState118,disarm312,sensorDetection312,sensorSnapshot312,sharedDetection312,performLuaStandardAttackV138,startOwnTurn199,fitTokenToHex107,canCombatAct129,deviceContext312};\n// New module is DM-only;'),context,{filename:m[1]});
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
 run(`applyWorldData({players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm'},p:{id:'p',role:'player',displayName:'Actor',abilityBase:{endurance:3},stats:{hpCurrent:10,hpMax:10}}}}});App.state=makeDefaultState();App.currentUserId='gm';Sync.config={enabled:false};App.renderLive=()=>{};App.refreshAfterLocalWrite=()=>{};App.writeLocalMirrors=async()=>({ok:true});Persistence.save=async()=>({ok:true});Toast.show=()=>{};`);
 const a=w.test312;
 a.applyStore({rangeSchema:109,cameraSchema:109,scenes:{s:{id:'s',name:'Test',mode:'combat',width:30,height:20,fogMode:'off',assets:[],templates:[]}},runtimes:{s:{tokens:[]}},selectedSceneId:'s'});a.local.loaded=true;run("UI.openModule('combat')");
 run("Combat.getRuntime().tokens.push(createPlayerCombatToken('p'));Combat.getRuntime().initiativeOrder=Combat.getRuntime().tokens.map(t=>t.id);Combat.getRuntime().turnIndex=0;Combat.getRuntime().battleStarted191=true;Combat.render()");
 const scene=()=>run('Combat.getScene()'),token=()=>run('Combat.getRuntime().tokens[0]');
 const button=()=>w.document.querySelector('[data-player-names322]');assert(button());assert.equal(button().getAttribute('aria-pressed'),'true');button().click();assert.equal(scene().showTokenNames322,false);assert.equal(button().getAttribute('aria-pressed'),'false');
 const hidden=a.buildCombatSnapshot104('s');assert.equal(hidden.scene.showTokenNames322,false);assert.equal(hidden.runtime.tokens[0].showNameToPlayers,true,'global labels do not override individual identity settings');
 const stored=JSON.parse(JSON.stringify(a.collectStoreFromRuntime()));a.applyStore(stored);assert.equal(scene().showTokenNames322,false);run('Combat.render()');button().click();assert.equal(scene().showTokenNames322,true);
 const viewport=w.document.querySelector('#combat-stage-viewport');Object.defineProperty(viewport,'clientWidth',{value:1200,configurable:true});Object.defineProperty(viewport,'clientHeight',{value:800,configurable:true});
 run('Combat.getViewState().zoom=20;Combat.applyViewTransform()');assert.match(w.document.querySelector('#combat-stage').style.transform,/scale\(20/);
 run('Combat.handleViewWheel({deltaY:-1,clientX:500,clientY:400,preventDefault(){}})');assert(run('Combat.getViewState().zoom')>20);
 const zoom=run('Combat.getViewState().zoom'),camera=JSON.parse(JSON.stringify(a.collectStoreFromRuntime()));a.applyStore(camera);assert.equal(run('Combat.getViewState().zoom'),zoom);run('Combat.render()');assert.equal(run('Combat.getViewState().zoom'),zoom);
 const presentation=w.GRPGCombatPresentationV227;assert.equal(presentation.camera(30,20,{zoom:25},1200,800).zoom,25);assert.equal(presentation.camera(30,20,{zoom:25},1200,800,true).zoom,1);assert.equal(presentation.zoom(Infinity),1);assert.equal(presentation.zoom(-1),.45);
 const display=new Window({url:'https://grpgi.test',settings:{disableJavaScriptFileLoading:true,disableCSSFileLoading:true}});
 try{
  display.document.body.innerHTML='<div id="player-display-root"></div>';display.requestAnimationFrame=()=>0;display.electronAPI={};const dc=vm.isContext(display)?display:vm.createContext(display);
  for(const file of ['unit-size-v184.js','combat-presentation-v227.js','combat-vision-v225.js','player-display.js'])vm.runInContext(fs.readFileSync(path.join(root,'renderer',file),'utf8'),dc,{filename:file});
  const paint=snapshot=>{display.snapshot322=JSON.parse(JSON.stringify(snapshot));vm.runInContext('renderCombatSnapshot(window.snapshot322)',dc);};
  paint(hidden);let name=display.document.querySelector('.player-scene-token-name-v104');assert.equal(name.style.display,'none');
  const shown=a.buildCombatSnapshot104('s');paint(shown);name=display.document.querySelector('.player-scene-token-name-v104');assert.notEqual(name.style.display,'none');
  const unrelated=shown.runtime.tokens[0];unrelated.showNameToPlayers=false;paint(shown);assert.equal(display.document.querySelector('.player-scene-token-name-v104').style.display,'none');
  const style=display.document.createElement('style');style.textContent=fs.readFileSync('renderer/styles.css','utf8')+fs.readFileSync('renderer/scene-editor-v113.css','utf8');display.document.head.appendChild(style);
  const css=display.getComputedStyle(display.document.querySelector('.player-scene-token-name-v104'));assert.equal(css.fontSize,'8px');assert.equal(css.backgroundColor,'transparent');assert.equal(css.borderWidth,'0px');
 }finally{await display.happyDOM.abort();display.close();}
 // Actual DM cascade: general old styles must not retain the rounded background/border.
 const cssWindow=new Window();try{cssWindow.document.write('<style>'+fs.readFileSync('renderer/styles.css','utf8')+fs.readFileSync('renderer/scene-editor-v113.css','utf8')+'</style><div class="scene-token-v104"><span class="combat-token-name">Actor</span></div>');const css=cssWindow.getComputedStyle(cssWindow.document.querySelector('span'));assert.equal(css.fontSize,'5px');assert.equal(css.backgroundColor,'transparent');assert.equal(css.borderWidth,'0px');}finally{await cssWindow.happyDOM.abort();cssWindow.close();}
 if(process.env.PROFILE_COMBAT_TURN){
  // Diagnostic only: real renderer/worker; OS/cloud boundaries remain mocked by this harness.
  a.installTurnProfiler322();let workers=0,workerMs=0;const workerRun=w.electronAPI.runCombatLuaHook;
  w.electronAPI.runCombatLuaHook=async payload=>{const start=performance.now();try{return await workerRun(payload);}finally{workers++;workerMs+=performance.now()-start;}};
  w.turnUnits322=Math.max(2,Math.min(30,Number(process.env.PROFILE_COMBAT_TURN_UNITS)||12));
  run(`for(let i=1;i<turnUnits322;i++){const id='bench'+i;App.state.users[id]={...JSON.parse(JSON.stringify(App.state.users.p)),id,displayName:id};Combat.getRuntime().tokens.push(createPlayerCombatToken(id));}Combat.syncInitiative();`);
  for(const scripted of [false,true]){
    if(scripted)run(`applyWorldData({skills:{SKILLS:{pulse322:{id:'pulse322',name:'Pulse',luaEnabled:true,luaScript:'function OnTurnStart(self,p) self:SetData("turn",p.eventId) end function OnTurnEnd(self,p) end',activationType:'passive'}}}});for(const user of Object.values(App.state.users))if(user.role!=='gm')user.skills=['pulse322'];`);
    const started=performance.now();await run('Combat.nextTurn()');const elapsed=performance.now()-started;
    console.log(JSON.stringify({scenario:scripted?'one-passive-per-unit':'no-lua',units:w.turnUnits322,elapsedMs:Math.round(elapsed),workers,workerMs:Math.round(workerMs),inclusiveStages:w.turnProfile322}));
    workers=0;workerMs=0;for(const key of Object.keys(w.turnProfile322))delete w.turnProfile322[key];
  }
 }
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS v322 display: saved name toggle, per-token privacy, real player renderer, exact DM/player label sizing and camera zoom beyond old cap');
}finally{await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
