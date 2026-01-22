/**
 * SalesPulse - Service Worker
 * Offline-first caching strategy
 * Developed by Imran
 * @version 1.0.0
 */

'use strict';

const CACHE_NAME = 'salespulse-v1';
const STATIC_CACHE = 'salespulse-static-v1';
const DYNAMIC_CACHE = 'salespulse-dynamic-v1';

// Assets to cache on install
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/styles.css',
    '/app.js',
    '/firebase-config.js',
    '/manifest.json',
    '/icon-192.svg',
    '/icon-512.svg'
];

// External resources (stale-while-revalidate)
const EXTERNAL_RESOURCES = [
    'https://cdn.jsdelivr.net/npm/chart.js'
];

/**
 * Install event - Cache static assets
 */
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE)
            .then((cache) => {
                // Cache static assets
                return cache.addAll(STATIC_ASSETS);
            })
            .then(() => {
                // Activate immediately
                return self.skipWaiting();
            })
            .catch((error) => {
                // Continue even if some assets fail to cache
            })
    );
});

/**
 * Activate event - Clean up old caches
 */
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => {
                return Promise.all(
                    cacheNames
                        .filter((name) => {
                            // Delete old cache versions
                            return name.startsWith('salespulse-') && 
                                   name !== STATIC_CACHE && 
                                   name !== DYNAMIC_CACHE;
                        })
                        .map((name) => caches.delete(name))
                );
            })
            .then(() => {
                // Take control of all clients
                return self.clients.claim();
            })
    );
});

/**
 * Fetch event - Handle requests with appropriate strategy
 */
self.addEventListener('fetch', (event) => {
    const { request } = event;
    const url = new URL(request.url);
    
    // Skip non-GET requests
    if (request.method !== 'GET') {
        return;
    }
    
    // Skip Chrome extension requests
    if (url.protocol === 'chrome-extension:') {
        return;
    }
    
    // Strategy based on request type
    if (isStaticAsset(url)) {
        // Cache-first for static assets
        event.respondWith(cacheFirst(request));
    } else if (isExternalResource(url)) {
        // Stale-while-revalidate for CDN resources
        event.respondWith(staleWhileRevalidate(request));
    } else if (isApiRequest(url)) {
        // Network-first for API calls
        event.respondWith(networkFirst(request));
    } else {
        // Default: Network with cache fallback
        event.respondWith(networkWithCacheFallback(request));
    }
});

/**
 * Check if URL is a static asset
 * @param {URL} url 
 * @returns {boolean}
 */
function isStaticAsset(url) {
    const staticExtensions = ['.html', '.css', '.js', '.svg', '.png', '.jpg', '.ico', '.woff2'];
    return url.origin === self.location.origin && 
           staticExtensions.some(ext => url.pathname.endsWith(ext));
}

/**
 * Check if URL is an external resource
 * @param {URL} url 
 * @returns {boolean}
 */
function isExternalResource(url) {
    return EXTERNAL_RESOURCES.some(resource => url.href.includes(resource));
}

/**
 * Check if URL is an API request
 * @param {URL} url 
 * @returns {boolean}
 */
function isApiRequest(url) {
    return url.pathname.includes('/api/') || 
           url.hostname.includes('firestore') ||
           url.hostname.includes('googleapis');
}

/**
 * Cache-first strategy
 * Best for static assets that rarely change
 * @param {Request} request 
 * @returns {Promise<Response>}
 */
async function cacheFirst(request) {
    const cachedResponse = await caches.match(request);
    
    if (cachedResponse) {
        return cachedResponse;
    }
    
    try {
        const networkResponse = await fetch(request);
        
        if (networkResponse.ok) {
            const cache = await caches.open(STATIC_CACHE);
            cache.put(request, networkResponse.clone());
        }
        
        return networkResponse;
    } catch (error) {
        // Return offline fallback if available
        return caches.match('/index.html');
    }
}

