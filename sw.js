// Mise en cache de l'appli pour un démarrage rapide ; les données passent toujours par le réseau.
const CACHE='mt-v13';
const SHELL=['./','index.html','style.css','app.js','config.js','vendor/supabase.js','manifest.webmanifest','icons/icon.svg','icons/icon-192.png','icons/badge-96.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('index.html'))));
});

// Rappels : afficher la notification reçue, même appli fermée
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(_){d={body:e.data?e.data.text():''}}
 e.waitUntil(self.registration.showNotification(d.title||'Mes tâches',{body:d.body||'',tag:d.tag||undefined,renotify:!!d.tag,icon:'icons/icon-192.png',badge:'icons/badge-96.png',lang:'fr',data:{task:d.task||null}}))});
// Toucher la notification : ouvrir l'appli sur la tâche
self.addEventListener('notificationclick',e=>{e.notification.close();const id=e.notification.data&&e.notification.data.task;
 const url=new URL(id?'./?t='+encodeURIComponent(id):'./',self.registration.scope).href;
 e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{const c=cs.find(x=>x.url.startsWith(self.registration.scope));
  if(c){c.postMessage({open:id});return c.focus()}return clients.openWindow(url)}))});
