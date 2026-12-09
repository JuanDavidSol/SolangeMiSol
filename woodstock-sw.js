'use strict';
// Migration bridge for browsers still registered with the pre-7.5 service worker.
// Reuse the exact new offline shell; never remove legacy IndexedDB audio or caches.
importScripts('/woodstock-private-sw.js?v=6');
