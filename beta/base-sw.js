// Only public application assets are cached here. Private offline files use owner-scoped IndexedDB.
const CACHE = "elsewhere-shell-pwa-20261116-trip-links-v1";
const SHELL = [
  "/js/pwa.js",
  "/js/boot.js",
  "/pwa.css",
  "/assets/app-icon-192.png",
  "/assets/app-icon-180.png",
  "/assets/app-icon-maskable.png",
  "/js/activity-notifications.js",
  "/notifications.css",
  "/js/image-document-viewer.js",
  "/js/dialog-theme.js",
  "/js/expense-fields.js",
  "/sharepenny.css",
  "/js/sharepenny-client.js",
  "/js/sharepenny-view.js",
  "/js/sharepenny-matching.js",
  "/js/sharepenny-onboarding.js",
  "/js/live-money.js",
  "/js/sharepenny-setup.js",
  "/js/trip-permissions.js",
  "/js/trip-scenery.js",
  "/trip-scenery.css",
  "/",
  "/manifest.webmanifest",
  "/assets/app-icon.png",
  "/config.js",
  "/styles.css",
  "/checklist.css",
  "/js/checklist.js",
  "/js/checklist-view.js",
  "/js/checklist-reminders.js",
  "/loading.css",
  "/navigation.css",
  "/refinement.css",
  "/place-markers.css",
  "/itinerary-contrast.css",
  "/js/place-types.js",
  "/spending-stories.css",
  "/itinerary-connections.css",
  "/itinerary-flow.css",
  "/itinerary-sharing.css",
  "/itinerary-reader.css",
  "/itinerary",
  "/js/itinerary-sharing.js",
  "/js/itinerary-links.js",
  "/js/itinerary-reader.js",
  "/js/itinerary-pdf.js",
  "/js/shared-itinerary.js",
  "/ai-promo.css",
  "/itinerary-stays.css",
  "/plan-inspiration.css",
  "/plan-review.css",
  "/how-to-use.css",
  "/assets/import-guides/instagram-description.svg",
  "/assets/import-guides/youtube-transcript.svg",
  "/assets/import-guides/screenshot-text.svg",
  "/travel-journal.css",
  "/trip-context.css",
  "/trip-themes.css",
  "/js/trip-theme-art.js",
  "/assets/trip-themes/leaf-pattern.svg",
  "/assets/trip-themes/wave-line.svg",
  "/trip-library.css",
  "/assets/waypoint.svg",
  "/assets/journal-flags.svg",
  "/assets/journal-contours.svg",
  "/assets/journey-lines.svg",
  "/assets/landscape.svg",
  "/assets/home-islands.jpg",
  "/assets/share-andaman.jpg",
  "/assets/fonts/sora-variable.ttf",
  "/vendor/supabase-js/supabase.js",
  "/js/app.js",
  "/js/page-motion.js",
  "/js/help.js",
  "/js/onboarding.js",
  "/js/tour-steps.js",
  "/js/tour-demo.js",
  "/js/lazy-dialogs.js",
  "/js/attachments.js",
  "/js/transport.js",
  "/js/itinerary-flow.js",
  "/js/travel-journal.js",
  "/js/trip-context.js",
  "/js/trip-context-view.js",
  "/js/auth-storage.js",
  "/js/banners.js",
  "/js/dialogs.js",
  "/js/confirm.js",
  "/js/document-previews.js",
  "/js/pdf-document-viewer.js",
  "/js/docx-worker.js",
  "/js/domain.js",
  "/js/trip-dates.js",
  "/js/document-upload-context.js",
  "/js/errors.js",
  "/js/finance-history.js",
  "/js/spending-stories.js",
  "/js/icons.js",
  "/js/importer.js",
  "/js/itinerary-drag.js",
  "/js/maps.js",
  "/js/map-routes.js",
  "/js/map-style.js",
  "/js/offline-finance.js",
  "/js/offline-documents.js",
  "/js/pdf-document-viewer.js",
  "/vendor/pdfjs-dist/pdf.mjs",
  "/vendor/pdfjs-dist/pdf.worker.mjs",
  "/js/profile-photo.js",
  "/js/quick-plan.js",
  "/js/plan-inspiration.js",
  "/js/ai-plan-flow.js",
  "/js/ai-launch.js",
  "/js/ai-promo.js",
  "/js/home-trips.js",
  "/js/plan-places.js",
  "/js/plan-review.js",
  "/js/plan-payload.js",
  "/js/plan-replacement.js",
  "/js/plan-json.js",
  "/js/plan-dates.js",
  "/js/runtime.js",
  "/js/stop-picker.js",
  "/js/store.js",
  "/js/guest-plans.js",
  "/js/guest-view.js",
  "/browser-plans.css",
  "/js/upload-preparation.js",
  "/js/upload-worker.js",
  "/js/file-optimization.js",
  "/js/theme.js",
  "/js/trip-share.js",
  "/js/trip-links.js",
  "/js/trip-reset.js",
  "/js/views.js",
  "/js/collection-tools.js",
];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      // An unavailable decorative image must not discard the entire offline app.
      await Promise.allSettled([...new Set(SHELL)].map(async path => {
        const response = await fetch(new Request(path, { cache: "reload" }));
        if (!response.ok) throw new Error("Asset unavailable");
        if (/\.(?:m?js|css)$/.test(path) && (response.headers.get("Content-Type") || "").includes("text/html")) throw new Error("Asset unavailable");
        await cache.put(path, response);
      }));
      for (const path of [...new Set(SHELL)].filter(path => path === "/" || /\.(?:m?js)$/.test(path)))
        if (!await cache.match(path)) throw new Error("The offline app is still downloading. Reconnect and reload to finish.");
    })
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith("elsewhere-shell-") && key !== CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("message", event => {
  if (event.data?.type === "elsewhere-offline-status")
    event.source?.postMessage({ type: "elsewhere-offline-ready", version: 1, build: CACHE });
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin)
    return;
  // Account consent/reviews must never be cached or replaced by an offline app.
  if (/^\/beta(?:\/|\.html|$)/.test(url.pathname) || url.pathname.startsWith("/ai/") || /^\/connections(?:\.html)?\/?$/.test(url.pathname)) return;
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request, { cache: "no-cache" }).catch(() =>
        caches.match((url.pathname === "/itinerary.html" || url.pathname === "/itinerary" || url.pathname.startsWith("/s/")) ? "/itinerary" : "/"),
      ),
    );
    return;
  }
  if (!SHELL.includes(url.pathname) && !url.pathname.startsWith("/vendor/pdfjs-dist/cmaps/") && !url.pathname.startsWith("/vendor/pdfjs-dist/standard_fonts/")) return;
  event.respondWith(
    fetch(event.request, { cache: "no-cache" })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE).then((cache) => cache.put(event.request, copy)),
          );
        }
        return response;
      })
      .catch(() => caches.match(event.request)),
  );
});

