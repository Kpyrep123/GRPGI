import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {Window} from 'happy-dom';

const w=new Window({url:'https://dialog.test'}),ctx=vm.createContext(w);
w.requestAnimationFrame=()=>0;w.cancelAnimationFrame=()=>{};w.ResizeObserver=class{observe(){}disconnect(){}};w.confirm=()=>true;
for(const file of ['hub-core-v156.js','checkbox-picker-v172.js','hub-authoring-v156.js','dialog-view-v161.js','dialog-editor-v161.js'])vm.runInContext(fs.readFileSync('renderer/'+file,'utf8'),ctx,{filename:file});
const C=w.GRPGHubCoreV156;
const hub=C.hubOf({hub:{maps:[{id:'m',width:1200,height:720,objects:[{id:'a',npcId:'alice',dialogIds:['intro']},{id:'b',npcId:'bob'}]}],dialogs:[{id:'intro',name:'Приветствие',npcIds:['alice'],startNodeId:'start',nodes:[{id:'start',name:'Начало',text:'Здравствуй, как жизнь?',choices:[{id:'next',text:'Хорошо',target:'node',nextNodeId:'finish'}],editorPosition:{x:80,y:80}},{id:'finish',text:'Поговори с Бобом',terminal:true,choices:[],editorPosition:{x:500,y:80}}]}]}});
const npcs=[{id:'alice',name:'Алиса',image:'https://dialog.test/main.png',emotionPortraits:{neutral:'https://dialog.test/neutral.png',angry:'https://dialog.test/angry.png'}},{id:'bob',name:'Боб',image:'https://dialog.test/bob.png'}];
let checkpoints=0;
try{
 const editor=w.GRPGDialogEditorV161.open({hub,npcs,checkpoint:()=>checkpoints++});
 const q=s=>editor.root.querySelector(s),click=s=>{assert(q(s),s);q(s).click();},change=(s,value)=>{const input=q(s);assert(input,s);input.value=value;input.dispatchEvent(new w.Event('change',{bubbles:true}));};
 assert.match(editor.root.textContent,/Редактор диалогов/);click('[data-select-node="finish"]');
 assert.equal(q('[data-field="emotion"]').options.length,4);
 change('[data-field="speakerNpcId"]','alice');change('[data-field="emotion"]','angry');
 assert.equal(hub.dialogs[0].nodes[1].emotion,'angry');assert.match(q('.dlg-portrait-preview-v333 img').src,/angry.png/);
 // Shared multi-picker is actually enhanced, with hidden native select and checkbox rows.
 assert(q('.checkbox-picker-v172'));assert(q('[data-multi-field="mapIds"]').hidden||q('[data-multi-field="mapIds"]').classList.contains('checkbox-picker-native-v172'));
 change('[data-continuation-npc]','bob');click('[data-add-continuation]');
 const follow=hub.dialogs[1];assert.equal(follow.npcIds[0],'bob');assert.equal(follow.prerequisites[0].nodeId,'finish');assert(q('[data-open-continuation]'));
 const player={id:'p',inventory:[]},planet={id:'h',hub},state=C.stateFor(player,planet,hub),a=hub.maps[0].objects[0],b=hub.maps[0].objects[1];
 assert.equal(C.openingLine(hub.dialogs[0],player,state,a),'Здравствуй, как жизнь?');
 assert.equal(C.dialogsFor(hub,b,player,state).length,0,'opening/closing a conversation alone cannot unlock a continuation');
 C.advance(hub,'a','intro','start','next',player,state);assert.equal(C.dialogsFor(hub,b,player,state).length,0);
 C.advance(hub,'a','intro','finish',null,player,state);assert.equal(C.dialogsFor(hub,b,player,state)[0].id,follow.id);
 C.storeState(player,state);const reloaded=C.stateFor(JSON.parse(JSON.stringify(player)),planet,hub);assert.equal(C.dialogsFor(hub,b,player,reloaded).length,1);
 assert(C.completedNode(player,reloaded,{id:'intro',nodeId:'finish',npcId:'alice'}));assert(!C.completedNode(player,reloaded,{id:'intro',nodeId:'finish',npcId:'bob'}));
 assert.equal(C.dialogsFor(hub,b,{id:'other'},C.stateFor({id:'other'},planet,hub)).length,0);
 // Milestone and full completion are different: finishing an earlier branch does not mark the selected node.
 const early=C.clone(hub),earlyDialog=early.dialogs[0];earlyDialog.nodes[0].choices.push({id:'early',text:'Уйти',target:'end'});const earlyPlayer={id:'early'},earlyState=C.stateFor(earlyPlayer,{id:'h',hub:early},early);C.advance(early,'a','intro','start','early',earlyPlayer,earlyState);assert(earlyState.completedDialogs.intro);assert.equal(C.dialogsFor(early,b,earlyPlayer,earlyState).length,0);
 // Full-completion links remain mandatory even with conditionMode=any.
 follow.prerequisites=[{id:'intro'}];follow.conditionMode='any';follow.conditions=[{type:'flag',id:'ready'}];const fresh=C.stateFor({id:'fresh'},planet,hub);fresh.flags.ready=true;assert(C.dialogReason(follow,player,fresh,b));follow.conditions=[];follow.prerequisites=[{id:'intro',nodeId:'finish'}];
 // Wheel alone zooms under pointer; controls retain their normal scroll.
 const view=q('[data-graph-viewport]');Object.defineProperties(view,{clientWidth:{value:600},clientHeight:{value:400}});view.getBoundingClientRect=()=>({left:10,top:20});view.scrollLeft=200;view.scrollTop=100;
 const wheel=new w.WheelEvent('wheel',{deltaY:-100,bubbles:true,cancelable:true});Object.defineProperties(wheel,{clientX:{value:110},clientY:{value:120}});view.dispatchEvent(wheel);assert.equal(q('[data-graph-scale]').textContent,'110%');assert(Math.abs(view.scrollLeft-230)<.001,String(view.scrollLeft));assert(Math.abs(view.scrollTop-120)<.001);
 const scale=q('[data-graph-scale]').textContent;const scrollable=q('[data-column="start"] .dlg-node-text-v161');Object.defineProperties(scrollable,{scrollHeight:{value:200},clientHeight:{value:50}});scrollable.dispatchEvent(new w.WheelEvent('wheel',{deltaY:-100,bubbles:true}));assert.equal(q('[data-graph-scale]').textContent,scale);
 // Graph connection can be followed and removed in the target settings, with undo/redo.
 click('[data-open-continuation]');assert.match(q('[data-inspector]').textContent,/Приветствие/);click('[data-remove-prerequisite]');assert.equal(hub.dialogs[1].prerequisites.length,0);click('[data-undo]');assert.equal(hub.dialogs[1].prerequisites.length,1);click('[data-redo]');assert.equal(hub.dialogs[1].prerequisites.length,0);
 // Missing links and prerequisite cycles prevent saving.
 hub.dialogs[1].prerequisites=[{id:'intro',nodeId:'deleted'}];assert(C.validate(hub).some(e=>e.includes('Неверная связь')));hub.dialogs[1].prerequisites=[{id:'intro'}];hub.dialogs[0].prerequisites=[{id:hub.dialogs[1].id}];assert(C.validate(hub).some(e=>e.includes('Циклическая')));delete hub.dialogs[0].prerequisites;
 editor.close();
 // Interaction menus on both shipped clients display the first line, never the author title.
 for(const folder of ['renderer','deploy/site/app']){
  const runtimeWindow=new Window({url:'https://hub.test'}),runtimeContext=vm.createContext(runtimeWindow);
  runtimeWindow.requestAnimationFrame=()=>0;runtimeWindow.cancelAnimationFrame=()=>{};runtimeWindow.ResizeObserver=class{observe(){}disconnect(){}};runtimeWindow.HTMLCanvasElement.prototype.getContext=()=>({clearRect(){}});
  for(const file of ['hub-core-v156.js','hub-spatial-v157.js','hub-free-v178.js','hub-runtime-v156.js'])vm.runInContext(fs.readFileSync(folder+'/'+file,'utf8'),runtimeContext);
  const root=runtimeWindow.document.createElement('div');runtimeWindow.document.body.append(root);
  const runtimeHub=C.clone(hub);delete runtimeHub.dialogs[0].prerequisites;runtimeHub.dialogs[0].nodes[0].emotion='neutral';runtimeHub.maps[0].fogEnabled=false;runtimeHub.maps[0].objects[0].x=100;runtimeHub.maps[0].objects[0].y=100;runtimeHub.maps[0].objects[0].width=48;runtimeHub.maps[0].objects[0].height=48;runtimeHub.maps[0].spawnPoints=[{id:'spawn',x:124,y:124}];
  const p={id:'runtime',currentPlanetId:'h'},runtime=w=>w.GRPGHubRuntimeV156.create({root:()=>root,currentPlayer:()=>p,currentPlanet:()=>({id:'h',locationType:'hub',hub:runtimeHub}),isActive:()=>true,notify(){},commit:async fn=>fn(p)}),r=runtime(runtimeWindow);
  r.show();r.select('a');assert.equal(root.querySelector('[data-dialog="intro"]').textContent,'Здравствуй, как жизнь?',folder);r.leave();await runtimeWindow.happyDOM.close();
 }
 // Real presentation switches portraits with speaker/emotion; missing portraits fall back.
 for(const [emotion,expected]of [['angry','angry.png'],['laughing','neutral.png']]){
  const dialog=hub.dialogs[0],node=dialog.nodes[0];node.emotion=emotion;node.speakerNpcId='alice';const view=w.GRPGDialogViewV161.open({npc:id=>npcs.find(n=>n.id===id),snapshot:()=>({dialog,node,object:a,player,state})});assert.match(view.root.querySelector('[data-speaker-portrait] img').src,new RegExp(expected));view.leave();
 }
 assert.equal(C.npcPortrait(npcs[1],'disgusted'),npcs[1].image);assert(checkpoints>0);
 console.log('PASS dialogue v333: real editor links, milestones/reload/NPC scope, early exits, per-character access, mandatory prerequisites, wheel anchors, shared pickers, undo/redo, validation and emotional portrait fallback');
}finally{await w.happyDOM.close();}
