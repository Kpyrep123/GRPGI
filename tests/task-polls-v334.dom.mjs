import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {Window} from 'happy-dom';

for(const folder of ['renderer','deploy/site/app']){
 const w=new Window({url:'https://grpg.test'}),ctx=vm.createContext(w);w.setInterval=()=>0;let confirm=true;w.confirm=()=>confirm;
 w.document.write('<section id="tasks"></section>');
 for(const name of ['checkbox-picker-v172.js','task-meta-v334.js','game-planning-v316.js'])vm.runInContext(fs.readFileSync(folder+'/'+name,'utf8'),ctx,{filename:name});
 let who='gm',revision=1,loseReply=false;const calls=[],receipts=new Map(),ballots=new Map();
 const tasks=[{id:'a',title:'Разведка',classification:'main',difficulty:'3',status:'open'},{id:'b',title:'Переговоры',classification:'side',status:'open'},{id:'blocked',title:'Другая кампания',planningAvailable:false,status:'open'},{id:'done',title:'Завершено',status:'completed'}];
 const meeting={id:'meeting',taskId:'a',title:'Встреча',status:'cancelled',number:1,version:1,editVersion:1,created:1,options:[],roster:[],interest:[],availability:[],history:[],invited:[],myVote:{dates:[]}};
 const sessions=[meeting];
 const response=()=>({ok:true,revision:String(revision),serverNow:Date.now(),dm:who==='gm',playerId:who,players:[{id:'p',name:'Игрок'}],tasks,sessions:sessions.map(s=>s.kind==='task-poll'?{...s,...(who==='gm'?{taskResults:s.taskIds.map(taskId=>{const players=[...ballots.entries()].filter(([,ids])=>ids.includes(taskId)).map(([id])=>id);return {taskId,count:players.length,players};})}:{}),myTaskIds:ballots.get(who)||[],canVote:who!=='gm'&&s.status==='poll'}:s)});
 const api=w.GRPGGamePlanningV316.create({root:()=>w.document.querySelector('#tasks'),identity:()=>who,campaign:()=> 'story',players:()=>[],openTask(){},showTasks(){},async call(route,body,query){
  calls.push({route,body,query});if(route==='state')return JSON.parse(JSON.stringify(response()));
  if(receipts.has(body.operation))return receipts.get(body.operation);
  let s=sessions.find(s=>s.id===body.sessionId),id=body.sessionId;
  if(body.action==='createTaskPoll'){id='task-poll';s={id,taskId:'',taskIds:body.taskIds,title:body.title,kind:'task-poll',status:'poll',version:1,editVersion:1,options:[],created:2};sessions.push(s);}
  else if(body.action==='taskVote'){if(body.taskIds.length)ballots.set(who,body.taskIds);else ballots.delete(who);}
  else if(body.action==='closeTaskPoll'){s.status='closed';s.editVersion++;}
  else if(body.action==='delete'){sessions.splice(sessions.indexOf(s),1);}
  else throw Error('Unexpected action '+body.action);
  revision++;const result={ok:true,id,version:s?.version||1};receipts.set(body.operation,result);if(loseReply){loseReply=false;throw Error('Response lost');}return result;
 }});
 const wait=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));};
 const q=s=>w.document.querySelector(s),click=s=>{assert(q(s),s);q(s).click();};
 try{
  api.mount();await wait();assert(q('[data-tab="manage"]'));click('[data-tab="taskPoll"]');await wait();click('[data-create-task-poll]');
  let form=q('[data-task-poll-editor]');assert(form);assert(form.querySelector('.checkbox-picker-v172'));assert.equal(form.elements.taskIds.options.length,2,'hidden/completed tasks cannot be offered');
  form.elements.taskIds.options[0].selected=true;form.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert.match(q('.gp-dialog-v316 [data-status]').textContent,/2 до 12/);assert(!calls.some(c=>c.body?.action==='createTaskPoll'));
  for(const option of form.elements.taskIds.options)option.selected=true;form.elements.taskIds.dispatchEvent(new w.Event('change',{bubbles:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();assert(!q('[data-task-poll-editor]'),q('.gp-dialog-v316 [data-status]')?.textContent);assert(q('[data-close-task-poll]'));assert(!q('[data-task-choices]'),'DM does not cast a player vote');
  assert.equal(q('[data-session]'),null,'task choice uses its own selector, separate from dates');
  who='p';api.mount();await wait();await api.openSession('task-poll');await wait();assert(q('[data-task-choices]'));assert(q('[data-task-choices]').nextElementSibling.classList.contains('checkbox-picker-v172'));assert(!q('[data-task-voters]'));assert(!q('[data-tab="manage"]'));assert(!q('[data-create-task-poll]'));
  const choose=(...ids)=>{const select=q('[data-task-choices]');for(const o of select.options)o.selected=ids.includes(o.value);select.dispatchEvent(new w.Event('change',{bubbles:true}));};
  // The pending multi-choice operation is reused after a lost response.
  choose('a','b');loseReply=true;click('[data-save-task-votes]');await wait();assert.match(q('[data-gp-status]').textContent,/Response lost/);const first=calls.filter(c=>c.body?.action==='taskVote').at(-1).body.operation;click('[data-save-task-votes]');await wait();assert.equal(calls.filter(c=>c.body?.action==='taskVote').at(-1).body.operation,first);assert.deepEqual([...ballots.get('p')],['a','b']);assert(!q('[data-task-choices]'));assert.match(q('[data-task-vote-confirmation]').textContent,/Голос учтён.*Вы проголосовали:.*Разведка.*Переговоры/s);click('[data-edit-task-votes]');assert.equal(q('[data-task-choices]').selectedOptions.length,2);assert(!q('[data-task-voters]'));assert(!q('.gp-task-options-v334').textContent.includes('голос'));
  choose('b');click('[data-save-task-votes]');await wait();assert.deepEqual([...ballots.get('p')],['b']);assert(!q('[data-task-choices]'));click('[data-edit-task-votes]');click('[data-withdraw-task-votes]');await wait();assert.equal(ballots.size,0);
  choose('a','b');click('[data-save-task-votes]');await wait();who='gm';api.mount();await wait();click('[data-tab="taskPoll"]');await wait();assert.equal(w.document.querySelectorAll('[data-task-voters]').length,2);assert([...w.document.querySelectorAll('[data-task-voters]')].every(e=>e.textContent==='Игрок'));click('[data-close-task-poll]');await wait();assert.equal(sessions.find(s=>s.kind==='task-poll').status,'closed');
  click('[data-tab="manage"]');await wait();assert(calls.some(c=>c.query?.history==='1'),'DM management requests the full history');assert.equal(w.document.querySelectorAll('[data-delete-session]').length,2);
  confirm=false;const beforeDelete=calls.filter(c=>c.body?.action==='delete').length;click('[data-delete-session="meeting"]');await wait();assert.equal(calls.filter(c=>c.body?.action==='delete').length,beforeDelete);
  confirm=true;click('[data-delete-session="meeting"]');await wait();assert(!q('[data-delete-session="meeting"]'));click('[data-delete-session="task-poll"]');await wait();assert.equal(w.document.querySelectorAll('[data-delete-session]').length,0);
  assert.equal(w.localStorage.length,0);assert.equal(tasks.length,4,'deleting planning records does not delete tasks');
  who='p';api.mount();await wait();assert(!q('[data-tab="manage"]'));assert(q('[data-tab="missions"]').classList.contains('active'),'switching from maintenance to a player restores the task tab');
  console.log('PASS '+folder+' task polls v334: real creation/checkbox picker, private multi-choice change/withdraw/lost-response retry, player/DM controls, separate date workflow, closure, confirmation and management deletion');
 }finally{await w.happyDOM.abort();w.close();}
}
