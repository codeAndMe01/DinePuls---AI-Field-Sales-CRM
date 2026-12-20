// Build script replaces shell list with actual fingerprinted assets.
const CACHE = 'fieldvoice-dev';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('fieldvoice-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||u.pathname.startsWith('/.netlify/'))return;
 if(e.request.mode==='navigate') {e.respondWith(fetch(e.request,{cache:'no-cache'}).catch(async()=>{const cached=await caches.open(CACHE).then(c=>c.match('/'));return cached||Response.error()}));return;}
 if(SHELL.includes(u.pathname)) e.respondWith(caches.open(CACHE).then(c=>c.match(u.pathname,{ignoreVary:true})).then(r=>r||fetch(e.request)));
});
self.addEventListener('push',e=>{
 let data={};try{data=e.data?.json()||{}}catch{}
 e.waitUntil(self.registration.showNotification('Fieldvoice · Follow-up',{body:data.body||'You have a follow-up due.',icon:'/icon-192.png',badge:'/icon-192.png',tag:data.tag||'follow-up',data:{url:'/'}}));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{const c=cs.find(c=>new URL(c.url).origin===self.location.origin);return c?c.focus():self.clients.openWindow('/')}));});
