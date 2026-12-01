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
for(const m of html.matchAll(/<script src="\.\/([^"?]+)[^"]*"/g))vm.runInContext(fs.readFileSync(path.join(root,'renderer',m[1]),'utf8'),context,{filename:m[1]});
assert.equal(run('!!window.GRPGFeaturePackV120'),true);
assert.equal(run('!!window.GRPGWorldJsonTransferV132'),true);
assert.equal(run('!!window.GRPGFeaturePackV131'),true);
run(`
 App.state=makeDefaultState();
 applyWorldData({players:{PLAYER_TEMPLATES:{gm:{id:'gm',role:'gm',displayName:'Test GM'}}},equipment:{EQUIPMENT:{}},skills:{SKILLS:{test_skill:{id:'test_skill',name:'Test',visibility:{playerIds:[],campaignIds:['c'],eraIds:['technological']},modifiers:[{stat:'max_hp',op:'add',value:2}]}}}});
 App.state=makeDefaultState();App.currentUserId='gm';
 App.renderLive=()=>{};
 Sync.pushCurrentSnapshot=async()=>({ok:true,status:'disabled'});
 PlayerSync.shouldIsolateUsersFromSnapshot=()=>false;
 Persistence.save=async state=>{window.savedState=JSON.stringify(state)};
 Persistence.load=async()=>JSON.parse(window.savedState);
 window.notices=[];Toast.show=(message,type)=>window.notices.push({message,type});
`);
assert.equal(run("Data.getSkill('test_skill').visibility.campaignIds[0]"),'c');
function render(type,id){run(`Configurator.selectedType=${JSON.stringify(type)};Configurator.equipmentCategoryV1052=${JSON.stringify(type==='equipment'?id:'gear')};Configurator.selectedId=${JSON.stringify(id)};Configurator.render()`)}

