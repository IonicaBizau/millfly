// The app used to live at this address and kept a copy of itself for offline use. It moved to app/, so this removes the old copy.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.delete('millfly-1').then(() => self.registration.unregister())));
