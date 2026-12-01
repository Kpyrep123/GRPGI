/* Reciprocal article/material references. This module never changes visibility. */
(function(root){
 'use strict';
 const definitions={articles:['relatedArticleIds','article','Статьи'],systems:['relatedSystemIds','system','Звёздные системы'],planets:['relatedPlanetIds','planet','Планеты'],npcs:['relatedNpcIds','npc','NPC'],equipment:['relatedItemIds','item','Предметы'],flora:['relatedFloraIds','flora','Флора'],fauna:['relatedFaunaIds','fauna','Фауна'],tasks:['relatedTaskIds','task','Задания'],organizations:['relatedOrganizationIds','organization','Организации'],factions:['relatedFactionIds','faction','Фракции'],skills:['relatedSkillIds','skill','Навыки'],campaigns:['relatedCampaignIds','campaign','Кампании']};
 const ids=value=>Array.from(new Set((Array.isArray(value)?value:[]).filter(v=>typeof v==='string'&&v)));
 function incoming(catalog,type,entity){
  if(!definitions[type]||!entity)return entity;
  const result={...entity},id=entity.id;
  if(type==='articles'){
   for(const [section,[field]] of Object.entries(definitions))result[field]=ids([...(entity[field]||[]),...(catalog[section]||[]).filter(e=>e.id!==id||section!=='articles').filter(e=>ids(e.relatedArticleIds).includes(id)).map(e=>e.id)]).filter(ref=>section!=='articles'||ref!==id);
  }else result.relatedArticleIds=ids([...(entity.relatedArticleIds||[]),...(catalog.articles||[]).filter(e=>ids(e[definitions[type][0]]).includes(id)).map(e=>e.id)]);
  return result;
 }
 function plan(catalog,type,oldId,entity){
  if(!definitions[type])return [];
  const patches=[];
  for(const [section,[articleField]] of Object.entries(definitions)){
   if(type!=='articles'&&section!=='articles')continue;
   const targetSection=type==='articles'?section:'articles',sourceField=type==='articles'?articleField:'relatedArticleIds',inverseField=type==='articles'?'relatedArticleIds':definitions[type][0];
   for(const target of catalog[targetSection]||[]){
    if(targetSection===type&&(target.id===oldId||target.id===entity.id))continue;
    const before=ids(target[inverseField]),selected=ids(entity[sourceField]).includes(target.id),after=ids(before.flatMap(id=>id===oldId||id===entity.id?(selected?[entity.id]:[]):[id]));
    if(selected&&!after.includes(entity.id))after.push(entity.id);
    if(JSON.stringify(before)!==JSON.stringify(after))patches.push({section:targetSection,id:target.id,field:inverseField,before,after});
   }
  }
  return patches;
 }
 function era(value){const s=String(value||'').toLowerCase();if(/фэнт|fantasy|magic|medieval/.test(s))return'fantasy';if(/индустр|industrial|steam|diesel|analog|modern|nowadays/.test(s))return'industrial';if(/техн|technolog|future|sci[\s-]?fi|space/.test(s))return'technological';return s;}
 // Active campaign grants access; membership in a different campaign alone does not.
 function allowed(entity,{user,campaignId,eraId}={}){
  if(!entity)return false;if(user?.role==='gm')return true;
  const v=entity.visibility;if(!v||typeof v!=='object')return true;
  const players=ids(v.playerIds),campaigns=ids(v.campaignIds||v.campaigns),eras=ids(v.eraIds||v.eras||v.epochs).map(era);
  if(players.includes(String(user?.id||'')))return true;
  if(user?.role==='guest')return players.includes('guest')||players.includes('__guest__');
  return !!((campaignId&&campaigns.includes(String(campaignId)))||(eraId&&eras.includes(era(eraId))));
 }
 root.GRPGRelatedMaterialsV336={definitions,ids,incoming,plan,allowed,era};
})(typeof window==='object'?window:globalThis);
