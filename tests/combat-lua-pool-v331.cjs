'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{performance}=require('node:perf_hooks');
const {CombatLuaPool331}=require('../combat-lua-pool-v331.cjs');
const real=path.resolve('lua-sandbox-worker.cjs'),fixture=path.resolve('tests/fixtures/lua-pool-worker-v331.cjs');
const payload=script=>({mode:'execute',hook:'OnTurnStart',script,input:{units:[],params:{},source:{id:'probe'}}});
const pools=[],pool=(file,options)=>{const p=new CombatLuaPool331(file,options);pools.push(p);return p;};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{try{
  const p=pool(real,{maxWorkers:1});
  assert.equal((await p.run(payload('function OnTurnStart() leaked=123;return 1 end'),2000)).returnValue,1);
  assert.equal((await p.run(payload('function OnTurnStart() assert(leaked==nil);return 2 end'),2000)).returnValue,2);
  await assert.rejects(p.run(payload('function OnTurnStart() error("script failure") end'),2000),/script failure/);
  assert.equal((await p.run(payload('function OnTurnStart() assert(leaked==nil);return 3 end'),2000)).returnValue,3);
  assert.equal(p.stats.created,1,'one host, separate Lua states');
  const units=[{id:'p',hpCurrent:9},{id:'q',hpCurrent:4}];
  const objects204=[{id:'prop',name:'Shared prop'}];
  const check=(id,script)=>({script,input:{source:{id,ownerId:id},params:{casterId:id}}});
  const checks=[
    check('p',"marker=1; function CanOnTurnStart(self,p) assert(GetObject('prop'):GetName() == 'Shared prop'); assert(self:GetCaster():GetId()=='p'); GetUnit('q').__data.hpCurrent=1; return true end function OnTurnStart() error('must not execute') end"),
    check('q',"function CanOnTurnStart(self,p) assert(marker==nil); assert(p.caster:GetId()=='q'); assert(self:GetCaster():GetHealth()==4); return false end function OnTurnStart() end"),
    check('q',"function CanOnTurnStart() error('check failure') end function OnTurnStart() end")
  ];
  const batch={mode:'check-batch',hook:'OnTurnStart',input:{units,objects204},checks};
  const {checksResult}=await p.run(batch,2000);
  assert.deepEqual(checksResult.map(result=>[result.ok,result.eligible]),[[true,true],[true,false],[false,undefined]]);
  assert.match(checksResult[2].message,/check failure/);
  assert.deepEqual(checksResult[0].commands,[],'checking never executes the reaction');
  assert.equal(p.stats.created,1,'batch reuses the host without sharing Lua state');
  await assert.rejects(p.run({...batch,checks:[...checks,...checks]},2000),/от 2 до 4/);
  const endless=p.run(payload('function OnTurnStart() while true do end end'),100);
  const after=p.run(payload('function OnTurnStart() return 4 end'),2000);
  await assert.rejects(endless,/превышен лимит/);assert.equal((await after).returnValue,4);assert.equal(p.stats.created,2);
  const recycled=pool(real,{maxWorkers:1,maxJobs:2});
  for(let n=0;n<3;n++)assert.equal((await recycled.run(payload('function OnTurnStart() return 5 end'),2000)).returnValue,5);
  assert.equal(recycled.stats.created,2,'hosts recycle after the job limit');
  const protocol=pool(fixture,{maxWorkers:1,maxQueue:1,idleMs:20});
  const active=protocol.run({value:1,delay:200},1000),queued=protocol.run({value:2},100);
  await assert.rejects(protocol.run({value:3},1000),/переполнена/);
  assert.equal((await active).value,1);assert.equal((await queued).value,2,'execution timeout excludes queue wait');
  await sleep(60);assert.equal(protocol.slots.size,0,'idle host released');
  await assert.rejects(protocol.run({exit:0},1000),/кодом 0/);
  assert.equal((await protocol.run({value:6},1000)).value,6,'clean exit cannot poison the pool');
  const closing=pool(fixture,{maxWorkers:1});const closingActive=closing.run({delay:500},1000),closingQueued=closing.run({},1000);
  const closedActive=assert.rejects(closingActive,/закрыт/),closedQueued=assert.rejects(closingQueued,/закрыт/);closing.close();await Promise.all([closedActive,closedQueued]);await assert.rejects(closing.run({},1000),/закрыт/);
  const script=payload('function OnTurnStart() return 7 end'),cold=[],warm=[],warmPool=pool(real,{maxWorkers:1});
  await warmPool.run(script,2000);
  for(let n=0;n<7;n++){
    const fresh=pool(real,{maxWorkers:1}),before=performance.now();await fresh.run(script,2000);cold.push(performance.now()-before);fresh.close();
    const start=performance.now();await warmPool.run(script,2000);warm.push(performance.now()-start);
  }
  const median=rows=>[...rows].sort((a,b)=>a-b)[Math.floor(rows.length/2)];
  console.log('BENCH v331 local synthetic Lua:',JSON.stringify({samples:7,freshHostMedianMs:Math.round(median(cold)*100)/100,warmHostMedianMs:Math.round(median(warm)*100)/100}));
  console.log('PASS real Wasmoon pool: fresh globals, script errors, timeout replacement, queue timeout, recycling, idle release, exit=0 and shutdown');
}finally{pools.forEach(p=>p.close());}})().catch(error=>{console.error(error);process.exitCode=1;});
