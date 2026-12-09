'use strict';
const CACHE='woodstock-private-offline-shell-v3',SELECT='/woodstock-offline.html',PLAYER='/woodstock.html',STORE='/woodstock-offline-store.js';
const CORE=[SELECT,PLAYER,STORE,'/solange-theme.js?v=1','/solange-theme.css?v=2','/woodstock-manifest.json','/woodstock-icon.svg'];
const ASSETS=['/img/personajes/woodstock.png','/img/snoopypq.jpg'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(CORE.map(p=>new Request(p,{cache:'reload'})));await Promise.allSettled(ASSETS.map(p=>c.add(new Request(p,{cache:'reload'}))));await self.skipWaiting();})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('woodstock-private-offline-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})()));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),key=u.pathname+u.search;if(e.request.method!=='GET'||u.origin!==self.location.origin)return;
 if(e.request.mode!=='navigate'&&[...CORE,...ASSETS].includes(key)){e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(key)||fetch(e.request);})());return;}
 if(e.request.mode!=='navigate'||!['/woodstock-private.html','/woodstock-account-preview.html'].includes(u.pathname))return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);
 // New Response retains requested navigation URL and scope, rather than adopting cached source URL.
 async function fallback(){const usePlayer=u.pathname==='/woodstock-private.html'&&u.searchParams.get('offline')==='1'&&['1','2'].includes(u.searchParams.get('slot'));const saved=await c.match(usePlayer?PLAYER:SELECT);if(!saved)return Response.error();return new Response(await saved.text(),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});}
 if(u.searchParams.get('offline')==='1'||self.navigator.onLine===false)return fallback();
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);try{const r=await fetch(e.request,{signal:ctl.signal});if(r.status>=500)return fallback();return r;}catch{return fallback();}finally{clearTimeout(timer);}
 })());
});