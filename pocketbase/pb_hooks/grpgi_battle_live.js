'use strict';

const historySize = 64;
const leaseMs = 180000;
const keyPattern = /^[a-f0-9]{64}$/;
function sql(app, statement, params) {
  return app.db().newQuery(statement).bind(params || {});
}
function rows(app, statement, params, model) {
  const result = arrayOf(new DynamicModel(model));
  sql(app, statement, params).all(result);
  return result;
}
function bootstrap(e) {
  e.next();
  sql(e.app, "CREATE TABLE IF NOT EXISTS grpgi_battle_live_head (scope TEXT PRIMARY KEY, stream TEXT NOT NULL, seq INTEGER NOT NULL, active INTEGER NOT NULL, updated INTEGER NOT NULL)").execute();
  sql(e.app, "CREATE TABLE IF NOT EXISTS grpgi_battle_live_streams (scope TEXT NOT NULL, stream TEXT NOT NULL, started INTEGER NOT NULL, PRIMARY KEY(scope, stream))").execute();
  sql(e.app, "CREATE TABLE IF NOT EXISTS grpgi_battle_live_frames (scope TEXT NOT NULL, seq INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(scope, seq))").execute();
  sql(e.app, "CREATE TABLE IF NOT EXISTS grpgi_battle_live_media (scope TEXT NOT NULL, hash TEXT NOT NULL, data TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(scope, hash))").execute();
}
function request(e, write) {
  const user = require(__hooks+'/grpgi_auth_v212.js').actor(e);
  const data = e.requestInfo().body || {};
  const storage = user.getString('campaignId');
  const logical = String(data.campaign || storage);
  if (!logical || logical.length > 128 || (write && !user.getBool('dm'))) throw new ForbiddenError('Нет доступа к трансляции');
  if (logical !== storage && !user.getBool('dm')) {
    const membership = rows(e.app,
      "SELECT 1 AS permitted FROM campaign_players p, json_each(p.playerJson, '$.campaignIds') c WHERE p.campaignId={:storage} AND p.playerId={:player} AND c.value={:logical} LIMIT 1",
      {storage,player:user.getString('playerId'),logical},{permitted:0});
    if (!membership.length) throw new ForbiddenError('Кампания недоступна');
  }
  e.response.header().set('Cache-Control', 'no-store');
  return { data, scope: JSON.stringify([storage, logical]) };
}
function head(app, scope) {
  return rows(app, 'SELECT stream,seq,active,updated FROM grpgi_battle_live_head WHERE scope={:scope}', {scope},
    {stream:'',seq:0,active:0,updated:0})[0] || null;
}
function transact(app, callback) {
  try {
    let result;
    app.runInTransaction(tx => { result = callback(tx); });
    return result;
  } catch (error) {
    if (/database is locked|SQLITE_BUSY/i.test(String(error))) throw new ApiError(503,'Сервер занят, повторите запрос');
    throw error;
  }
}
function publish(e) {
  const {data,scope} = request(e, true);
  const stream = String(data.stream || ''), seq = data.seq;
  if (!/^[-a-zA-Z0-9]{20,72}$/.test(stream) || !Number.isSafeInteger(seq) || seq < 1) throw new BadRequestError('Некорректный номер шага');
  if(data.keepAlive===true) {
    const renewed=transact(e.app,tx=>{
      sql(tx,'UPDATE grpgi_battle_live_head SET updated={:now} WHERE scope={:scope} AND stream={:stream} AND active=1',
        {scope,stream,now:Date.now()}).execute();
      const current=head(tx,scope);
      return Boolean(current?.active && current.stream===stream);
    });
    if(!renewed)throw new ApiError(409,'Трансляция заменена или остановлена');
    return e.json(200,{ok:true});
  }
  const stop = data.stop === true;
  const frame = stop ? '' : JSON.stringify(data.frame || {});
  const media = data.media || {};
  const refs = stop ? [] : data.frame?.media;
  const scene=data.frame?.scene;
  if (!Array.isArray(refs) || refs.length > 400 || frame.length > 450000 ||
      refs.some(hash => !keyPattern.test(hash)) || Object.keys(media).length > 400 ||
      (!stop && (typeof scene?.id !== 'string' || !Number.isFinite(scene.width) || scene.width<1 || scene.width>100 || !Number.isFinite(scene.height) || scene.height<1 || scene.height>100 || !Array.isArray(data.frame?.runtime?.tokens)))) {
    throw new BadRequestError('Некорректный снимок сцены');
  }
  const supplied = Object.keys(media);
  let size = 0;
  for (const hash of supplied) {
    const image = media[hash];
    if (!refs.includes(hash) || typeof image !== 'string' || image.length > 1900000 ||
        !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) ||
        $security.sha256(image) !== hash) throw new BadRequestError('Некорректное изображение сцены');
    size += image.length;
  }
  if (size > 11000000) throw new BadRequestError('Слишком много новых изображений сцены');
  const result = transact(e.app, tx => {
    // Atomically reserve the writer before reading the current stream.
    sql(tx,'UPDATE grpgi_battle_live_head SET seq=seq WHERE scope={:scope}',{scope}).execute();
    const previous = head(tx,scope);
    if (previous?.stream === stream && seq <= previous.seq) return {ok:true,seq:previous.seq};
    const restart = data.start === true && seq === 1 && !stop;
    if (!restart && (!previous?.active || previous.stream !== stream || previous.seq + 1 !== seq)) {
      throw new ApiError(409,'Трансляция заменена или остановлена');
    }
    if (restart) {
      const known=rows(tx,'SELECT stream FROM grpgi_battle_live_streams WHERE scope={:scope} AND stream={:stream}',{scope,stream},{stream:''});
      if(known.length)throw new ApiError(409,'Трансляция заменена или остановлена');
      const now=Date.now();
      sql(tx,'INSERT INTO grpgi_battle_live_streams VALUES({:scope},{:stream},{:now})',{scope,stream,now}).execute();
      sql(tx,'DELETE FROM grpgi_battle_live_streams WHERE scope={:scope} AND started< {:cutoff}',{scope,cutoff:now-86400000}).execute();
    }
    if (restart || stop) {
      sql(tx,'DELETE FROM grpgi_battle_live_frames WHERE scope={:scope}',{scope}).execute();
      sql(tx,'DELETE FROM grpgi_battle_live_media WHERE scope={:scope}',{scope}).execute();
    }
    if (!stop) {
      for (const hash of supplied) sql(tx,'INSERT OR IGNORE INTO grpgi_battle_live_media VALUES({:scope},{:hash},{:data},{:seq})',
        {scope,hash,data:media[hash],seq}).execute();
      const wanted = JSON.stringify([...new Set(refs)]);
      const available = rows(tx,'SELECT hash FROM grpgi_battle_live_media WHERE scope={:scope} AND hash IN (SELECT value FROM json_each({:wanted}))',
        {scope,wanted},{hash:''});
      if (available.length !== new Set(refs).size) throw new BadRequestError('Часть изображений сцены недоступна');
      sql(tx,'UPDATE grpgi_battle_live_media SET seen={:seq} WHERE scope={:scope} AND hash IN (SELECT value FROM json_each({:wanted}))',
        {scope,wanted,seq}).execute();
      sql(tx,'INSERT INTO grpgi_battle_live_frames VALUES({:scope},{:seq},{:frame})',{scope,seq,frame}).execute();
      sql(tx,'DELETE FROM grpgi_battle_live_frames WHERE scope={:scope} AND seq<= {:floor}',{scope,floor:seq-historySize}).execute();
      sql(tx,'DELETE FROM grpgi_battle_live_media WHERE scope={:scope} AND seen<= {:floor}',{scope,floor:seq-historySize}).execute();
    }
    sql(tx,'INSERT INTO grpgi_battle_live_head VALUES({:scope},{:stream},{:seq},{:active},{:updated}) ON CONFLICT(scope) DO UPDATE SET stream=excluded.stream,seq=excluded.seq,active=excluded.active,updated=excluded.updated',
      {scope,stream,seq,active:stop?0:1,updated:Date.now()}).execute();
    return {ok:true,seq};
  });
  return e.json(200,result);
}
function pull(e) {
  const {data,scope} = request(e,false);
  const result = transact(e.app, tx => {
    const current = head(tx,scope);
    if (!current?.active || Date.now()-current.updated>leaseMs) return {ok:true,active:false};
    const since = data.since;
    const reset = data.stream !== current.stream || !Number.isSafeInteger(since) || since < 1 || since > current.seq || since < current.seq-historySize;
    const frames = rows(tx, 'SELECT seq,payload FROM grpgi_battle_live_frames WHERE scope={:scope} AND seq >= {:start} ORDER BY seq LIMIT 8',
      {scope,start:reset?current.seq:since+1},{seq:0,payload:''});
    return {ok:true,active:true,stream:current.stream,head:current.seq,reset,frames:frames.map(row=>({seq:row.seq,frame:JSON.parse(row.payload)}))};
  });
  return e.json(200,result);
}
function media(e) {
  const {data,scope} = request(e,false);
  const hashes = data.hashes;
  if (!Array.isArray(hashes) || hashes.length > 8 || hashes.some(hash => !keyPattern.test(hash))) throw new BadRequestError('Некорректный список изображений');
  const result = transact(e.app,tx => {
    const current = head(tx,scope);
    if (!current?.active || Date.now()-current.updated>leaseMs || data.stream !== current.stream) throw new ApiError(409,'Трансляция изменилась');
    return rows(tx,'SELECT hash,data FROM grpgi_battle_live_media WHERE scope={:scope} AND hash IN (SELECT value FROM json_each({:wanted}))',
      {scope,wanted:JSON.stringify(hashes)},{hash:'',data:''});
  });
  return e.json(200,{ok:true,images:Object.fromEntries(result.map(row=>[row.hash,row.data]))});
}
module.exports = {bootstrap,publish,pull,media};
