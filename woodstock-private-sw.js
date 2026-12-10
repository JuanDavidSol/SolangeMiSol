'use strict';
const CACHE='woodstock-private-static-v10',SELECT='/woodstock-offline.html',PLAYER='/woodstock-player-shell.html',STORE='/woodstock-offline-store.js?v=10';
const CORE=[SELECT,PLAYER,STORE,'/solange-theme.js?v=1','/solange-theme.css?v=2','/woodstock-manifest.json','/woodstock-icon.svg'];
const ASSETS=['/img/personajes/woodstock.png','/img/snoopypq.jpg'];
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(CORE.map(p=>new Request(p,{cache:'reload'})));await Promise.allSettled(ASSETS.map(p=>c.add(new Request(p,{cache:'reload'}))));await self.skipWaiting();})()));
// Both registrations share this immutable shell. Never delete another worker's cache during an update.
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{if(e.data==='woodstock-shell-version')e.ports[0]?.postMessage(CACHE);});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url),key=u.pathname+u.search;if(e.request.method!=='GET'||u.origin!==self.location.origin)return;
 if(e.request.mode!=='navigate'&&[...CORE,...ASSETS].includes(key)){e.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(key)||fetch(e.request);})());return;}
 if(e.request.mode!=='navigate'||!['/woodstock-private.html','/woodstock-account-preview.html','/woodstock.html'].includes(u.pathname))return;
 e.respondWith((async()=>{const c=await caches.open(CACHE);
 // New Response retains requested navigation URL and scope, rather than adopting cached source URL.
 async function fallback(){const usePlayer=u.pathname==='/woodstock-private.html'&&u.searchParams.get('offline')==='1'&&['1','2'].includes(u.searchParams.get('slot'));const saved=await c.match(usePlayer?PLAYER:SELECT);if(!saved)return new Response('<!doctype html><meta charset=utf-8><title>Woodstock</title><p>La interfaz sin conexión todavía no está guardada. Abre Woodstock con Internet para prepararla.</p><a href="/woodstock-account-preview.html">Volver al acceso</a>',{headers:{'Content-Type':'text/html; charset=utf-8'}});return new Response(await saved.text(),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});}
 if(u.searchParams.get('offline')==='1'||self.navigator.onLine===false)return fallback();
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);try{const r=await fetch(e.request,{signal:ctl.signal});if(r.status>=500)return fallback();return r;}catch{return fallback();}finally{clearTimeout(timer);}
 })());
});