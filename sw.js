// 仅缓存管理员版的加密网页包和界面资源，不缓存任何学习记录或凭证。
const prefix='owner-vault:'+self.registration.scope+':',version=prefix+'2';
const urls=['index.html','entry.js','app.bin','admin.html','assets/css/owner-admin.css','assets/js/owner-admin.js','assets/js/owner-vault-bridge.js'].map(x=>new URL(x,self.registration.scope).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{
  await self.skipWaiting();
  const c=await caches.open(version);
  await Promise.allSettled(urls.map(async url=>{const r=await fetch(url,{cache:'reload'});if(r.ok)await c.put(url,r)}));
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==version)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);u.hash='';u.search='';
  const url=u.href===self.registration.scope?urls[0]:u.href;
  if(!urls.includes(url))return;
  e.respondWith((async()=>{
    const cache=await caches.open(version),local=await cache.match(url);
    if(local)return local;
    const response=await fetch(e.request);if(response.ok)await cache.put(url,response.clone());return response;
  })());
});