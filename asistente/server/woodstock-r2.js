'use strict';
// Dedicated Woodstock bucket. No fallback to credentials of another service.
const crypto=require('crypto');
const path=require('path');
const {Readable}=require('stream');
const {pipeline}=require('stream/promises');
const account=process.env.WOODSTOCK_R2_ACCOUNT_ID||'';
const bucket=process.env.WOODSTOCK_R2_BUCKET||'';
const access=process.env.WOODSTOCK_R2_ACCESS_KEY_ID||'';
const secret=process.env.WOODSTOCK_R2_SECRET_ACCESS_KEY||'';
const enabled=/^[a-f0-9]{32}$/i.test(account)&&bucket==='woodstock-music'&&Boolean(access&&secret);
const MAX_BYTES=20*1024*1024;
const MAX_TOTAL=9000000000;
const configuredLimit=Number(process.env.WOODSTOCK_R2_MAX_BYTES||MAX_TOTAL);
const quota=Number.isSafeInteger(configuredLimit)&&configuredLimit>0?Math.min(MAX_TOTAL,configuredLimit):0;
const MIMES=Object.freeze({'.mp3':'audio/mpeg','.m4a':'audio/mp4','.wav':'audio/wav','.ogg':'audio/ogg','.flac':'audio/flac','.aac':'audio/aac','.opus':'audio/ogg'});
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const hmac=(k,v)=>crypto.createHmac('sha256',k).update(v).digest();
const encode=v=>encodeURIComponent(v).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
function sign(config,method,key='',params={},payload=Buffer.alloc(0),extra={},now=new Date()){
  const host=config.account+'.r2.cloudflarestorage.com';
  const uri='/'+encode(config.bucket)+(key?'/'+key.split('/').map(encode).join('/'):'');
  const query=Object.entries(params).map(([k,v])=>[encode(k),encode(v)]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('&');
  const date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),digest=hash(payload);
  const headers={...extra,host,'x-amz-content-sha256':digest,'x-amz-date':date};
  const names=Object.keys(headers).sort(),signed=names.join(';');
  const canonical=[method,uri,query,names.map(n=>n+':'+String(headers[n]).trim().replace(/\s+/g,' ')+'\n').join(''),signed,digest].join('\n');
  const scope=day+'/auto/s3/aws4_request';
  const signing=hmac(hmac(hmac(hmac('AWS4'+config.secret,day),'auto'),'s3'),'aws4_request');
  const signature=hmac(signing,['AWS4-HMAC-SHA256',date,scope,hash(canonical)].join('\n')).toString('hex');
  return {url:'https://'+host+uri+(query?'?'+query:''),headers:{...headers,authorization:'AWS4-HMAC-SHA256 Credential='+config.access+'/'+scope+', SignedHeaders='+signed+', Signature='+signature}};
}
async function r2(method,key='',params={},payload=Buffer.alloc(0),extra={}){
  if(!enabled)throw Error('Configuración privada R2 incompleta.');
  const signed=sign({account,bucket,access,secret},method,key,params,payload,extra);
  const res=await fetch(signed.url,{method,headers:signed.headers,redirect:'error',signal:AbortSignal.timeout(45000),...(method==='PUT'?{body:payload}:{})});
  if(!res.ok){await res.body?.cancel();throw Object.assign(Error('R2 rechazó la operación (HTTP '+res.status+').'),{upstream:res.status});}
  return res;
}
function unxml(v){return v.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi,s=>{
  const m={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"};if(m[s])return m[s];const n=s.startsWith('&#x')?parseInt(s.slice(3,-1),16):Number(s.slice(2,-1));return String.fromCodePoint(n);
});}
function xmlTag(xml,tag){const m=new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>').exec(xml);return m?unxml(m[1]):null;}
function parsePage(xml){
  if(!/<ListBucketResult(?:\s|>)/.test(xml))throw Error('Respuesta R2 inválida.');
  const objects=[];
  for(const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)){
    const raw=xmlTag(m[1],'Key'),sizeText=xmlTag(m[1],'Size'),size=Number(sizeText);
    if(raw===null||sizeText===null||!Number.isSafeInteger(size)||size<0)throw Error('Objeto R2 inválido.');
    objects.push({key:decodeURIComponent(raw),size});
  }
  const truncated=xmlTag(xml,'IsTruncated');
  if(!['true','false'].includes(truncated))throw Error('Paginación R2 inválida.');
  const next=truncated==='true'?xmlTag(xml,'NextContinuationToken'):null;
  if(truncated==='true'&&!next)throw Error('Falta token de paginación.');
  return {objects,next};
}
async function inventory(prefix=''){
  const all=[];let next=null;
  for(let i=0;i<100;i++){
    const res=await r2('GET','',{'list-type':'2','encoding-type':'url','max-keys':'1000',...(prefix?{prefix}:{}),...(next?{'continuation-token':next}:{})});
    const page=parsePage(await res.text());all.push(...page.objects);
    if(!page.next)return all;
    if(page.next===next)throw Error('Paginación R2 repetida.');
    next=page.next;
  }
  throw Error('Inventario R2 demasiado grande; no se puede comprobar la cuota.');
}
function safeName(v){return String(v||'').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f<>:"|?*]/g,'').trim().slice(0,145);}
function objectTrack(obj){
  const m=/^audio\/([a-f0-9]{64})-([0-9]{13})-([A-Za-z0-9_-]+)$/.exec(obj.key);
  if(!m)return null;
  const name=Buffer.from(m[3],'base64url').toString('utf8'),mime=MIMES[path.extname(name).toLowerCase()];
  if(!mime||safeName(name)!==name||obj.size<1||obj.size>MAX_BYTES)return null;
  return {id:m[1],name,size:obj.size,mime,added:Number(m[2]),key:obj.key};
}
const visible=t=>({id:t.id,name:t.name,size:t.size,mime:t.mime,added:t.added});
function checkQuota(objects,bytes,limit=quota){return Number.isSafeInteger(bytes)&&bytes>0&&objects.reduce((n,o)=>n+o.size,0)+bytes<=limit;}
let serial=Promise.resolve();
function serialize(work){const result=serial.then(work);serial=result.catch(()=>{});return result;}
async function upload(req,res,url,reply){
  const length=Number(req.headers['content-length']),name=safeName(url.searchParams.get('name')),mime=MIMES[path.extname(name).toLowerCase()];
  if(!Number.isSafeInteger(length)||length<1||length>MAX_BYTES)return reply(res,413,{error:'Archivo vacío o mayor de 20 MB.'});
  if(!mime)return reply(res,415,{error:'Formato de audio no admitido.'});
  return serialize(async()=>{
    const objects=await inventory();
    if(!checkQuota(objects,length))return reply(res,507,{error:'La biblioteca alcanzaría su límite preventivo de almacenamiento.'});
    let received=0;const chunks=[];
    for await(const chunk of req){received+=chunk.length;if(received>length)return reply(res,400,{error:'Tamaño de carga incorrecto.'});chunks.push(chunk);}
    if(received!==length)return reply(res,400,{error:'Carga incompleta.'});
    const body=Buffer.concat(chunks,received),id=hash(body);
    const existing=objects.map(objectTrack).filter(Boolean).find(t=>t.id===id);
    if(existing)return reply(res,200,{ok:true,skipped:true,track:visible(existing)});
    const added=Date.now(),key='audio/'+id+'-'+added+'-'+Buffer.from(name).toString('base64url');
    const result=await r2('PUT',key,{},body,{'content-type':mime,'if-none-match':'*'});await result.body?.cancel();
    return reply(res,201,{ok:true,track:{id,name,size:length,mime,added}});
  });
}
async function deleteTrack(req,res,id,reply){
  if(req.headers['x-woodstock-confirm-delete']!=='1')return reply(res,400,{error:'Se requiere confirmar la eliminación compartida.'});
  return serialize(async()=>{
    const objects=await inventory(),matches=objects.map(objectTrack).filter(Boolean).filter(t=>t.id===id);
    const meta='metadata/'+id+'.json';
    if(objects.some(o=>o.key===meta)){const r=await r2('DELETE',meta);await r.body?.cancel();}
    for(const track of matches){const r=await r2('DELETE',track.key);await r.body?.cancel();}
    return reply(res,200,{ok:true,id,deleted:matches.length});
  });
}
async function findAudioTrack(id){
  if(!/^[a-f0-9]{64}$/.test(id))return null;
  const objects=await inventory('audio/'+id+'-');
  return objects.map(objectTrack).filter(Boolean).find(t=>t.id===id)||null;
}
async function download(res,id,reply){
  const track=await findAudioTrack(id);
  if(!track)return reply(res,404,{error:'No encontré el audio en Woodstock R2.'});
  const response=await r2('GET',track.key);
  if(Number(response.headers.get('content-length'))!==track.size||!response.body){await response.body?.cancel();return reply(res,502,{error:'El tamaño del audio no coincide.'});}
  res.writeHead(200,{'Content-Type':track.mime,'Content-Length':track.size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  await pipeline(Readable.fromWeb(response.body),res);
}
function byteRange(value,size){
  if(value===undefined)return null;
  const m=/^bytes=(\d*)-(\d*)$/.exec(String(value));
  if(!m||(!m[1]&&!m[2]))return false;
  const first=m[1]?Number(m[1]):null,last=m[2]?Number(m[2]):null;
  if((first!==null&&!Number.isSafeInteger(first))||(last!==null&&!Number.isSafeInteger(last)))return false;
  const start=first===null?Math.max(0,size-last):first,end=first===null?size-1:last===null?size-1:Math.min(last,size-1);
  if(start<0||start>=size||end<start)return false;
  return {start,end};
}
async function streamAudio(req,res,id,reply){
  const track=await findAudioTrack(id);
  if(!track)return reply(res,404,{error:'No encontré el audio.'});
  const range=byteRange(req.headers.range,track.size);
  const headers={'Content-Type':track.mime,'Accept-Ranges':'bytes','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
  if(range===false){res.writeHead(416,{...headers,'Content-Range':'bytes */'+track.size});return res.end();}
  const length=range?range.end-range.start+1:track.size;
  if(range)headers['Content-Range']='bytes '+range.start+'-'+range.end+'/'+track.size;
  headers['Content-Length']=length;
  if(req.method==='HEAD'){res.writeHead(range?206:200,headers);return res.end();}
  const response=await r2('GET',track.key,{},Buffer.alloc(0),range?{range:'bytes='+range.start+'-'+range.end}:{});
  if(response.status!==(range?206:200)||Number(response.headers.get('content-length'))!==length||!response.body||(range&&response.headers.get('content-range')!==headers['Content-Range'])){
    await response.body?.cancel();return reply(res,502,{error:'Respuesta de audio no válida.'});
  }
  res.writeHead(range?206:200,headers);
  await pipeline(Readable.fromWeb(response.body),res);
}
function cleanStudioAnalysis(v){
  const range=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
  if(!v||v.version!==2||!range(v.duration,0.001,360)||!range(v.peakDb,-160,24)||!(v.lufs===null||range(v.lufs,-70,30))||!(v.bpm===null||Number.isInteger(v.bpm)&&range(v.bpm,60,200))||!Number.isInteger(v.bpmConfidence)||!range(v.bpmConfidence,0,100)||!(v.key===null||typeof v.key==='string'&&/^(Do|Re|Mi|Fa|Sol|La|Si)\u266f? (mayor|menor) \(estimada\)$/.test(v.key))||!Number.isInteger(v.energy)||!range(v.energy,0,100)||!Array.isArray(v.eq)||v.eq.length!==5||!v.eq.every(x=>range(x,-3,3))||!v.edges||!range(v.edges.introQuiet,0,12)||!range(v.edges.outroQuiet,0,12)||typeof v.edges.audible!=='boolean')return null;
  return {version:2,duration:v.duration,peakDb:v.peakDb,lufs:v.lufs,bpm:v.bpm,bpmConfidence:v.bpmConfidence,key:v.key,energy:v.energy,eq:v.eq.slice(),edges:{introQuiet:v.edges.introQuiet,outroQuiet:v.edges.outroQuiet,audible:v.edges.audible}};
}
function sanitizeMetadata(data){
  if(!data||typeof data!=='object'||Array.isArray(data))return null;
  const clean=(v,n)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,n):'';
  const result={};
  for(const key of ['title','artist','album','genre','year','source'])if(data[key])result[key]=clean(data[key],180);
  const validId=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
  for(const key of ['recordingId','releaseId','acousticId'])if(validId(data[key]))result[key]=data[key];
  if(Number.isFinite(data.acousticScore)&&data.acousticScore>=0&&data.acousticScore<=1)result.acousticScore=data.acousticScore;
  if(typeof data.fingerprint==='string'&&/^[A-Za-z0-9_+/=-]{16,24000}$/.test(data.fingerprint))result.fingerprint=data.fingerprint;
  if(typeof data.catalogId==='string'&&/^\d{1,20}$/.test(data.catalogId))result.catalogId=data.catalogId;
  if(result.releaseId)result.coverReference='https://coverartarchive.org/release/'+result.releaseId+'/front-250';
  const artwork=require('./woodstock-identify').validArtwork(data.catalogArtwork);if(artwork)result.catalogArtwork=artwork;
  if(Array.isArray(data.composers))result.composers=data.composers.slice(0,20).map(x=>clean(x,180)).filter(Boolean);
  if(Array.isArray(data.credits))result.credits=data.credits.slice(0,30).filter(x=>x&&['writer','composer','lyricist','producer'].includes(x.role)&&typeof x.source==='string'&&/^https:\/\/(?:musicbrainz\.org\/(?:work|recording)\/[a-f0-9-]{36}|www\.wikidata\.org\/wiki\/Q\d+)$/.test(x.source)&&clean(x.name,180)).map(x=>({role:x.role,name:clean(x.name,180),source:x.source}));
  if(Number.isFinite(data.duration)&&data.duration>0&&data.duration<=3600)result.duration=data.duration;
  if(Number.isSafeInteger(data.lyricsId)&&data.lyricsId>0)result.lyricsId=data.lyricsId;
  if(typeof data.lyricsAvailable==='boolean')result.lyricsAvailable=data.lyricsAvailable;
  if(typeof data.instrumental==='boolean')result.instrumental=data.instrumental;
  if(typeof data.lyrics==='string'&&data.lyrics.length<=200000)result.lyrics=data.lyrics;
  const studio=cleanStudioAnalysis(data.studioAnalysis);if(studio)result.studioAnalysis=studio;
  return result;
}
async function metadata(req,res,id,reply){
  const key='metadata/'+id+'.json';
  if(req.method==='GET'){
    try{const r=await r2('GET',key);if(Number(r.headers.get('content-length'))>900000){await r.body?.cancel();throw Error('metadata too large');}return reply(res,200,sanitizeMetadata(await r.json())||{});}
    catch(e){if(e.upstream===404)return reply(res,200,{});throw e;}
  }
  if(req.method!=='PUT')return false;
  const chunks=[];let bytes=0;
  for await(const chunk of req){bytes+=chunk.length;if(bytes>900000)return reply(res,413,{error:'Metadatos demasiado grandes.'});chunks.push(chunk);}
  let data;try{const raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));data=Object.hasOwn(raw,'studioAnalysis')&&!cleanStudioAnalysis(raw.studioAnalysis)?null:sanitizeMetadata(raw);}catch{}
  if(!data)return reply(res,400,{error:'Metadatos no válidos.'});
  return serialize(async()=>{
    const all=await inventory();
    if(!all.map(objectTrack).filter(Boolean).some(t=>t.id===id))return reply(res,404,{error:'No encontré el audio asociado.'});
    let previous={};
    if(all.some(o=>o.key===key)){const old=await r2('GET',key);previous=sanitizeMetadata(await old.json())||{};}
    const merged={...previous,...data};
    const payload=Buffer.from(JSON.stringify(merged));
    if(!checkQuota(all.filter(o=>o.key!==key),payload.length))return reply(res,507,{error:'Límite de almacenamiento alcanzado.'});
    const r=await r2('PUT',key,{},payload,{'content-type':'application/json'});await r.body?.cancel();
    return reply(res,200,{ok:true});
  });
}
// Private, versioned listening state. No credentials or audio are accepted.
const CONNECT_KEY='private/connect-v1.json',CONNECT_LIMIT=900000;
const connectHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const connectIds=v=>Array.isArray(v)&&v.length<=500&&v.every(connectHash);
function sanitizeConnectEntry(key,value){
  if(typeof key!=='string')return undefined;
  if(/^fav:[a-f0-9]{64}$/.test(key))return typeof value==='boolean'?value:undefined;
  if(/^list:[a-zA-Z0-9_-]{1,100}$/.test(key)){
    if(value===null)return null;
    if(!value||typeof value.name!=='string'||!value.name.trim()||value.name.length>120||!connectIds(value.ids))return undefined;
    return {name:value.name.trim(),ids:[...new Set(value.ids)]};
  }
  if(/^lyric:[a-f0-9]{64}$/.test(key)){
    if(!value||typeof value.signature!=='string'||!/^[a-f0-9]{1,8}:\d{1,6}$/.test(value.signature)||!Number.isFinite(value.delay)||Math.abs(value.delay)>30)return undefined;
    const times=value.times;
    if(times!==null&&(!Array.isArray(times)||times.length>180||!times.length||!times.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=3600&&(i===0||v>=times[i-1]))))return undefined;
    return {signature:value.signature,delay:value.delay,times:times===null?null:times.slice()};
  }
  if(key==='queue')return connectIds(value)?value.slice():undefined;
  if(key==='resume')return value&&connectHash(value.id)&&Number.isFinite(value.position)&&value.position>=0&&value.position<=3600?{id:value.id,position:Math.round(value.position*10)/10}:undefined;
  if(key==='pref:shuffle'||key==='pref:silence')return typeof value==='boolean'?value:undefined;
  if(key==='pref:repeat')return ['off','all','one'].includes(value)?value:undefined;
  if(key==='pref:rate')return [.75,.9,1,1.1,1.25,1.5,2].includes(value)?value:undefined;
  if(key==='pref:crossfade')return Number.isFinite(value)&&value>=0&&value<=12?value:undefined;
  if(key==='pref:eq')return Array.isArray(value)&&value.length===5&&value.every(v=>Number.isFinite(v)&&v>=-12&&v<=12)?value.slice():undefined;
  return undefined;
}
function mergeConnectEntries(entries,ops){
  const next={...entries},conflicts=[];let changed=false;
  for(const op of ops){
    const value=sanitizeConnectEntry(op.key,op.value),old=next[op.key];
    if(value===undefined||!Number.isSafeInteger(op.base)||op.base<0)throw Error('Invalid connect operation');
    if(old&&JSON.stringify(old.value)===JSON.stringify(value))continue;
    if((old?.version||0)!==op.base){conflicts.push(op.key);continue;}
    next[op.key]={version:(old?.version||0)+1,value};changed=true;
  }
  return {entries:next,conflicts,changed};
}
async function readConnectState(){
  try{
    const r=await r2('GET',CONNECT_KEY);
    if(Number(r.headers.get('content-length'))>CONNECT_LIMIT){await r.body?.cancel();throw Error('Connect state too large');}
    const raw=await r.text();if(Buffer.byteLength(raw)>CONNECT_LIMIT)throw Error('Connect state too large');
    const data=JSON.parse(raw),entries=data.entries;
    if(!entries||typeof entries!=='object'||Array.isArray(entries)||Object.keys(entries).length>5000)throw Error('Invalid connect state');
    for(const [key,item] of Object.entries(entries))if(!item||!Number.isSafeInteger(item.version)||item.version<1||sanitizeConnectEntry(key,item.value)===undefined)throw Error('Invalid connect state');
    const etag=r.headers.get('etag');if(!etag)throw Error('Missing connect ETag');
    return {entries,etag};
  }catch(error){if(error.upstream===404)return {entries:{},etag:null};throw error;}
}
async function connectState(req,res,reply){
  if(req.method==='GET'){const state=await readConnectState();return reply(res,200,{entries:state.entries,conflicts:[]});}
  const chunks=[];let bytes=0;
  for await(const chunk of req){bytes+=chunk.length;if(bytes>CONNECT_LIMIT)return reply(res,413,{error:'Estado demasiado grande.'});chunks.push(chunk);}
  let ops;try{ops=JSON.parse(Buffer.concat(chunks).toString('utf8')).ops;}catch{}
  if(!Array.isArray(ops)||!ops.length||ops.length>100||ops.some(op=>!op||sanitizeConnectEntry(op.key,op.value)===undefined||!Number.isSafeInteger(op.base)||op.base<0)||new Set(ops.map(op=>op.key)).size!==ops.length)return reply(res,400,{error:'Cambios de sincronización no válidos.'});
  return serialize(async()=>{
    const old=await readConnectState(),merged=mergeConnectEntries(old.entries,ops);
    if(merged.changed){
      const payload=Buffer.from(JSON.stringify({entries:merged.entries}));
      if(payload.length>CONNECT_LIMIT||Object.keys(merged.entries).length>5000)return reply(res,507,{error:'Límite del estado compartido.'});
      const all=await inventory();
      if(!checkQuota(all.filter(o=>o.key!==CONNECT_KEY),payload.length))return reply(res,507,{error:'Límite de almacenamiento alcanzado.'});
      try{const r=await r2('PUT',CONNECT_KEY,{},payload,{'content-type':'application/json',...(old.etag?{'if-match':old.etag}:{'if-none-match':'*'})});await r.body?.cancel();}
      catch(error){if(error.upstream===412||error.upstream===409)return reply(res,409,{error:'Otro dispositivo actualizó el estado; reintenta.'});throw error;}
    }
    return reply(res,200,{entries:merged.entries,conflicts:merged.conflicts});
  });
}
async function handle(req,res,url,reply){
  if(!enabled)return reply(res,503,{error:'El almacén Woodstock R2 aún no está configurado.'});
  try{
    if(url.pathname==='/api/sonora/r2/connect'&&['GET','POST'].includes(req.method))return await connectState(req,res,reply);
    if(url.pathname==='/api/sonora/r2/usage'&&req.method==='GET'){
      const objects=await inventory();return reply(res,200,{bytes:objects.reduce((n,o)=>n+o.size,0),limit:quota,tracks:objects.map(objectTrack).filter(Boolean).length});
    }
    if(url.pathname==='/api/sonora/r2/tracks'&&req.method==='GET')return reply(res,200,(await inventory()).map(objectTrack).filter(Boolean).sort((a,b)=>a.added-b.added).map(visible));
    if(url.pathname==='/api/sonora/r2/tracks'&&req.method==='POST')return await upload(req,res,url,reply);
    const deletion=/^\/api\/sonora\/r2\/tracks\/([a-f0-9]{64})$/.exec(url.pathname);
    if(deletion&&req.method==='DELETE')return await deleteTrack(req,res,deletion[1],reply);
    const meta=/^\/api\/sonora\/r2\/tracks\/([a-f0-9]{64})\/metadata$/.exec(url.pathname);
    if(meta&&['GET','PUT'].includes(req.method))return await metadata(req,res,meta[1],reply);
    const stream=/^\/api\/sonora\/r2\/stream\/([a-f0-9]{64})$/.exec(url.pathname);
    if(stream&&['GET','HEAD'].includes(req.method))return await streamAudio(req,res,stream[1],reply);
    const m=/^\/api\/sonora\/r2\/tracks\/([a-f0-9]{64})\/audio$/.exec(url.pathname);
    if(m&&req.method==='GET')return await download(res,m[1],reply);
    return false;
  }catch(error){return reply(res,502,{error:error.upstream?'El almacén R2 rechazó la operación (HTTP '+error.upstream+'). Revisa los permisos.':'No se pudo completar la operación en Woodstock R2.'});}
}
let health={verified:false};
async function verify(){
  if(!enabled)return health;
  try{await inventory();health={verified:true};console.info('[Woodstock R2] Inventario privado verificado.');}
  catch(e){health={verified:false};console.warn('[Woodstock R2] No se pudo verificar el inventario'+(e.upstream?' (HTTP '+e.upstream+')':'')+'.');}
  return health;
}

