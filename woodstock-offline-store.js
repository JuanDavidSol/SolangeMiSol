'use strict';
// Only common audio bytes, filenames and hashes. Never account/profile/history data.
window.WoodstockOffline=(()=>{
  const validId=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
  function open(){return new Promise((resolve,reject)=>{const r=indexedDB.open('woodstock-shared-offline-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('audio',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('Almacenamiento bloqueado'));});}
  async function transaction(mode,fn){const db=await open();try{return await new Promise((resolve,reject)=>{const t=db.transaction('audio',mode),r=fn(t.objectStore('audio'));t.oncomplete=()=>resolve(r.result);t.onerror=t.onabort=()=>reject(t.error||Error('Almacenamiento no disponible'));});}finally{db.close();}}
  const valid=r=>r&&validId(r.id)&&typeof r.name==='string'&&r.name.length<=180&&r.blob instanceof Blob&&r.blob.size>0&&r.blob.size<=20*1024*1024;
  async function save(id,name,blob){const row={id,name:String(name).slice(0,180),blob};if(!valid(row))throw Error('Archivo no válido');const bytes=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());if(Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')!==id)throw Error('Huella de archivo incorrecta');await transaction('readwrite',s=>s.put(row));return row;}
  async function list(){return (await transaction('readonly',s=>s.getAll())).filter(valid);}
  async function clear(){await transaction('readwrite',s=>s.clear());}
  // Display-only fields are already public on the online selector. No tokens or account state.
  const profileKey='woodstock-offline-selector-v1';
  const validAvatar=v=>typeof v==='string'&&v.length<=180000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  function cleanProfiles(value){if(!Array.isArray(value))return [];return [1,2].map(slot=>{const p=value.find(x=>x?.slot===slot);return {slot,displayName:typeof p?.displayName==='string'&&p.displayName.trim()?p.displayName.slice(0,32):'Perfil '+slot,avatar:validAvatar(p?.avatar)?p.avatar:null};});}
  function rememberProfiles(value){try{const cleaned=cleanProfiles(value);if(cleaned.length===2)localStorage.setItem(profileKey,JSON.stringify(cleaned));}catch{}}
  function profiles(){try{return cleanProfiles(JSON.parse(localStorage.getItem(profileKey)||'[]'));}catch{return [];}}
  const shellVersion='woodstock-private-static-v4';
  function workerVersion(worker){return new Promise(resolve=>{if(!worker)return resolve(null);const channel=new MessageChannel();const timer=setTimeout(()=>{channel.port1.close();resolve(null)},1200);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data)};try{worker.postMessage('woodstock-shell-version',[channel.port2]);}catch{clearTimeout(timer);channel.port1.close();resolve(null);}});}
  let preparing=null;
  function prepareShell(){if(preparing)return preparing;preparing=(async()=>{
    if(!navigator.serviceWorker)return false;
    const scopes=['/woodstock-private.html','/woodstock-account-preview.html'];
    const regs=await Promise.all(scopes.map(scope=>navigator.serviceWorker.register('/woodstock-private-sw.js?v=4',{scope,updateViaCache:'none'})));
    const deadline=Date.now()+25000;
    while(Date.now()<deadline){
      const versions=await Promise.all(regs.map(r=>workerVersion(r.active)));
      const controller=await workerVersion(navigator.serviceWorker.controller);
      if(versions.every(v=>v===shellVersion)&&controller===shellVersion){
        const cache=await caches.open(shellVersion);
        const files=['/woodstock.html','/woodstock-offline.html','/woodstock-offline-store.js?v=4','/solange-theme.js?v=1','/solange-theme.css?v=2'];
        if((await Promise.all(files.map(p=>cache.match(p)))).every(Boolean))return true;
      }
      await new Promise(r=>setTimeout(r,350));
    }
    return false;
  })().catch(()=>false).finally(()=>{preparing=null});return preparing;}
  return {save,list,clear,rememberProfiles,profiles,prepareShell};
})();