const save=async()=>{w.currentForm=w.document.getElementById('config-editor-form');await run('Configurator.submit({preventDefault(){},currentTarget:window.currentForm})');};
const plain=value=>JSON.parse(JSON.stringify(value));
const rows=type=>plain(run(`Configurator.getItems(${JSON.stringify(type)})`));
const get=(type,id)=>rows(type).find(e=>e.id===id);
try{
 run(`
  Configurator.insertEntity('articles',{id:'a',name:'A',body:'Body',visibility:{playerIds:['p']}});
  Configurator.insertEntity('articles',{id:'b',name:'B',visibility:{campaignIds:['secret']}});
  Configurator.insertEntity('npcs',{id:'npc',name:'NPC',visibility:{playerIds:['p']}});
  Configurator.insertEntity('tasks',{id:'mission',name:'Mission',status:'open',visibility:{playerIds:['p']}});
  Configurator.insertEntity('equipment',{id:'gun',name:'Gun',type:'weapon',visibility:{playerIds:['p']}});
  Configurator.insertEntity('skills',{id:'skill',name:'Skill',visibility:{playerIds:['p'],campaignIds:['c'],eraIds:['industrial']}});
 `);
 const originalVisibility=get('skills','skill').visibility;
 render('articles','a');let form=w.document.getElementById('config-editor-form');
 form.querySelector('[name=relatedArticleIds][value=b]').checked=true;
 form.querySelector('[name=relatedNpcIds][value=npc]').checked=true;form.querySelector('[name=relatedItemIds][value=gun]').checked=true;
 for(const field of ['relatedTaskIds','relatedSkillIds']){const control=form.elements[field];assert(control?.multiple);assert(control.nextElementSibling.classList.contains('checkbox-picker-v172'));for(const option of control.options)option.selected=true;}
 await save();assert.deepEqual(get('articles','b').relatedArticleIds,['a']);assert.deepEqual(get('npcs','npc').relatedArticleIds,['a']);assert.deepEqual(plain(run('EQUIPMENT.gun.relatedArticleIds')),['a'],'inverse writes span equipment categories');assert.deepEqual(get('tasks','mission').relatedArticleIds,['a']);assert.deepEqual(get('skills','skill').relatedArticleIds,['a']);assert.deepEqual(get('skills','skill').visibility,originalVisibility,'inverse write preserves access');
 const disk=JSON.parse(fs.readFileSync(path.join(scratch,'world.json'),'utf8'));assert(disk.tasks.TASKS.mission.relatedArticleIds.includes('a'));assert(disk.articles.ARTICLES.a.relatedTaskIds.includes('mission'));
 await run('window.electronAPI.loadWorldData().then(result=>applyWorldData(result.world))');render('npcs','npc');assert(w.document.querySelector('[name=relatedArticleIds][value=a]').checked,'reverse checkbox survives actual save/reload');w.document.querySelector('[name=relatedArticleIds][value=a]').checked=false;await save();assert.deepEqual(get('articles','a').relatedNpcIds,[],'unchecking either end clears both');
 // Legacy one-way references become checked on the other end without an eager world mutation.
 run(`Configurator.insertEntity('npcs',{id:'legacy',name:'Legacy',relatedArticleIds:['a']})`);render('articles','a');assert(w.document.querySelector('[name=relatedNpcIds][value=legacy]').checked);assert(!get('articles','a').relatedNpcIds.includes('legacy'));await save();assert(get('articles','a').relatedNpcIds.includes('legacy'));
 // The article reader exposes working reverse routes, not just stored IDs.
 run(`Wiki.showEntity('article','a')`);const taskLink=w.document.querySelector('[data-related-extra-v336="task"][data-id="mission"]');assert(taskLink);taskLink.click();assert(w.document.querySelector('#task-reader').open);w.document.querySelector('#task-reader').close();const skillLink=w.document.querySelector('[data-related-extra-v336="skill"][data-id="skill"]');assert(skillLink);skillLink.click();assert(w.document.querySelector('dialog.card[open]').textContent.includes('Skill'));w.document.querySelector('dialog.card[open] [data-close]').click();
 // A failed atomic section save restores source and inverse fields.
 render('articles','a');w.document.querySelector('[name=relatedArticleIds][value=b]').checked=false;const before=get('articles','a');const writer=w.electronAPI.saveWorldData;w.electronAPI.saveWorldData=async()=>({ok:false,error:'disk unavailable'});const sectionWriter=w.electronAPI.saveWorldSection;w.electronAPI.saveWorldSection=async()=>({ok:false,error:'disk unavailable'});w.electronAPI.saveWorldSections=async()=>({ok:false,error:'disk unavailable'});await save();assert.deepEqual(get('articles','b').relatedArticleIds,['a']);assert.deepEqual(get('articles','a'),before,'source rolled back');w.electronAPI.saveWorldData=writer;w.electronAPI.saveWorldSection=sectionWriter;delete w.electronAPI.saveWorldSections;run(`FormDrafts.clear(FormDrafts.configKey('articles','a'))`);
 render('articles','a');form=w.document.getElementById('config-editor-form');form.elements.id.value='renamed';await save();assert.deepEqual(get('articles','b').relatedArticleIds,['renamed']);assert.deepEqual(get('tasks','mission').relatedArticleIds,['renamed']);assert.deepEqual(get('skills','skill').relatedArticleIds,['renamed']);
 run(`const affected336=Configurator.worldSectionsForEntityChange('articles','renamed');if(!affected336.includes('skills')||!affected336.includes('tasks'))throw Error('Missing cleanup scope');Configurator.cleanupReferences('articles','renamed');Configurator.removeEntity('articles','renamed');`);assert.deepEqual(get('skills','skill').relatedArticleIds,[]);assert.deepEqual(get('tasks','mission').relatedArticleIds,[]);
 const R=w.GRPGRelatedMaterialsV336,p={id:'p',role:'player',campaignIds:['main','secret']},context={user:p,campaignId:'main',eraId:'industrial'};
 assert(!R.allowed({visibility:{campaignIds:['secret']}},context));assert(R.allowed({visibility:{campaignIds:['main']}},context));assert(!R.allowed({visibility:{playerIds:[]}},context));assert(R.allowed({visibility:{playerIds:['p'],campaignIds:['secret']}},context));assert(R.allowed({visibility:{eraIds:['industrial']}},context));assert(!R.allowed(null,context));assert(R.allowed({visibility:{}},{user:{role:'gm'}}));
 console.log('PASS v336 full desktop: reciprocal save/reload/checkmarks, remove from either end, legacy union, atomic failure rollback, rename/delete, scoped persistence, unchanged permissions and active-campaign filtering');
}finally{await w.happyDOM.abort();w.close();fs.rmSync(scratch,{recursive:true,force:true});}
