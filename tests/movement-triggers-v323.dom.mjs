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
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8').replace('// New module is DM-only;', 'window.test312={luaUnitRows119,candidateTargets119,displaceUnit323,areaTransitions323,hexEndpointAtRange109,positionEvents204,createThinker125,makeRoutePreview104,commitMove104,equipmentItem105,beginCombatTransaction120,finishCombatTransaction120,coverContext312,hexNeighbours108,nearestHexNode108,updatePlayerHp105,centerOf,setConditionV138,createEquipmentUnit105,actualShot312,startWeaponAction312,beginShot312,local,applyStore,collectStoreFromRuntime,entityForToken,itemRuntimeStateV138,incomingDefense119,refreshEquipment311,movementState198,rollEvents225,requestAttackRolls119,applyLuaCommands119,runInteractiveLuaHookV138,runAutomaticHooks119,emit204,damageStages312,applyAbsorptionV138,applyHit199,wearArmorFromBlast093,routeMove312,setGrapple312,releaseGrapple312,conditionStateV138,reactionAvailable195,resources204,epochContext204,magazineState118,writeMagazineState118,disarm312,sensorDetection312,sensorSnapshot312,sharedDetection312,performLuaStandardAttackV138,startOwnTurn199,fitTokenToHex107,canCombatAct129,deviceContext312};\n// New module is DM-only;'),context,{filename:m[1]});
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
  if(w.test312?.local.lua119.pointPicker){const picker=w.test312.local.lua119.pointPicker;w.test312.local.lua119.pointPicker=null;assert(w.points323?.length,'missing physical point choice');picker.resolve(w.points323.shift());}
  const form=w.document.querySelector('.scene-lua-overlay-v119 form');
  if(form&&form!==last){last=form;if(custom&&custom(form)===false){await pause();continue;}
   for(const input of form.querySelectorAll('input[type=number]'))if(!input.value)input.value=input.name==='defenseRoll'?'2':input.name==='damageRoll'?'4':'20';
   form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  }await pause();
 }
 if(!done)throw Error('Modal sequence timed out');if(failure)throw failure;return result;
}
const fixture=JSON.parse(fs.readFileSync('tests/fixtures/movement-scripts-v323.json','utf8'));
try{
 w.ready323='function OnPreparedAction(self,p) self:SetData("fired",self:GetData("fired",0)+1);self:SetData("kind",p.movementKind);self:SetData("unit",p.unit:GetId()) end';
 run(`applyWorldData({equipment:{EQUIPMENT:{gun:{id:'gun',name:'Gun',type:'weapon',weaponCategory:'light',damage:'1',range:30,magazineSize:0}}},skills:{SKILLS:{ready:{id:'ready',name:'Ready',activationType:'passive',luaEnabled:true,luaScript:ready323}}},players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm'},p:{id:'p',role:'player',displayName:'Actor',abilityBase:{strength:5,dexterity:3,endurance:8},stats:{hpCurrent:20,hpMax:20},skills:['ready'],inventory:[{itemId:'gun',qty:1}],equipmentSlots:{primaryWeapon:'gun'}},q:{id:'q',role:'player',displayName:'Target',abilityBase:{strength:1,dexterity:3,endurance:8},stats:{hpCurrent:20,hpMax:20}}}}});App.state=makeDefaultState();App.currentUserId='gm';Sync.config={enabled:false};App.renderLive=()=>{};App.refreshAfterLocalWrite=()=>{};App.writeLocalMirrors=async()=>({ok:true});Persistence.save=async()=>({ok:true});Toast.show=()=>{};`);
 const a=w.test312,R=w.GRPGCombatRuntimeV312;
 a.applyStore({rangeSchema:109,cameraSchema:109,scenes:{s:{id:'s',name:'Movement',mode:'combat',width:30,height:20,fogMode:'off',assets:[],templates:[]}},runtimes:{s:{tokens:[]}},selectedSceneId:'s'});a.local.loaded=true;run("UI.openModule('combat')");
 run("Combat.getRuntime().tokens.push(createPlayerCombatToken('p'),createPlayerCombatToken('q'));Combat.getRuntime().initiativeOrder=Combat.getRuntime().tokens.map(t=>t.id);Combat.getRuntime().turnIndex=0;Combat.getRuntime().battleStarted191=true");
 const p=()=>run('Combat.getRuntime().tokens[0]'),q=()=>run('Combat.getRuntime().tokens[1]'),rt=()=>run('Combat.getRuntime()'),scene=()=>run('Combat.getScene()');
 function place(){q().teamId='players';p().hpCurrent=20;p().dead229=false;p().conditionsV138={};rt().turnIndex=0;q().movedThisTurn=0;q().dashUsedV198=false;a.fitTokenToHex107(p(),scene(),{x:3,y:4});a.fitTokenToHex107(q(),scene(),{x:7,y:4});q().hpCurrent=20;q().dead229=false;q().conditionsV138={};p().reactionUsedV119=false;p().actionUsed=false;rt().thinkersV125=[];scene().assets=[];scene().templates=[];R.state(p()).prepared=[];R.state(q()).effects=[];q().luaCombat312.grapple=null;p().luaCombat312.grapple=null;}
 place();
 const source=(script,id='ability')=>({id,name:id,kind:'skill',mode:'active',ownerToken:p(),raw:{},script});
 const execute=(code,context={})=>a.runInteractiveLuaHookV138(source('function OnAbilityExecuted(self,p) '+code+' end'),'OnAbilityExecuted',{caster:p(),attacker:p(),target:q(),targets:[q()],...context},{damage:0,effects:[]});
 const steps=(unit,n=3)=>{const start=a.centerOf(unit),end={x:start.x+5,y:start.y};return Array.from({length:n},(_,i)=>a.hexEndpointAtRange109(scene(),start,end,i+1));};
 async function ready(trigger){p().actionUsed=false;p().reactionUsedV119=false;await a.runInteractiveLuaHookV138(source('function OnAbilityExecuted(self,p) PrepareAction(self:GetCaster(),{id="ready",trigger="'+trigger+'",triggerUnit=p.target,action="script",duration={scope="manual"}}) end','ready'),'OnAbilityExecuted',{caster:p(),target:q()},{damage:0,effects:[]});}
 const mineScript='function OnAbilityExecuted(self,p) CreateThinker(self:GetCaster(),{id="mine",position=p.position,radius=.2,duration={scope="manual"},includeSelf=true,units=true,events={"OnUnitEnter"}}) end function OnUnitEnter(self,p) self:SetData("mineFired",self:GetData("mineFired",0)+1);InflictDamage(self:GetCaster(),p.unit,1,{absorptionSource="none"});DestroyThinker(p.thinker.id) end';
 async function mine(position,script=mineScript){return a.runInteractiveLuaHookV138(source(script,'mine-source'),'OnAbilityExecuted',{caster:p(),position},{damage:0,effects:[]});}
 // A two-hex pull must enter an intermediate mine and trigger an OnUnitEnter preparation.
 let path=steps(q());await mine(path[0]);await ready('OnUnitEnter');w.destination323=path[1];const movedBefore=q().movedThisTurn;
 await drive(execute('p.target:SetAbsOrigin(Vector(destination323.x,destination323.y),{kind="forced"})'.replace('destination323.x',String(path[1].x)).replace('destination323.y',String(path[1].y)),{eventId204:'pull323'}));
 assert.equal(q().hpCurrent,19);assert.equal(p().luaState204['skill:ready'].fired,1);assert.equal(p().luaState204['skill:ready'].kind,'forced');assert.equal(q().movedThisTurn,movedBefore,'forced movement does not spend voluntary budget');assert.equal(R.state(p()).prepared.length,0);assert(p().reactionUsedV119);assert.equal(rt().thinkersV125.length,0);
 // A mine crossed between two endpoints still fires; an atomic placement skips intervening terrain.
 place();path=steps(q());const origin=a.centerOf(q()),middle={x:(origin.x+path[0].x)/2,y:(origin.y+path[0].y)/2};await mine(middle,mineScript.replace('radius=.2','radius=.05'));await execute('DisplaceUnit(p.target,Vector('+path[0].x+','+path[0].y+'))');assert.equal(q().hpCurrent,19);
 place();path=steps(q());await mine(path[0]);await execute('p.target:SetAbsOrigin(Vector('+path[2].x+','+path[2].y+'),{kind="placement"})');assert.equal(q().hpCurrent,20);assert.equal(rt().thinkersV125.length,1);
 // A prepared position observer must disable the native movement fast path.
 place();await ready('OnPositionChanged');rt().turnIndex=1;w.actor323=q();run("Combat.selectedObject={kind:'token',id:actor323.id}");path=steps(q(),1);a.local.preview=a.makeRoutePreview104(path[0],false);await drive(a.commitMove104());assert.equal(p().luaState204['skill:ready'].fired,2);assert.equal(p().luaState204['skill:ready'].kind,'normal');
 // Prepared before-step reactions can stop a forced push before entering the next hex.
 place();w.readyStop323='function OnPreparedAction(self,p) StopMovement("prepared stop") end';run("Data.getSkill('ready').luaScript=readyStop323");await ready('BeforeMoveStep');path=steps(q());const stoppedAt=a.centerOf(q());await drive(execute('DisplaceUnit(p.target,Vector('+path[1].x+','+path[1].y+'))'));assert.equal(a.centerOf(q()).x,stoppedAt.x);run("Data.getSkill('ready').luaScript=ready323");
 // A pit-like scripted area may stop movement after entry; remaining steps cannot run.
 place();path=steps(q());await mine(path[0],mineScript.replace('InflictDamage(self:GetCaster(),p.unit,1,{absorptionSource="none"})','SetStunned(p.unit,true);StopMovement("pit")'));
 await execute('DisplaceUnit(p.target,Vector('+path[2].x+','+path[2].y+'))');assert.equal(a.centerOf(q()).x,path[0].x);assert(q().conditionsV138.stunned);
 // A wall blocks a straight push even if a normal path could go around it.
 place();path=steps(q());const start=a.centerOf(q()),barrier={x:(start.x+path[0].x)/2,y:(start.y+path[0].y)/2};scene().assets=[{id:'wall',x:barrier.x-.04,y:barrier.y-.6,w:.08,h:1.2,blockMovement:true}];
 await execute('DisplaceUnit(p.target,Vector('+path[2].x+','+path[2].y+'))');assert.equal(a.centerOf(q()).x,start.x);
 // Existing weapon OnHit scripts use the corrected forced path without catalog rewrites.
 for(const id of ['melee_cassilia_duelist','melee_empyreal_crozier','weapon_meridian_tether']){
  place();path=steps(q());const item=fixture.equipment.find(i=>i.id===id),goal=id==='weapon_meridian_tether'?a.hexEndpointAtRange109(scene(),a.centerOf(q()),a.centerOf(p()),2):path[0];
  const halfway=id==='weapon_meridian_tether'?a.hexEndpointAtRange109(scene(),a.centerOf(q()),a.centerOf(p()),1):goal;
  await mine(halfway);await ready('OnUnitEnter');w.points323=[goal];
  await drive(a.runInteractiveLuaHookV138({...source(item.luaScript,item.id),kind:'equipment',raw:item},'OnHit',{caster:p(),attacker:p(),target:q(),targets:[q()],weapon:{id:item.id,weaponCategory:id==='weapon_meridian_tether'?'light':'melee'},attackMargin:6},{damage:0,effects:[]}));
  assert.equal(q().hpCurrent,19,item.name+' triggers mine');assert.equal(a.centerOf(q()).x,goal.x,item.name+' reaches actual legal endpoint');assert.equal(R.state(p()).prepared.length,0,item.name+' triggers preparation');
 }
 // Kestrel's known old script now runs a real additional route and enters a mine.
 place();path=steps(p());const kestrel=fixture.equipment.find(i=>i.id==='implant_kestrel_vector_corrector');await mine(path[0]);w.points323=[path[1]];
 await drive(a.runInteractiveLuaHookV138({...source(w.GRPGMovementCatalogV323.upgrade(kestrel).luaScript,kestrel.id),kind:'equipment',raw:kestrel},'OnMiss',{caster:p(),attacker:q(),target:p(),targets:[p()],defenseRoll:15,attackRoll:8},{damage:0,effects:[]}));assert.equal(p().hpCurrent,19);assert(p().reactionUsedV119);assert.equal(a.centerOf(p()).x,path[1].x);
 // A real shield copy is required for the Galilean step; the upgraded script crosses terrain.
 place();const mirror=fixture.equipment.find(i=>i.id==='shield_noesis_mirror');w.mirrorFixture323={...mirror,type:'shield',durabilityMax:4};
 run(`applyWorldData({equipment:{EQUIPMENT:{gun:{id:'gun',name:'Gun',type:'weapon',weaponCategory:'light',damage:'1',range:30},[mirrorFixture323.id]:mirrorFixture323}},skills:{SKILLS:{ready:{id:'ready',name:'Ready',activationType:'passive',luaEnabled:true,luaScript:ready323}}}});App.state.users.p.inventory.push({itemId:mirrorFixture323.id,qty:1});App.state.users.p.equipmentSlots.secondaryWeapon=mirrorFixture323.id`);
 path=steps(p());await mine(path[0]);w.points323=[path[0]];
 await drive(a.runInteractiveLuaHookV138({...source(w.GRPGMovementCatalogV323.upgrade(mirror).luaScript,mirror.id),kind:'equipment',raw:mirror},'OnMiss',{caster:p(),attacker:q(),target:p(),targets:[p()],defenseRoll:15,attackRoll:8,damageType:'kinetic'},{damage:0,effects:[]}),form=>{if(form.textContent.includes('Блок за Реакцию')&&form.elements.answer204)form.elements.answer204.value='no';});assert.equal(p().hpCurrent,19,'mirror '+JSON.stringify({errors,log:rt().log.slice(0,5),slots:run('App.state.users.p.equipmentSlots'),items:a.luaUnitRows119(rt(),scene())[0].equipped}));assert.equal(a.centerOf(p()).x,path[0].x);assert.equal(p().reactionUsedV119,false,'Galilean step retains its free cost');
 // An additional voluntary route must not fire an OnForcedMove preparation.
 place();await ready('OnForcedMove');path=steps(q());await execute('MoveRoute(p.target,Vector('+path[0].x+','+path[0].y+'),{additional=true,budget=1})');assert.equal(R.state(p()).prepared.length,1);assert.equal(p().reactionUsedV119,false);assert.equal(a.centerOf(q()).x,path[0].x,'one-step additional route ends at requested hex');
 await drive(execute('DisplaceUnit(p.target,Vector('+path[1].x+','+path[1].y+'))'));assert.equal(R.state(p()).prepared.length,0,JSON.stringify({prepared:R.state(p()).prepared,canReact:a.reactionAvailable195(p()),p:p().conditionsV138,positions:[a.centerOf(q()),path[1]],log:rt().log.slice(0,4)}));assert.equal(p().luaState204['skill:ready'].kind,'forced');
 // The real Ram skill sees a stable native Dash action and can push into a mine.
 place();q().teamId='enemies';const ram=fixture.skills.find(i=>i.name==='Клин тарана');w.ramFixture323=ram;
 run(`applyWorldData({skills:{SKILLS:{ready:{id:'ready',name:'Ready',activationType:'passive',luaEnabled:true,luaScript:ready323},[ramFixture323.id]:{...ramFixture323,activationType:'passive',luaEnabled:true}}}});App.state.users.p.skills=['ready',ramFixture323.id]`);
 const neighbour=a.hexNeighbours108(scene(),a.nearestHexNode108(scene(),a.centerOf(p())))[2];a.fitTokenToHex107(q(),scene(),neighbour);const qGoal=steps(q(),1)[0];await mine(qGoal);
 assert(a.candidateTargets119({originId:p().id,radius:1,relation:'enemy',players:true,npcs:true,units:true},{caster:p()}).length,'Ram target '+JSON.stringify({p:a.centerOf(p()),q:a.centerOf(q()),team:q().teamId}));p().dashUsedV198=true;p().actionUsed=true;w.actor323=p();run("Combat.selectedObject={kind:'token',id:actor323.id}");w.points323=[qGoal];a.local.preview=a.makeRoutePreview104(steps(p(),2)[1],false);
 await drive(a.commitMove104(),form=>{for(const input of form.querySelectorAll('input[name="target"]'))input.checked=input.value===q().id;const select=form.elements.answer204;if(select&&Array.from(select.options).some(o=>o.value==='push'))select.value='push';});
 assert.equal(q().hpCurrent,19,'Ram pushes into the mine: '+JSON.stringify({errors,preview:a.local.preview,log:rt().log.slice(0,3)}));assert.equal(a.centerOf(q()).x,qGoal.x);assert(p().reactionUsedV119);assert(p().luaState204['skill:'+ram.id].dash,'native Dash has a stable route identity');run("App.state.users.p.skills=['ready']");
 // Durable preparations and command receipts do not repeat a mine or reaction after reopening.
 place();path=steps(q());await mine(path[0]);await ready('OnUnitEnter');const reopened=JSON.parse(JSON.stringify(a.collectStoreFromRuntime()));a.applyStore(reopened);
 const body='DisplaceUnit(p.target,Vector('+path[1].x+','+path[1].y+'))';await drive(execute(body,{eventId204:'durable323'}));const hp=q().hpCurrent,fired=p().luaState204['skill:ready'].fired;
 a.applyStore(JSON.parse(JSON.stringify(a.collectStoreFromRuntime())));await execute(body,{eventId204:'durable323'});assert.equal(q().hpCurrent,hp);assert.equal(p().luaState204['skill:ready'].fired,fired);assert.equal(R.state(p()).prepared.length,0);
 // Separate physical steps and overlapping areas need separate event identities.
 place();w.watchScript323='function GetEventScope() return "scene" end function OnPositionChanged(self,p) self:SetData("positions",self:GetData("positions",0)+1) end';run("Data.skills.watch323={id:'watch323',name:'Watch',activationType:'passive',luaEnabled:true,luaScript:watchScript323};App.state.users.p.skills=['ready','watch323']");path=steps(q());
 await mine(path[0]);await mine(path[1],mineScript.replace('id="mine"','id="mine-b"'));await execute('DisplaceUnit(p.target,Vector('+path[2].x+','+path[2].y+'))');assert.equal(q().hpCurrent,18,'same source can trigger two distinct mines');assert.equal(p().luaState204['skill:watch323'].positions,3,'each committed hex has its own event ID');run("App.state.users.p.skills=['ready']");
 // An equipped/learned source owning its own area is dispatched only once.
 place();w.areaScript323=mineScript;run("Data.skills.area323={id:'area323',name:'Area',activationType:'passive',luaEnabled:true,luaScript:areaScript323};App.state.users.p.skills=['ready','area323']");path=steps(q());
 await a.runInteractiveLuaHookV138(source(mineScript,'area323'),'OnAbilityExecuted',{caster:p(),position:path[0]},{damage:0,effects:[]});await execute('DisplaceUnit(p.target,Vector('+path[0].x+','+path[0].y+'))');assert.equal(q().hpCurrent,19);assert.equal(p().luaState204['skill:area323'].mineFired,1);run("App.state.users.p.skills=['ready']");
 // The real Preparation script can choose area entry and fire one native physical attack.
 place();q().teamId='enemies';const preparation=fixture.skills.find(i=>i.name==='Подготовка');w.prepFixture323=preparation;
 run("Data.skills[prepFixture323.id]={...prepFixture323,activationType:'active',luaEnabled:true};App.state.users.p.skills=['ready',prepFixture323.id];EQUIPMENT.gun={id:'gun',name:'Gun',type:'weapon',weaponCategory:'light',damage:'1',range:30,magazineSize:0}");
 const prepSource=source(w.GRPGMovementCatalogV323.upgrade(preparation).luaScript,preparation.id);
 await drive(a.runInteractiveLuaHookV138(prepSource,'OnAbilityExecuted',{caster:p(),attacker:p()},{damage:0,effects:[]}),form=>{for(const input of form.querySelectorAll('input[name="target"]'))input.checked=input.value===q().id;const select=form.elements.answer204;if(select&&Array.from(select.options).some(o=>o.value==='OnUnitEnter'))select.value='OnUnitEnter';});
 assert.equal(R.state(p()).prepared[0].trigger,'OnUnitEnter');path=steps(q());await mine(path[0]);await drive(execute('DisplaceUnit(p.target,Vector('+path[0].x+','+path[0].y+'))'));assert.equal(R.state(p()).prepared.length,0);assert(q().hpCurrent<19);assert.equal(p().weaponAction312.shots.length,1);run("App.state.users.p.skills=['ready']");
 // Requests/geometry can suspend an early Lua error without committing provisional effects.
 place();const chooseTarget=form=>{assert.equal(p().actionUsed,false,'request has not spent an action');for(const input of form.querySelectorAll('input[name="target"]'))input.checked=input.value===q().id;};
 await drive(execute('SpendAction(self:GetCaster());local ts=RequestTargets({key="pending",players=true,min=1,max=1});InflictDamage(self:GetCaster(),ts[1],1,{absorptionSource="none"})'),chooseTarget);assert(p().actionUsed);assert.equal(q().hpCurrent,19);
 p().actionUsed=false;await assert.rejects(drive(execute('SpendAction(self:GetCaster());RequestTargets({key="pending-error",players=true,min=1,max=1});error("deliberate323")'),chooseTarget),/deliberate323/);assert.equal(p().actionUsed,false);assert.equal(q().hpCurrent,19);
 const unmoved=a.centerOf(q());path=steps(q());await assert.rejects(execute('DisplaceUnit(p.target,Vector('+path[0].x+','+path[0].y+'));p.target:GetAbsOrigin()'),/подтверждённую позицию/);assert.equal(a.centerOf(q()).x,unmoved.x);
 // Moving a grapple participant independently releases the link and occupied hands.
 place();a.fitTokenToHex107(q(),scene(),steps(p(),1)[0]);a.setGrapple312(p(),q());assert(q().conditionsV138.grappled);path=steps(q());await execute('DisplaceUnit(p.target,Vector('+path[0].x+','+path[0].y+'))');assert(!q().conditionsV138.grappled);assert(!p().conditionsV138.handsBusy);assert(!R.state(p()).grapple);
 // Geometry transitions are directional and do not duplicate enter on a tangent.
 const g={shape:'circle',x:0,y:0,radius:1};assert.deepEqual(Array.from(a.areaTransitions323(g,{x:-2,y:0},{x:2,y:0},'forced')),['OnUnitEnter','OnUnitLeave']);assert.equal(a.areaTransitions323(g,{x:-2,y:1},{x:2,y:1},'forced').length,0);
 // All audited current scripts parse in the actual worker; exact content upgrades preserve custom Lua.
 for(const item of fixture.equipment){const upgraded=w.GRPGMovementCatalogV323.upgrade(item);const checked=await w.electronAPI.runCombatLuaHook({mode:'validate',script:upgraded.luaScript,input:{units:[]}});assert(checked.ok,item.name+': '+checked.message);if(['implant_kestrel_vector_corrector','shield_noesis_mirror'].includes(item.id))assert(upgraded.luaScript.includes('MoveRoute('));}
 for(const skill of fixture.skills){const checked=await w.electronAPI.runCombatLuaHook({mode:'validate',script:w.GRPGMovementCatalogV323.upgrade(skill).luaScript,input:{units:[]}});assert(checked.ok,skill.name+': '+checked.message);}
 const edited={...fixture.equipment[0],luaScript:'-- custom'};assert.equal(w.GRPGMovementCatalogV323.upgrade(edited).luaScript,'-- custom');
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS v323 real Lua/runtime: forced intermediate/ thin mines, prepared enter/position/before-step, stopping, walls, native fast path, atomic placement and current script validation');
}finally{await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
