'use strict';
const CACHE='woodstock-shell-v1',SHELL=['/woodstock.html','/solange-theme.js?v=1','/woodstock-manifest.json','/woodstock-icon.svg'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(SHELL.map(path=>new Request(path,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('woodstock-shell-')&&key!==CACHE)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin||!SHELL.includes(url.pathname+url.search)&&url.pathname!=='/woodstock.html')return;
  // Never cache library API calls, passwords, audio streams, or other pages.
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try{
      const response=await fetch(req);
      if(response.ok)await cache.put(url.pathname==='/woodstock.html'?'/woodstock.html':req,response.clone());
      return response;
    }catch{
      return await cache.match(url.pathname==='/woodstock.html'?'/woodstock.html':req)||Response.error();
    }
  })());
});
