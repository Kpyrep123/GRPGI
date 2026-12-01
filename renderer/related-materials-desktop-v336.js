(function(){
 'use strict';
 const api=window.GRPGRelatedMaterialsV336,C=Configurator;
 // Equipment's UI getItems is filtered by the current category; references need the full catalog.
 const records=type=>type==='equipment'?Object.values(EQUIPMENT).filter(e=>e.type!=='stock'):C.getItems(type);
 const catalog=()=>Object.fromEntries(Object.keys(api.definitions).map(type=>[type,records(type)]));
 const editor=C.renderEditor;
 C.renderEditor=function(entity){
  const effective=api.incoming(catalog(),this.selectedType,entity);let html=editor.call(this,effective);
  if(this.selectedType==='articles'){
   const extra=Object.entries(api.definitions).filter(([type])=>!['articles','planets','npcs','equipment','flora','fauna'].includes(type)).map(([type,[field,,label]])=>`<div class="field"><label>${esc(label)}</label><select class="select" multiple name="${field}">${records(type).map(e=>`<option value="${esc(e.id)}" ${(effective[field]||[]).includes(e.id)?'selected':''}>${esc(e.name||e.title||e.id)}</option>`).join('')}</select></div>`).join('');
   html=html.replace('<button class="primary" type="submit">SAVE_ARTICLE',extra+'<p class="small-note">Связи взаимные. Доступ к каждому материалу настраивается отдельно.</p><button class="primary" type="submit">SAVE_ARTICLE');
  }
  return html;
 };
 const render=C.render;C.render=function(...args){const result=render.apply(this,args);const form=document.getElementById('config-editor-form');if(form)window.GRPGCheckboxPickerV172?.enhance(form);return result;};
 const collect=C.collectEntity;
 C.collectEntity=function(type,form,...args){const result=collect.call(this,type,form,...args);if(type==='articles')for(const [field] of Object.values(api.definitions)){const control=form.querySelector(`select[name="${field}"]`);if(control)result[field]=Array.from(control.options).filter(o=>o.selected).map(o=>o.value);}return result;};
 C.prepareRelationsV336=function(type,oldId,entity){
  if(!api.definitions[type])return null;
  const before=records(type).find(e=>e.id===oldId),source=before?deep(before):null,patches=api.plan(catalog(),type,oldId,entity),applied=[];let appliedSource=null;
  return {sections:Array.from(new Set(patches.map(p=>p.section))),apply:()=>{appliedSource=deep(records(type).find(e=>e.id===entity.id)||entity);for(const p of patches){const current=records(p.section).find(e=>e.id===p.id);if(!current)continue;const copy=deep(current);copy[p.field]=p.after;this.insertEntity(p.section,copy);applied.push(p);}},rollback:()=>{
   for(const p of applied){const current=records(p.section).find(e=>e.id===p.id);if(current&&JSON.stringify(current[p.field])===JSON.stringify(p.after)){const copy=deep(current);copy[p.field]=p.before;this.insertEntity(p.section,copy);}}
   const current=records(type).find(e=>e.id===entity.id);if(current&&JSON.stringify(current)===JSON.stringify(appliedSource)){this.removeEntity(type,entity.id);if(oldId!==entity.id)this.remapReferences(type,entity.id,oldId);if(source)this.insertEntity(type,source);this.selectedId=oldId;}
  }};
 };
 // Rename/delete must persist every section whose references were changed.
 const sections=C.worldSectionsForEntityChange;
 C.worldSectionsForEntityChange=function(type,id){const out=new Set(sections.call(this,type,id));for(const [section,rows] of Object.entries(catalog()))for(const row of rows){const fields=section==='articles'?Object.values(api.definitions).map(d=>d[0]):['relatedArticleIds'];if(fields.some(field=>(type==='articles'&&field==='relatedArticleIds'||section==='articles'&&field===api.definitions[type]?.[0])&&api.ids(row[field]).includes(id)))out.add(section);}return [...out];};
 for(const method of ['remapReferences','cleanupReferences']){const original=C[method];C[method]=function(type,id,newId){const result=original.call(this,type,id,newId),field=api.definitions[type]?.[0];if(type==='articles')for(const [section,rows] of Object.entries(catalog())){if(section==='articles')continue;for(const row of rows){if(!api.ids(row.relatedArticleIds).includes(id))continue;const copy=deep(row);copy.relatedArticleIds=api.ids(copy.relatedArticleIds).flatMap(ref=>ref===id?(method==='remapReferences'?[newId]:[]):[ref]);this.insertEntity(section,copy);}}if(field)for(const article of records('articles')){if(!api.ids(article[field]).includes(id))continue;const copy=deep(article);copy[field]=api.ids(copy[field]).flatMap(ref=>ref===id?(method==='remapReferences'?[newId]:[]):[ref]);this.insertEntity('articles',copy);}return result;};}
 const show=Wiki.showEntity;
 Wiki.showEntity=function(type,id,...args){const entity=entityByType(type,id);if(entity&&(!isEntityVisible(entity)||!relatedAllowedV336(entity))){const target=document.getElementById('wiki-detail');if(target)target.textContent='Эта запись недоступна текущему пользователю.';return;}const result=show.call(this,type,id,...args);if(type==='article'&&entity){const target=document.getElementById('wiki-detail');if(target){const extra=Object.entries(api.definitions).filter(([section])=>!['articles','planets','npcs','equipment','flora','fauna'].includes(section)).map(([section,[field,kind,label]])=>{const rows=api.ids(entity[field]).map(ref=>records(section).find(e=>e.id===ref)).filter(e=>e&&isEntityVisible(e)&&relatedAllowedV336(e));return rows.length?`<section class="related-materials-v336"><div class="section-title">${esc(label)}</div>${rows.map(e=>`<button class="secondary" data-related-extra-v336="${kind}" data-id="${esc(e.id)}">${esc(e.name||e.title||e.id)}</button>`).join('')}</section>`:'';}).join('');target.insertAdjacentHTML('beforeend',extra);target.querySelectorAll('[data-related-extra-v336]').forEach(button=>button.onclick=()=>{const kind=button.dataset.relatedExtraV336;const section=Object.keys(api.definitions).find(key=>api.definitions[key][1]===kind),record=records(section).find(e=>e.id===button.dataset.id);if(!record||!isEntityVisible(record)||!relatedAllowedV336(record))return;if(kind==='task'){openTaskReader(record.id);return;}const dialog=document.createElement('dialog');dialog.className='card pad18';dialog.innerHTML=`<button class="secondary" data-close>Закрыть</button><h2>${esc(record.name||record.title||record.id)}</h2>${__renderRichText(record.description||record.summary||record.body||'','')}${renderRelatedArticlesSection(record.relatedArticleIds)}`;document.body.append(dialog);dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove());UI.attachEntityLinks(dialog);dialog.showModal();});}}return result;};
})();
