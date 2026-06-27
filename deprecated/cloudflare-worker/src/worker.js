/**
 * Wechaty.js.org Reverse Proxy Worker (Deprecated)
 * -------------------------------------------------
 * Standalone Cloudflare Worker with edge caching.
 * Now uses shared proxy utilities from src/proxy-utils.js.
 */

import {
  isDocusaurusPath,
  makeUpstreamUrl,
  fetchWithRedirects,
} from "../../../src/proxy-utils.js";

// Cache TTLs (specific to this worker variant)
const CACHE_TTL_SECONDS = 600;           // 10 minutes
const CACHE_STALE_SECONDS = 60;          // 1 minute stale-while-revalidate

export default {
  async fetch(request, env, ctx) {
    // Check cache first
    const cache = caches.default;
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }

    const url = new URL(request.url);
    const path = url.pathname;

    let response;

    // --- RULE 1: Docusaurus prefixes ---
    if (isDocusaurusPath(path)) {
      response = await fetchWithRedirects(
        makeUpstreamUrl(request.url, `/docusaurus${path}`),
        request,
      );

    // --- RULE 2: Default: Try Jekyll first, fallback to Docusaurus ---
    } else {
      const jekyllRes = await fetchWithRedirects(
        makeUpstreamUrl(request.url, `/jekyll${path}`),
        request,
      );

      if (jekyllRes.status === 404) {
        response = await fetchWithRedirects(
          makeUpstreamUrl(request.url, `/docusaurus${path}`),
          request,
        );
      } else {
        response = jekyllRes;
      }
    }

    // --- Add cache-control headers ---
    const headers = new Headers(response.headers);
    headers.set(
      "Cache-Control",
      `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${CACHE_STALE_SECONDS}`,
    );
    headers.set("X-Cache", "MISS");
    headers.set("X-Proxy-By", "wechaty.js.org-cloudflare-worker");

    const finalRes = new Response(response.body, {
      status: response.status,
      headers,
    });

    // Save to CF edge cache
    ctx.waitUntil(cache.put(request, finalRes.clone()));

    return finalRes;
  },
};