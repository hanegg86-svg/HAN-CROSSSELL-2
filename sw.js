/**
 * Service Worker - sw.js
 * จัดการ Caching ด้วยกลยุทธ์ Network-First สำหรับโหมด Offline PWA
 * ปรับปรุง (v33):
 * 1. อัปเดตเวอร์ชันแคชเป็น sales-analytics-v33 และอัปเดต Query Version เป็น ?v=24 ตรงกับ index.html
 * 2. เพิ่มไฟล์โมดูลใหม่ html-slide-export.js?v=24 ลงในรายการ LOCAL_ASSETS เพื่อรองรับการทำงานแบบ Offline
 * 3. แยก Pre-cache เฉพาะไฟล์ Local ในขั้นตอน install และแคชไฟล์ CDN แบบ Runtime ในขั้นตอน fetch อัตโนมัติ
 */

const CACHE_NAME = 'sales-analytics-v53';

// รายการไฟล์ Local ในโปรเจกต์ที่จะแคชไว้ล่วงหน้าตอนติดตั้ง (Pre-cache)
const LOCAL_ASSETS = [
  './',
  './index.html',
  './style.css?v=27',
  './manifest.json',
  './icon.png',
  './db.js?v=25',
  './state.js?v=25',
  './dealer.js?v=39',
  './forecast.js?v=25',
  './site-visit.js?v=34',
  './sales-engine.js?v=41',
  './map.js?v=33',
  './pptx-export.js?v=35',
  './html-slide-export.js?v=37'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(LOCAL_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // ข้ามโปรโตคอลที่ไม่ใช่ http/https (เช่น chrome-extension)
  if (!url.protocol.startsWith('http')) {
    return;
  }

  // ข้ามการแคชสำหรับคำขอเรียกใช้ Google Gemini API
  if (url.origin.includes('generativelanguage.googleapis.com')) {
    return;
  }

  if (event.request.method !== 'GET') {
    return;
  }

  // ไม่แคชภาพแผนที่ (Map Tiles) จากภายนอก เพื่อไม่ให้พื้นที่ Cache เต็ม
  if (
    url.hostname.includes('basemaps.cartocdn.com') ||
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('tile.openstreetmap.org')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        // แคชทั้งไฟล์ Local (status 200) และไฟล์ CDN แบบ Runtime (status 200 หรือ opaque)
        if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache).catch(() => {});
          });
        }
        return networkResponse;
      })
      .catch(() => {
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
      })
  );
});