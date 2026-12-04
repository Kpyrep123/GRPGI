'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),policy=require('../pocketbase/pb_hooks/galagram-v315.js');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'grpg-planning-')),file=path.join(dir,'state.db'),db=new DatabaseSync(file);db.exec('PRAGMA journal_mode=WAL');
db.exec("CREATE TABLE campaign_snapshots(id TEXT PRIMARY KEY,campaignId TEXT,worldJson TEXT,stateJson TEXT);CREATE TABLE campaign_players(id TEXT PRIMARY KEY,campaignId TEXT,playerId TEXT,playerJson TEXT,deletedAt TEXT DEFAULT '');CREATE TABLE campaign_messages(id TEXT PRIMARY KEY,campaignId TEXT,messageId TEXT,kind TEXT,senderId TEXT,senderType TEXT,recipientPlayerId TEXT,npcId TEXT,deletedAt TEXT DEFAULT '');");
const record=row=>({id:row.id,getString:k=>String(row[k]??''),getBool:k=>!!row[k],get:k=>row[k]});
function adapter(conn,afterRead){const a={db:()=>({newQuery(sql){sql=sql.replace(/\{:(\w+)\}/g,'@$1');let args={};const prepare=()=>{const s=conn.prepare(sql);s.setAllowUnknownNamedParameters(true);return s;};return {bind(x){args=Object.fromEntries(Object.entries(x).filter(([k])=>sql.includes('@'+k)));return this;},execute:()=>prepare().run(args),all:out=>{const rows=prepare().all(args);for(const row of rows)for(const [key,type] of Object.entries(out.modelShape||{})){if(row[key]==null&&['string','number','boolean'].includes(typeof type))throw Error('DynamicModel cannot scan NULL into '+key);}out.push(...rows);afterRead?.(sql);},one:out=>Object.assign(out,prepare().get(args))};}}),findFirstRecordByFilter(table,filter,args){const sql=filter.replace(/\{:(\w+)\}/g,'@$1').replace(/&&/g,'AND'),r=conn.prepare(`SELECT * FROM ${table} WHERE ${sql}`).get(args);if(!r)throw Error('Missing');return record(r);},findCollectionByNameOrId(){return {fields:{getByName:()=>({mimeTypes:[],maxSize:0})}};},save(){},runInTransaction(fn){conn.exec('BEGIN IMMEDIATE');try{const v=fn(a);conn.exec('COMMIT');return v;}catch(e){conn.exec('ROLLBACK');throw e;}}};return a;}
const app=adapter(db),modules={};let now=Date.now();
const ctx={module:{exports:{}},__hooks:'.',require:p=>p.endsWith('/galagram-v315.js')?policy:p.endsWith('/grpgi_auth_v212.js')?{actor:e=>record({campaignId:'main',playerId:e.user,dm:e.user==='gm'})}:modules[p.split('/').at(-1)],DynamicModel:class{constructor(x){Object.assign(this,x);}},arrayOf:model=>Object.defineProperty([],'modelShape',{value:{...model}}),$os:{getenv:k=>k==='GRPGI_PUSH_WORKER_TOKEN'?'a'.repeat(40):'public-key'},$security:{randomString:n=>crypto.randomBytes(n).toString('hex').slice(0,n),sha256:s=>crypto.createHash('sha256').update(s).digest('hex')},BadRequestError:Error,console,Date:class extends Date{static now(){return now;}}};vm.createContext(ctx);
for(const file of ['grpgi_galagram_v315.js','grpgi_planning_v316.js']){ctx.module={exports:{}};vm.runInContext('(function(){'+fs.readFileSync('pocketbase/pb_hooks/'+file,'utf8')+'})()',ctx);modules[file]=ctx.module.exports;}
const social=modules['grpgi_galagram_v315.js'],api=modules['grpgi_planning_v316.js'];
const ev=(user,body={},query={},a=app)=>({app:a,user,requestInfo:()=>({body,query}),request:{header:{get:()=> 'a'.repeat(40)}},json:(_,v)=>JSON.parse(JSON.stringify(v))});
let world={tasks:{TASK_LIST:[{id:'task',title:'Test mission',status:'open',visibility:{playerIds:['p','q','r'],campaignIds:['story']}}]}};
db.prepare('INSERT INTO campaign_snapshots VALUES(?,?,?,?)').run('world','main',JSON.stringify(world),'{}');
for(const id of ['gm','p','q','r','outside'])db.prepare('INSERT INTO campaign_players VALUES(?,?,?,?,?)').run(id,'main',id,JSON.stringify({id,name:id,role:id==='gm'?'gm':'player',campaignIds:id==='outside'?[]:['story']}),'');
social.bootstrap({app,next(){}});api.bootstrap({app,next(){}});
const state=(user='gm',since)=>api.state(ev(user,{}, {logicalCampaign:'story',since,taskPolls:'1'}));
const action=(user,body={},operation=crypto.randomUUID(),a=app)=>api.mutate(ev(user,{logicalCampaign:'story',operation,...body},{},a));
const at=offset=>new Date(now+offset).toISOString(),opts=()=>[{id:'a',at:at(86400000)},{id:'b',at:at(172800000)}];
const create=(extra={},operation)=>action('gm',{action:'create',taskId:'task',capacity:1,options:opts(),...extra},operation);
const get=(id,user='gm')=>state(user).sessions.find(s=>s.id===id);
const command=(user,s,actionName,extra={},operation,a)=>action(user,{action:actionName,sessionId:s.id,version:s.version,editVersion:s.editVersion,...extra},operation,a);
try{
 const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};social.subscribe(ev('p',{subscription:sub,logicalCampaign:'story'}));
 const op=crypto.randomUUID(),created=create({},op);assert(created.ok);assert.deepEqual(create({},op),created);assert.equal(state().sessions.length,1,'retry create is idempotent');assert.equal(create({capacity:2},op).code,'conflict');
 let s=get(created.id);assert.equal(s.options.length,2);
 // Match PocketBase's non-nullable DynamicModel scan, unlike plain SQLite rows.
 // Existing minimal profiles omit displayName/eraId/approvalStatus/__deleted.
 assert(state().players.some(p=>p.id==='p'),'missing optional fields remain readable');
 const nullableProfile={id:'nullable',name:'Nullable',displayName:null,role:'player',eraId:null,campaignIds:null,approvalStatus:null,__deleted:null};
 db.prepare('INSERT INTO campaign_players VALUES(?,?,?,?,?)').run('nullable','main','nullable',JSON.stringify(nullableProfile),'');
 const mainState=api.state(ev('gm',{}, {logicalCampaign:'main'}));
 assert(mainState.players.some(p=>p.id==='nullable'),'explicit JSON nulls scan with defaults');
 assert(!state().players.some(p=>p.id==='nullable'),'missing campaign membership does not grant story access');
 db.prepare('DELETE FROM campaign_players WHERE playerId=?').run('nullable');
 // Exercise the real world-v301 packed task catalogue fast path, without parsing the full snapshot.
 db.exec('CREATE TABLE grpgi_world_heads_v301(campaign TEXT,dirty INTEGER,indexed INTEGER);CREATE TABLE grpgi_world_entities_v301(campaign TEXT,key TEXT,data TEXT,deleted INTEGER)');db.exec("INSERT INTO grpgi_world_heads_v301 VALUES('main',1,1)");
 for(const [key,value] of require('../pocketbase/pb_hooks/world-sync-v301.js').pack({world,state:{}}))db.prepare('INSERT INTO grpgi_world_entities_v301 VALUES(?,?,?,0)').run('main',key,value);
 assert.equal(state().tasks[0].title,'Test mission');db.exec('UPDATE grpgi_world_heads_v301 SET dirty=2');assert.equal(command('p',s,'edit',{capacity:2,options:opts()}).code,'forbidden');
 assert.throws(()=>state('outside'),/Кампания/);assert.equal(action('outside',{action:'join',sessionId:s.id,version:1}).code,'forbidden');
 assert(command('p',s,'vote',{dates:['a','b']}).ok);assert.equal(get(s.id,'p').myVote.dates.length,2);assert(command('q',s,'vote',{dates:[]}).ok);assert.equal(get(s.id,'q').myVote.answered,true);assert.equal(get(s.id).roster.length,0,'votes never register');assert(command('p',s,'interest',{interested:true}).ok);
 const revision=state('p').revision;assert(state('p',revision).unchanged);
 world.tasks.TASK_LIST[0].summary='changed';db.prepare('UPDATE campaign_snapshots SET worldJson=?').run(JSON.stringify(world));assert(!state('p',revision).unchanged,'metadata change invalidates cursor');
 assert(command('gm',s,'edit',{capacity:1,options:[{id:'new',at:at(259200000)}]}).ok);const old=s;s=get(s.id);assert.equal(s.version,2);assert.equal(s.interest.length,1,'date edits retain interest');assert.equal(s.myVote?.answered,false);assert.equal(command('p',old,'vote',{dates:['a']}).code,'stale');
 assert(command('gm',s,'approve',{optionId:'new'}).ok);s=get(s.id);assert.equal(s.status,'open');const joinOp=crypto.randomUUID();assert(command('p',s,'join',{},joinOp).ok);assert(command('p',s,'join',{},joinOp).ok);assert.equal(get(s.id).roster.length,1);assert.equal(command('q',s,'join').code,'full');
 assert(command('gm',s,'edit',{capacity:1}).ok);s=get(s.id);assert(command('gm',s,'reschedule',{start:at(345600000),confirmUntil:at(60000)}).ok);const rescheduled=get(s.id);assert.equal(rescheduled.status,'priority');assert.equal(rescheduled.roster[0].status,'reserved');assert.equal(command('p',s,'join').code,'stale');assert.equal(command('q',rescheduled,'join').code,'priority');assert(command('p',rescheduled,'join').ok);assert.equal(get(s.id).roster.length,1,'own reserve becomes confirmation');
 // The actual v315 outbox rechecks the current schedule version, then sends the new one.
 const jobs=social.claim(ev('gm')).jobs;assert.equal(jobs.length,1);assert.equal(jobs[0].payload.type,'session');assert.equal(jobs[0].payload.version,rescheduled.version);assert.equal(jobs[0].payload.sessionId,s.id);social.ack(ev('gm',{id:jobs[0].id,lease:jobs[0].lease,ok:true}));
 assert(command('gm',get(s.id),'complete').ok);
 const continuation=create({continuation:true,parentId:s.id,invited:['p'],capacity:2});assert(continuation.ok);let c=get(continuation.id);assert.equal(c.number,2);assert.equal(command('q',c,'vote',{dates:['a']}).code,'forbidden');assert(command('p',c,'vote',{dates:['a','b']}).ok);assert(command('gm',c,'approve',{optionId:'a',confirmUntil:at(60000)}).ok);c=get(c.id);assert.equal(c.status,'priority');assert.equal(c.roster[0].status,'reserved');
 assert.equal(command('gm',c,'edit',{capacity:0}).code,'invalid');assert.equal(command('q',c,'join').code,'priority');now+=61000;api.tick(app);c=get(c.id);assert.equal(c.status,'open');assert.equal(c.roster[0].status,'expired');assert(command('q',c,'join').ok);assert(command('r',c,'join').ok);c=get(c.id);assert.equal(command('gm',c,'edit',{capacity:1}).code,'invalid');
 assert(command('q',c,'decline').ok);assert.equal(get(c.id).roster.filter(r=>r.status==='confirmed').length,1);
 assert(command('gm',c,'cancel').ok);assert.equal(command('q',get(c.id),'join').code,'invalid');assert(api.canReceive(app,{sessionId:c.id,version:c.version,kind:'cancelled'},{id:'p',role:'player'},'main','story'));assert(!api.canReceive(app,{sessionId:c.id,version:c.version-1,kind:'cancelled'},{id:'p'},'main','story'));
 // Real separate SQLite connections compete while the first last-seat write is uncommitted.
 let race=get(create().id);assert(command('gm',race,'approve',{optionId:'a'}).ok);race=get(race.id);
 const secondDB=new DatabaseSync(file);secondDB.exec('PRAGMA busy_timeout=1');const second=adapter(secondDB),outer={...app,runInTransaction:fn=>fn(app)};
 db.exec('BEGIN IMMEDIATE');assert(command('p',race,'join',{},undefined,outer).ok);assert.throws(()=>command('q',race,'join',{},undefined,second),/locked/);db.exec('COMMIT');assert.equal(command('q',race,'join',{},undefined,second).code,'full');assert.equal(get(race.id).roster.filter(r=>r.status==='confirmed').length,1);secondDB.close();
 // Reopen the same database and production modules retain seats and receipts.
 const reopened=new DatabaseSync(file),fresh=adapter(reopened);const replay=api.state(ev('p',{}, {logicalCampaign:'story'},fresh));assert.equal(replay.sessions.find(x=>x.id===race.id).roster.length,1);reopened.close();
 // Run every meeting notification through the production outbox, including retries and automatic phases.
 const drain=()=>{const jobs=social.claim(ev('gm')).jobs;for(const j of jobs)social.ack(ev('gm',{id:j.id,lease:j.lease,ok:true}));return jobs;};drain();
 let notification=get(create({capacity:2}).id);assert.equal(drain().filter(j=>j.payload.sessionId===notification.id).length,1,'opening a poll alerts eligible subscribers');
 assert(command('gm',notification,'edit',{capacity:2,options:notification.options}).ok);assert.equal(drain().length,0,'saving unchanged settings is silent');
 const editOp=crypto.randomUUID(),oldSettings=notification,edits={capacity:2,options:[{id:'changed',at:at(3600000)}]};assert(command('gm',oldSettings,'edit',edits,editOp).ok);let notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/варианты дат/);assert(command('gm',oldSettings,'edit',edits,editOp).ok);assert.equal(drain().length,0,'receipt replay never repeats date notice');notification=get(notification.id);
 assert(command('gm',notification,'edit',{capacity:3,options:notification.options}).ok);notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/Настройки/);notification=get(notification.id);assert(command('p',notification,'vote',{dates:['changed']}).ok);
 assert(command('gm',notification,'approve',{optionId:'changed'}).ok);notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/Выбрана новая дата/);notification=get(notification.id);assert(command('p',notification,'join').ok);
 assert(command('gm',notification,'reschedule',{start:at(7200000),confirmUntil:at(60000)}).ok);notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/Дата игры изменена/);notification=get(notification.id);
 now+=61000;api.tick(app);notifications=drain().filter(j=>j.payload.sessionId===notification.id);assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/Открылась запись/);notification=get(notification.id);assert(command('p',notification,'join').ok);
 now=Date.parse(notification.start)+1;api.tick(app);notifications=drain().filter(j=>j.payload.sessionId===notification.id);assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/Запись на игру закрыта/);notification=get(notification.id);
 const completeOp=crypto.randomUUID();assert(command('gm',notification,'complete',{},completeOp).ok);notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/встреча завершена/);assert(command('gm',notification,'complete',{},completeOp).ok);assert.equal(drain().length,0);
 let cancelled=get(create().id);drain();assert(command('p',cancelled,'interest',{interested:true}).ok);assert(command('gm',cancelled,'cancel').ok);notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/отменена/);
 // An obsolete settings event is dropped if a newer date/status supersedes it before dispatch.
 let superseded=get(create().id);drain();assert(command('p',superseded,'interest',{interested:true}).ok);assert(command('gm',superseded,'edit',{capacity:2,options:superseded.options}).ok);superseded=get(superseded.id);assert(command('gm',superseded,'approve',{optionId:'a'}).ok);notifications=drain();assert.equal(notifications.length,1);assert.match(notifications[0].payload.title,/Выбрана новая дата/);
 // The supplied task shape: one unrestricted mission and a main-only boot task.
 world.tasks.TASK_LIST.push({id:'boot',title:'Первичное подключение',status:'active',visibility:{playerIds:['p'],campaignIds:['main'],eraIds:[]}});
 db.prepare('UPDATE campaign_snapshots SET worldJson=?').run(JSON.stringify(world));
 const blocked=state('gm').tasks.find(t=>t.id==='boot');assert.equal(blocked.planningAvailable,false);assert.match(blocked.planningReason,/кампани/);
 assert(!state('p').tasks.some(t=>t.id==='boot'));
 assert.equal(action('gm',{action:'create',taskId:'boot',capacity:1,options:opts()}).code,'forbidden');
 assert(action('gm',{logicalCampaign:'main',action:'create',taskId:'boot',capacity:1,options:opts()}).ok,'second task can be planned in its allowed campaign');
 const originalTasks=world.tasks;world.tasks={TASKS:Object.fromEntries(originalTasks.TASK_LIST.map(t=>[t.id,t]))};
 db.prepare('UPDATE campaign_snapshots SET worldJson=?').run(JSON.stringify(world));assert.equal(state('gm').tasks.find(t=>t.id==='boot').planningAvailable,false,'TASKS map exports obey campaign restrictions too');world.tasks=originalTasks;db.prepare('UPDATE campaign_snapshots SET worldJson=?').run(JSON.stringify(world));
 // A read succeeds while another SQLite connection owns the WAL writer.
 const readConn=new DatabaseSync(file),holder=new DatabaseSync(file);let readWrites=0;
 const reader=adapter(readConn);reader.runInTransaction=()=>{readWrites++;throw Error('reader reserved writer');};
 holder.exec('BEGIN IMMEDIATE');try{assert(api.state(ev('p',{}, {logicalCampaign:'story'},reader)).ok);}finally{holder.exec('ROLLBACK');holder.close();}
 assert.equal(readWrites,0);
 // Detect a committed roster change between reads and retry before returning it.
 let changedDuringRead=false;
 const racingReader=adapter(readConn,sql=>{if(sql.includes('FROM grpgi_planning_regs_v316')&&!changedDuringRead){changedDuringRead=true;db.prepare('UPDATE grpgi_planning_clock_v316 SET revision=revision+1 WHERE storage=? AND logical=?').run('main','story');}});
 assert(api.state(ev('p',{}, {logicalCampaign:'story'},racingReader)).ok);assert(changedDuringRead);readConn.close();
 // Expiry is projected immediately without writes; cron/mutations persist it once.
 let pendingGame=get(create({continuation:true,invited:['p']}).id);assert(command('gm',pendingGame,'approve',{optionId:'a',confirmUntil:at(60000)}).ok);pendingGame=get(pendingGame.id);drain();
 const beforeClock=db.prepare("SELECT revision FROM grpgi_planning_clock_v316 WHERE storage='main' AND logical='story'").get().revision;
 const beforeExpiry=state('p').revision;
 now+=61000;const projected=get(pendingGame.id);assert.equal(projected.status,'open');assert.equal(projected.roster[0].status,'expired');
 assert(!state('p',beforeExpiry).unchanged,'deadline projection invalidates unchanged response without a DB write');
 assert.equal(JSON.parse(db.prepare('SELECT data FROM grpgi_planning_sessions_v316 WHERE id=?').get(pendingGame.id).data).status,'priority');
 assert.equal(db.prepare("SELECT revision FROM grpgi_planning_clock_v316 WHERE storage='main' AND logical='story'").get().revision,beforeClock);
 api.tick(app);assert.equal(get(pendingGame.id).status,'open');assert.equal(drain().filter(j=>j.payload.sessionId===pendingGame.id).length,1);
 api.tick(app);assert.equal(drain().filter(j=>j.payload.sessionId===pendingGame.id).length,0,'expiry notice is not duplicated');
 // Task choice polls use one idempotent vote per player, and never leak hidden candidates.
 const originalTaskList=[...world.tasks.TASK_LIST];
 const extraTasks=[
  {id:'choiceA',title:'Разведка',classification:'main',difficulty:'3',taskKinds:['recon'],atmospheres:['dark','detective','horror'],originality:'adaptation',sourceAuthor:'Source Author',sourceWork:'Source Work',status:'open',visibility:{playerIds:['p','q','r'],campaignIds:['story']}},
  {id:'choiceB',title:'Переговоры',classification:'side',contract:true,difficulty:'2',difficultyNote:'Подготовьте документы',status:'open',visibility:{playerIds:['p','q'],campaignIds:['story']}},
  {id:'secretChoice',title:'PRIVATE-CANDIDATE-TITLE',status:'open',visibility:{playerIds:['q'],campaignIds:['story']}}
 ];
 world.tasks.TASK_LIST.push(...extraTasks);const writeTasks=()=>db.prepare('UPDATE campaign_snapshots SET worldJson=?').run(JSON.stringify(world));writeTasks();
 const pick=(ids=['choiceA','choiceB','secretChoice'],extra={},operation)=>action('gm',{action:'createTaskPoll',taskIds:ids,...extra},operation);
 assert.equal(action('p',{action:'createTaskPoll',taskIds:['choiceA','choiceB']}).code,'forbidden');
 assert.equal(pick(['choiceA']).code,'invalid');assert.equal(pick(['choiceA','choiceA']).code,'invalid');assert.equal(pick(['choiceA','boot']).code,'forbidden');
 const newPollOp=crypto.randomUUID(),pollCreated=pick(undefined,{},newPollOp);assert(pollCreated.ok);assert.deepEqual(pick(undefined,{},newPollOp),pollCreated);
 const pollFor=(user='gm',id=pollCreated.id)=>state(user).sessions.find(s=>s.id===id);
 let choicePoll=pollFor();assert.equal(choicePoll.kind,'task-poll');
 const legacyView=api.state(ev('p',{}, {logicalCampaign:'story'}));assert(legacyView.sessions.every(s=>s.kind!=='task-poll'&&s.myVote),'older clients receive only ordinary meeting records');
 const privateView=state('p');assert.equal(pollFor('p').taskIds.length,2);assert(!JSON.stringify(privateView).includes('secretChoice'));assert(!JSON.stringify(privateView).includes('PRIVATE-CANDIDATE-TITLE'));
 assert.equal(pollFor('r').taskIds.length,1);assert.throws(()=>pollFor('outside'),/Кампания/);
 const taskA=privateView.tasks.find(t=>t.id==='choiceA');assert.equal(taskA.classification,'main');assert.equal(taskA.difficulty,'3');assert.equal(taskA.taskKinds[0],'recon');assert.deepEqual(Array.from(taskA.atmospheres),['dark','detective','horror']);assert.equal(taskA.originality,'adaptation');assert.equal(taskA.sourceAuthor,'Source Author');assert.equal(taskA.sourceWork,'Source Work');
 const beforeStoryRevision=state('p').revision;extraTasks[0].sourceAuthor='Updated Author';writeTasks();assert(!state('p',beforeStoryRevision).unchanged,'author metadata invalidates planning cursor');const beforeAtmosphereRevision=state('p').revision;extraTasks[0].atmospheres=['dark','humor'];writeTasks();assert(!state('p',beforeAtmosphereRevision).unchanged,'atmosphere selection invalidates cursor');
 const beforeMetadataRevision=state('p').revision;extraTasks[0].difficulty='5';writeTasks();assert(!state('p',beforeMetadataRevision).unchanged,'metadata change invalidates planning cache');
 assert.equal(command('p',choicePoll,'taskVote',{taskId:'secretChoice'}).code,'forbidden');assert.equal(command('gm',choicePoll,'taskVote',{taskId:'choiceA'}).code,'forbidden');
 const ballotOp=crypto.randomUUID();assert(command('p',choicePoll,'taskVote',{taskId:'choiceA'},ballotOp).ok);assert(command('p',choicePoll,'taskVote',{taskId:'choiceA'},ballotOp).ok);assert.equal(pollFor().taskResults.find(t=>t.taskId==='choiceA').count,1);
 assert.equal(command('p',choicePoll,'taskVote',{taskId:'choiceB'},ballotOp).code,'conflict');assert(command('p',choicePoll,'taskVote',{taskId:'choiceB'}).ok);assert.equal(pollFor().taskResults.find(t=>t.taskId==='choiceA').count,0);assert.equal(pollFor('p').myTaskId,'choiceB');
 assert.equal(db.prepare('SELECT count(*) AS n FROM grpgi_planning_votes_v316 WHERE session=? AND player=?').get(choicePoll.id,'p').n,1);
 assert(command('p',choicePoll,'taskVote',{taskIds:['choiceA','choiceB','choiceA']}).ok);
 assert.deepEqual(Array.from(pollFor('p').myTaskIds),['choiceA','choiceB']);
 assert.equal(pollFor().taskResults.find(t=>t.taskId==='choiceA').count,1);assert.deepEqual(Array.from(pollFor().taskResults.find(t=>t.taskId==='choiceB').players),['p']);
 assert(!Object.hasOwn(pollFor('p'),'taskResults'),'players receive no totals or voters');
 assert.equal(command('p',choicePoll,'taskVote',{taskIds:['choiceA','secretChoice']}).code,'forbidden');
 assert.equal(command('p',choicePoll,'taskVote',{taskIds:'choiceA'}).code,'invalid');
 assert.deepEqual(Array.from(pollFor('p').myTaskIds),['choiceA','choiceB'],'invalid ballot does not erase the previous selection');
 assert(command('q',choicePoll,'taskVote',{taskId:'secretChoice'}).ok);assert(!JSON.stringify(pollFor('p')).includes('secretChoice'));
 assert(command('p',choicePoll,'taskVote',{taskId:''}).ok);assert.equal(pollFor('p').myTaskId,'');
 extraTasks[1].status='completed';writeTasks();assert.equal(command('p',choicePoll,'taskVote',{taskId:'choiceB'}).code,'invalid');extraTasks[1].status='open';writeTasks();
 assert.equal(command('p',choicePoll,'closeTaskPoll').code,'forbidden');assert(command('gm',choicePoll,'closeTaskPoll').ok);choicePoll=pollFor();assert.equal(choicePoll.status,'closed');assert.equal(command('p',choicePoll,'taskVote',{taskId:'choiceA'}).code,'invalid');assert.equal(pollFor().taskResults.find(t=>t.taskId==='secretChoice').count,1);
 // A campaign-wide candidate appears in both the ballot and its task details.
 const campaignChoice={id:'campaignChoice',title:'Campaign choice',status:'open',visibility:{playerIds:[],campaignIds:['story']}};
 world.tasks.TASK_LIST.push(campaignChoice);writeTasks();
 const campaignPoll=pick(['choiceA','campaignChoice'],{maxVotes:1});assert(campaignPoll.ok);
 const playerCampaignPoll=pollFor('p',campaignPoll.id);
 assert(playerCampaignPoll.taskIds.includes('campaignChoice'));
 assert.equal(playerCampaignPoll.maxVotes,1);
 assert.equal(command('p',playerCampaignPoll,'taskVote',{taskIds:['choiceA','campaignChoice']}).ok,false);
 assert(state('p').tasks.some(t=>t.id==='campaignChoice'));
 assert(command('p',playerCampaignPoll,'taskVote',{taskIds:['campaignChoice']}).ok);
 assert(!Object.hasOwn(pollFor('p',campaignPoll.id),'taskResults'));
 assert(command('gm',pollFor('gm',campaignPoll.id),'delete').ok);
 const timed=pick(['choiceA','choiceB'],{voteUntil:at(1000)});assert(timed.ok);const beforePollDeadline=state('p').revision;now+=1100;assert(!state('p',beforePollDeadline).unchanged,'deadline invalidates the unchanged cursor');assert.equal(command('p',pollFor('p',timed.id),'taskVote',{taskId:'choiceA'}).code,'invalid');assert.equal(pollFor('p',timed.id).canVote,false);
 // Deletion protects ownership, permissions and edit versions, and recovers a lost reply.
 assert.equal(command('p',choicePoll,'delete').code,'forbidden');assert.equal(action('gm',{logicalCampaign:'main',action:'delete',sessionId:choicePoll.id,version:1,editVersion:choicePoll.editVersion}).code,'forbidden');
 assert.equal(command('gm',{...choicePoll,editVersion:0},'delete').code,'conflict');
 const deleteOp=crypto.randomUUID(),removed=command('gm',choicePoll,'delete',{},deleteOp);assert(removed.ok&&removed.deleted);assert.deepEqual(command('gm',choicePoll,'delete',{},deleteOp),removed);assert.equal(command('gm',choicePoll,'delete').code,'missing');assert.equal(pollFor(),undefined);assert.equal(db.prepare('SELECT count(*) AS n FROM grpgi_planning_votes_v316 WHERE session=?').get(choicePoll.id).n,0);
 const timedPoll=pollFor('gm',timed.id);assert(command('gm',timedPoll,'delete').ok);
 // An ordinary meeting is removed with both its votes and enrolled roster, atomically.
 let deletable=get(create().id);assert(command('p',deletable,'vote',{dates:['a']}).ok);assert(command('gm',deletable,'approve',{optionId:'a'}).ok);deletable=get(deletable.id);assert(command('p',deletable,'join').ok);
 const failureApp={...app,runInTransaction:fn=>app.runInTransaction(tx=>fn({...tx,db:()=>({newQuery(sql){const query=tx.db().newQuery(sql);if(sql.startsWith('DELETE FROM grpgi_planning_sessions_v316'))query.execute=()=>{throw Error('injected delete failure');};return query;}})}))};
 assert.throws(()=>command('gm',deletable,'delete',{},undefined,failureApp),/injected delete failure/);assert.equal(get(deletable.id).roster.length,1);assert.equal(get(deletable.id).availability[0].players.length,1,'failed deletion rolls votes back too');
 assert(command('gm',deletable,'delete').ok);assert.equal(db.prepare('SELECT count(*) AS n FROM grpgi_planning_regs_v316 WHERE session=?').get(deletable.id).n,0);assert.equal(db.prepare('SELECT count(*) AS n FROM grpgi_planning_votes_v316 WHERE session=?').get(deletable.id).n,0);assert(!api.canReceive(app,{sessionId:deletable.id,version:deletable.version,kind:'approved'},{id:'p'},'main','story'),'obsolete notifications stop after deletion');
 // Deleted catalogue tasks do not prevent maintenance of their old meetings.
 world.tasks.TASK_LIST.push({id:'orphanTask',title:'Archived task',status:'open',visibility:{playerIds:['p'],campaignIds:['story']}});writeTasks();
 const orphanResult=action('gm',{action:'create',taskId:'orphanTask',capacity:1,options:opts()});assert(orphanResult.ok);
 world.tasks.TASK_LIST=world.tasks.TASK_LIST.filter(t=>t.id!=='orphanTask');writeTasks();
 assert(!state('gm').sessions.some(s=>s.id===orphanResult.id));const orphan=api.state(ev('gm',{}, {logicalCampaign:'story',history:'1',taskPolls:'1'})).sessions.find(s=>s.id===orphanResult.id);assert(orphan);assert(command('gm',orphan,'delete').ok);
 // The DM can manage older records beyond the normal 20-record history window.
 const archiveIds=[];for(let i=0;i<24;i++){const id=pick(['choiceA','choiceB']).id;archiveIds.push(id);assert(command('gm',pollFor('gm',id),'closeTaskPoll').ok);}
 const management=api.state(ev('gm',{}, {logicalCampaign:'story',history:'1',taskPolls:'1'}));assert(archiveIds.every(id=>management.sessions.some(s=>s.id===id)));assert(state('gm').sessions.filter(s=>archiveIds.includes(s.id)).length<=20);
 assert(api.state(ev('p',{}, {logicalCampaign:'story',history:'1',taskPolls:'1'})).sessions.filter(s=>archiveIds.includes(s.id)).length<=20,'players cannot enable the full maintenance archive');
 for(const id of archiveIds){const archived=management.sessions.find(s=>s.id===id);assert(command('gm',archived,'delete').ok);}
 assert.equal(db.prepare('SELECT worldJson FROM campaign_snapshots').get().worldJson,JSON.stringify(world),'ballots/deletions never write task content');
 world.tasks.TASK_LIST=originalTaskList;writeTasks();
 console.log('PASS v334 real SQLite planning: scoped task ballots, hidden candidates, change/withdraw/replay, metadata revision, deadlines, DM close/delete, atomic rollback, missing records, outbox safety and full management history');

 world.tasks.TASK_LIST[0].visibility.playerIds=['q'];db.prepare('UPDATE campaign_snapshots SET worldJson=?').run(JSON.stringify(world));assert.equal(state('p').sessions.length,0);assert.equal(command('p',race,'decline').code,'forbidden');
 assert(policy.enabled({},'session'));assert(!policy.enabled({sessions:false},'session'));assert(!policy.recipient({type:'session',logicalCampaign:'story',targets:['p']},{id:'p'},'other'));
 assert.equal(db.prepare('SELECT worldJson FROM campaign_snapshots').get().worldJson,JSON.stringify(world),'votes, enrollment, retries and deadlines never rewrite the campaign snapshot');
 console.log('PASS v316 production planning + v315 outbox: multi-date voting, no slots from votes, scope/visibility, receipt retries, stale versions, reserves/expiry, reschedule, capacity CAS, actual SQLite lock contention, reload and full meeting status/date push transitions');
}finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
