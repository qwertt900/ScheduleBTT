// ==========================================
// SW.JS (Только кэширование, без OneSignal)
// ==========================================

// Меняй эту версию при каждом обновлении файлов (app.js, style.css и т.д.)
const CACHE_NAME = 'btt-schedule-v47'; 

const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './logo.png',
  './manifest.json',
  './firebase-messaging-sw.js' // <-- Добавили файл для пушек Firebase
];

// Установка: сохраняем файлы в кэш
self.addEventListener('install', (e) => {
  self.skipWaiting(); 
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

// Активация: удаляем старые версии кэша
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Перехват запросов (Fetch)
self.addEventListener('fetch', (e) => {
  // Кэшируем только GET-запросы
  if (e.request.method !== 'GET') return;
  
  // Не кэшируем запросы к Google API и Firebase (они всегда должны идти в сеть)
  if (e.request.url.includes('googleapis.com') || e.request.url.includes('firebase') || e.request.url.includes('googleusercontent')) return;

  e.respondWith(
    fetch(e.request)
      .then((response) => {
        if (response && response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(e.request);
        return cached || new Response('Нет подключения к сети', {
          status: 503,
          statusText: 'Service Unavailable'
        });
      })
  );
});