// Fixed, server-only object. Never exposed through audio/metadata routes.
const LINK_OBJECT='private/acoustid-link.v1';
function linkCipherKey(){
  const token=process.env.SONORA_LIBRARY_TOKEN||'';
  if(token.length<16||!secret)throw Error('Private store unavailable');
  return crypto.createHash('sha256').update('woodstock-acoustid-v1\0'+secret+'\0'+token).digest();
}
function sealLink(record,key=linkCipherKey()){
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(LINK_OBJECT));
  const body=Buffer.concat([cipher.update(JSON.stringify(record),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
function openLink(body,key=linkCipherKey()){
  if(body.length<29||body.length>4096)throw Error('Invalid credential record');
  const cipher=crypto.createDecipheriv('aes-256-gcm',key,body.subarray(0,12));
  cipher.setAAD(Buffer.from(LINK_OBJECT));cipher.setAuthTag(body.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(body.subarray(28)),cipher.final()]).toString('utf8'));
}
async function readAcoustidLink(){
  try{const res=await r2('GET',LINK_OBJECT);if(Number(res.headers.get('content-length'))>4096){await res.body?.cancel();throw Error('Invalid credential record');}return openLink(Buffer.from(await res.arrayBuffer()));}
  catch(e){if(e.upstream===404)return null;throw e;}
}
async function writeAcoustidLink(record){
  const payload=sealLink(record);
  return serialize(async()=>{
    const all=await inventory();
    if(!checkQuota(all.filter(o=>o.key!==LINK_OBJECT),payload.length))throw Error('Private storage full');
    const res=await r2('PUT',LINK_OBJECT,{},payload,{'content-type':'application/octet-stream'});await res.body?.cancel();
  });
}

module.exports={sanitizeConnectEntry,mergeConnectEntries,byteRange,readAcoustidLink,writeAcoustidLink,sealLink,openLink,enabled,quota,MAX_BYTES,handle,verify,health:()=>health,sign,parsePage,objectTrack,checkQuota,safeName,sanitizeMetadata};
