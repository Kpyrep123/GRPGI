'use strict';
// Pure host-adapter test: same production state() source, no PocketBase or SQLite.
function runChecks329(source,baseline){
 const assert=(ok,label)=>{if(!ok)throw Error(label);};
 const equal=(a,b,label)=>assert(JSON.stringify(a)===JSON.stringify(b),label);
 function run(code,options={}){
  let now=0;const statements=[],logs=[];let body,error,transactions=0;
  const spend=n=>{now+=n;};
  const task={id:'task',title:'private-task-title',summary:'private-summary',status:'open'};
  const player={id:'p',name:'private-player-name',role:'player',campaignIds:['story']};
  const meeting={id:'meeting',taskId:'task',status:'poll',version:1,continuation:false,invited:[],options:[{id:'date',at:'2030-01-01T12:00:00Z'}]};
  const user={getString:key=>key==='campaignId'?'main':'p',getBool:()=>false};
  const policy={visible:()=>true};
  const social={profile(){spend(13);return player;}};
  const auth={actor(){spend(11);if(options.authFailure)throw Error('private-auth-error');return user;}};
  function query(sql){
   statements.push(sql);
   return {bind(){return this;},execute(){
    if(sql.startsWith('INSERT OR IGNORE INTO grpgi_planning_clock')){spend(options.reserveMs??23);if(options.reserveFailure)throw Error('private-db-error');}
   },all(rows){
    if(sql.includes('FROM grpgi_world_heads_v301')){
     if(options.noIndex)throw Error('missing index');rows.push({dirty:1,indexed:1});
    }else if(sql.includes('FROM grpgi_world_entities_v301')){spend(19);rows.push({data:JSON.stringify({t:'v',v:task})});}
    else if(sql.includes('FROM campaign_players')){spend(options.playersMs??29);if(options.readFailure)throw Error('private-read-error');rows.push(sql.includes('json_extract')?{playerId:'p',name:player.name,displayName:'',role:'player',eraId:'',campaignIds:'["story"]',approvalStatus:'',removed:false}:{playerId:'p',playerJson:JSON.stringify(player),deletedAt:''});}
    else if(sql.includes('FROM grpgi_planning_sessions_v316')){spend(31);rows.push({data:JSON.stringify(meeting)});}
    else if(sql.includes('SELECT revision FROM grpgi_planning_clock')){spend(7);rows.push({revision:7});}
    else if(sql.includes('FROM grpgi_planning_votes_v316')){spend(3);rows.push({player:'p',answered:1,interested:1,dates:'["date"]',version:1});}
    else if(sql.includes('FROM grpgi_planning_regs_v316')){spend(5);rows.push({player:'p',status:'confirmed',version:1});}
    else throw Error('Unexpected query: '+sql);
   }};
  }
  const app={db:()=>({newQuery:query}),runInTransaction(fn){transactions++;spend(17);const result=fn(this);spend(2);return result;},
   findFirstRecordByFilter(){spend(41);return{getString:()=>JSON.stringify({tasks:{TASK_LIST:[task]}})};}};
  const mod={exports:{}};
  const load=new Function('require','__hooks','module','arrayOf','DynamicModel','$security','$os','console','Date',code+';return module.exports;');
  const api=load(path=>path.endsWith('/grpgi_galagram_v315.js')?social:path.endsWith('/galagram-v315.js')?policy:auth,'.',mod,()=>[],class {constructor(v){Object.assign(this,v);}},
   {randomString:()=> 'trace-id',sha256:value=>{spend(37);return 'digest-'+value.length;}},
   {getenv:()=>options.enabled===false?'':'1'}, {log:value=>logs.push(value)}, {now:()=>now,parse:Date.parse});
  const e={app,requestInfo:()=>({query:{logicalCampaign:'story',since:options.since||''}}),json(status,value){spend(43);if(options.responseFailure)throw Error('private-response-error');body=JSON.parse(JSON.stringify(value));return body;}};
  try{api.state(e);}catch(e){error=e.message;}
  const trace=logs.length?JSON.parse(logs.at(-1).slice(logs.at(-1).indexOf('{'))):null;
  return{body,error,trace,statements,logs,transactions};
 }
 const strip=value=>{const out=JSON.parse(JSON.stringify(value));delete out.revision;delete out.serverNow;for(const t of out.tasks||[]){delete t.planningAvailable;delete t.planningReason;}return out;};
 const index=run(source),oldIndex=run(baseline);
 equal(strip(index.body),strip(oldIndex.body),'indexed response changed');assert(index.transactions===0,'read still opens writer transaction');assert(index.statements.every(sql=>sql.startsWith('SELECT')),'read executes a write');
 assert(index.trace.taskSource==='entity-index','wrong index source');
 for(const [key,value] of Object.entries({authMs:11,viewerProfileMs:13,playersProjectionMs:29,tasksLoadMs:19,sessionsReadMs:31,responseBuildMs:43}))assert(index.trace[key]===value,key+' attribution');
 assert(index.trace.handlerMs===index.trace.beforeResponseMs+43,'response work excluded from handler total');
 assert(index.trace.readOnly===true&&!('transactionMs' in index.trace),'read-only metrics missing');
 assert(!index.trace.failed,'success marked failed');
 for(const secret of ['private-task-title','private-player-name','private-summary'])assert(!JSON.stringify(index.trace).includes(secret),'sensitive log content');
 const snapshot=run(source,{noIndex:true}),oldSnapshot=run(baseline,{noIndex:true});
 equal(strip(snapshot.body),strip(oldSnapshot.body),'fallback response changed');assert(snapshot.transactions===0,'fallback reserves writer');
 assert(snapshot.trace.taskSource==='snapshot'&&snapshot.trace.tasksLoadMs===41,'fallback attribution');
 const unchanged=run(source,{since:index.body.revision}),oldUnchanged=run(baseline,{since:oldIndex.body.revision});
 equal(strip(unchanged.body),strip(oldUnchanged.body),'unchanged response changed');assert(unchanged.trace.unchanged===true,'unchanged timing flag');assert(!('payloadMs' in unchanged.trace),'unchanged response built payload');
 assert(run(source,{enabled:false}).logs.length===0,'fast requests logged by default');
 assert(run(source,{enabled:false,playersMs:1500}).trace.handlerMs>=1500,'slow request not logged');
 for(const flag of ['authFailure','readFailure','responseFailure']){
  const failed=run(source,{enabled:false,[flag]:true});assert(failed.error&&failed.trace.failed,'failure not traced: '+flag);
  assert(failed.trace.failedStage===({authFailure:'authMs',readFailure:'playersProjectionMs',responseFailure:'responseBuildMs'})[flag],'innermost failed stage missing: '+flag);
  assert(!JSON.stringify(failed.trace).includes('private-'),'error payload leaked');
 }
 return {passed:true,checks:['indexed/fallback/unchanged response parity and SELECT-only reader','separate auth, compact players and read/response timings','opt-in/slow/error logging','private data excluded']};
}
module.exports=runChecks329;
if(require.main===module){
 const fs=require('node:fs');
 const source=fs.readFileSync('pocketbase/pb_hooks/grpgi_planning_v316.js','utf8');
 // Exact pre-diagnostics source fixture; independent of local git history depth.
 const baseline=fs.readFileSync('tests/fixtures/planning-before-v329.js','utf8');
 console.log('PASS planning diagnostics v329',runChecks329(source,baseline));
}