// Only the currently bound account may display activity details on a shared device.
function activityAccount(mode,run){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('elsewhere-push-state',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('state');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction('state',mode),store=tx.objectStore('state');let value;
      try{run(store,result=>{value=result;});}catch(error){db.close();reject(error);return;}
      tx.oncomplete=()=>{db.close();resolve(value);};tx.onerror=()=>{db.close();reject(tx.error);};
    };
  });
}
self.addEventListener('message',event=>{
  if(event.data?.type!=='elsewhere-notification-account')return;
  const id=event.data.user_id;
  if(id!==null&&!/^[a-f0-9-]{36}$/i.test(id||''))return;
  event.waitUntil(activityAccount('readwrite',store=>store.put(id,'account')).then(async()=>{
    for(const notification of await self.registration.getNotifications())if(notification.tag.startsWith('activity:'))notification.close();
  }).catch(()=>{}));
});

// Push contents contain a task title only; file contents/subscription keys are never cached.
self.addEventListener("push",event=>{
  let payload;try{payload=event.data?.json();}catch{return;}
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  if(payload?.kind==='activity'){
    if(!uuid.test(payload.id)||!uuid.test(payload.user_id)||(payload.category==='account'?payload.trip_id!==null:!uuid.test(payload.trip_id)))return;
    event.waitUntil(activityAccount('readonly',(store,done)=>{const request=store.get('account');request.onsuccess=()=>done(request.result);}).then(account=>{
      if(account!==payload.user_id)return;
      return self.registration.showNotification(String(payload.title||'Trip update').slice(0,100),{
        body:`${String(payload.trip_name||'Your trip').slice(0,120)} · ${String(payload.body||'New trip activity.').slice(0,200)}`,
        icon:'/assets/app-icon.png',tag:`activity:${payload.id}`,renotify:false,data:{url:`/trips?push=${payload.id}`},
      });
    }).catch(()=>{}));return;
  }
  if(!payload || !uuid.test(payload.trip_id) || !uuid.test(payload.item_id))return;
  event.waitUntil(self.registration.showNotification("Trip checklist reminder",{
    body:String(payload.body || "A checklist item is due.").slice(0,200),icon:"/assets/app-icon.png",
    tag:`checklist:${payload.item_id}:${payload.revision}`,renotify:false,
    data:{url:`/trips/${payload.trip_id}?tab=checklist`},
  }));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const url=new URL(event.notification.data?.url || "/trips",self.location.origin);
  if(url.origin!==self.location.origin)return;
  // Notifications posted by the old worker still carry their original URL.
  if(/^\/notifications\/?$/.test(url.pathname)&&event.notification.tag?.startsWith('activity:')){
    const notice=url.searchParams.get('notice')||event.notification.tag.slice('activity:'.length);
    url.pathname='/trips';
    url.search=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(notice)?`?push=${notice}`:'';
    url.hash='';
  }
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async clients=>{
    const existing=clients.find(client=>new URL(client.url).origin===url.origin);
    if(existing){
      try{
        const updated=await existing.navigate(url.href);
        if(updated)return await updated.focus();
      }catch{}
    }
    return self.clients.openWindow(url.href);
  }));
});
