(() => {
  'use strict';
  const imageTypes = /^data:image\/(?:png|jpeg|webp);base64,/;
  const loadImage = source => new Promise((resolve,reject) => {
    const image = new Image();
    if (/^https?:/i.test(source)) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error('Не удалось прочитать изображение сцены'));
    image.src = source;
  });
  async function encode(source, limit, mask) {
    if (!source || (mask && !mask.cells.length)) return '';
    if (!/^(?:data:image\/|https?:|blob:)/i.test(source)) {
      const result = await window.electronAPI.readLiveCombatImage(source);
      if (!result?.ok) throw Error(result?.message || 'Изображение недоступно');
      source = result.image;
    }
    const image = await loadImage(source);
    const scale = Math.min(1, limit / Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth*scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight*scale));
    const ctx = canvas.getContext('2d');
    if (mask) {
      ctx.scale(canvas.width/mask.width,canvas.height/mask.height);
      ctx.beginPath();
      for (const cell of mask.cells) {
        for (let i=0;i<6;i++) {
          const angle = Math.PI*i/3;
          const x = cell.x+GRPGUnitSizeV184.side*Math.cos(angle), y = cell.y+GRPGUnitSizeV184.side*Math.sin(angle);
          if (i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
        }
        ctx.closePath();
      }
      ctx.clip();
      ctx.resetTransform();
    }
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    // Avoid synchronous WebP compression on the combat renderer thread.
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.78));
    if(!blob)throw Error('Не удалось подготовить изображение');
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  async function sha(image) {
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(image));
    return Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,'0')).join('');
  }

  window.GRPGCombatLivePublisher = function createPublisher(call, changed) {
    const limit = 64;
    let publication = null, queue = [], running = false, retry = 0, last = '', status = '';
    function report(message) {status=message;changed();}
    // Never stringify image data as part of a frame signature or mask cache key.
    function mediaId(current,source){
      if(!source)return 0;
      if(!current.ids.has(source)){
        if(current.ids.size>=512)current.ids.delete(current.ids.keys().next().value);
        current.ids.set(source,++current.serial);
      }
      return current.ids.get(source);
    }
    async function prepare(frame, current) {
      const media = {}, refs = new Set(), scene = frame.scene;
      let missingImages=0;
      async function resolve(source, size, mask) {
        if (!source) return '';
        const key = JSON.stringify([mediaId(current,source),size,mask]);
        let pending = current.encoded.get(key);
        if (!pending) {
          pending=(async()=>{
            const data=await encode(source,size,mask);
            return imageTypes.test(data)?{data,hash:await sha(data)}:null;
          })();
          current.encoded.set(key,pending);
          if (current.encoded.size>96) current.encoded.delete(current.encoded.keys().next().value);
        }
        let entry;
        try{entry=await pending;}
        catch{current.encoded.delete(key);missingImages++;return '';}
        if(!entry)return '';
        refs.add(entry.hash);
        if (!current.sent.has(entry.hash) || current.seq-current.sent.get(entry.hash)>=limit-1) media[entry.hash]=entry.data;
        return entry.hash;
      }
      const mask=scene.fogMode==='cover'?{width:scene.width,height:scene.height,cells:frame.visibleCells}:null;
      const background = await resolve(scene.backgroundImage,1600,mask);
      const assets = await Promise.all(scene.assets.map(async asset=>({...asset,image:await resolve(asset.image,512)})));
      const tokens = await Promise.all(frame.runtime.tokens.map(async token=>({...token,image:await resolve(token.image,192)})));
      return {frame:{...frame,missingImages,scene:{...scene,backgroundImage:background,assets},runtime:{...frame.runtime,tokens},media:[...refs]},media};
    }
    async function send() {
      if (running || retry || !queue.length) return;
      running = true;
      const item = queue[0], current = item.owner;
      try {
        if (!item.payload) {
          const build=()=>prepare(item.frame,current);
          item.payload=item.stop?{}:await (window.GRPGCombatDiagnostics?.measure('combat.webMedia',build)??build());
        }
        const result = await call(current.token,{
          ...item.payload,campaign:current.campaign,stream:current.stream,seq:current.seq,
          start:current.seq===1,stop:item.stop===true
        });
        if (!result?.ok) {
          const error = Error(result?.message || 'Ошибка трансляции');
          error.status = result?.httpStatus;
          throw error;
        }
        for (const hash of item.payload.frame?.media || []) current.sent.set(hash,current.seq);
        for (const [hash,seq] of current.sent) if(current.seq-seq>=limit)current.sent.delete(hash);
        current.seq++;
        queue.shift();
        if (publication===current) {
          if(item.stop){publication=null;report('Трансляция остановлена');}
          else report('На сайте · шаг '+(current.seq-1));
        }
      } catch (error) {
        if (error.status>=400 && error.status<500 && error.status!==429) {
          queue=queue.filter(row=>row.owner!==current);
          if(publication===current)publication=null;
          report(error.message);
        } else {
          report('Трансляция · повтор передачи: '+error.message);
          retry=setTimeout(()=>{retry=0;void send();},2500);
        }
      } finally {
        running=false;
        if(!retry)void send();
      }
    }
    function add(frame) {
      if (!publication || publication.stopping || !frame) return;
      const signature = JSON.stringify(frame,(key,value)=>
        key==='image'||key==='backgroundImage'?mediaId(publication,value):value);
      if (signature===last) return;
      last=signature;
      // Preserve the in-flight and initial frames during long disconnects.
      if(queue.length>=limit)queue.splice(2,1);
      queue.push({owner:publication,frame});
      void send();
    }
    setInterval(async ()=>{
      const current=publication;
      if(!current||current.stopping||current.seq===1||running||queue.length)return;
      try{
        const result=await call(current.token,{campaign:current.campaign,stream:current.stream,seq:current.seq,keepAlive:true});
        if(publication!==current)return;
        if(!result?.ok&&[401,403,409].includes(result?.httpStatus)){
          publication=null;report(result.message);
        }else if(!result?.ok)report('Трансляция · нет связи с сайтом');
        else report('На сайте · шаг '+(current.seq-1));
      }catch{if(publication===current)report('Трансляция · нет связи с сайтом');}
    },35000);
    return {
      get current(){return publication;},
      get status(){return status;},
      start(sceneId,campaign,token,frame){
        if(publication)return;
        publication={sceneId,campaign,token,stream:crypto.randomUUID(),seq:1,ids:new Map(),serial:0,encoded:new Map(),sent:new Map(),stopping:false};
        last='';report('Подготовка трансляции…');add(frame);
      },
      add,
      stop(){
        if(!publication||publication.stopping)return;
        publication.stopping=true;
        // A stop needs the pending start for its stream, but skips older queued frames.
        queue=queue.filter((item,index)=>item.owner!==publication||index===0);
        queue.push({owner:publication,stop:true});
        report('Остановка трансляции…');void send();
      }
    };
  };
})();
