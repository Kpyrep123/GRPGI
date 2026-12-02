import assert from 'node:assert/strict';
import fs from 'node:fs';import vm from 'node:vm';import {Window} from 'happy-dom';
const w=new Window({url:'https://grpg.test/',settings:{disableJavaScriptFileLoading:true,disableCSSFileLoading:true}}),ctx=vm.createContext(w);w.setInterval=()=>0;w.document.write('<section id="tasks"><div class="web-task-board">Legacy progress</div></section>');
const run=p=>vm.runInContext(fs.readFileSync(p,'utf8'),ctx),wait=async()=>{for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r));};
const at=n=>new Date(Date.now()+n*86400000).toISOString();let who='p',revision=1,loseReply=false;const calls=[],receipts=new Map();
let data={ok:true,revision:'1',serverNow:Date.now(),dm:false,playerId:'p',players:[{id:'p',name:'Player'},{id:'q',name:'Second'}],tasks:[{id:'task',title:'Mission',status:'open',summary:'Summary'}],sessions:[{id:'game',taskId:'task',title:'Mission',number:1,created:1,status:'poll',version:1,editVersion:1,capacity:2,options:[{id:'a',at:at(2)},{id:'b',at:at(3)}],availability:[{id:'a',players:[]},{id:'b',players:[]}],roster:[],invited:[],interest:[],history:[],myVote:{dates:[],answered:false,interested:false},canVote:true,zone:'UTC'}]};
const s=()=>data.sessions[0];
try{
 run('renderer/checkbox-picker-v172.js');run('deploy/site/app/focus-keeper-v183.js');run('renderer/game-planning-v316.js');
 const api=w.GRPGGamePlanningV316.create({root:()=>w.document.getElementById('tasks'),identity:()=>who,campaign:()=> 'story',players:()=>data.players,async call(route,body){calls.push({route,body});if(route==='state'){return JSON.parse(JSON.stringify({...data,revision:String(revision),dm:who==='gm',playerId:who}));}if(receipts.has(body.operation))return receipts.get(body.operation);switch(body.action){case 'vote':s().myVote={...s().myVote,answered:true,dates:body.dates};break;case 'approve':s().start=s().options.find(o=>o.id===body.optionId).at;s().status='open';break;case 'join':s().roster=[{player:who,status:'confirmed',version:s().version}];break;case 'reschedule':s().version++;s().status='priority';s().start=body.start;s().invited=['p'];s().confirmUntil=body.confirmUntil;s().history=[{start:at(2)}];s().roster=[{player:'p',status:'reserved',version:s().version}];break;case 'create':break;}revision++;const result={ok:true,id:'game',version:s().version};receipts.set(body.operation,result);if(loseReply){loseReply=false;throw Error('Response lost');}return result;},openTask(){},showTasks(){}});
 api.mount();await wait();assert.equal(w.document.querySelectorAll('[data-planning-legacy]').length,1);
 assert.equal(w.document.querySelector('[data-planning-legacy]').tagName,'SECTION','task description cannot collapse');
 assert.equal(w.document.querySelector('[data-planning-legacy] summary'),null);
 assert(!w.document.querySelector('.gp-tabs,.gp-cards'));assert(!w.document.querySelector('.game-planning-v316').textContent.includes('Ближайшие встречи'));
 w.document.querySelector('[data-open]').click();let dates=w.document.querySelector('[data-availability]');assert(w.document.querySelector('.checkbox-picker-v172'));for(const o of dates.options)o.selected=true;dates.dispatchEvent(new w.Event('change'));await api.refresh(true);assert.equal(w.document.querySelector('[data-availability]').selectedOptions.length,2,'polling retains all selected date drafts');
 loseReply=true;w.document.querySelector('[data-vote]').click();await wait();assert.match(w.document.querySelector('[data-gp-status]').textContent,/Response lost/);const first=calls.filter(c=>c.body?.action==='vote').at(-1).body;assert(w.localStorage.length);w.document.querySelector('[data-vote]').click();await wait();const retry=calls.filter(c=>c.body?.action==='vote').at(-1).body;assert.equal(retry.operation,first.operation,'lost response retry reuses receipt operation');assert.equal(w.localStorage.length,0);assert.equal(s().myVote.dates.length,2);assert.equal(s().roster.length,0);
 who='gm';api.mount();await wait();w.document.querySelector('[data-tab="poll"]').click();const approval=w.document.querySelector('[data-approve]');approval.elements.optionId.value='b';approval.dispatchEvent(new w.Event('input',{bubbles:true}));await api.refresh(true);assert.equal(w.document.querySelector('[data-approve]').elements.optionId.value,'b','DM decision survives polling');w.document.querySelector('[data-approve]').dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert.equal(s().status,'open');
 who='p';await api.openSession('game');await wait();assert(w.document.querySelector('[data-join]'));w.document.querySelector('[data-join]').click();await wait();assert.equal(s().roster.length,1);assert(w.document.querySelector('[data-join]').disabled);assert.match(w.document.querySelector('.gp-roster').textContent,/Player/);
 who='gm';api.mount();await wait();w.document.querySelector('[data-reschedule]').click();let modal=w.document.querySelector('.gp-dialog-v316'),form=modal.querySelector('form');form.elements.start.value='2027-01-02T19:00';form.elements.deadline.value='2027-01-01T19:00';await api.refresh(true);assert.equal(form.elements.start.value,'2027-01-02T19:00','refresh keeps editor draft and node');form.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert.equal(s().status,'priority');assert.equal(s().roster[0].status,'reserved');
 // Native dialog cancellation persists nothing; continuing a completed meeting remains possible.
 s().status='completed';await api.refresh(true);w.document.querySelector('[data-continue]').click();modal=w.document.querySelector('.gp-dialog-v316');assert(modal.querySelector('[name=continuation]').checked);const before=calls.filter(c=>c.route==='mutate').length;modal.dispatchEvent(new w.Event('cancel'));await wait();assert.equal(calls.filter(c=>c.route==='mutate').length,before);
 await api.openTask('task');await wait();w.document.querySelector('[data-gp-overlay-root]').closest('dialog').querySelector('[data-close]').click();await wait();assert.equal(w.document.querySelectorAll('#tasks>.game-planning-v316').length,1,'overlay closing does not duplicate board');
 w.document.querySelectorAll('dialog').forEach(box=>{box.close();box.remove();});
 who='gm';api.mount();await wait();
 data.tasks.push({id:'boot',title:'Первичное подключение',status:'active',planningAvailable:false,planningReason:'Задание ограничено другой кампанией.'});
 await api.refresh(true);w.document.querySelector('[data-tab="missions"]').click();assert(w.document.querySelector('[data-create="boot"]').disabled);assert.match(w.document.querySelector('[data-create="boot"]').closest('article').textContent,/другой кампанией/);
 w.document.querySelector('[data-create=""]').click();let picker=w.document.querySelector('[data-editor]');assert(!Array.from(picker.elements.taskId.options).some(o=>o.value==='boot'));picker.closest('dialog').querySelector('[data-close]').click();
 data.tasks.find(t=>t.id==='boot').planningAvailable=true;await api.refresh(true);w.document.querySelector('[data-create="boot"]').click();picker=w.document.querySelector('[data-editor]');assert.equal(picker.elements.taskId.value,'boot','a second eligible task can be planned independently');picker.closest('dialog').querySelector('[data-close]').click();
 who='';api.mount();assert.equal(w.document.querySelectorAll('#tasks>.game-planning-v316').length,0,'logout removes private planning UI');
 // A transport that never settles must neither lock Refresh nor leak late state.
 const loadHost=w.document.createElement('div');w.document.body.append(loadHost);
 let loadIdentity='p',attempts=0,late,firstSignal;
 const state=()=>JSON.parse(JSON.stringify({...data,playerId:loadIdentity,revision:'fresh',dm:false}));
 const loadApi=w.GRPGGamePlanningV316.create({root:()=>loadHost,identity:()=>loadIdentity,campaign:()=> 'story',stateTimeoutMs:20,
   call(route,body,query,options){attempts++;if(attempts===1){firstSignal=options.signal;return new Promise(resolve=>{late=resolve;});}return Promise.resolve(state());}});
 loadApi.mount();await new Promise(resolve=>setTimeout(resolve,40));
 assert.match(loadHost.textContent,/Сервер не ответил вовремя/);assert(firstSignal.aborted);
 loadHost.querySelector('[data-refresh]').click();await wait();assert(loadHost.querySelector('[data-gp-view]'));assert.equal(attempts,2);
 late({...state(),tasks:[{id:'stale',title:'STALE TIMEOUT DATA'}]});await wait();assert(!loadHost.textContent.includes('STALE TIMEOUT DATA'));
 loadIdentity='';loadApi.mount();
 // A forced retry supersedes an active request immediately, before its deadline.
 let swapIdentity='p',pending=[],swapCalls=0;
 const swapApi=w.GRPGGamePlanningV316.create({root:()=>loadHost,identity:()=>swapIdentity,campaign:()=> 'story',stateTimeoutMs:1000,
   call(route,body,query,options){swapCalls++;return new Promise(resolve=>pending.push({resolve,signal:options.signal}));}});
 swapApi.mount();const forced=swapApi.refresh(true);assert.equal(swapCalls,2);assert(pending[0].signal.aborted);
 pending[1].resolve({...state(),playerId:'p'});await forced;
 pending[0].resolve({...state(),tasks:[{id:'stale',title:'STALE RETRY DATA'}]});await wait();assert(!loadHost.textContent.includes('STALE RETRY DATA'));
 // Changing viewer starts its own request even while the former request is pending.
 const oldRefresh=swapApi.refresh();swapIdentity='q';swapApi.mount();assert.equal(swapCalls,4);assert(pending[2].signal.aborted);
 pending[3].resolve({...state(),playerId:'q'});await wait();pending[2].resolve({...state(),playerId:'p'});await oldRefresh;
 assert(loadHost.querySelector('[data-gp-view]'));swapIdentity='';swapApi.mount();
 // Invalid/unchanged-without-cache responses report an error, then recover cleanly.
 let invalidIdentity='p',valid=false;
 const invalidApi=w.GRPGGamePlanningV316.create({root:()=>loadHost,identity:()=>invalidIdentity,campaign:()=> 'story',call:async()=>valid?state():{ok:true,unchanged:true}});
 invalidApi.mount();await wait();assert.match(loadHost.textContent,/неполные данные/);valid=true;
 await invalidApi.refresh(true);assert(loadHost.querySelector('[data-gp-view]'));assert(!loadHost.textContent.includes('неполные данные'));
 invalidIdentity='';invalidApi.mount();
 console.log('PASS v316 real shared DOM: tabs, checkbox multi-dates, poll draft preservation, lost response receipt retry, approval, explicit enrollment, reschedule/reconfirmation, cancel, overlay and logout');
}finally{await w.happyDOM.close();}
