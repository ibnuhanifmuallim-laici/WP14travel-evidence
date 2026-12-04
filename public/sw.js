const CACHE="wp14-travel-shell-v1.0.3";
const FILES=["/","/index.html","/desktop.html","/upload.html","/compile.html","/css/app.css","/js/common.js","/js/index.js","/js/desktop.js","/js/upload.js","/js/compile.js"];
self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(FILES);await self.skipWaiting();})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim();})()));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(u.origin===location.origin&&u.pathname.startsWith("/api/"))return;e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request)));});
