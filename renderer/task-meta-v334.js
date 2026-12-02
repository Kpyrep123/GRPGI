/* Compact public task metadata; shared by Electron and Web. */
(function(root){
 'use strict';
 const classes={main:'Основное',side:'Второстепенное',personal:'Личное'};
 const kinds={negotiation:'Переговоры',investigation:'Расследование',infiltration:'Проникновение',combat:'Боевая задача',recon:'Разведка',escort:'Сопровождение',retrieval:'Поиск и извлечение'};
 const levels={1:'Лёгкое',2:'Среднее',3:'Сложное',4:'Очень сложное',5:'Экстремальное',unknown:'Неизвестна'};
 const atmospheres={adventure:'Приключенческая',tense:'Напряжённая',dark:'Мрачная',detective:'Детективная',horror:'Хоррор',drama:'Драматическая',humor:'Юмористическая',contemplative:'Созерцательная'};
 const originalities={original:'Оригинальный',borrowed:'Заимствованный',adaptation:'По произведению'};
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const list=(value,labels)=>[...new Set((Array.isArray(value)?value:[]).filter(id=>Object.hasOwn(labels,id)))];
 function normalize(task={}){
  const originality=Object.hasOwn(originalities,task.originality)?task.originality:'';
  return {classification:Object.hasOwn(classes,task.classification)?task.classification:'',contract:task.contract===true,taskKinds:list(task.taskKinds,kinds),difficulty:Object.hasOwn(levels,String(task.difficulty))?String(task.difficulty):'',difficultyNote:String(task.difficultyNote||'').trim().slice(0,300),atmospheres:list(task.atmospheres,atmospheres),originality,sourceWork:originality==='adaptation'?String(task.sourceWork||'').trim().slice(0,160):'',sourceAuthor:originality==='adaptation'?String(task.sourceAuthor||'').trim().slice(0,120):''};
 }
 function className(task){const t=normalize(task);return t.classification?'task-class-'+t.classification+'-v334':'';}
 function story(task){
  const t=normalize(task),names=t.atmospheres.map(id=>atmospheres[id]),origin=t.originality?originalities[t.originality]+(t.sourceAuthor?' · '+t.sourceAuthor:''):'';
  if(!names.length&&!origin)return '';
  const fullOrigin=origin+(t.sourceWork?' · '+t.sourceWork:'');
  return `<span class="task-story-v335">${names.length?`<span class="task-atmospheres-v335" title="Атмосфера: ${esc(names.join(', '))}" aria-label="Атмосфера: ${esc(names.join(', '))}">Атмосфера: ${esc(names.slice(0,2).join(', '))}${names.length>2?' +'+(names.length-2):''}</span>`:''}${origin?`<span class="task-originality-v335" title="${esc(fullOrigin)}">${esc(origin)}</span>`:''}</span>`;
 }
 function badges(task,{includeStory=true,showLevel=false}={}){
  const t=normalize(task),hasMeta=t.classification||t.contract||t.difficulty;
  const difficulty=t.difficulty?`<span class="task-difficulty-v334 task-difficulty-${esc(t.difficulty)}-v336" role="img" aria-label="Сложность: ${esc(levels[t.difficulty])}" title="Сложность: ${esc(levels[t.difficulty])}">${t.difficulty==='unknown'?'<span>Сложность неизвестна</span>':Array.from({length:5},(_,i)=>`<i class="${i<Number(t.difficulty)?'filled':''}" aria-hidden="true"></i>`).join('')}</span>`:'';
  return (hasMeta?`<span class="task-meta-v334 ${className(t)}">${t.classification?`<span class="task-class-label-v334">${esc(classes[t.classification])}</span>`:''}${t.contract?'<span>Контракт</span>':''}${showLevel&&t.difficulty?`<small class="task-level-name-v336">Сложность: ${esc(levels[t.difficulty])}</small>`:''}${difficulty}</span>`:'')+(includeStory?story(t):'');
 }
 function details(task){
  const t=normalize(task);
  return `<div class="task-details-meta-v334">${badges(t,{includeStory:false,showLevel:true})}${t.taskKinds.length?`<div class="task-kinds-v334">${t.taskKinds.map(id=>`<span>${esc(kinds[id])}</span>`).join('')}</div>`:''}${t.difficultyNote?`<p>${esc(t.difficultyNote)}</p>`:''}${t.atmospheres.length?`<div class="task-atmosphere-details-v335"><small>Атмосфера</small><div class="task-kinds-v334">${t.atmospheres.map(id=>`<span>${esc(atmospheres[id])}</span>`).join('')}</div></div>`:''}${t.originality?`<div class="task-source-v335"><small>Оригинальность кампании</small><span>${esc(originalities[t.originality])}</span>${t.sourceWork?`<span>Произведение: ${esc(t.sourceWork)}</span>`:''}${t.sourceAuthor?`<span>Автор произведения: ${esc(t.sourceAuthor)}</span>`:''}</div>`:''}</div>`;
 }
 function editor(task){
  const t=normalize(task),options=(rows,value)=>Object.entries(rows).map(([id,label])=>`<option value="${esc(id)}" ${String(value)===id?'selected':''}>${esc(label)}</option>`).join('');
  return `<section class="task-editor-meta-v334"><div class="section-title">Классификация и сложность</div><div class="cols2"><div class="field"><label>Классификация</label><select class="select" name="classification"><option value="">Не указана</option>${options(classes,t.classification)}</select></div><div class="field"><label>Сложность</label><select class="select" name="difficulty"><option value="">Не указана</option>${options(levels,t.difficulty)}</select></div></div><label><input type="checkbox" name="contract" ${t.contract?'checked':''}> Контракт с оговорёнными условиями</label><div class="field"><label>Характер задачи</label><select class="select" name="taskKinds" multiple>${Object.entries(kinds).map(([id,label])=>`<option value="${id}" ${t.taskKinds.includes(id)?'selected':''}>${esc(label)}</option>`).join('')}</select></div><div class="field"><label>Пояснение сложности (до 300 символов)</label><input class="input" name="difficultyNote" maxlength="300" value="${esc(t.difficultyNote)}"></div><div class="section-title">Атмосфера и оригинальность</div><div class="field"><label>Атмосфера — можно выбрать несколько</label><select class="select" name="atmospheres" multiple>${Object.entries(atmospheres).map(([id,label])=>`<option value="${id}" ${t.atmospheres.includes(id)?'selected':''}>${esc(label)}</option>`).join('')}</select></div><div class="field"><label>Оригинальность кампании</label><select class="select" name="originality"><option value="">Не указана</option>${options(originalities,t.originality)}</select></div><div data-task-source-v335 ${t.originality==='adaptation'?'':'hidden'}><div class="field"><label>Произведение (необязательно)</label><input class="input" name="sourceWork" maxlength="160" value="${esc(t.sourceWork)}" ${t.originality==='adaptation'?'':'disabled'}></div><div class="field"><label>Автор произведения</label><input class="input" name="sourceAuthor" maxlength="120" value="${esc(t.sourceAuthor)}" ${t.originality==='adaptation'?'required':'disabled'}></div></div><p class="small-note">Метки видны игрокам. Указывайте только известный им характер задачи. Классификация не меняет настройки видимости. Оценка сложности не меняется с составом отряда.</p></section>`;
 }
 // Initialize fresh controls before FormDrafts restores any unsaved edits.
 function initializeEditor(form){for(const name of ['classification','difficulty','originality']){const field=form?.elements[name];if(field)field.value=Array.from(field.options).find(option=>option.hasAttribute('selected'))?.value||'';}}
 function bindEditor(form){
  if(!form?.elements.originality)return;
  const refresh=()=>{const enabled=form.elements.originality.value==='adaptation',group=form.querySelector('[data-task-source-v335]');if(group)group.hidden=!enabled;for(const name of ['sourceWork','sourceAuthor'])if(form.elements[name])form.elements[name].disabled=!enabled;if(form.elements.sourceAuthor)form.elements.sourceAuthor.required=enabled;};
  if(!form.dataset.taskStoryBound335){form.dataset.taskStoryBound335='1';form.elements.originality.addEventListener('change',refresh);}refresh();
 }
 function collect(form){
  const selected=name=>Array.from(form.elements[name]?.options||[]).filter(o=>o.selected).map(o=>o.value);
  const t=normalize({classification:form.elements.classification?.value,contract:form.elements.contract?.checked,taskKinds:selected('taskKinds'),difficulty:form.elements.difficulty?.value,difficultyNote:form.elements.difficultyNote?.value,atmospheres:selected('atmospheres'),originality:form.elements.originality?.value,sourceWork:form.elements.sourceWork?.value,sourceAuthor:form.elements.sourceAuthor?.value});
  if(t.originality==='adaptation'&&!t.sourceAuthor)throw Error('Укажите автора произведения для варианта «По произведению».');
  return t;
 }
 root.GRPGTaskMetaV334={classes,kinds,levels,atmospheres,originalities,normalize,className,badges,story,details,editor,initializeEditor,bindEditor,collect};
})(window);
