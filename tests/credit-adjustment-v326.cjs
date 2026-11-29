// Actual PocketBase hook with an in-memory record/transaction adapter.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class Row {
  constructor(data){this.data=data;}
  get(key){return this.data[key];}
  getString(key){return String(this.data[key]||'');}
  getFloat(key){return Number(this.data[key]||0);}
  getBool(key){return Boolean(this.data[key]);}
  set(key,value){this.data[key]=value;}
  collection(){return{name:'grpgi_credentials_v212'};}
  publicExport(){return structuredClone(this.data);}
}
class BadRequestError extends Error{};class ForbiddenError extends Error{};class UnauthorizedError extends Error{};class NotFoundError extends Error{};
const context=vm.createContext({module:{exports:{}},toString:value=>JSON.stringify(value),BadRequestError,ForbiddenError,UnauthorizedError,NotFoundError});
vm.runInContext(fs.readFileSync('pocketbase/pb_hooks/grpgi_auth_v212.js','utf8'),context);
const rows={p:new Row({playerJson:JSON.stringify({id:'p',credits:100}),version:1}),gm:new Row({playerJson:'{"id":"gm","role":"gm"}'})};
const credentials={gm:new Row({playerId:'gm',campaignId:'main',dm:true}),p:new Row({playerId:'p',campaignId:'main',dm:false})};
let saves=0;
const app={findAuthRecordByToken(token){if(!credentials[token])throw Error('invalid token');return credentials[token];},
  findRecordsByFilter(collection,filter,sort,limit,offset,params){return params.campaign==='main'&&rows[params.player]?[rows[params.player]]:[];},
  runInTransaction(fn){return fn(this);},save(){saves++;}};
const grant=(amount,operationId,token='gm',campaignId='main')=>context.module.exports.grantCredits({app,request:{header:{get:()=>token}},requestInfo:()=>({body:{campaignId,playerId:'p',operationId,creditGrantV138:{amount}}}),json:(code,body)=>body});
assert.throws(()=>grant(-10,'unauth',''),UnauthorizedError);
assert.throws(()=>grant(-10,'player','p'),ForbiddenError);
assert.throws(()=>grant(-10,'other','gm','other'),ForbiddenError);
assert.equal(grant(-30,'debit').row.playerJson.credits,70);
assert.equal(grant(-30,'debit').row.playerJson.credits,70);assert.equal(saves,1);
assert.throws(()=>grant(-31,'debit'),BadRequestError);
for(const amount of [0,.5,Infinity,NaN,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>grant(amount,'invalid'),BadRequestError);
assert.throws(()=>grant(-71,'overdraw'),/Недостаточно/);assert.equal(saves,1);
assert.equal(grant(5,'credit').row.playerJson.credits,75);
assert.equal(grant(-75,'empty').row.playerJson.credits,0);
assert.equal(grant(-75,'empty').row.playerJson.credits,0);assert.equal(saves,3);
console.log('PASS actual auth credit hook: signed amounts, permissions, replay, amount mismatch, insufficient funds and zero balance');
