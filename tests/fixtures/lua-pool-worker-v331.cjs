const {parentPort}=require('node:worker_threads');
parentPort.on('message',payload=>{
  if(payload.exit!==undefined){process.exit(payload.exit);return;}
  setTimeout(()=>parentPort.postMessage({ok:true,result:{value:payload.value}}),payload.delay||0);
});
