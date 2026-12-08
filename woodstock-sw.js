'use strict';
const CACHE='woodstock-shell-v2';
const CORE=['/woodstock.html','/solange-theme.js?v=1','/solange-theme.css?v=2','/woodstock-manifest.json','/woodstock-icon.svg'];
const ASSETS=['/img/personajes/woodstock.png','/img/snoopypq.jpg'];
const SHELL=[...CORE,...ASSETS];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(CORE.map(path=>new Request(path,{cache:'reload'})));
  await Promise.allSettled(ASSETS.map(path=>cache.add(new Request(path,{cache:'reload'}))));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('woodstock-shell-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.protocol!=='https:'||url.origin!==self.location.origin||(!SHELL.includes(url.pathname+url.search)&&url.pathname!=='/woodstock.html'))return;
  // No API requests, audio blobs, private streams, credentials or other pages are cached.
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE),key=url.pathname==='/woodstock.html'?'/woodstock.html':req;
    const saved=await cache.match(key);
    if(saved&&(self.navigator.onLine===false||url.pathname!=='/woodstock.html'))return saved;
    const controller=new AbortController();
    const timer=saved?setTimeout(()=>controller.abort(),1500):null;
    try{
      const response=await fetch(req,{signal:controller.signal});
      if(response.ok)await cache.put(key,response.clone());
      if(!response.ok&&saved)return saved;
      return response;
    }catch{return saved||Response.error();}
    finally{if(timer!==null)clearTimeout(timer);}
  })());
});
