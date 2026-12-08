'use strict';
// Separate Supabase datastore; this module is only invoked after library authentication.
const crypto=require('crypto');
const URL_BASE=process.env.WOODSTOCK_MEMORY_URL||'';
const API_KEY=process.env.WOODSTOCK_MEMORY_API_KEY||'';
const STORE_KEY=process.env.WOODSTOCK_MEMORY_STORE_KEY||'';
const enabled=/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(URL_BASE)&&API_KEY.length>20&&STORE_KEY.length===64;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const clean=(v,n=100)=>String(v||'').replace(/[\r\n\t\u0000]/g,' ').trim().slice(0,n);
const count=n=>Number.isSafeInteger(n)&&n>=0?Math.min(n,1000000):0;
const date=n=>Number.isSafeInteger(n)&&n>=0?Math.min(n,Date.now()+86400000):0;
const meta=r=>({title:clean(r?.title),artist:clean(r?.artist),genre:clean(r?.genre)});
function sanitize(input){
  const tracks={};
  for(const [key,r] of Object.entries(input?.tracks||{}).slice(0,350)){
    if(!key.startsWith('file:')||key.length>220||!r||typeof r!=='object')continue;
    tracks[key]={...meta(r),plays:count(r.plays),finished:count(r.finished),skipped:count(r.skipped),last:date(r.last)};
  }
  const recent=(Array.isArray(input?.recent)?input.recent:[]).slice(0,60).filter(r=>r&&typeof r==='object'&&typeof r.key==='string'&&r.key.startsWith('file:')&&r.key.length<=220).map(r=>({...meta(r),key:r.key,at:date(r.at)}));
  const preferences=(Array.isArray(input?.preferences)?input.preferences:[]).filter(p=>typeof p==='string').slice(0,24).map(p=>clean(p,140)).filter(Boolean);
  return {tracks,recent,preferences};
}
function combine(rows){
  const out={tracks:{},recent:[],preferences:[]};
  for(const row of rows){
    const data=sanitize(row.payload?.memory);
    for(const [key,r] of Object.entries(data.tracks)){
      const old=out.tracks[key];
      out.tracks[key]=old?{...(r.last>=old.last?r:old),plays:count(old.plays+r.plays),finished:count(old.finished+r.finished),skipped:count(old.skipped+r.skipped),last:Math.max(old.last,r.last)}:r;
    }
    out.recent.push(...data.recent);
    out.preferences.push(...data.preferences);
  }
  out.tracks=Object.fromEntries(Object.entries(out.tracks).sort((a,b)=>b[1].last-a[1].last).slice(0,350));
  out.recent.sort((a,b)=>b.at-a.at);out.recent=out.recent.slice(0,60);
  out.preferences=[...new Set(out.preferences)].slice(0,24);
  return out;
}
async function api(method,query,body,prefer){
  const response=await fetch(URL_BASE+'/rest/v1/woodstock_memory'+query,{
    method,headers:{apikey:API_KEY,'x-woodstock-store-key':STORE_KEY,'Content-Type':'application/json',...(prefer?{Prefer:prefer}:{})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)throw new Error('Supabase HTTP '+response.status);
  if(response.status===204||response.status===201&&prefer?.includes('return=minimal'))return null;
  const text=await response.text();return text?JSON.parse(text):null;
}
async function read(req){
  let size=0,chunks=[];
  for await(const chunk of req){size+=chunk.length;if(size>250000)throw Object.assign(new Error('Memoria demasiado grande.'),{status:413});chunks.push(chunk);}
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Object.assign(new Error('Datos no válidos.'),{status:400});}
}
let queue=Promise.resolve();
function serial(work){const task=queue.then(work);queue=task.catch(()=>{});return task;}
async function current(){
  const rows=await api('GET','?select=device_id,generation,payload&limit=200');
  const marker=rows.find(r=>r.device_id==='reset');
  if(!marker)throw new Error('No se pudo autenticar el almacenamiento de memoria.');
  return {generation:marker.generation,rows:rows.filter(r=>r.device_id!=='reset'&&r.generation===marker.generation)};
}
function result(state,device){
  const own=state.rows.find(r=>r.device_id===device);
  return {generation:state.generation,own:own?.payload||null,other:combine(state.rows.filter(r=>r.device_id!==device))};
}
async function save(device,generation,payload){
  await api('POST','?on_conflict=device_id',{device_id:device,generation,payload,updated_at:new Date().toISOString()},'resolution=merge-duplicates,return=minimal');
}
async function handle(req,res,url,reply){
  if(!enabled)return reply(res,503,{error:'Almacenamiento de memoria independiente no configurado.'});
  const device=url.searchParams.get('device');
  if(!uuid.test(device||''))return reply(res,400,{error:'Identificador de dispositivo inválido.'});
  try{
    if(req.method==='GET')return reply(res,200,result(await current(),device));
    if(req.method!=='POST')return reply(res,405,{error:'Método no permitido.'});
    const body=await read(req);
    return await serial(async()=>{
      const state=await current();
      if(body?.generation!==state.generation)return reply(res,200,{...result(state,device),reset:true});
      if(body.action==='clear'){
        const generation=crypto.randomUUID();
        await save('reset',generation,{});
        // The new generation immediately prevents stale clients from restoring erased memories.
        await api('DELETE','?device_id=neq.reset&generation=neq.'+generation,undefined,'return=minimal');
        return reply(res,200,{generation,own:null,other:combine([]),reset:true});
      }
      if(body.action!=='sync'||!Number.isSafeInteger(body.revision)||body.revision<0||body.revision>1000000000||!body.memory||typeof body.memory!=='object')return reply(res,400,{error:'Memoria no válida.'});
      const own=state.rows.find(r=>r.device_id===device);
      if(!own&&state.rows.length>=100)return reply(res,409,{error:'Se alcanzó el límite de dispositivos de la memoria.'});
      if(!own||body.revision>(own.payload?.revision||0)){
        const payload={revision:body.revision,memory:sanitize(body.memory)};
        await save(device,state.generation,payload);
        state.rows=state.rows.filter(r=>r.device_id!==device);
        state.rows.push({device_id:device,generation:state.generation,payload});
      }
      return reply(res,200,result(state,device));
    });
  }catch(e){return reply(res,e.status||502,{error:e.status?e.message:'No se pudo sincronizar la memoria. Los datos locales siguen disponibles.'});}
}
let checkUntil=0,checkResult=false;
async function ready(){
  if(!enabled)return false;
  if(Date.now()<checkUntil)return checkResult;
  try{const rows=await api('GET','?select=device_id&device_id=eq.reset&limit=1');checkResult=rows?.[0]?.device_id==='reset';}
  catch{checkResult=false;}
  checkUntil=Date.now()+30000;return checkResult;
}
module.exports={enabled,handle,sanitize,combine,ready};
