import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {Window} from 'happy-dom';

for(const folder of ['renderer','deploy/site/app']){
 const w=new Window(),ctx=vm.createContext(w);
 for(const name of ['task-meta-v334.js','checkbox-picker-v172.js'])vm.runInContext(fs.readFileSync(folder+'/'+name,'utf8'),ctx);
 const M=w.GRPGTaskMetaV334,render=task=>{w.document.body.innerHTML='<form>'+M.editor(task)+'</form>';const form=w.document.querySelector('form');M.initializeEditor(form);M.bindEditor(form);w.GRPGCheckboxPickerV172.enhance(form);return form;};
 try{
  let form=render({});assert.equal(M.badges({}),'');assert.equal(form.elements.atmospheres.multiple,true);assert.equal(form.elements.atmospheres.options.length,8);
  const picker=form.elements.atmospheres.nextElementSibling;assert(picker.classList.contains('checkbox-picker-v172'));
  for(const id of ['dark','detective','horror']){const checkbox=picker.querySelector(`[data-picker-check172="${id}"]`);checkbox.checked=true;checkbox.dispatchEvent(new w.Event('change',{bubbles:true}));}
  let meta=M.collect(form);assert.deepEqual([...meta.atmospheres],['dark','detective','horror']);assert.equal(picker.querySelectorAll('.checkbox-picker-chip-v172').length,3);
  form.elements.originality.value='adaptation';form.elements.originality.dispatchEvent(new w.Event('change'));assert.equal(form.querySelector('[data-task-source-v335]').hidden,false);assert(form.elements.sourceAuthor.required);assert.throws(()=>M.collect(form),/автора/);
  form.elements.sourceAuthor.value='Test <img src=x onerror=alert(1)> Author';form.elements.sourceWork.value='Book "Title"';meta=M.collect(form);
  const host=w.document.createElement('div');host.innerHTML=M.badges(meta);assert.equal(host.querySelectorAll('.task-story-v335').length,1);assert.match(host.querySelector('.task-atmospheres-v335').textContent,/Мрачная, Детективная \+1/);assert.match(host.querySelector('.task-atmospheres-v335').getAttribute('title'),/Хоррор/);assert.equal(host.querySelector('img'),null,'author credit is escaped');
  host.innerHTML=M.details(meta);assert.equal(host.querySelectorAll('.task-atmosphere-details-v335 .task-kinds-v334>span').length,3);assert.match(host.textContent,/Хоррор/);assert.match(host.textContent,/Book "Title"/);assert.match(host.textContent,/Автор произведения: Test/);assert.equal(host.querySelector('img'),null);
  const serialized=JSON.stringify(meta);form=render(JSON.parse(serialized));assert.equal(form.elements.atmospheres.selectedOptions.length,3);assert.equal(form.elements.originality.value,'adaptation');assert.equal(form.elements.sourceAuthor.value,'Test <img src=x onerror=alert(1)> Author');
  for(const kind of ['original','borrowed']){form.elements.originality.value=kind;form.elements.originality.dispatchEvent(new w.Event('change'));assert(form.querySelector('[data-task-source-v335]').hidden);assert(!form.elements.sourceAuthor.required);const result=M.collect(form);assert.equal(result.sourceAuthor,'');assert.equal(result.sourceWork,'');assert.equal(result.atmospheres.length,3);host.innerHTML=M.badges(result);assert.match(host.textContent,kind==='original'?/Оригинальный/:/Заимствованный/);assert(!host.textContent.includes('Test'));}
  assert.deepEqual([...M.normalize({atmospheres:['dark','dark','unknown','detective']}).atmospheres],['dark','detective']);
  console.log('PASS '+folder+' v335: real multi-checkbox atmosphere selection, compact summary/full list, originality variants, author requirement, JSON reload, conditional fields and escaped credit');
 }finally{await w.happyDOM.close();}
}
