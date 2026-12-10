'use strict';
// Only common audio bytes, filenames and hashes. Never account/profile/history data.
window.WoodstockOffline=(()=>{
  const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
  function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open('woodstock-shared-offline-v1',2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('audio'))r.result.createObjectStore('audio',{keyPath:'id'});if(!r.result.objectStoreNames.contains('metadata'))r.result.createObjectStore('metadata',{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Almacenamiento bloqueado'));});}
  async function transaction(mode,fn,table='audio'){const db=await open();try{return await new Promise((resolve,reject)=>{const t=db.transaction(table,mode),r=fn(t.objectStore(table));t.oncomplete=()=>resolve(r.result);t.onerror=t.onabort=()=>reject(t.error||Error('Almacenamiento no disponible'));});}finally{db.close();}}
  const valid=r=>r&&validId(r.id)&&typeof r.name==='string'&&r.name.length<=180&&r.blob instanceof Blob&&r.blob.size>0&&r.blob.size<=20*1024*1024;
  async function save(id,name,blob){const row={id,name:String(name).slice(0,180),blob};if(!valid(row))throw Error('Archivo no válido');const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());if(Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')!==id)throw Error('Huella de archivo incorrecta');await transaction('readwrite',s=>s.put(row));return row;}
  async function list(){return (await transaction('readonly',s=>s.getAll())).filter(valid);}
  async function clear(){await transaction('readwrite',s=>s.clear());await transaction('readwrite',s=>s.clear(),'metadata');}
function cleanStudioAnalysis(v){
  const range=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
  if(!v||v.version!==2||!range(v.duration,0.001,360)||!range(v.peakDb,-160,24)||!(v.lufs===null||range(v.lufs,-70,30))||!(v.bpm===null||Number.isInteger(v.bpm)&&range(v.bpm,60,200))||!Number.isInteger(v.bpmConfidence)||!range(v.bpmConfidence,0,100)||!(v.key===null||typeof v.key==='string'&&/^(Do|Re|Mi|Fa|Sol|La|Si)\u266f? (mayor|menor) \(estimada\)$/.test(v.key))||!Number.isInteger(v.energy)||!range(v.energy,0,100)||!Array.isArray(v.eq)||v.eq.length!==5||!v.eq.every(x=>range(x,-3,3))||!v.edges||!range(v.edges.introQuiet,0,12)||!range(v.edges.outroQuiet,0,12)||typeof v.edges.audible!=='boolean')return null;
  return {version:2,duration:v.duration,peakDb:v.peakDb,lufs:v.lufs,bpm:v.bpm,bpmConfidence:v.bpmConfidence,key:v.key,energy:v.energy,eq:v.eq.slice(),edges:{introQuiet:v.edges.introQuiet,outroQuiet:v.edges.outroQuiet,audible:v.edges.audible}};
}
  function cleanMetadata(value){const d={};if(!value||typeof value!=='object')return d;for(const k of ['title','artist','album','genre','year','source','recordingId','releaseId','catalogId','acousticId','coverReference','catalogArtwork'])if(typeof value[k]==='string'&&value[k].length<=500)d[k]=value[k];if(typeof value.lyrics==='string'&&value.lyrics.length<=200000)d.lyrics=value.lyrics;if(Number.isFinite(value.duration)&&value.duration>0&&value.duration<=3600)d.duration=value.duration;if(Number.isSafeInteger(value.lyricsId)&&value.lyricsId>0)d.lyricsId=value.lyricsId;for(const k of ['lyricsAvailable','instrumental'])if(typeof value[k]==='boolean')d[k]=value[k];const studio=cleanStudioAnalysis(value.studioAnalysis);if(studio)d.studioAnalysis=studio;return d;}
  const validCover=b=>b instanceof Blob&&b.size>0&&b.size<=1000000&&/^image\/(?:jpeg|png|webp|gif)$/i.test(b.type);
  // Merge within one IndexedDB transaction so cover and metadata writes cannot erase each other.
  async function mergeMetadata(id,change){
    const db=await open();try{await new Promise((resolve,reject)=>{
      const tx=db.transaction('metadata','readwrite'),s=tx.objectStore('metadata'),r=s.get(id);
      r.onsuccess=()=>s.put({id,...change(r.result||{})});
      tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('Almacenamiento no disponible'));
    });}finally{db.close();}
  }
  function mergeMetadataRow(old,data,cover){
    return {data:data===undefined?cleanMetadata(old.data):cleanMetadata(data),cover:validCover(cover)?cover:validCover(old.cover)?old.cover:null};
  }
  async function saveMetadata(id,value){if(!validId(id))throw Error('ID no válido');const data=cleanMetadata(value);await mergeMetadata(id,old=>mergeMetadataRow(old,data));return data;}
  async function saveCover(id,cover){if(!validId(id)||!validCover(cover))throw Error('Carátula no válida');await mergeMetadata(id,old=>mergeMetadataRow(old,undefined,cover));}
  async function metadata(){return (await transaction('readonly',s=>s.getAll(),'metadata')).filter(r=>validId(r?.id)).map(r=>({id:r.id,data:{...cleanMetadata(r.data),...(validCover(r.cover)?{offlineCover:r.cover}:{})}}));}
  // Display-only fields are already public on the online selector. No tokens or account state.
  const profileKey='woodstock-offline-selector-v1';
  const validAvatar=v=>typeof v==='string'&&v.length<=180000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  function cleanProfiles(value){if(!Array.isArray(value))return [];return [1,2].map(slot=>{const p=value.find(x=>x?.slot===slot);return {slot,displayName:typeof p?.displayName==='string'&&p.displayName.trim()?p.displayName.slice(0,32):'Perfil '+slot,avatar:validAvatar(p?.avatar)?p.avatar:null};});}
  function rememberProfiles(value){try{const cleaned=cleanProfiles(value);if(cleaned.length===2)localStorage.setItem(profileKey,JSON.stringify(cleaned));}catch{}}
  function profiles(){try{return cleanProfiles(JSON.parse(localStorage.getItem(profileKey)||'[]'));}catch{return [];}}
  const shellVersion='woodstock-private-static-v8';
  function workerVersion(worker){return new Promise(resolve=>{if(!worker)return resolve(null);const channel=new MessageChannel();const timer=setTimeout(()=>{channel.port1.close();resolve(null)},1200);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data)};try{worker.postMessage('woodstock-shell-version',[channel.port2]);}catch{clearTimeout(timer);channel.port1.close();resolve(null);}});}
  let preparing=null;
  function prepareShell(){if(preparing)return preparing;preparing=(async()=>{
    if(!navigator.serviceWorker)return false;
    const scopes=['/woodstock-private.html','/woodstock-account-preview.html','/woodstock.html'];
    const regs=await Promise.all(scopes.map(scope=>navigator.serviceWorker.register('/woodstock-private-sw.js?v=8',{scope,updateViaCache:'none'})));
    const deadline=Date.now()+25000;
    while(Date.now()<deadline){
      const versions=await Promise.all(regs.map(r=>workerVersion(r.active)));
      const controller=await workerVersion(navigator.serviceWorker.controller);
      if(versions.every(v=>v===shellVersion)&&controller===shellVersion){
        const cache=await caches.open(shellVersion);
        const files=['/woodstock-player-shell.html','/woodstock-offline.html','/woodstock-offline-store.js?v=8','/solange-theme.js?v=1','/solange-theme.css?v=2'];
        if((await Promise.all(files.map(p=>cache.match(p)))).every(Boolean))return true;
      }
      await new Promise(r=>setTimeout(r,350));
    }
    return false;
  })().catch(()=>false).finally(()=>{preparing=null});return preparing;}
  return {save,list,clear,rememberProfiles,profiles,prepareShell,saveMetadata,saveCover,metadata};
})();