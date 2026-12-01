'use strict';
const policy=require(__hooks+'/galagram-v315.js');
const auth=require(__hooks+'/grpgi_auth_v212.js');
function q(app,sql,args){return app.db().newQuery(sql).bind(args||{});}
function all(app,sql,args,shape){const out=arrayOf(new DynamicModel(shape));q(app,sql,args).all(out);return out;}
function get(r,k){try{return JSON.parse(r.getString(k)||'{}');}catch{return {};}}
function bootstrap(e){e.next();const a=e.app;
 ["CREATE TABLE IF NOT EXISTS grpgi_social_dirty_v315(kind TEXT,id TEXT,baseline INTEGER DEFAULT 0,PRIMARY KEY(kind,id))",
 "CREATE TABLE IF NOT EXISTS grpgi_social_subs_v315(endpoint TEXT PRIMARY KEY,campaign TEXT,player TEXT,subscription TEXT,prefs TEXT,created INTEGER,logical TEXT DEFAULT '')",
 "CREATE TABLE IF NOT EXISTS grpgi_social_news_v315(campaign TEXT,key TEXT,post TEXT,owner TEXT,due INTEGER,released INTEGER DEFAULT 0,removed INTEGER DEFAULT 0,PRIMARY KEY(campaign,key))",
 "CREATE TABLE IF NOT EXISTS grpgi_social_events_v315(campaign TEXT,key TEXT,data TEXT,created INTEGER,PRIMARY KEY(campaign,key))",
 "CREATE TABLE IF NOT EXISTS grpgi_social_jobs_v315(id TEXT PRIMARY KEY,campaign TEXT,event TEXT,endpoint TEXT,lease TEXT DEFAULT '',until_ms INTEGER DEFAULT 0,attempts INTEGER DEFAULT 0,done INTEGER DEFAULT 0,UNIQUE(campaign,event,endpoint))"].forEach(sql=>q(a,sql).execute());
 if(!all(a,"SELECT name FROM pragma_table_info('grpgi_social_subs_v315') WHERE name='logical'",{}, {name:''}).length)q(a,"ALTER TABLE grpgi_social_subs_v315 ADD COLUMN logical TEXT DEFAULT ''").execute();
 if(!all(a,"SELECT name FROM pragma_table_info('grpgi_social_news_v315') WHERE name='access_revision'",{}, {name:''}).length)q(a,"ALTER TABLE grpgi_social_news_v315 ADD COLUMN access_revision INTEGER NOT NULL DEFAULT 0").execute();
 for(const sql of ['CREATE INDEX IF NOT EXISTS grpgi_social_due_v315 ON grpgi_social_news_v315(released,removed,due)','CREATE INDEX IF NOT EXISTS grpgi_social_pending_v315 ON grpgi_social_jobs_v315(done,until_ms,attempts)','CREATE INDEX IF NOT EXISTS grpgi_social_sub_campaign_v315 ON grpgi_social_subs_v315(campaign)'])q(a,sql).execute();
 for(const [kind,table] of [['world','campaign_snapshots'],['player','campaign_players'],['message','campaign_messages']]){
  if(!all(a,"SELECT name FROM sqlite_master WHERE type='table' AND name={:table}",{table},{name:''}).length)continue;
  const trigger='grpgi_social_'+kind+'_v315';
  const exists=all(a,"SELECT name FROM sqlite_master WHERE type='trigger' AND name={:trigger}",{trigger},{name:''}).length;
  if(!exists&&kind!=='message')q(a,"INSERT OR IGNORE INTO grpgi_social_dirty_v315(kind,id,baseline) SELECT '"+kind+"',id,1 FROM "+table).execute();
  q(a,"CREATE TRIGGER IF NOT EXISTS "+trigger+" AFTER INSERT ON "+table+" BEGIN INSERT OR IGNORE INTO grpgi_social_dirty_v315(kind,id) VALUES('"+kind+"',NEW.id); END").execute();
  if(kind!=='message')q(a,"CREATE TRIGGER IF NOT EXISTS "+trigger+"_update AFTER UPDATE ON "+table+" BEGIN INSERT OR IGNORE INTO grpgi_social_dirty_v315(kind,id) VALUES('"+kind+"',NEW.id); END").execute();
 }
 // Audio files use the existing authenticated campaign_assets upload pipeline.
 try{const c=a.findCollectionByNameOrId('campaign_assets'),f=c.fields.getByName('file');if(f.mimeTypes?.length)f.mimeTypes=Array.from(new Set([...f.mimeTypes,'audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/x-wav','audio/webm']));f.maxSize=Math.max(Number(f.maxSize||0),32*1024*1024);a.save(c);}catch(err){console.log('[GalaGram] assets: '+String(err));}
}
function actor(e){return auth.actor(e);}
function body(e){return e.requestInfo().body||{};}
function ident(u){return {campaign:u.getString('campaignId'),player:u.getString('playerId')};}
function logicalFor(app,id,requested){const logical=String(requested||id.campaign);const p=profile(app,id.campaign,id.player);if(logical!==id.campaign&&p?.role!=='gm'&&!(p?.campaignIds||[]).includes(logical))throw new BadRequestError('Кампания недоступна персонажу');return logical;}
function state(e){
 const u=actor(e),id=ident(u),logical=logicalFor(e.app,id,e.requestInfo().query?.logicalCampaign),viewer=notificationProfile(e.app,{...(profile(e.app,id.campaign,id.player)||{}),id:id.player,role:u.getBool('dm')?'gm':'player'},id.campaign,logical,new Map());
 const released=all(e.app,"SELECT key,post FROM grpgi_social_news_v315 WHERE campaign={:campaign} AND released=1 AND removed=0 AND key LIKE 'world:%'",id,{key:'',post:''}).flatMap(r=>{const post=JSON.parse(r.post);return policy.publication(post,Date.now())&&policy.audienceVisible(post,viewer,logical)?[r.key+(post.publicationMode==='scheduled'?'@'+post.publishAt:'')]:[];});
 return e.json(200,{ok:true,publicKey:$os.getenv('GRPGI_PUSH_PUBLIC_KEY')||'',released});
}
function subscribe(e){const u=actor(e),id=ident(u),b=body(e);if(!policy.validSubscription(b.subscription))throw new BadRequestError('Некорректная или неподдерживаемая push-подписка');
 const logical=logicalFor(e.app,id,b.logicalCampaign);const endpoint=b.subscription.endpoint,prefs=JSON.stringify({news:b.news!==false,messages:b.messages!==false,tasks:b.tasks!==false,sessions:b.sessions!==false});
 q(e.app,'INSERT INTO grpgi_social_subs_v315(endpoint,campaign,player,subscription,prefs,created,logical) VALUES({:endpoint},{:campaign},{:player},{:subscription},{:prefs},{:created},{:logical}) ON CONFLICT(endpoint) DO UPDATE SET campaign=excluded.campaign,player=excluded.player,subscription=excluded.subscription,prefs=excluded.prefs,created=excluded.created,logical=excluded.logical',{...id,endpoint,logical,subscription:JSON.stringify(b.subscription),prefs,created:Date.now()}).execute();return e.json(200,{ok:true});}
