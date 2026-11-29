'use strict';
const {Worker}=require('node:worker_threads');

// Reuse the host/Wasm module, never a Lua state. Each slot runs one job at a time.
class CombatLuaPool331 {
  constructor(workerPath,{maxWorkers=2,maxJobs=64,idleMs=30000,maxQueue=64}={}){
    this.workerPath=workerPath;this.maxWorkers=maxWorkers;this.maxJobs=maxJobs;
    this.idleMs=idleMs;this.maxQueue=maxQueue;this.slots=new Set();this.queue=[];this.closed=false;
    this.stats={created:0,completed:0,timeouts:0};
  }
  run(payload,timeoutMs=750){
    return new Promise((resolve,reject)=>{
      if(this.closed)return reject(Error('Lua pool закрыт'));
      if(this.queue.length>=this.maxQueue)return reject(Error('Очередь Lua переполнена'));
      this.queue.push({payload,timeoutMs,resolve,reject});this.pump();
    });
  }
  spawn(){
    const worker=new Worker(this.workerPath),slot={worker,job:null,count:0,dead:false};
    this.slots.add(slot);this.stats.created++;
    worker.on('message',message=>{
      if(slot.dead||!slot.job)return;
      this.finish(slot,message?.ok?null:Error(String(message?.message||'Неизвестная ошибка Lua')),message?.result||{ok:true,hooks:[],commands:[]});
    });
    worker.on('error',error=>this.fail(slot,error));
    worker.on('exit',code=>this.fail(slot,Error(`Lua worker завершился с кодом ${code}`)));
    return slot;
  }
  pump(){
    if(this.closed)return;
    while(this.queue.length){
      let slot=[...this.slots].find(slot=>!slot.job&&!slot.dead);
      if(!slot){if(this.slots.size>=this.maxWorkers)return;try{slot=this.spawn();}catch(error){this.queue.shift().reject(error);continue;}}
      clearTimeout(slot.idleTimer);slot.worker.ref();slot.job=this.queue.shift();
      const timeout=slot.job.timeoutMs;
      slot.timer=setTimeout(()=>{this.stats.timeouts++;this.fail(slot,Error(`Lua-скрипт остановлен: превышен лимит ${timeout} мс`));},timeout);
      try{slot.worker.postMessage(slot.job.payload);}catch(error){this.fail(slot,error);}
    }
  }
  finish(slot,error,result){
    const job=slot.job;if(!job)return;slot.job=null;clearTimeout(slot.timer);slot.count++;this.stats.completed++;
    if(slot.count>=this.maxJobs)this.drop(slot);
    else{slot.worker.unref();slot.idleTimer=setTimeout(()=>this.drop(slot),this.idleMs);slot.idleTimer.unref?.();}
    if(error)job.reject(error);else job.resolve(result);this.pump();
  }
  fail(slot,error){
    if(slot.dead)return;const job=slot.job;slot.job=null;this.drop(slot);job?.reject(error);this.pump();
  }
  drop(slot){
    if(slot.dead)return;slot.dead=true;clearTimeout(slot.timer);clearTimeout(slot.idleTimer);this.slots.delete(slot);
    slot.worker.removeAllListeners();slot.worker.on('error',()=>{});void slot.worker.terminate();
  }
  close(){
    this.closed=true;for(const job of this.queue.splice(0))job.reject(Error('Lua pool закрыт'));
    for(const slot of [...this.slots])this.fail(slot,Error('Lua pool закрыт'));
  }
}
module.exports={CombatLuaPool331};