/**
 * Network-first strategy
 * Best for API requests where fresh data is important
 * @param {Request} request 
 * @returns {Promise<Response>}
 */
async function networkFirst(request) {
    try {
        const networkResponse = await fetch(request);
        
        if (networkResponse.ok) {
            const cache = await caches.open(DYNAMIC_CACHE);
            cache.put(request, networkResponse.clone());
        }
        
        return networkResponse;
    } catch (error) {
        const cachedResponse = await caches.match(request);
        
        if (cachedResponse) {
            return cachedResponse;
        }
        
        // Return empty JSON for API requests
        return new Response(JSON.stringify({ error: 'Offline', data: [] }), {
            headers: { 'Content-Type': 'application/json' }
        });
    }
}

/**
 * Stale-while-revalidate strategy
 * Best for external resources like CDN libraries
 * @param {Request} request 
 * @returns {Promise<Response>}
 */
async function staleWhileRevalidate(request) {
    const cache = await caches.open(DYNAMIC_CACHE);
    const cachedResponse = await cache.match(request);
    
    const networkFetch = fetch(request)
        .then((response) => {
            if (response.ok) {
                cache.put(request, response.clone());
            }
            return response;
        })
        .catch(() => cachedResponse);
    
    return cachedResponse || networkFetch;
}

/**
 * Network with cache fallback
 * Default strategy for other requests
 * @param {Request} request 
 * @returns {Promise<Response>}
 */
async function networkWithCacheFallback(request) {
    try {
        const networkResponse = await fetch(request);
        
        if (networkResponse.ok) {
            const cache = await caches.open(DYNAMIC_CACHE);
            cache.put(request, networkResponse.clone());
        }
        
        return networkResponse;
    } catch (error) {
        const cachedResponse = await caches.match(request);
        
        if (cachedResponse) {
            return cachedResponse;
        }
        
        // Fallback to index.html for navigation requests
        if (request.mode === 'navigate') {
            return caches.match('/index.html');
        }
        
        throw error;
    }
}

/**
 * Background sync event
 * Handles syncing data when back online
 */
self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-sales') {
        event.waitUntil(syncSales());
    }
});

/**
 * Syncs pending sales data
 * @returns {Promise<void>}
 */
async function syncSales() {
    // Notify all clients to sync
    const clients = await self.clients.matchAll();
    clients.forEach((client) => {
        client.postMessage({
            type: 'SYNC_REQUIRED',
            timestamp: Date.now()
        });
    });
}

/**
 * Push notification event
 */
self.addEventListener('push', (event) => {
    if (!event.data) return;
    
    const data = event.data.json();
    
    const options = {
        body: data.body || 'New notification',
        icon: '/icon-192.svg',
        badge: '/icon-192.svg',
        vibrate: [100, 50, 100],
        data: {
            url: data.url || '/'
        },
        actions: [
            { action: 'open', title: 'Open' },
            { action: 'close', title: 'Close' }
        ]
    };
    
    event.waitUntil(
        self.registration.showNotification(data.title || 'SalesPulse', options)
    );
});

/**
 * Notification click event
 */
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    
    if (event.action === 'close') {
        return;
    }
    
    const urlToOpen = event.notification.data?.url || '/';
    
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true })
            .then((clientList) => {
                // Focus existing window if available
                for (const client of clientList) {
                    if (client.url.includes(urlToOpen) && 'focus' in client) {
                        return client.focus();
                    }
                }
                // Open new window
                if (self.clients.openWindow) {
                    return self.clients.openWindow(urlToOpen);
                }
            })
    );
});

/**
 * Message event - Communication with main app
 */
self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    
    if (event.data && event.data.type === 'GET_VERSION') {
        event.ports[0].postMessage({ version: CACHE_NAME });
    }
    
    if (event.data && event.data.type === 'CLEAR_CACHE') {
        event.waitUntil(
            caches.keys().then((names) => {
                return Promise.all(names.map((name) => caches.delete(name)));
            })
        );
    }
});