function unsubscribe(e){const id=ident(actor(e));q(e.app,'DELETE FROM grpgi_social_subs_v315 WHERE campaign={:campaign} AND player={:player} AND endpoint={:endpoint}',{...id,endpoint:String(body(e).endpoint||'')}).execute();return e.json(200,{ok:true});}
function profile(app,campaign,player){try{const r=app.findFirstRecordByFilter('campaign_players','campaignId={:c} && playerId={:p}',{c:campaign,p:player});if(r.getString('deletedAt'))return null;const p=get(r,'playerJson');return {...p,id:player};}catch{return null;}}
// Resolve an era from the subscription's logical campaign, once per batch.
function notificationProfile(app,p,storage,logical,cache){
 if(!p)return p;
 if(!cache.has(storage)){let world={};try{world=get(app.findFirstRecordByFilter('campaign_snapshots','campaignId={:c}',{c:storage}),'worldJson');}catch{}const section=world.campaigns||{};cache.set(storage,{...(section.CAMPAIGNS||{}),...Object.fromEntries((section.CAMPAIGN_LIST||[]).map(c=>[c.id,c]))});}
 const campaign=cache.get(storage)[logical];return {...p,notificationEra:campaign?(campaign.era||campaign.eraId||campaign.epoch||campaign.epochId||campaign.theme||'technological'):(p.eraId||'technological')};
}
function event(app,campaign,key,data,baseline){
 const eras=new Map();
 const changed=q(app,'INSERT OR IGNORE INTO grpgi_social_events_v315 VALUES({:campaign},{:key},{:data},{:created})',{campaign,key,data:JSON.stringify(data),created:Date.now()}).execute();
 const count=all(app,'SELECT changes() AS n',{}, {n:0})[0]?.n||0;if(!count||baseline)return;
 const subs=all(app,'SELECT * FROM grpgi_social_subs_v315 WHERE campaign={:campaign}',{campaign},{endpoint:'',campaign:'',player:'',subscription:'',prefs:'',created:0,logical:''});
 for(const s of subs){if(data.type==='test'&&data.endpoint!==s.endpoint)continue;const receiver=notificationProfile(app,profile(app,campaign,s.player),campaign,s.logical||campaign,eras);if(s.logical&&s.logical!==campaign&&receiver?.role!=='gm'&&!(receiver?.campaignIds||[]).includes(s.logical))continue;const prefs=JSON.parse(s.prefs);if(s.created>Date.now()||!policy.enabled(prefs,data.type)||!policy.recipient(data,receiver,s.logical||campaign))continue;
 q(app,'INSERT OR IGNORE INTO grpgi_social_jobs_v315(id,campaign,event,endpoint) VALUES({:id},{:campaign},{:key},{:endpoint})',{id:$security.randomString(24),campaign,key,endpoint:s.endpoint}).execute();}
}
// Compare access policy only: changing text, images or selector order is not a new grant.
function accessPolicy(post){const v=post.visibility||{},ids=key=>Array.from(new Set(Array.isArray(v[key])?v[key].map(String):[])).sort();return JSON.stringify({restricted:!!post.visibility&&typeof post.visibility==='object',players:ids('playerIds'),campaigns:ids('campaignIds'),eras:ids('eraIds')});}
function publicationKey(type,key,revision){return type+':'+key+(revision?':release:'+revision:'');}
function stage(app,campaign,key,post,owner,baseline,type='news'){
 const now=Date.now(),existing=all(app,'SELECT released,post,due,access_revision FROM grpgi_social_news_v315 WHERE campaign={:campaign} AND key={:key}',{campaign,key},{released:0,post:'',due:0,access_revision:0})[0];
 const due=(post.publicationMode==='draft'||(type==='task'&&post.status==='completed'))?0:post.publicationMode==='scheduled'?(Date.parse(post.publishAt)||0):now;
 const ready=due>0&&due<=now&&policy.publication(post,now),previous=existing?JSON.parse(existing.post):null;
 const grant=!!(existing?.released&&ready&&accessPolicy(previous)!==accessPolicy(post));
 let revision=existing?.access_revision||0;
 if(existing?.released&&(!ready||grant))revision++;
 q(app,'INSERT INTO grpgi_social_news_v315(campaign,key,post,owner,due,access_revision) VALUES({:campaign},{:key},{:post},{:owner},{:due},{:revision}) ON CONFLICT(campaign,key) DO UPDATE SET post=excluded.post,owner=excluded.owner,due=excluded.due,access_revision=excluded.access_revision,removed=0,released=CASE WHEN excluded.due=0 OR excluded.due>'+now+' THEN 0 ELSE released END',{campaign,key,post:JSON.stringify(post),owner,due,revision}).execute();
 if(grant&&!baseline)event(app,campaign,type+':'+key+':access:'+revision,{type,key,post,ownerId:owner,kind:'access',accessBefore:previous},false);
 if(!existing&&baseline&&ready){q(app,'UPDATE grpgi_social_news_v315 SET released=1 WHERE campaign={:campaign} AND key={:key}',{campaign,key}).execute();event(app,campaign,publicationKey(type,key,revision),{type,key,post,ownerId:owner},true);}
}
function scan(app){const dirty=all(app,'SELECT * FROM grpgi_social_dirty_v315 LIMIT 40',{}, {kind:'',id:'',baseline:0});
 for(const row of dirty){app.runInTransaction(tx=>{
  let r;try{r=tx.findRecordById({world:'campaign_snapshots',player:'campaign_players',message:'campaign_messages'}[row.kind],row.id);}catch{q(tx,'DELETE FROM grpgi_social_dirty_v315 WHERE kind={:kind} AND id={:id}',row).execute();return;}
  const c=r.getString('campaignId');
  if(row.kind==='world'){const world=get(r,'worldJson'),section=world.news||{},posts=Array.isArray(section.NEWS_LIST)?section.NEWS_LIST:Object.values(section.NEWS||{});
   q(tx,"UPDATE grpgi_social_news_v315 SET removed=1 WHERE campaign={:c} AND key LIKE 'world:%'",{c}).execute();for(const p of posts)if(p?.id)stage(tx,c,'world:'+p.id,p,'',row.baseline);
   const tasks=world.tasks||{},list=Array.isArray(tasks.TASK_LIST)?tasks.TASK_LIST:Object.values(tasks.TASKS||{});q(tx,"UPDATE grpgi_social_news_v315 SET removed=1 WHERE campaign={:c} AND key LIKE 'task:%'",{c}).execute();for(const p of list)if(p?.id)stage(tx,c,'task:'+p.id,p,'',row.baseline,'task');
  }else if(row.kind==='player'){const p=get(r,'playerJson'),owner=r.getString('playerId');q(tx,'UPDATE grpgi_social_news_v315 SET removed=1 WHERE campaign={:c} AND owner={:owner}',{c,owner}).execute();for(const [id,n] of Object.entries(p.newsPosts||{}))if(n&&!n.deleted&&n.campaignId)stage(tx,c,'player:'+owner+':'+id,n,owner,row.baseline);
  }else{const data={type:'message',recordId:r.id,key:r.getString('messageId')||r.id,kind:r.getString('threadKey').startsWith('campaign::')?'campaign':r.getString('kind'),logicalCampaign:r.getString('threadKey').startsWith('campaign::')?r.getString('threadKey').slice(10):'',senderType:r.getString('senderType'),senderId:r.getString('senderId'),target:r.getString('recipientPlayerId'),directA:r.getString('directA'),directB:r.getString('directB'),threadKey:r.getString('threadKey'),npcId:r.getString('npcId')};event(tx,c,'message:'+data.key,data,row.baseline||!!r.getString('deletedAt'));}
  q(tx,'DELETE FROM grpgi_social_dirty_v315 WHERE kind={:kind} AND id={:id}',row).execute();
 });}
 const due=all(app,'SELECT * FROM grpgi_social_news_v315 WHERE released=0 AND removed=0 AND due>0 AND due<={:now} LIMIT 40',{now:Date.now()},{campaign:'',key:'',post:'',owner:'',due:0,released:0,removed:0,access_revision:0});
 for(const row of due)app.runInTransaction(tx=>{const p=JSON.parse(row.post);if(!policy.publication(p,Date.now()))return;const type=row.key.startsWith('task:')?'task':'news';event(tx,row.campaign,publicationKey(type,row.key,row.access_revision),{type,key:row.key,post:p,ownerId:row.owner,kind:row.access_revision?'access':undefined},false);q(tx,'UPDATE grpgi_social_news_v315 SET released=1 WHERE campaign={:campaign} AND key={:key}',row).execute();});
}
function worker(e){const expected=$os.getenv('GRPGI_PUSH_WORKER_TOKEN');if(!expected||expected.length<32||e.request.header.get('X-GRPGI-Worker-Token')!==expected)throw new UnauthorizedError('Worker authentication required');}
function claim(e){worker(e);scan(e.app);const out=[],eras=new Map();e.app.runInTransaction(tx=>{const rows=all(tx,'SELECT j.*,s.subscription,s.player,s.prefs,s.logical FROM grpgi_social_jobs_v315 j JOIN grpgi_social_subs_v315 s ON s.endpoint=j.endpoint WHERE j.done=0 AND j.until_ms<={:now} AND j.attempts<8 LIMIT 12',{now:Date.now()},{id:'',campaign:'',event:'',endpoint:'',lease:'',until_ms:0,attempts:0,done:0,subscription:'',player:'',prefs:'',logical:''});for(const j of rows){const ev=all(tx,'SELECT data FROM grpgi_social_events_v315 WHERE campaign={:campaign} AND key={:event}',j,{data:''})[0];const data=ev&&JSON.parse(ev.data),p=notificationProfile(tx,profile(tx,j.campaign,j.player),j.campaign,j.logical||j.campaign,eras),prefs=JSON.parse(j.prefs);
 if(j.logical&&j.logical!==j.campaign&&p?.role!=='gm'&&!(p?.campaignIds||[]).includes(j.logical)){q(tx,'UPDATE grpgi_social_jobs_v315 SET done=1 WHERE id={:id}',j).execute();continue;}
 if(!data||!policy.enabled(prefs,data.type)||!policy.recipient(data,p,j.logical||j.campaign)){q(tx,'UPDATE grpgi_social_jobs_v315 SET done=1 WHERE id={:id}',j).execute();continue;}
 if(data.type==='session'&&!require(__hooks+'/grpgi_planning_v316.js').canReceive(tx,data,p,j.campaign,j.logical||j.campaign)){q(tx,'UPDATE grpgi_social_jobs_v315 SET done=1 WHERE id={:id}',j).execute();continue;}
 if(data.type==='message'){let latest;try{latest=tx.findRecordById('campaign_messages',data.recordId);}catch{}if(!latest||latest.getString('deletedAt')||!policy.recipient({...data,kind:latest.getString('threadKey').startsWith('campaign::')?'campaign':latest.getString('kind'),senderType:latest.getString('senderType'),senderId:latest.getString('senderId'),target:latest.getString('recipientPlayerId')},p,j.logical||j.campaign)){q(tx,'UPDATE grpgi_social_jobs_v315 SET done=1 WHERE id={:id}',j).execute();continue;}}
 if(data.type==='news'||data.type==='task'){const latest=all(tx,'SELECT post,removed FROM grpgi_social_news_v315 WHERE campaign={:c} AND key={:key}',{c:j.campaign,key:data.key},{post:'',removed:0})[0];if(!latest||latest.removed||(data.type==='task'&&JSON.parse(latest.post).status==='completed')||!policy.publication(JSON.parse(latest.post),Date.now())||!policy.audienceVisible(JSON.parse(latest.post),p,j.logical||j.campaign)){q(tx,'UPDATE grpgi_social_jobs_v315 SET done=1 WHERE id={:id}',j).execute();continue;}}
 const otherId=data.kind==='direct'?(data.directA&&data.directB?(data.directA===j.player?data.directB:data.directA):data.senderId):'';const lease=$security.randomString(24);q(tx,'UPDATE grpgi_social_jobs_v315 SET lease={:lease},until_ms={:until},attempts=attempts+1 WHERE id={:id}',{id:j.id,lease,until:Date.now()+120000}).execute();out.push({id:j.id,lease,subscription:JSON.parse(j.subscription),payload:{id:j.event,campaign:j.logical||j.campaign,player:j.player,type:data.type,sessionId:data.sessionId,version:data.version,key:data.key,taskId:data.type==='task'?data.post?.id:undefined,kind:data.kind,threadKey:data.threadKey,otherId,npcId:data.npcId,senderId:data.senderId,title:data.type==='session'?data.heading:data.type==='task'?(data.kind==='access'?'GalaGram · Доступно задание':'GalaGram · Новое задание'):data.type==='news'?(data.kind==='access'?'GalaGram · Доступна публикация':'GalaGram · Новая публикация'):data.type==='test'?'GalaGram · Проверка уведомлений':'GalaGram · Новое сообщение',body:data.type==='session'?data.message:data.type==='task'?(data.kind==='access'?'Вам открыли доступ к заданию.':'В вашей кампании появилось новое задание.'):data.type==='news'?(data.kind==='access'?'Вам открыли доступ к новости.':'В вашей кампании опубликована новость.'):data.type==='test'?'Уведомления настроены.':'Откройте переписку, чтобы прочитать сообщение.',tag:data.type==='session'?'session:'+data.sessionId:data.type==='task'?'tasks:'+(j.logical||j.campaign):data.type==='news'?'news:'+(j.logical||j.campaign):'messages:'+(j.logical||j.campaign)+':'+(otherId||data.npcId||data.senderId)}});}});return e.json(200,{ok:true,jobs:out});}
