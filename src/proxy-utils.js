/**
 * Shared proxy utilities for Wechaty.js.org Cloudflare Workers.
 *
 * Extracts common constants and functions used by both the active
 * Pages worker (_worker.js) and the deprecated standalone worker.
 */

/** Paths routed directly to the Docusaurus upstream. */
export const DOCUSAURUS_PREFIX_RE = /^\/(docs|press|qrcode|search|img|css|js)(\/.*)?$/;

/** GitHub Pages origin host for all upstreams. */
export const ORIGIN_HOST = "wechaty.github.io";

/** Maximum number of internal redirects to follow before returning 508. */
export const MAX_REDIRECTS = 5;

/**
 * Build an upstream URL by rewriting the request's hostname and pathname.
 *
 * @param {string} requestUrl - The original request URL string.
 * @param {string} pathname   - The rewritten pathname (e.g. `/docusaurus/docs`).
 * @returns {URL}
 */
export function makeUpstreamUrl(requestUrl, pathname) {
  const u = new URL(requestUrl);
  u.hostname = ORIGIN_HOST;
  u.pathname = pathname;
  return u;
}

/**
 * Fetch a URL while following internal redirects (301/302/303/307/308),
 * rewriting the hostname back to ORIGIN_HOST on each hop.
 *
 * @param {URL}     url          - The initial upstream URL to fetch.
 * @param {Request} request      - The original client request (method/headers/body).
 * @param {number}  [maxRedirects=MAX_REDIRECTS] - Redirect hop limit.
 * @returns {Promise<Response>}
 */
export async function fetchWithRedirects(url, request, maxRedirects = MAX_REDIRECTS) {
  let current = new URL(url);
  let count = 0;

  while (true) {
    const res = await fetch(current.toString(), {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: "manual",
    });

    if (![301, 302, 303, 307, 308].includes(res.status)) {
      return res;
    }

    const loc = res.headers.get("Location") || res.headers.get("location");
    if (!loc) return res;
    if (count >= maxRedirects) {
      return new Response("Too many redirects", { status: 508 });
    }

    const next = new URL(loc, current);
    next.hostname = ORIGIN_HOST;
    current = next;
    count++;
  }
}

/**
 * Determine whether a path should be routed to Docusaurus.
 *
 * @param {string} path - The URL pathname.
 * @returns {boolean}
 */
export function isDocusaurusPath(path) {
  return DOCUSAURUS_PREFIX_RE.test(path);
}
