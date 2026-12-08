'use strict';
const fs=require('node:fs');
const path=require('node:path');
const app=(process.env.WOODSTOCK_ACOUSTID_APP_KEY||'').trim();
const user=(process.env.WOODSTOCK_ACOUSTID_USER_KEY||'').trim();
const enabled=Boolean(app&&user);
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
  if(!rows.length)return {status:'unconfirmed'};
  const top=rows[0],close=rows.filter(r=>top.acousticScore-r.acousticScore<0.08);
  const groups=new Set(close.map(r=>norm(r.title)+'|'+norm(r.artist)));
  if(top.acousticScore<0.90||groups.size!==1)return {status:'choices',candidates:rows.slice(0,8)};
  // Identical song identity may have several MusicBrainz recordings. Do not choose a particular release arbitrarily.
  if(close.length>1){const {recordingId,...identity}=top;return {status:'matched',metadata:identity};}
  return {status:'matched',metadata:top};
}
let chain=Promise.resolve(),last=0,pending=0;
async function lookup(data){
  if(!enabled)return {status:'not-configured'};
  if(!validFingerprint(data))return {status:'invalid'};
  if(pending>=10)return {status:'busy'};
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
    let response=await request();
    // Some deployments still accept only the documented legacy POST fields.
    // Never send secrets in the URL or log a provider error body.
    if(response.httpStatus===400&&[0,2,3,4,20,21].includes(Number(response.result?.error?.code)||0)){
      await new Promise(r=>setTimeout(r,400));
      response=await request(true);
    }
    const result=response.result;
    if(result?.status==='error')return {status:'provider-error',code:Number(result.error?.code)||0,httpStatus:response.httpStatus};
    if(!response.ok||result?.status!=='ok')return {status:'unavailable',httpStatus:response.httpStatus};
    const selected=selectAcoustic(result,data.duration);
    if(selected.status==='matched'){
      const enrich=require('./woodstock-identify');
      try{selected.metadata=await enrich.enrichAcoustic(selected.metadata,data.duration);}catch{}
      selected.metadata.fingerprint=data.fingerprint;
    }
    return selected;
  }).catch(()=>({status:'unavailable'})).finally(()=>pending--);
  chain=task.catch(()=>{});return task;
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
module.exports={enabled,engineReady,serveEngine,handle,validFingerprint,selectAcoustic,lookup};