function ack(e){worker(e);const b=body(e);e.app.runInTransaction(tx=>{const j=all(tx,'SELECT endpoint FROM grpgi_social_jobs_v315 WHERE id={:id} AND lease={:lease}',b,{endpoint:''})[0];if(!j)return;if(b.expired)q(tx,'DELETE FROM grpgi_social_subs_v315 WHERE endpoint={:endpoint}',j).execute();q(tx,'UPDATE grpgi_social_jobs_v315 SET done={:done},until_ms={:until} WHERE id={:id} AND lease={:lease}',{id:b.id,lease:b.lease,done:b.ok||b.expired?1:0,until:Date.now()+60000}).execute();});return e.json(200,{ok:true});}
function test(e){const id=ident(actor(e)),endpoint=String(body(e).endpoint||'');if(!all(e.app,'SELECT endpoint FROM grpgi_social_subs_v315 WHERE campaign={:campaign} AND player={:player} AND endpoint={:endpoint}',{...id,endpoint},{endpoint:''}).length)throw new BadRequestError('Включите уведомления на этом устройстве');event(e.app,id.campaign,'test:'+$security.randomString(24),{type:'test',target:id.player,endpoint},false);return e.json(200,{ok:true});}
module.exports={bootstrap,state,subscribe,unsubscribe,claim,ack,test,scan,event,profile,logicalFor};
