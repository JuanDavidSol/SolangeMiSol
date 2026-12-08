'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const app=(process.env.WOODSTOCK_ACOUSTID_APP_KEY||'').trim();
const manualUser=(process.env.WOODSTOCK_ACOUSTID_USER_KEY||'').trim();
const enabled=Boolean(app);
const store=require('./woodstock-r2');
const engineRoot=path.resolve(__dirname,'../node_modules/rusty-chromaprint-wasm/dist');
const files={'rusty_chromaprint_wasm_bg.js':'text/javascript; charset=utf-8','rusty_chromaprint_wasm_bg.wasm':'application/wasm'};
const engineReady=()=>Object.keys(files).every(name=>fs.existsSync(path.join(engineRoot,name)));
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const clean=v=>String(v||'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,180);
function validFingerprint(data){return data&&typeof data.fingerprint==='string'&&/^[A-Za-z0-9_+/=-]{16,24000}$/.test(data.fingerprint)&&Number.isInteger(data.duration)&&data.duration>=10&&data.duration<=3600;}
function acousticCandidates(data,duration){
  const rows=[];
  for(const result of Array.isArray(data?.results)?data.results:[]){
    if(!uuid(result.id)||!Number.isFinite(result.score)||result.score<0.75||result.score>1)continue;
    for(const recording of Array.isArray(result.recordings)?result.recordings:[]){
      const title=clean(recording.title),artist=clean((recording.artists||[]).map(a=>a.name).filter(Boolean).join(' & '));
      if(!uuid(recording.id)||!title||!artist||!Number.isFinite(recording.duration)||Math.abs(recording.duration-duration)>12)continue;
      rows.push({title,artist,recordingId:recording.id,acousticId:result.id,acousticScore:result.score,duration:recording.duration,source:'AcoustID',composers:[]});
    }
  }
  rows.sort((a,b)=>b.acousticScore-a.acousticScore||Math.abs(a.duration-duration)-Math.abs(b.duration-duration));
  return [...new Map(rows.slice().reverse().map(r=>[r.recordingId,r])).values()].sort((a,b)=>b.acousticScore-a.acousticScore||Math.abs(a.duration-duration)-Math.abs(b.duration-duration));
}
function selectAcoustic(data,duration){
  const rows=acousticCandidates(data,duration);
  if(!rows.length)return {status:'unconfirmed',reason:Array.isArray(data?.results)&&data.results.length?'no-compatible-recording':'no-fingerprint-match'};
  const top=rows[0],close=rows.filter(r=>top.acousticScore-r.acousticScore<=0.15+Number.EPSILON);
  const groups=new Set(close.map(r=>norm(r.title)+'|'+norm(r.artist)));
  if(top.acousticScore<0.90||groups.size!==1)return {status:'choices',reason:groups.size!==1?'ambiguous-recording':'low-score',candidates:rows.slice(0,8)};
  // Identical song identity may have several MusicBrainz recordings. Do not choose a particular release arbitrarily.
  if(close.length>1){const {recordingId,...identity}=top;return {status:'matched',metadata:identity};}
  return {status:'matched',metadata:top};
}
const validKey=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(v);
const states=new Set(['pending','approved','declined','expired','revoked','unknown']);
let cachedLink,cacheUntil=0,linkChain=Promise.resolve();
async function readLink(){
  if(Date.now()<cacheUntil)return cachedLink;
  cachedLink=store.enabled?await store.readAcoustidLink():null;
  cacheUntil=Date.now()+5000;return cachedLink;
}
async function saveLink(record){
  await store.writeAcoustidLink(record);cachedLink=record;cacheUntil=Date.now()+5000;
}
let apiChain=Promise.resolve(),lastRequest=0;
function provider(route,params={},user=''){
  const task=apiChain.then(async()=>{
    const pause=Math.max(0,400-(Date.now()-lastRequest));if(pause)await new Promise(r=>setTimeout(r,pause));lastRequest=Date.now();
    const res=await fetch('https://api.acoustid.org/v2/'+route,{method:'POST',redirect:'error',headers:{'Acoustid-App-Key':app,...(user?{'Acoustid-User-Key':user}:{}),'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:new URLSearchParams(params),signal:AbortSignal.timeout(12000)});
    const data=await res.json().catch(()=>null);
    if(!res.ok||data?.status!=='ok')throw Object.assign(Error('AcoustID no disponible'),{code:Number(data?.error?.code)||res.status});
    return data;
  });
  apiChain=task.catch(()=>{});return task;
}
function safeLink(record){
  const out={state:record?.state||'unknown'};
  if(out.state==='pending'){
    if(Date.parse(record.expires)<=Date.now())return {state:'expired'};
    return {...out,code:record.code,url:record.url,expires:record.expires};
  }
  return out;
}
function parseLink(data){
  const u=data?.user,link=u?.link,expires=Date.parse(link?.expires);
  if(!validKey(u?.apikey)||!Number.isFinite(expires)||expires<=Date.now()||!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(link?.code||''))throw Error('Invalid link response');
  const url=new URL(link.url);
  if(url.origin!=='https://acoustid.org'||url.pathname!=='/link'||url.searchParams.get('code')!==link.code||url.username||url.password)throw Error('Invalid link URL');
  return {key:u.apikey,state:'pending',code:link.code,url:url.href,expires:link.expires};
}
async function linkStatus(){
  const record=await readLink();
  if(!record?.key)return {state:record?.state||'unknown'};
  if(record.state==='pending'&&Date.parse(record.expires)<=Date.now()){
    await saveLink({state:'expired'});return {state:'expired'};
  }
  const data=await provider('user/link_status',{},record.key);
  const state=data.key?.state;
  if(!states.has(state))throw Error('Unknown link state');
  if(state!==record.state)await saveLink(['approved','pending'].includes(state)?{...record,state}:{state});
  return safeLink({...record,state});
}
async function handleLink(req,res,url,reply){
  if(!enabled||!store.enabled)return reply(res,503,{error:'Vinculación no configurada.'});
  const task=linkChain.then(async()=>{
    if(req.method==='GET')return reply(res,200,await linkStatus());
    if(req.method!=='POST')return reply(res,405,{error:'Método no permitido.'});
    const current=await linkStatus();
    if(['pending','approved'].includes(current.state))return reply(res,200,current);
    const data=await provider('user/request_link',{device:'Woodstock Music'});
    const record=parseLink(data);
    await saveLink(record);
    return reply(res,200,safeLink(record));
  });
  linkChain=task.catch(()=>{});
  try{return await task;}catch(e){return reply(res,503,{error:'No se pudo vincular con AcoustID.',code:Number(e.code)||0});}
}
async function activeUser(){
  const record=await readLink();
  if(record?.state==='approved'&&validKey(record.key))return record.key;
  // Do not reuse a known revoked or expired linked identity.
  return manualUser;
}
let chain=Promise.resolve(),last=0,pending=0;
const lookupCache=new Map(),lookupInflight=new Map();
const fingerprintKey=(data,user)=>crypto.createHash('sha256').update(user+'\0'+data.duration+'\0'+data.fingerprint).digest('hex');
function cacheResult(key,value){if(!['matched','choices','unconfirmed'].includes(value.status))return;if(lookupCache.size>=300)lookupCache.delete(lookupCache.keys().next().value);lookupCache.set(key,{value,expires:Date.now()+(value.status==='matched'?86400000:600000)});}
const retryableHttp=s=>s===429||[500,502,503,504].includes(s);
async function lookup(data){
  if(!enabled)return {status:'not-configured'};
  if(!validFingerprint(data))return {status:'invalid'};
  let user;try{user=await activeUser();}catch{return {status:'unavailable',reason:'private-store'};}
  if(!user)return {status:'link-required'};
  const key=fingerprintKey(data,user),cached=lookupCache.get(key);
  if(cached&&cached.expires>Date.now())return {...cached.value,cached:true};
  if(lookupInflight.has(key))return lookupInflight.get(key);
  if(pending>=10)return {status:'busy',reason:'queue-full'};
  pending++;
  const task=chain.then(async()=>{
    const pause=Math.max(0,400-(Date.now()-last));if(pause)await new Promise(r=>setTimeout(r,pause));last=Date.now();
    const request=async(legacy=false)=>{
      const body=new URLSearchParams({format:'json',meta:'recordings',duration:String(data.duration),fingerprint:data.fingerprint});
      if(legacy){body.set('client',app);body.set('user',user);}
      const res=await fetch('https://api.acoustid.org/v2/lookup',{method:'POST',redirect:'error',headers:{...(!legacy?{'Acoustid-App-Key':app,'Acoustid-User-Key':user}:{}),'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body,signal:AbortSignal.timeout(20000)});
      const result=await res.json().catch(()=>null);
      return {httpStatus:res.status,ok:res.ok,result};
    };
    let response;try{response=await request();}catch{await new Promise(r=>setTimeout(r,1200));response=await request();}
    if(retryableHttp(response.httpStatus)&&response.httpStatus!==429){await new Promise(r=>setTimeout(r,1200));response=await request();}
    // Some deployments still accept only the documented legacy POST fields.
    // Never send secrets in the URL or log a provider error body.
    if(response.httpStatus===400&&[0,2,3,4,20,21].includes(Number(response.result?.error?.code)||0)){
      await new Promise(r=>setTimeout(r,400));
      response=await request(true);
    }
    const result=response.result;
    if(result?.status==='error')return {status:'provider-error',code:Number(result.error?.code)||0,httpStatus:response.httpStatus,reason:[4,6,20,21].includes(Number(result.error?.code))?'authorization':'provider'};
    if(!response.ok||result?.status!=='ok')return {status:'unavailable',httpStatus:response.httpStatus};
    const selected=selectAcoustic(result,data.duration);
    if(selected.status==='matched'){
      const enrich=require('./woodstock-identify');
      try{selected.metadata=await enrich.enrichAcoustic(selected.metadata,data.duration);}catch{}
      selected.metadata.fingerprint=data.fingerprint;
    }
    if(selected.status==='choices'){try{selected.candidates=await require('./woodstock-identify').compareAcousticCatalog(selected.candidates,data.duration);}catch{}selected.candidates=selected.candidates.map(candidate=>({...candidate,fingerprint:data.fingerprint}));}
    cacheResult(key,selected);return selected;
  }).catch(()=>({status:'unavailable',reason:'network'})).finally(()=>{pending--;lookupInflight.delete(key);});
  lookupInflight.set(key,task);chain=task.catch(()=>{});return task;
}
function serveEngine(req,res,url,reply){
  const name=url.pathname.split('/').pop();
  if(!Object.hasOwn(files,name)||req.method!=='GET')return reply(res,404,{error:'No encontrado.'});
  try{
    const body=fs.readFileSync(path.join(engineRoot,name));
    res.writeHead(200,{'Content-Type':files[name],'Content-Length':body.length,'Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});
    res.end(body);
  }catch{return reply(res,503,{error:'Motor acústico no disponible.'});}
}
async function handle(req,res,url,reply){
  if(req.method!=='POST')return reply(res,405,{error:'Método no permitido.'});
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>32000)return reply(res,413,{error:'Huella demasiado grande.'});chunks.push(chunk);}
  let data;try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply(res,400,{error:'Huella no válida.'});}
  if(!validFingerprint(data))return reply(res,400,{error:'Huella no válida.'});
  return reply(res,200,await lookup(data));
}
module.exports={enabled,engineReady,serveEngine,handle,handleLink,validFingerprint,selectAcoustic,lookup,parseLink,safeLink};
