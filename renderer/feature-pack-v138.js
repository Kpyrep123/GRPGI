/* GRPGI v1.0.138 — durable items and idempotent character credit grants */
(function(){
  'use strict';
  if(window.__GRPGFeaturePackV138)return;
  window.__GRPGFeaturePackV138=true;

  const number=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
  const integer=(value,fallback=0)=>Math.trunc(number(value,fallback));
  const text=value=>String(value??'').trim();
  const copy=value=>{try{return structuredClone(value);}catch{return JSON.parse(JSON.stringify(value??null));}};
  const safe=value=>typeof esc==='function'?esc(value):String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const PENDING_KEY='grpg-credit-grants-v138';
  const busy=new Set();
  const creditJobs327=new Map();
  const profileSaving327=new Set();

  function normalizeItemState(value){
    const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
    return Object.fromEntries(Object.entries(source).map(([id,row])=>[String(id),{id:String(row?.id||''),itemId:String(row?.itemId||id),slot:String(row?.slot||''),durabilityMax:Math.max(0,integer(row?.durabilityMax,0)),durability:Math.max(0,number(row?.durability,0)),chargesMax:Math.max(0,integer(row?.chargesMax,0)),charges:Math.max(0,integer(row?.charges,0)),broken:Boolean(row?.broken),pendingWear197:Math.max(0,integer(row?.pendingWear197,0))}]));
  }

  const normalizeEquipmentBefore138=normalizeEquipmentItemV2;
  normalizeEquipmentItemV2=function(raw={}){
    const source={...(raw||{})},next=normalizeEquipmentBefore138(source);
    next.durabilityMax=Math.max(0,integer(source.durabilityMax??source.maxDurability??next.durabilityMax,0));
    next.chargesMax=Math.max(0,integer(source.chargesMax??source.maxCharges??next.chargesMax,0));
    return next;
  };
  if(typeof normalizePlayerProfileV2==='function'){
    const normalizePlayerBefore138=normalizePlayerProfileV2;
    normalizePlayerProfileV2=function(raw={}){
      const next=normalizePlayerBefore138(raw);next.itemStateV138=normalizeItemState(next.itemStateV138||raw?.itemStateV138);next.__creditReceiptsV138=raw?.__creditReceiptsV138&&typeof raw.__creditReceiptsV138==='object'?{...raw.__creditReceiptsV138}:{};return next;
    };
  }
  try{Object.entries(EQUIPMENT||{}).forEach(([id,item])=>{EQUIPMENT[id]=normalizeEquipmentItemV2(item);});Object.entries(App.state?.users||{}).forEach(([id,user])=>{App.state.users[id]=normalizePlayerProfileV2(user);});}catch(error){console.warn('FEATURE_PACK_V138_NORMALIZE',error);}

  function pendingMap(){try{const value=JSON.parse(localStorage.getItem(PENDING_KEY)||'{}');return value&&typeof value==='object'?value:{};}catch{return{};}}
  function savePending(value){try{localStorage.setItem(PENDING_KEY,JSON.stringify(value));}catch{}}
  function operationId(){try{return window.GRPGPlayerSyncCoreV135?.operationId?.()||crypto.randomUUID();}catch{return`credit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;}}
  function pendingJob(playerId,amount,options={}){
    const map=pendingMap(),prior=map[playerId],campaignId=String(typeof Sync!=='undefined'?Sync.config?.campaignId||'':'');
    if(prior&&prior.campaignId===campaignId&&integer(prior.amount)===amount&&(!options.operationId||prior.operationId===options.operationId))return prior;
    const job={operationId:text(options.operationId)||operationId(),playerId,amount,reason:text(options.reason||'World Config'),campaignId,createdAt:new Date().toISOString()};map[playerId]=job;savePending(map);return job;
  }
  function clearPending(playerId,operation){const map=pendingMap();if(map[playerId]?.operationId===operation){delete map[playerId];savePending(map);}}
  async function persistLocal(){
    try{if(window.Persistence?.save)await Persistence.save(App.state);if(App.writeLocalMirrors)await App.writeLocalMirrors();return{ok:true};}catch(error){return{ok:false,message:error?.message||String(error)};}
  }
  async function performGrantCredits327(playerId,rawAmount,options={}){
    playerId=text(playerId);const amount=Number(rawAmount);if(!playerId||!Number.isSafeInteger(amount)||amount===0)return{ok:false,status:'invalid',message:'Укажите персонажа и ненулевую целую сумму. Отрицательная сумма вычитает деньги.'};
    if(busy.has(playerId))return{ok:false,status:'busy',message:'Предыдущая выдача этому персонажу ещё выполняется.'};
    const user=App.state?.users?.[playerId];if(!user)return{ok:false,status:'missing',message:'Персонаж не найден.'};
    const job=pendingJob(playerId,amount,options);busy.add(playerId);
    try{
      const remote=Boolean(PlayerSync?.shouldIsolateUsersFromSnapshot?.());let response;
      if(remote){
        response=await window.electronAPI?.patchPlayer?.({playerId,operationId:job.operationId,creditGrantV138:{amount:job.amount,campaignId:job.campaignId,reason:job.reason},updatedBy:typeof activeSyncActorLabel==='function'?activeSyncActorLabel():'gm'});
        if(!response?.ok){if(['invalid','forbidden','unsupported','rejected','conflict'].includes(String(response?.status)))clearPending(playerId,job.operationId);return response||{ok:false,status:'error',message:'Сервер не подтвердил выдачу денег.'};}
        if(response.row)PlayerSync?.applyRemoteRow?.(response.row,{authoritative:true,source:'credit-write-response'});else if(response.remote)PlayerSync?.applyRemoteRow?.(response.remote,{authoritative:true,source:'credit-write-response'});
      }else{
        const current=normalizePlayerProfileV2(App.state.users[playerId]);
        if(!current.__creditReceiptsV138?.[job.operationId]){const balance=number(current.credits,0)+job.amount;if(balance<0){clearPending(playerId,job.operationId);return{ok:false,status:'rejected',message:'Недостаточно денег для списания.'};}if(!Number.isFinite(balance)||Math.abs(balance)>Number.MAX_SAFE_INTEGER){clearPending(playerId,job.operationId);return{ok:false,status:'invalid',message:'Превышен допустимый баланс.'};}current.credits=balance;current.__creditReceiptsV138={...(current.__creditReceiptsV138||{}),[job.operationId]:{amount:job.amount,at:new Date().toISOString()}};App.state.users[playerId]=current;if(typeof PLAYER_TEMPLATES!=='undefined')PLAYER_TEMPLATES[playerId]=copy(current);}
        const saved=await persistLocal();if(!saved.ok)return{ok:false,status:'local-save-failed',message:saved.message||'Не удалось сохранить профиль. Повтор использует тот же идентификатор операции.'};response={ok:true,status:'local',row:{playerId,player:App.state.users[playerId]}};
      }
      refreshBalance327(playerId,{force:true});clearPending(playerId,job.operationId);await App.writeLocalMirrors?.();return{...response,ok:true,operationId:job.operationId,credits:number(App.state?.users?.[playerId]?.credits,response?.row?.player_json?.credits)};
    }catch(error){return{ok:false,status:'error',message:`Ответ сервера не получен: ${error?.message||error}. Повторите выдачу — двойного начисления не будет.`,operationId:job.operationId};}
    finally{busy.delete(playerId);}
  }
  async function grantCredits(playerId,amount,options={}){
    const key=text(playerId);
    if(profileSaving327.has(key))return{ok:false,status:'busy',message:'Дождитесь завершения сохранения профиля перед изменением денег.'};
    if(creditJobs327.has(key))return{ok:false,status:'busy',message:'Изменение денег ещё выполняется.'};
    const job=performGrantCredits327(key,amount,options);creditJobs327.set(key,job);
    try{return await job;}finally{if(creditJobs327.get(key)===job)creditJobs327.delete(key);}
  }
  window.GRPGCombatAPIv138={...(window.GRPGCombatAPIv138||{}),grantCredits};

  function balanceBaseline327(input){
    return Number(input.closest('form')?.querySelector('[name="creditBaselineV327"]')?.value??input.dataset.creditBaseV327);
  }
  function refreshBalance327(playerId,options={}){
    const current=App.state?.users?.[playerId];if(!current)return;
    document.querySelectorAll('[data-credit-balance-v327]').forEach(input=>{
      if(input.dataset.creditBalanceV327!==String(playerId))return;
      const editorBase=PlayerSync?._editorBaseV135?.get(playerId);
      if(editorBase&&(options.force||options.rebase))editorBase.credits=number(current.credits,0);
      const balance=number(current.credits,0),base=balanceBaseline327(input);
      if(options.force||(input.value!==''&&Number(input.value)===base)){
        input.value=String(balance);input.dataset.creditBaseV327=String(balance);
        const hidden=input.closest('form')?.querySelector('[name="creditBaselineV327"]');if(hidden)hidden.value=String(balance);
        // Keep retained form drafts from restoring an obsolete untouched balance.
        if(typeof FormDrafts!=='undefined'){
          const draft=FormDrafts.store[FormDrafts.configKey('players',playerId)];
          if(draft&&(options.force||Number(draft.credits)===base)){draft.credits=String(balance);draft.creditBaselineV327=String(balance);}
        }
      }
      const hint=input.parentElement.querySelector('[data-credit-current-v327]');
      if(hint)hint.textContent='Текущий баланс: '+balance.toLocaleString('ru-RU',{maximumFractionDigits:4});
    });
  }
  if(typeof PlayerSync?.applyRemoteRow==='function'){
    const applyBefore327=PlayerSync.applyRemoteRow.bind(PlayerSync);
    PlayerSync.applyRemoteRow=function(row,options){const result=applyBefore327(row,options);if(result)refreshBalance327(String(row.playerId||row.player_id||''));return result;};
  }

  const renderEquipmentBefore138=Configurator.renderEquipmentEditor.bind(Configurator);
  Configurator.renderEquipmentEditor=function(raw){
    const item=normalizeEquipmentItemV2(raw),base=renderEquipmentBefore138(item),fields=`<section class="item-state-settings-v138"><div class="section-title">Ресурсы предмета</div><div class="cols2"><div class="field"><label>Максимальная прочность</label><input class="input" type="number" min="0" step="1" name="durabilityMax" value="${item.durabilityMax}"/><div class="small-note">0 — предел прочности не задан. Натуральная 1 атаки даёт +1 износ; при заданном пределе нулевая прочность означает поломку.</div></div><div class="field"><label>Максимум зарядов</label><input class="input" type="number" min="0" step="1" name="chargesMax" value="${item.chargesMax}"/><div class="small-note">0 — заряды не используются.</div></div></div></section>`;
    return base.replace(/(<button[^>]+type="submit"[^>]*>[^<]*(?:SAVE_ITEM|СОХРАНИТЬ)[^<]*<\/button>)/i,fields+'$1');
  };
  const renderPlayerBefore138=Configurator.renderPlayerEditor.bind(Configurator);
  Configurator.renderPlayerEditor=function(raw){
    const user=normalizePlayerProfileV2(raw);let base=renderPlayerBefore138(user);if(String(user.role||'player').toLowerCase()==='gm')return base;
    base=base.replace(/<input\b[^>]*name="credits"[^>]*>/,input=>input.replace(/\s*\/>$|>$/,` data-credit-balance-v327="${safe(user.id)}" data-credit-base-v327="${number(user.credits,0)}" step="any">`)+`<input type="hidden" name="creditBaselineV327" value="${number(user.credits,0)}">`+'<div class="small-note" data-credit-current-v327>Текущий баланс: '+number(user.credits,0).toLocaleString('ru-RU',{maximumFractionDigits:4})+'</div>');
    const panel=`<section class="credit-grant-v138" data-credit-player-v138="${safe(user.id)}"><div class="section-title">Изменить деньги персонажа</div><div class="row"><input class="input" type="number" step="1" data-credit-amount-v138 placeholder="Сумма"/><button class="secondary" type="button" data-credit-grant-v138="${safe(user.id)}">ДОБАВИТЬ ДЕНЬГИ</button></div><div class="small-note">Положительная сумма добавляет деньги, отрицательная — вычитает. Баланс не может стать отрицательным. Операция выполняется отдельно от сохранения формы.</div></section>`;
    return base.replace(/(<button[^>]+type="submit"[^>]*>[^<]*(?:SAVE_PLAYER|СОХРАНИТЬ)[^<]*<\/button>)/i,panel+'$1');
  };
  const collectBefore138=Configurator.collectEntity.bind(Configurator);
  Configurator.collectEntity=function(type,form,fd=new FormData(form)){
    const entity=collectBefore138(type,form,fd);if(type==='equipment'&&entity){entity.durabilityMax=Math.max(0,integer(fd.get('durabilityMax'),0));entity.chargesMax=Math.max(0,integer(fd.get('chargesMax'),0));return normalizeEquipmentItemV2(entity);}if(type==='players'&&entity)entity.itemStateV138=normalizeItemState(entity.itemStateV138);return entity;
  };

  // Check the current server profile before capturing a full WC save. Only the
  // credit baseline advances: unrelated edits keep their original merge base.
  if(typeof Configurator.submit==='function'){
    const submitBefore327=Configurator.submit.bind(Configurator),preparing=new WeakSet();
    Configurator.submit=async function(event){
      const form=event.currentTarget,input=form?.querySelector('[data-credit-balance-v327]');
      if(this.selectedType!=='players'||!input)return submitBefore327(event);
      event.preventDefault();if(preparing.has(form))return;
      const playerId=input.dataset.creditBalanceV327,selectedId=this.selectedId;
      if(profileSaving327.has(playerId))return;
      const context=this.submitContextV309?.();
      const stillCurrent=()=>this.selectedType==='players'&&this.selectedId===selectedId&&this.submitContextV309?.()===context;
      preparing.add(form);
      try{
        if(typeof FormDrafts!=='undefined')FormDrafts.retainV309(FormDrafts.configKey('players',playerId),form);
        const pending=creditJobs327.get(playerId);
        if(pending){const result=await pending;if(!result?.ok)throw Error(result?.message||'Изменение денег не подтверждено. Повторите его перед сохранением профиля.');}
        if(!stillCurrent())return;
        // An unresolved lost-response grant must be recovered using its receipt.
        const unresolved=pendingMap()[playerId];
        if(unresolved&&unresolved.campaignId===String(Sync.config?.campaignId||'')){
          const result=await grantCredits(playerId,unresolved.amount,{operationId:unresolved.operationId,reason:unresolved.reason});
          if(!result?.ok)throw Error(result?.message||'Изменение денег не подтверждено.');
        }
        if(!stillCurrent())return;
        profileSaving327.add(playerId);
        if(PlayerSync?.shouldIsolateUsersFromSnapshot?.()){
          const result=await window.electronAPI?.pullPlayers?.({playerId,limit:1});
          if(!stillCurrent())return;
          if(!result?.ok)throw Error(result?.message||'Не удалось проверить баланс на сервере. Профиль не отправлен.');
          const row=result.rows?.find(row=>String(row.playerId||row.player_id)===playerId);
          if(!row&&(PlayerSync._confirmedV135?.has(playerId)))throw Error('Персонаж не найден на сервере.');
          if(row){if(row.deletedAt||row.deleted_at)throw Error('Персонаж удалён на сервере.');PlayerSync.applyRemoteRow(row,{authoritative:true,source:'config-credit-preflight'});}
        }
        refreshBalance327(playerId,{rebase:true});
        const amount=Number(input.value);
        if(input.value===''||!Number.isFinite(amount)||amount<0||amount>Number.MAX_SAFE_INTEGER)throw Error('Укажите допустимый неотрицательный баланс кредитов.');
        const saved=await submitBefore327(event);
        // Legacy profile saving reasserts the locally collected entity after its
        // write response. A purchase during the disk wait must remain visible.
        if(PlayerSync?.shouldIsolateUsersFromSnapshot?.()&&PlayerSync._confirmedV135?.has(playerId)){
          const confirmed=PlayerSync.projectedPlayerV135(playerId);
          if(App.state.users[playerId])App.state.users[playerId].credits=number(confirmed.credits,0);
          if(typeof PLAYER_TEMPLATES!=='undefined'&&PLAYER_TEMPLATES[playerId])PLAYER_TEMPLATES[playerId].credits=number(confirmed.credits,0);
          refreshBalance327(playerId,{force:true});
          if(window.Persistence?.save)await Persistence.save(App.state);
        }
        return saved;
      }catch(error){Toast?.show?.(error.message||String(error),'err');return{ok:false,status:'credit-preflight-failed',message:error.message};}
      finally{profileSaving327.delete(playerId);preparing.delete(form);}
    };
  }

  document.addEventListener('click',async event=>{
    const button=event.target?.closest?.('[data-credit-grant-v138]');if(!button)return;event.preventDefault();event.stopPropagation();const playerId=text(button.dataset.creditGrantV138),form=button.closest('form'),input=form?.querySelector('[data-credit-amount-v138]'),amount=Number(input?.value);button.disabled=true;
    try{const result=await grantCredits(playerId,amount,{reason:'World Config'});if(!result.ok){Toast?.show?.(result.message||'Не удалось выдать деньги','err');return;}const user=App.state?.users?.[playerId],credits=form?.querySelector('[name="credits"]');if(credits&&user)refreshBalance327(playerId,{force:true});if(input)input.value='';Toast?.show?.(`${amount<0?'Списано':'Добавлено'} ${Math.abs(amount)} денег ${amount<0?'у персонажа':'персонажу'} ${user?.displayName||user?.name||playerId}`,'ok');}
    finally{button.disabled=false;}
  },true);

  window.GRPGFeaturePackV138={version:'1.0.138',grantCredits,normalizeItemState,refreshBalance327};
})();
