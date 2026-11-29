'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync('main.js','utf8');
const bridge=source.slice(source.indexOf('let combatLuaPool331;'),source.indexOf("ipcMain.handle('combat:lua:validate'"));
for(const packaged of [false,true]){
  const instances=[],listeners={};
  class Pool {constructor(workerPath){this.path=workerPath;this.calls=[];instances.push(this);}run(...args){this.calls.push(args);return Promise.resolve({ok:true});}close(){this.closed=true;}}
  const context=vm.createContext({path,fs:{existsSync:()=>true},app:{isPackaged:packaged,on:(name,fn)=>listeners[name]=fn},__dirname:'/bundle/app.asar',require:()=>({CombatLuaPool331:Pool})});
  vm.runInContext(bridge,context);
  vm.runInContext('runCombatLuaWorker({mode:"validate"},1200);runCombatLuaWorker({hook:"OnTurnStart"},750)',context);
  assert.equal(instances.length,1);assert.equal(instances[0].calls[0][1],1200);assert.equal(instances[0].calls[1][1],750);
  assert.equal(instances[0].path,packaged?'/bundle/app.asar.unpacked/lua-sandbox-worker.cjs':'/bundle/app.asar/lua-sandbox-worker.cjs');
  assert.throws(()=>vm.runInContext('runCombatLuaWorker({script:"x".repeat(1500001)})',context),/лимит/);
  assert.throws(()=>vm.runInContext('const cyclic={};cyclic.self=cyclic;runCombatLuaWorker(cyclic)',context),/сериализуется/);
  listeners['before-quit']();assert(instances[0].closed);
}
assert(JSON.parse(fs.readFileSync('package.json')).build.files.includes('combat-lua-pool-v331.cjs'));
console.log('PASS main Lua bridge: pool reuse, limits, packaged path and shutdown');
