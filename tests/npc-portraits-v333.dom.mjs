// npm install --prefix /tmp/grpgi-test-dom happy-dom
// HAPPY_DOM_MODULE=/tmp/grpgi-test-dom/node_modules/happy-dom/lib/index.js node tests/v134-world-config-full-load.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const {Window}=await import(process.env.HAPPY_DOM_MODULE?pathToFileURL(process.env.HAPPY_DOM_MODULE):'happy-dom');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'grpgi-v134-'));
const errors=[];
const w=new Window({url:'https://grpgi.test',settings:{disableJavaScriptFileLoading:true,disableCSSFileLoading:true,disableComputedStyleRendering:true}});
const context=vm.isContext(w)?w:vm.createContext(w);
const run=code=>vm.runInContext(code,context);
w.setInterval=()=>0;w.requestAnimationFrame=()=>0;w.HTMLCanvasElement.prototype.getContext=()=>({clearRect(){}});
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
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8').replace('  const PREFABS155=', '  window.hubTest333={openBuilder,closeBuilder,saveBuilder,drawBuilder,getBuilder:()=>builder};\n  const PREFABS155='),context,{filename:m[1]});
try{
 run(`App.state=makeDefaultState();applyWorldData({players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm'}}},npcs:{NPCS:{alice:{id:'alice',name:'Алиса',image:'https://grpgi.test/main.png'}}},planets:{PLANETS:{h:{id:'h',name:'Хаб',locationType:'hub',hub:{maps:[{id:'m',name:'Карта',width:1200,height:720,fogEnabled:false,objects:[{id:'a',npcId:'alice',kind:'unit',type:'npc',name:'Алиса',x:10,y:10,width:40,height:40}]}],dialogs:[]}}}}});App.state=makeDefaultState();App.currentUserId='gm';App.renderLive=()=>{};window.notices=[];Toast.show=(message,type)=>notices.push({message,type});window.uploads333=[];window.saved333=[];window.saveResult333={ok:true};Configurator.render=()=>{};Configurator.persistAll=async (message,options)=>{saved333.push({options,npc:JSON.parse(JSON.stringify(NPCS.alice)),hub:JSON.parse(JSON.stringify(PLANETS.h.hub))});return saveResult333;};`);
 w.electronAPI.chooseCombatMedia=async()=>({filePaths:['/fixture/angry.png']});
 w.electronAPI.saveWorldImageFile=async args=>{w.uploads333.push(args);return {ok:true,cloudUrl:'https://grpgi.test/angry.png'};};
 const api=w.hubTest333;
 const open=()=>{run('hubTest333.openBuilder(PLANETS.h)');api.getBuilder().selectedId='a';api.drawBuilder();};
 const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
 open();assert.equal(w.document.querySelectorAll('[data-pick-emotion]').length,4);w.document.querySelector('[data-pick-emotion="angry"]').click();await tick();
 assert.equal(w.uploads333[0].section,'npcs');assert.equal(w.uploads333[0].entityId,'alice');assert.equal(run('NPCS.alice.emotionPortraits'),undefined,'image edits stay in draft');
 assert.equal(api.getBuilder().npcPortraitDrafts.alice.angry,'https://grpgi.test/angry.png');
 api.closeBuilder();assert.equal(run('NPCS.alice.emotionPortraits'),undefined,'cancel does not change canonical NPC');
 open();w.document.querySelector('[data-pick-emotion="angry"]').click();await tick();
 const result=await api.saveBuilder();assert(result.ok);assert.equal(run('NPCS.alice.emotionPortraits.angry'),'https://grpgi.test/angry.png');assert.deepEqual([...w.saved333.at(-1).options.worldSections],['planets','npcs']);assert.equal(w.saved333.at(-1).npc.emotionPortraits.angry,'https://grpgi.test/angry.png');
 // World serialisation and reloading preserve the NPC-owned portrait map.
 await w.electronAPI.saveWorldData(run('buildWorldSnapshot()'));const loaded=await w.electronAPI.loadWorldData();run('delete NPCS.alice.emotionPortraits');run(`applyWorldData(${JSON.stringify(loaded.world)})`);assert.equal(run('NPCS.alice.emotionPortraits.angry'),'https://grpgi.test/angry.png');
 // Actual hub undo/redo also restores the NPC portrait drafts.
 open();w.document.querySelector('[data-clear-emotion="angry"]').click();assert.equal(api.getBuilder().npcPortraitDrafts.alice.angry,undefined);w.document.querySelector('#hub-builder-v153').dispatchEvent(new w.KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}));assert.equal(api.getBuilder().npcPortraitDrafts.alice,undefined);api.closeBuilder();
 // External portrait edits are protected while unrelated NPC edits are preserved.
 open();w.document.querySelector('[data-clear-emotion="angry"]').click();run("NPCS.alice.emotionPortraits.angry='https://grpgi.test/remote.png'");assert.equal((await api.saveBuilder()).ok,false);assert.equal(run('NPCS.alice.emotionPortraits.angry'),'https://grpgi.test/remote.png');api.closeBuilder();
 open();w.document.querySelector('[data-clear-emotion="angry"]').click();run("NPCS.alice.name='Изменено извне';saveResult333={ok:false,message:'Disk failure'}");assert.equal((await api.saveBuilder()).ok,false);assert.equal(run('NPCS.alice.emotionPortraits.angry'),'https://grpgi.test/remote.png');assert.equal(run('NPCS.alice.name'),'Изменено извне');assert(api.getBuilder(),'failed save retains draft');api.closeBuilder();
 // A local save awaiting cloud confirmation keeps its baseline and allows retry.
 open();w.document.querySelector('[data-clear-emotion="angry"]').click();run('saveResult333={ok:false,localSaved:true}');assert.equal((await api.saveBuilder()).ok,false);assert.equal(run('NPCS.alice.emotionPortraits.angry'),undefined);run('saveResult333={ok:true}');assert((await api.saveBuilder()).ok);assert.equal(api.getBuilder(),null);
 // Main-process normalisation handles imported local emotion images and NPC_LIST too.
 const mainSource=fs.readFileSync('main.js','utf8'),uploads=[];
 const backendContext=vm.createContext({ensureEntityImageOnBackend:async (_config,entity,options)=>{uploads.push({image:entity.image,options});if(entity.image.startsWith('file:'))entity.image='https://cloud.test/'+options.preferredStem+'.png';}});
 vm.runInContext(mainSource.slice(mainSource.indexOf('async function normalizeSnapshotImagesForCloud('),mainSource.indexOf('async function normalizeCombatPublishPayloadImages(')),backendContext);
 backendContext.snapshot={world:{npcs:{NPCS:{alice:{id:'alice',image:'https://cloud.test/main.png',emotionPortraits:{angry:'file:///angry.png',neutral:'https://cloud.test/neutral.png'}}}}}};
 const normalised=await vm.runInContext('normalizeSnapshotImagesForCloud({},snapshot)',backendContext);
 assert.equal(normalised.world.npcs.NPCS.alice.emotionPortraits.angry,'https://cloud.test/alice_angry.png');assert.equal(normalised.world.npcs.NPC_LIST[0].emotionPortraits.angry,'https://cloud.test/alice_angry.png');assert(uploads.some(x=>x.options.section==='npcs'&&x.options.preferredStem==='alice_angry'));
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('PASS NPC portraits v333: real full renderer/Hub editor, NPC uploads, draft cancellation, scoped planets+npcs save, undo, external conflict, rollback, unrelated edits and locally-saved cloud retry');
}finally{w.hubTest333?.closeBuilder();await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
