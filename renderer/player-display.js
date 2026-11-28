const root = document.getElementById('player-display-root');
let playerDisplayMirror = { mode: '', eraTheme: 'technological', graphicsMode: 'full', activeSceneId: '', cameraByScene: {}, combatSnapshot: null, updatedAt: null };
let playerDisplayFrame = 0;
let combatDisplaySceneId = '';
let combatDisplayStaticSig = '';
let combatDisplayFogSig = '';
let combatTokenState = new Map();

function normalizeMirrorPayload(payload = {}) {
  return {
    mode: String(payload?.mode || '').trim(),
    eraTheme: ['medieval','industrial','technological'].includes(String(payload?.eraTheme || '').trim()) ? String(payload.eraTheme).trim() : 'technological',
    graphicsMode: String(payload?.graphicsMode || '').trim() === 'lite' ? 'lite' : 'full',
    activeSceneId: String(payload?.activeSceneId || '').trim(),
    cameraByScene: payload?.cameraByScene && typeof payload.cameraByScene === 'object' ? payload.cameraByScene : {},
    combatSnapshot: payload?.combatSnapshot && typeof payload.combatSnapshot === 'object' ? payload.combatSnapshot : null,
    updatedAt: payload?.updatedAt || null
  };
}
function applyPlayerDisplayEraTheme() {
  const era = ['medieval','industrial','technological'].includes(String(playerDisplayMirror?.eraTheme || '')) ? playerDisplayMirror.eraTheme : 'technological';
  const graphicsMode = playerDisplayMirror?.graphicsMode === 'lite' ? 'lite' : 'full';
  document.documentElement.dataset.eraTheme = era;
  document.documentElement.dataset.graphicsMode = graphicsMode;
  document.body?.setAttribute('data-era-theme', era);
  document.body?.setAttribute('data-graphics-mode', graphicsMode);
}
function esc(v = '') { return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function clamp(v,min,max){return Math.max(min,Math.min(max,Number(v||0)));}
function list(v){return Array.isArray(v)?v:[];}
function num(v,f=0){return Number.isFinite(Number(v))?Number(v):f;}
function initials(name='',fallback='•'){const w=String(name||'').trim().split(/\s+/).filter(Boolean);return w.length?w.slice(0,2).map(x=>x[0]?.toUpperCase()||'').join(''):fallback;}
function normalizeScene(scene={}){const requested=String(scene.fogMode||'').trim();const fogMode=scene.fogEnabled===false?'off':(['off','cover','objects'].includes(requested)?requested:'cover');return{showTokenNames322:scene.showTokenNames322!==false,playerCameraMode247:scene.playerCameraMode247,mode:scene.mode==='combat'?'combat':'standard',id:String(scene.id||''),name:String(scene.name||'Сцена'),width:Math.max(1,num(scene.width,20)),height:Math.max(1,num(scene.height,12)),backgroundColor:String(scene.backgroundColor||'#0b1420'),backgroundImage:String(scene.backgroundImage||''),gridColor:String(scene.gridColor||'rgba(190,215,230,.20)'),fogEnabled:fogMode!=='off',fogMode,showInitiativeToPlayers:Boolean(scene.showInitiativeToPlayers),assets:list(scene.assets),templates:list(scene.templates)};}
function normalizeToken(token={}){return{...token,id:String(token.id||''),name:String(token.name||'Юнит'),image:String(token.image||''),color:String(token.color||'#7df9ff'),x:num(token.x),y:num(token.y),w:Math.max(.1,num(token.w,1)),h:Math.max(.1,num(token.h,1)),rotation:num(token.rotation),hpCurrent:num(token.hpCurrent,1),hpMax:Math.max(1,num(token.hpMax,1)),hidden:Boolean(token.hidden),visibleToPlayers:token.visibleToPlayers!==false,showNameToPlayers:token.showNameToPlayers!==false,proneV122:Boolean(token.proneV122),playerId:String(token.playerId||''),sharesVisionWithPlayers:token.sharesVisionWithPlayers==null?Boolean(token.playerId):Boolean(token.sharesVisionWithPlayers),resolvedVisionCells:Math.max(0,num(token.resolvedVisionCells,token.visionRadius||6)),resolvedVisionRadius:Math.max(0,num(token.resolvedVisionRadius,0))};}
function hexMetrics109(){const side=.42,hexH=Math.sqrt(3)*side;return{side,hexH,stepX:side*1.5};}
function nearestHexNode109(scene,point={x:0,y:0}){const {side,hexH,stepX}=hexMetrics109(),w=Math.max(1,num(scene?.width,20)),h=Math.max(1,num(scene?.height,12)),approx=Math.round((num(point.x)-side)/stepX);let best=null,bestD=Infinity;for(let col=Math.max(0,approx-3);col<=approx+3;col++){const cx=side+col*stepX;if(cx<0||cx>w)continue;const base=hexH/2+(col%2)*hexH/2,row0=Math.round((num(point.y)-base)/hexH);for(let row=Math.max(0,row0-3);row<=row0+3;row++){const cy=base+row*hexH;if(cy<0||cy>h)continue;const d=(cx-num(point.x))**2+(cy-num(point.y))**2;if(d<bestD){bestD=d;best={col,row,x:cx,y:cy};}}}return best||{col:0,row:0,x:side,y:hexH/2};}
function oddQToCube109(node){const q=num(node?.col,0),row=num(node?.row,0),r=row-(q-(q&1))/2;return{x:q,z:r,y:-q-r};}
function cubeToOddQ109(cube){const col=Math.round(num(cube?.x,0)),z=Math.round(num(cube?.z,0)),row=Math.round(z+(col-(col&1))/2);return{col,row};}
function hexNode109(scene,col,row){const {side,hexH,stepX}=hexMetrics109(),x=side+col*stepX,y=hexH/2+(col%2)*hexH/2+row*hexH;if(col<0||row<0||x<0||x>scene.width||y<0||y>scene.height)return null;return{col,row,x,y};}
function hexDistance109(scene,a,b){const ac=oddQToCube109(nearestHexNode109(scene,a)),bc=oddQToCube109(nearestHexNode109(scene,b));return Math.max(Math.abs(ac.x-bc.x),Math.abs(ac.y-bc.y),Math.abs(ac.z-bc.z));}
function hexLabel109(value){const n=Math.max(0,Math.round(num(value,0)));return `${n} ${n===1?'гекс':'гексов'}`;}
function pct(v,total){return `${(num(v)/Math.max(.0001,num(total,1))*100).toFixed(5)}%`;}
function pointSegmentDistance(p,a,b){const vx=b.x-a.x,vy=b.y-a.y,wx=p.x-a.x,wy=p.y-a.y,c1=vx*wx+vy*wy;if(c1<=0)return Math.hypot(p.x-a.x,p.y-a.y);const c2=vx*vx+vy*vy;if(c2<=c1)return Math.hypot(p.x-b.x,p.y-b.y);const t=c1/c2;return Math.hypot(p.x-(a.x+t*vx),p.y-(a.y+t*vy));}
function pointInPolygon(point,points=[]){let inside=false;if(points.length<3)return false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j],hit=((a.y>point.y)!==(b.y>point.y))&&(point.x<(b.x-a.x)*(point.y-a.y)/((b.y-a.y)||1e-9)+a.x);if(hit)inside=!inside;}return inside;}
function orient(a,b,c){return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);}
function segIntersects(a,b,c,d){const o1=orient(a,b,c),o2=orient(a,b,d),o3=orient(c,d,a),o4=orient(c,d,b);if(((o1>0&&o2<0)||(o1<0&&o2>0))&&((o3>0&&o4<0)||(o3<0&&o4>0)))return true;return false;}
function segmentIntersectsRect(a,b,r){const corners=[{x:r.x,y:r.y},{x:r.x+r.w,y:r.y},{x:r.x+r.w,y:r.y+r.h},{x:r.x,y:r.y+r.h}];if((a.x>=r.x&&a.x<=r.x+r.w&&a.y>=r.y&&a.y<=r.y+r.h)||(b.x>=r.x&&b.x<=r.x+r.w&&b.y>=r.y&&b.y<=r.y+r.h))return true;for(let i=0;i<4;i++)if(segIntersects(a,b,corners[i],corners[(i+1)%4]))return true;return false;}
function prepareSightGeometry(scene) {
  scene.sightAssets = scene.assets.filter(asset => asset.blockSight).map(asset => ({
    x:num(asset.x),y:num(asset.y),w:num(asset.w,1),h:num(asset.h,1)
  }));
  scene.sightZones = scene.templates.filter(zone => zone.blockSight).map(zone => ({
    shape:zone.shape,points:list(zone.points).map(point => ({x:num(point.x),y:num(point.y)})),
    x:num(zone.x),y:num(zone.y),w:num(zone.w,1),h:num(zone.h,1)
  }));
}
function blocksSightBetween(scene,a,b){
  if(GRPGCombatVisionV225.elevationBlocksSight(scene,a,b))return true;
  if(!scene.sightAssets)prepareSightGeometry(scene);
  for(const asset of scene.sightAssets) if(segmentIntersectsRect(a,b,asset))return true;
  for(const zone of scene.sightZones){
    const {shape,points}=zone;
    if(shape==='wall'&&points.length>1){
      for(let i=1;i<points.length;i++)if(segIntersects(a,b,points[i-1],points[i]))return true;
    }else if(shape==='polygon'&&points.length>2){
      if(pointInPolygon(b,points))return true;
      for(let i=0;i<points.length;i++)if(segIntersects(a,b,points[i],points[(i+1)%points.length]))return true;
    }else if(segmentIntersectsRect(a,b,zone))return true;
  }
  return false;
}
function combatVisionSources(runtime,scene){const step=hexMetrics109().hexH;return GRPGCombatVisionV225.sources(scene,{...runtime,tokens:list(runtime.tokens)}).map(token=>({token,origin:token.footprintV184?GRPGUnitSizeV184.anchor(token):{x:token.x+token.w/2,y:token.y+token.h/2},radiusHexes:Math.max(0,num(token.resolvedVisionCells,6)),radius:Math.max(.1,num(token.resolvedVisionRadius,0)||Math.max(0,num(token.resolvedVisionCells,6))*step)}));}
function pointVisibleToPlayers(scene,sources,point){for(const src of sources){if(hexDistance109(scene,src.origin,point)>Math.floor(src.radiusHexes+1e-6))continue;if(!blocksSightBetween(scene,src.origin,point))return true;}return false;}
function visibleHexesForSource109(scene,src){const center=nearestHexNode109(scene,src.origin),cc=oddQToCube109(center),radius=Math.max(0,Math.floor(num(src.radiusHexes,0)+1e-6)),out=[];for(let dx=-radius;dx<=radius;dx++){const yMin=Math.max(-radius,-dx-radius),yMax=Math.min(radius,-dx+radius);for(let dy=yMin;dy<=yMax;dy++){const dz=-dx-dy,cube={x:cc.x+dx,y:cc.y+dy,z:cc.z+dz},off=cubeToOddQ109(cube),node=hexNode109(scene,off.col,off.row);if(!node)continue;if((node.col!==center.col||node.row!==center.row)&&blocksSightBetween(scene,src.origin,node))continue;out.push(node);}}return out;}
function raycastVisionDistance(scene,origin,angle,radius){const target={x:origin.x+Math.cos(angle)*radius,y:origin.y+Math.sin(angle)*radius};if(!blocksSightBetween(scene,origin,target))return radius;let lo=0,hi=radius;for(let i=0;i<11;i++){const mid=(lo+hi)/2,p={x:origin.x+Math.cos(angle)*mid,y:origin.y+Math.sin(angle)*mid};if(blocksSightBetween(scene,origin,p))hi=mid;else lo=mid;}return Math.max(0,lo-.015);}
function previewMarkup(scene,p){if(!p)return'';const label=p.label||'';if(p.kind==='route'){const pts=list(p.points).map(v=>`${num(v.x)},${num(v.y)}`).join(' '),end=p.end||p.points?.at?.(-1);return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polyline class="scene-route-v104 ${p.limited?'limited':''} ${p.blocked?'blocked':''}" points="${pts}"/>${p.limited&&end?`<g class="scene-route-cross-v104" transform="translate(${num(end.x)} ${num(end.y)})"><path d="M-.28-.28 L.28.28 M.28-.28 L-.28.28"/></g>`:''}</svg><div class="scene-measure-label-v104">${esc(label)}</div>`;}
  if(['measure','circle','cone'].includes(p.kind)){const a=p.start||{},b=p.end||{},r=Math.max(0,num(p.radius,Math.hypot(num(b.x)-num(a.x),num(b.y)-num(a.y)))),text=label||`${p.kind==='measure'?'Дистанция':'Радиус'}: ${hexLabel109(p.hexes??hexDistance109(scene,a,b))}`;if(p.kind==='circle')return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><circle class="scene-measure-shape-v104" cx="${num(a.x)}" cy="${num(a.y)}" r="${r}"/></svg><div class="scene-measure-label-v104">${esc(text)}</div>`;if(p.kind==='cone'){const ang=Math.atan2(num(b.y)-num(a.y),num(b.x)-num(a.x)),spread=Math.PI/6,p1={x:num(a.x)+Math.cos(ang-spread)*r,y:num(a.y)+Math.sin(ang-spread)*r},p2={x:num(a.x)+Math.cos(ang+spread)*r,y:num(a.y)+Math.sin(ang+spread)*r};return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><path class="scene-measure-shape-v104" d="M ${num(a.x)} ${num(a.y)} L ${p1.x} ${p1.y} A ${r} ${r} 0 0 1 ${p2.x} ${p2.y} Z"/></svg><div class="scene-measure-label-v104">${esc(text)}</div>`;}return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><line class="scene-measure-line-v104" x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}"/></svg><div class="scene-measure-label-v104">${esc(text)}</div>`;}
  if(p.kind==='grenade'){const a=p.start||{},b=p.end||{},r=Math.max(0,num(p.radius)),text=label||'Граната';return `<svg class="scene-preview-svg-v104" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><line class="scene-grenade-line-v105 ${p.limited?'limited':''}" x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}"/><circle class="scene-grenade-area-v105" cx="${num(b.x)}" cy="${num(b.y)}" r="${r}"/><circle class="scene-grenade-center-v105" cx="${num(b.x)}" cy="${num(b.y)}" r=".10"/>${p.limited?`<g class="scene-route-cross-v104" transform="translate(${num(b.x)} ${num(b.y)})"><path d="M-.28-.28 L.28.28 M.28-.28 L-.28.28"/></g>`:''}</svg><div class="scene-measure-label-v104">${esc(text)}</div>`;}
  return'';
}
function zoneMarkup(scene,zone){if(zone.visibleToPlayers===false)return'';const id=esc(zone.id||''),color=esc(zone.color||'rgba(255,190,92,.35)'),points=list(zone.points).map(p=>`${num(p.x)},${num(p.y)}`).join(' ');if(zone.shape==='wall'&&points)return `<svg class="player-scene-vector-v104 player-scene-zone-node-v112" data-player-zone-v112="${id}" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polyline class="player-scene-wall-v104" points="${points}" style="--zone-color:${color};stroke-width:${Math.max(.04,num(zone.thickness,.18))}"/></svg>`;if(zone.shape==='polygon'&&points)return `<svg class="player-scene-vector-v104 player-scene-zone-node-v112" data-player-zone-v112="${id}" viewBox="0 0 ${scene.width} ${scene.height}" preserveAspectRatio="none"><polygon class="player-scene-polygon-v104" points="${points}" style="--zone-color:${color}"/></svg>`;return `<div class="player-scene-object-v104 player-scene-zone-v104 player-scene-zone-node-v112 shape-${esc(zone.shape||'rect')}" data-player-zone-v112="${id}" style="left:${pct(zone.x,scene.width)};top:${pct(zone.y,scene.height)};width:${pct(zone.w,scene.width)};height:${pct(zone.h,scene.height)};transform:rotate(${num(zone.rotation)}deg);--template-color:${color};z-index:${num(zone.z,25)}">${zone.label?`<span class="combat-template-label">${esc(zone.label)}</span>`:''}</div>`;}
function staticSceneSignature(scene){return JSON.stringify([scene.id,scene.width,scene.height,scene.backgroundColor,scene.backgroundImage,scene.gridColor,scene.fogMode,scene.showInitiativeToPlayers,scene.assets,scene.templates]);}
function ensureCombatBoard(scene){
  if(combatDisplaySceneId!==scene.id||!root.querySelector('.player-scene-v104')){
    combatDisplaySceneId=scene.id;combatDisplayStaticSig='';combatDisplayFogSig='';combatTokenState.clear();
    root.innerHTML=`<div class="player-scene-v104"><div class="player-scene-board-v104"><div class="player-scene-stage-v104"><div class="combat-stage-bg"></div><div class="player-scene-grid-v104"></div><div class="player-scene-layer-v104 player-scene-assets-v104"></div><div class="player-scene-layer-v104 player-scene-zones-v104"></div><div class="player-scene-layer-v104 player-scene-tokens-v104"></div><canvas class="player-scene-fog-v104"></canvas><div class="player-scene-preview-v104"></div></div></div><div class="player-battle-facing-v231"><div class="player-battle-initiative-v227"></div><div class="player-battle-party-v227" aria-label="Персонажи игроков"></div></div></div>`;
  }
  const sig=staticSceneSignature(scene);if(sig!==combatDisplayStaticSig){
    combatDisplayStaticSig=sig;
    const bg=root.querySelector('.combat-stage-bg');if(bg){bg.style.backgroundImage=scene.backgroundImage?`url('${scene.backgroundImage.replace(/'/g,"%27")}')`:'';bg.style.backgroundColor=scene.backgroundColor;}
    const grid=root.querySelector('.player-scene-grid-v104');if(grid)grid.innerHTML=GRPGUnitSizeV184.gridSvg(scene.width,scene.height);
    const assets=root.querySelector('.player-scene-assets-v104');if(assets)assets.innerHTML=scene.assets.filter(a=>a.visibleToPlayers!==false).map(a=>`<div class="player-scene-object-v104 player-scene-asset-v104" data-player-asset-v112="${esc(a.id||'')}" style="left:${pct(a.x,scene.width)};top:${pct(a.y,scene.height)};width:${pct(a.w,scene.width)};height:${pct(a.h,scene.height)};transform:rotate(${num(a.rotation)}deg);z-index:${num(a.z,10)};opacity:${clamp(num(a.opacity,1),.05,1)}">${a.image?`<img src="${esc(a.image)}" alt=""/>`:`<span>${esc(initials(a.name,'◫'))}</span>`}</div>`).join('');
    const zones=root.querySelector('.player-scene-zones-v104');if(zones)zones.innerHTML=scene.templates.map(z=>zoneMarkup(scene,z)).join('');
  }
}
function updateCombatCamera(scene){
  const board=root.querySelector('.player-scene-board-v104');
  if(!board)return;
  const {boardWidth,boardHeight,zoom,panX,panY}=GRPGCombatPresentationV227.camera(
    scene.width,scene.height,playerDisplayMirror.cameraByScene?.[scene.id],
    Math.max(1,num(innerWidth,1280)),Math.max(1,num(innerHeight,720)),scene.playerCameraMode247==='full');
  board.style.setProperty('--scene-grid-stroke-v232',GRPGUnitSizeV184.gridStroke(scene.width,scene.height,boardWidth,boardHeight,zoom));
  board.style.width=boardWidth+'px';
  board.style.height=boardHeight+'px';
  board.style.left='50%';
  board.style.top='50%';
  board.style.transform=`translate(-50%,-50%) translate(${panX}px,${panY}px) scale(${zoom})`;
}

function fogActive112(scene){return scene.fogMode!=='off'&&scene.fogEnabled!==false;}
function objectSamplePoints112(obj,kind){
  if(kind==='zone'&&list(obj.points).length){const pts=list(obj.points).map(p=>({x:num(p.x),y:num(p.y)}));const cx=pts.reduce((a,p)=>a+p.x,0)/pts.length,cy=pts.reduce((a,p)=>a+p.y,0)/pts.length;return [{x:cx,y:cy},...pts];}
  const x=num(obj.x),y=num(obj.y),w=Math.max(.01,num(obj.w,1)),h=Math.max(.01,num(obj.h,1));return [{x:x+w/2,y:y+h/2},{x:x+w*.15,y:y+h*.15},{x:x+w*.85,y:y+h*.15},{x:x+w*.15,y:y+h*.85},{x:x+w*.85,y:y+h*.85}];
}
function objectVisible112(scene,sources,obj,kind){return objectSamplePoints112(obj,kind).some(p=>pointVisibleToPlayers(scene,sources,p));}
function updateStaticVisibility112(scene,sources){
  const restricted=scene.fogMode==='objects';
  for(const asset of scene.assets.filter(a=>a.visibleToPlayers!==false)){const node=root.querySelector(`[data-player-asset-v112="${CSS.escape(String(asset.id||''))}"]`);if(node)node.style.display=!restricted||objectVisible112(scene,sources,asset,'asset')?'':'none';}
  for(const zone of scene.templates.filter(z=>z.visibleToPlayers!==false)){const node=root.querySelector(`[data-player-zone-v112="${CSS.escape(String(zone.id||''))}"]`);if(node)node.style.display=!restricted||objectVisible112(scene,sources,zone,'zone')?'':'none';}
}
function visionBoundaryEdges112(scene,sources){
  const {side}=hexMetrics109(),cells=new Map();for(const src of sources)for(const cell of visibleHexesForSource109(scene,src))cells.set(`${cell.col}:${cell.row}`,cell);
  const edges=new Map();for(const cell of cells.values()){const pts=[];for(let i=0;i<6;i++){const a=Math.PI/3*i;pts.push({x:cell.x+side*Math.cos(a),y:cell.y+side*Math.sin(a)});}for(let i=0;i<6;i++){const a=pts[i],b=pts[(i+1)%6],ka=`${a.x.toFixed(3)},${a.y.toFixed(3)}`,kb=`${b.x.toFixed(3)},${b.y.toFixed(3)}`,key=ka<kb?`${ka}|${kb}`:`${kb}|${ka}`;if(edges.has(key))edges.delete(key);else edges.set(key,{a,b});}}
  return [...edges.values()];
}
function tokenKnownToPlayers112(scene,sources,token){const centers=token.footprintV184?GRPGUnitSizeV184.cells(token):[{x:token.x+token.w/2,y:token.y+token.h/2}];if(token.playerId||token.sharesVisionWithPlayers)return true;
  if(!fogActive112(scene)){
    if(!sources.length||!GRPGCombatVisionV225.elevationZones(scene).length)return true;
    return centers.some(center=>sources.some(source=>!GRPGCombatVisionV225.elevationBlocksSight(scene,source.origin,center)));
  }
  return centers.some(center=>pointVisibleToPlayers(scene,sources,center));}
function updateInitiative112(scene,runtime,sources){
  const el=root.querySelector('.player-battle-initiative-v227');if(!el)return;
  const combat=scene.mode==='combat';el.hidden=!combat;if(!combat){el.innerHTML='';delete el.dataset.signature;return;}
  const tokens=new Map(runtime.tokens.map(t=>[t.id,t])),currentId=list(runtime.initiativeOrder)[Math.max(0,num(runtime.turnIndex))]||'',current=tokens.get(currentId);
  const rows=list(runtime.initiativeOrder).map(id=>tokens.get(id)).filter(token=>token&&!token.hidden&&token.visibleToPlayers&&tokenKnownToPlayers112(scene,sources,token));
  const knownCurrent=rows.some(token=>token.id===currentId);
  const signature=JSON.stringify([currentId,runtime.round,rows.map(t=>[t.id,t.name,t.image,t.initiative,t.playerId,t.hpCurrent,t.hpMax])]);
  if(el.dataset.signature===signature)return;el.dataset.signature=signature;
  const scroll=el.querySelector('.battle-order-v226')?.scrollLeft||0;
  el.innerHTML=`<div class="player-battle-turn-v227">РАУНД ${Math.max(1,num(runtime.round,1))} · ТЕКУЩИЙ ХОД: <b>${esc(knownCurrent?current.name:current?'Скрытый участник':'Нет участника')}</b></div><div class="battle-order-v226">${GRPGCombatPresentationV227.order(rows,{currentId})}</div>`;
  el.querySelector('.battle-order-v226').scrollLeft=scroll;
  if(el.dataset.current!==currentId){el.querySelector('.is-current')?.scrollIntoView?.({block:'nearest',inline:'nearest'});el.dataset.current=currentId;}
}
function updatePlayerCards227(scene,runtime){
  const el=root.querySelector('.player-battle-party-v227');if(!el)return;
  el.hidden=scene.mode!=='combat';if(el.hidden)return;
  const currentId=list(runtime.initiativeOrder)[Math.max(0,num(runtime.turnIndex))]||'';
  const ids=new Set(list(runtime.tokens).filter(token=>token.playerId&&!token.hidden&&token.visibleToPlayers!==false).map(token=>token.id));
  const cards=list(runtime.playerCards227).filter(card=>card.playerId&&ids.has(card.id)),signature=JSON.stringify([cards,currentId]);
  if(el.dataset.signature===signature)return;el.dataset.signature=signature;
  const scroll=el.scrollLeft;
  el.innerHTML=cards.map(card=>`<article class="player-battle-card-v227 ${card.id===currentId?'is-current':''}"><header><span class="battle-portrait-v226">${card.image?`<img src="${esc(card.image)}" alt=""/>`:esc(initials(card.name))}</span><div><b>${esc(card.name)}</b><small>${card.id===currentId?'ХОДИТ СЕЙЧАС':'ПЕРСОНАЖ ИГРОКА'}</small></div><strong>${num(card.hpCurrent)} / ${Math.max(1,num(card.hpMax))} HP</strong></header><div class="battle-health-v226"><i style="width:${clamp(num(card.hpCurrent)/Math.max(1,num(card.hpMax))*100,0,100)}%"></i></div><div class="player-battle-weapon-v227">${card.weapon?.image?`<img class="player-battle-weapon-art-v230" src="${esc(card.weapon.image)}" alt="" decoding="async" draggable="false"/>`:''}<span>${esc(card.weapon?.name||'Без оружия')}</span>${card.weapon?.size?` <b>${num(card.weapon.loaded)} / ${num(card.weapon.size)}</b>`:''}</div><div class="player-battle-stats-v227"><span>КБ <b>${num(card.armorClass)}</b></span><span>Защита <b>${num(card.defense)}</b></span><span>Движение <b>${num(card.movement)}</b></span><span>Действие <b>${card.action?1:0}</b></span><span>Реакция <b>${card.reaction?1:0}</b></span></div></article>`).join('');
  el.scrollLeft=scroll;
}
function animateTokenAlongRoute(node,token,scene,preview,previous){if(!node||preview?.kind!=='route'||preview.mode!=='move'||!Array.isArray(preview.points)||preview.points.length<2||!previous)return;const offset=token.footprintV184?{x:GRPGUnitSizeV184.info(token.unitSize).ox,y:GRPGUnitSizeV184.info(token.unitSize).oy}:{x:token.w/2,y:token.h/2},final={x:token.x+offset.x,y:token.y+offset.y},end=preview.end||preview.points[preview.points.length-1];if(Math.hypot(num(end.x)-final.x,num(end.y)-final.y)>.7)return;const start=preview.points[0];if(Math.hypot(num(start.x)-(previous.x+offset.x),num(start.y)-(previous.y+offset.y))>1.2)return;const frames=preview.points.map(p=>({left:pct(num(p.x)-offset.x,scene.width),top:pct(num(p.y)-offset.y,scene.height)}));try{node.getAnimations().forEach(a=>a.cancel());node.animate(frames,{duration:Math.max(500,Math.min(2200,(preview.points.length-1)*160)),easing:'ease-in-out'});}catch{}}
function updateTokens(scene,runtime,preview,visionSources){
  const layer=root.querySelector('.player-scene-tokens-v104');if(!layer)return;const currentId=list(runtime.initiativeOrder)[Math.max(0,num(runtime.turnIndex))]||'',wanted=new Set();
  for(const token of runtime.tokens){
    if(!token.id||token.hidden||!token.visibleToPlayers||!tokenKnownToPlayers112(scene,visionSources,token))continue;wanted.add(token.id);
    let node=layer.querySelector(`[data-player-token-v104="${CSS.escape(token.id)}"]`),previous=combatTokenState.get(token.id);if(!node){node=document.createElement('div');node.className='player-scene-object-v104 player-scene-token-v104';node.dataset.playerTokenV104=token.id;node.innerHTML=`<span class="player-scene-token-visual-v104"></span><span class="player-token-annotations-v234"><span class="player-scene-token-name-v104"></span><span class="player-scene-token-prone-v128">ЛЕЖИТ</span><span class="player-scene-token-hp-v104"><i></i></span></span>`;layer.appendChild(node);}
    node.classList.toggle('unit-sized-v184',GRPGUnitSizeV184.info(token.unitSize).count>1);let footprint=node.querySelector('.unit-footprint-v184');if(footprint?.dataset.size!==token.unitSize){footprint?.remove();const svg=GRPGUnitSizeV184.svg(token);if(svg){node.insertAdjacentHTML('afterbegin',svg);node.querySelector('.unit-footprint-v184').dataset.size=token.unitSize;}}node.classList.toggle('turn',currentId===token.id);node.classList.toggle('is-prone-v122',token.proneV122);node.style.left=pct(token.x,scene.width);node.style.top=pct(token.y,scene.height);node.style.width=pct(token.w,scene.width);node.style.height=pct(token.h,scene.height);node.style.setProperty('--token-annotation-width',pct(token.h,token.w));node.style.setProperty('--token-annotation-height',pct(token.w,token.h));node.classList.toggle('has-hp-v234',Boolean(token.playerId));node.style.setProperty('--token-accent',token.color);
    const visual=node.querySelector('.player-scene-token-visual-v104'),name=node.querySelector('.player-scene-token-name-v104'),hpBar=node.querySelector('.player-scene-token-hp-v104'),hp=node.querySelector('.player-scene-token-hp-v104 i');if(visual){visual.style.rotate=`calc(${token.rotation}deg + var(--player-angle-v231, 0deg))`;const imageSig=`${token.image||''}|name-visible:${token.showNameToPlayers!==false}`;if(visual.dataset.image!==imageSig){visual.dataset.image=imageSig;visual.innerHTML=token.image?`<img src="${esc(token.image)}" alt="" decoding="async" draggable="false"/>`:`<span class="player-scene-token-fallback-v104">${esc(token.showNameToPlayers!==false?initials(token.name,'✦'):'●')}</span>`;}}if(name){name.textContent=token.name;name.style.display=scene.showTokenNames322!==false&&token.showNameToPlayers!==false?'':'none';}if(hpBar)hpBar.style.display=token.playerId?'':'none';if(hp&&token.playerId)hp.style.width=`${clamp(token.hpCurrent/token.hpMax*100,0,100)}%`;
    if(previous&&(previous.x!==token.x||previous.y!==token.y))animateTokenAlongRoute(node,token,scene,preview,previous);if(previous&&token.hpCurrent<previous.hpCurrent){node.classList.remove('player-scene-damage-v104');void node.offsetWidth;node.classList.add('player-scene-damage-v104');if(token.playerId){const pop=document.createElement('span');pop.className='player-scene-damage-pop-v104';pop.textContent=`−${Math.max(0,previous.hpCurrent-token.hpCurrent)}`;node.appendChild(pop);setTimeout(()=>pop.remove(),750);}}combatTokenState.set(token.id,{x:token.x,y:token.y,hpCurrent:token.hpCurrent});
  }
  layer.querySelectorAll('[data-player-token-v104]').forEach(node=>{if(!wanted.has(node.dataset.playerTokenV104)){combatTokenState.delete(node.dataset.playerTokenV104);node.remove();}});
}
function updateFog(scene,sources){
  const canvas=root.querySelector('.player-scene-fog-v104');if(!canvas)return;const mode=scene.fogMode|| (scene.fogEnabled===false?'off':'cover');if(mode==='off'){canvas.style.display='none';combatDisplayFogSig='';return;}canvas.style.display='block';
  const stage=root.querySelector('.player-scene-stage-v104');
  const cssW=Math.max(1,Math.round(stage?.clientWidth||1000)),cssH=Math.max(1,Math.round(stage?.clientHeight||700)),dpr=Math.min(2,devicePixelRatio||1);
  const fogSig=JSON.stringify([scene.id,mode,scene.width,scene.height,cssW,cssH,dpr,scene.sightAssets,scene.sightZones,GRPGCombatVisionV225.elevationZones(scene),sources.map(source=>[source.origin,source.radiusHexes])]);
  if(fogSig===combatDisplayFogSig)return;
  combatDisplayFogSig=fogSig;
  canvas.width=Math.round(cssW*dpr);canvas.height=Math.round(cssH*dpr);
  const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,cssW,cssH);
  const sx=cssW/scene.width,sy=cssH/scene.height,{side}=hexMetrics109();
  if(mode==='cover'){ctx.fillStyle='rgba(0,0,0,.985)';ctx.fillRect(0,0,cssW,cssH);if(sources.length){ctx.globalCompositeOperation='destination-out';ctx.fillStyle='rgba(0,0,0,1)';ctx.beginPath();for(const src of sources){for(const cell of visibleHexesForSource109(scene,src)){for(let i=0;i<6;i++){const a=Math.PI/3*i,x=(cell.x+side*Math.cos(a))*sx,y=(cell.y+side*Math.sin(a))*sy;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();}}ctx.fill();ctx.globalCompositeOperation='source-over';}}
  if(mode==='objects'&&sources.length){const edges=visionBoundaryEdges112(scene,sources);ctx.save();ctx.strokeStyle='rgba(170,226,255,.82)';ctx.lineWidth=1.35;ctx.shadowColor='rgba(90,190,255,.48)';ctx.shadowBlur=5;ctx.lineCap='round';ctx.beginPath();for(const e of edges){ctx.moveTo(e.a.x*sx,e.a.y*sy);ctx.lineTo(e.b.x*sx,e.b.y*sy);}ctx.stroke();ctx.restore();}
}
function previewKnownToPlayers128(scene,runtime,preview,sources){
  if(!preview)return null;
  const sourceId=String(preview.sourceTokenId||preview.movedTokenId||'');
  if(!sourceId)return preview;
  const source=runtime.tokens.find(token=>String(token.id)===sourceId);
  return source&&!source.hidden&&source.visibleToPlayers&&tokenKnownToPlayers112(scene,sources,source)?preview:null;
}
function updatePlayerFacing231(scene,runtime){
  const board=root.querySelector('.player-scene-v104');
  if(!board)return;
  const angle=scene.mode==='combat'&&[90,180,270].includes(runtime.playerDisplayAngle231)?runtime.playerDisplayAngle231:0;
  board.style.setProperty('--player-angle-v231',angle+'deg');
  board.classList.toggle('player-facing-side-v231',angle===90||angle===270);
}
let lastLootReveal252 = '';
function renderLootReveal252(reveal) {
  const elapsed=Date.now()-Number(reveal?.at);
  if(!reveal?.id||elapsed>=16000)return;
  if(reveal.id===lastLootReveal252&&root.querySelector('.battle-loot-reveal'))return;
  lastLootReveal252=reveal.id;
  root.querySelector('.battle-loot-reveal')?.remove();
  const presentation=window.GRPGAberrationPresentation;
  const panel=document.createElement('section');
  panel.className='battle-loot-reveal loot-reveal-animated';
  const title=document.createElement('h2');
  title.textContent=reveal.name+(reveal.qty>1?' ×'+reveal.qty:'')+' · '+reveal.recipient;
  panel.append(title);
  const copies=list(reveal.items);
  const steps=copies.reduce((total,item)=>total+list(item.presentation||item.effects).length+1,0);
  const interval=Math.min(700,10000/Math.max(1,steps));
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let time=350;
  const schedule=(delay,show)=>{
    if(reduced||elapsed>=delay){show();return;}
    setTimeout(()=>{if(panel.isConnected)show();},delay-elapsed);
  };
  for(const item of copies){
    const row=document.createElement('section');
    row.className='loot-reveal-item';
    row.dataset.lootRarity='common';
    const label=document.createElement('strong');
    const effectList=document.createElement('ul');
    effectList.className='loot-reveal-effects';
    const setRarity=rarity=>{
      row.dataset.lootRarity=rarity;
      label.textContent=presentation.labels[rarity]+(item.qty>1?' ×'+item.qty:'');
    };
    setRarity('common');row.append(label,effectList);panel.append(row);
    let budget=0;
    for(const effect of list(item.presentation||item.effects)){
      const entry=document.createElement('li');
      entry.textContent=typeof effect==='string'?effect:effect.text;
      if(effect?.tone)entry.dataset.effectTone=effect.tone;
      budget+=Number(effect?.cost)||0;
      const rarity=presentation.rarityForBudget(budget);
      schedule(time,()=>{effectList.append(entry);setRarity(rarity);});
      time+=interval;
    }
    schedule(time,()=>{setRarity(presentation.cleanRarity(item.rarity));row.classList.add('is-final');});
    time+=interval;
  }
  root.append(panel);
  setTimeout(()=>panel.remove(),Math.max(0,16000-elapsed));
}
function renderCombatSnapshot(snapshot){
  const scene=normalizeScene(snapshot.scene);
  const runtime={...snapshot.runtime,tokens:list(snapshot.runtime?.tokens).map(normalizeToken),initiativeOrder:list(snapshot.runtime?.initiativeOrder)};
  prepareSightGeometry(scene);
  const sources=combatVisionSources(runtime,scene),preview=previewKnownToPlayers128(scene,runtime,snapshot.preview,sources);
  ensureCombatBoard(scene);
  updatePlayerFacing231(scene,runtime);
  updateCombatCamera(scene);
  updateStaticVisibility112(scene,sources);
  updateTokens(scene,runtime,preview,sources);
  updateInitiative112(scene,runtime,sources);
  updatePlayerCards227(scene,runtime);
  const layer=root.querySelector('.player-scene-preview-v104');
  if(layer)layer.innerHTML=previewMarkup(scene,preview);
  updateFog(scene,sources);
  GRPGCombatPresentationV227.paintShots(root.querySelector('.player-scene-stage-v104'),scene,snapshot.shots);
  renderLootReveal252(snapshot.lootReveal);
}
function refresh(){
  if(playerDisplayFrame)return;
  playerDisplayFrame=requestAnimationFrame(()=>{
    playerDisplayFrame=0;
    try{
      if(playerDisplayMirror.mode==='combat'&&playerDisplayMirror.combatSnapshot?.scene){
        renderCombatSnapshot(playerDisplayMirror.combatSnapshot);
        return;
      }
    }catch(error){console.error('player-display refresh failed',error);}
    root.innerHTML='<div class="player-display-stage player-display-stage--blank"></div>';
    combatDisplaySceneId='';
  });
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
window.addEventListener('resize',()=>refresh());
window.electronAPI?.onPlayerDisplayDataChanged?.(()=>{if(playerDisplayMirror.mode!=='combat')refresh();});
window.electronAPI?.onCombatRuntimeEvent?.(()=>{}); // combat scenes are local-only in v1.0.106
window.electronAPI?.getPlayerDisplayView?.().then(res=>{if(res?.ok&&res.payload){playerDisplayMirror=normalizeMirrorPayload(res.payload);applyPlayerDisplayEraTheme();refresh();}}).catch(()=>{});
window.electronAPI?.onPlayerDisplayView?.(payload=>{playerDisplayMirror=normalizeMirrorPayload(payload);applyPlayerDisplayEraTheme();refresh();});
refresh();
