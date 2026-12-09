'use strict';
const CACHE='woodstock-private-offline-shell-v2',SHELL='/woodstock-offline.html',STORE='/woodstock-offline-store.js';
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll([SHELL,STORE].map(p=>new Request(p,{cache:'reload'})));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('woodstock-private-offline-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin)return;
 if(u.pathname===STORE){e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(STORE)||fetch(e.request);})());return;}
 if(e.request.mode!=='navigate'||!['/woodstock-private.html','/woodstock-account-preview.html'].includes(u.pathname))return;
 // Never cache authenticated page responses or API requests.
 e.respondWith((async()=>{const c=await caches.open(CACHE);if(u.searchParams.get('offline')==='1')return await c.match(SHELL)||Response.error();
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);try{const r=await fetch(e.request,{signal:ctl.signal});if(r.status>=500)return await c.match(SHELL)||r;return r;}catch{return await c.match(SHELL)||Response.error();}finally{clearTimeout(timer);}
 })());
});