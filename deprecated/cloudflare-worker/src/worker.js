/**
 * Wechaty.js.org Reverse Proxy Worker
 * ------------------------------------
 * Replaces the old Nginx transparent proxy.
 * Features:
 *   - Multi-backend routing (Jekyll + Docusaurus)
 *   - Internal redirect following (301/302/303/307/308)
 *   - Edge caching with stale-while-revalidate
 *   - GitHub Pages origin
 */

const DOCUSAURUS_PREFIX_RE = /^\/(docs|press|qrcode|search|img|css|js)(\/.*)?$/
const ORIGIN_HOST = "wechaty.github.io"

// Cache TTLs
const CACHE_TTL_SECONDS = 600            // 10 minutes
const CACHE_STALE_SECONDS = 60           // 1 minute stale-while-revalidate
const MAX_REDIRECTS = 5

export default {
  async fetch(request, env, ctx) {
    const cache = caches.default

    try {
      const cached = await cache.match(request)
      if (cached) {
        return cached
      }
    } catch (err) {
      console.error("Cache lookup failed:", err)
    }

    let url
    try {
      url = new URL(request.url)
    } catch (err) {
      console.error("Malformed request URL:", request.url, err)
      return new Response("Bad Request: malformed URL", { status: 400 })
    }

    const path = url.pathname

    let response

    try {
      // --- RULE 1: Docusaurus prefixes ---
      if (DOCUSAURUS_PREFIX_RE.test(path)) {
        const upstreamPath = `/docusaurus${path}`
        response = await fetchFromUpstream(upstreamPath, request)

      // --- RULE 2: Default: Try Jekyll first, fallback to Docusaurus ---
      } else {
        const jekyllPath = `/jekyll${path}`
        let jekyllRes = await fetchFromUpstream(jekyllPath, request)

        if (jekyllRes.status === 404) {
          const docusaurusPath = `/docusaurus${path}`
          response = await fetchFromUpstream(docusaurusPath, request)
        } else {
          response = jekyllRes
        }
      }
    } catch (err) {
      console.error("Proxy error for", request.method, request.url, err)
      return new Response("Bad Gateway: upstream fetch failed", { status: 502 })
    }

    // --- Add cache-control headers ---
    const headers = new Headers(response.headers)
    headers.set(
      "Cache-Control",
      `public, max-age=${CACHE_TTL_SECONDS}, stale-while-revalidate=${CACHE_STALE_SECONDS}`
    )
    headers.set("X-Cache", "MISS")
    headers.set("X-Proxy-By", "wechaty.js.org-cloudflare-worker")

    const finalRes = new Response(response.body, {
      status: response.status,
      headers,
    })

    // Save to CF edge cache
    ctx.waitUntil(
      cache.put(request, finalRes.clone()).catch((err) => {
        console.error("Cache put failed:", err)
      })
    )

    return finalRes
  },
}

/**
 * Fetch from GitHub Pages with redirect-following
 */
function fetchFromUpstream(pathname, request) {
  const upstreamUrl = new URL(request.url)

  upstreamUrl.hostname = ORIGIN_HOST
  upstreamUrl.pathname = pathname

  return fetchWithRedirects(upstreamUrl, request, MAX_REDIRECTS)
}

/**
 * Internal redirect loop — matches nginx @handle_redirects
 */
async function fetchWithRedirects(url, request, maxRedirects) {
  let current = new URL(url)
  let count = 0

  while (true) {
    let res
    try {
      res = await fetch(current.toString(), {
        method: request.method,
        headers: request.headers,
        redirect: "manual",
      })
    } catch (err) {
      console.error("Upstream fetch failed for", current.toString(), err)
      throw err
    }

    const status = res.status
    if (![301, 302, 303, 307, 308].includes(status)) {
      return res
    }

    const loc =
      res.headers.get("Location") || res.headers.get("location")

    if (!loc) return res
    if (count >= maxRedirects) {
      return new Response("Too many redirects", { status: 508 })
    }

    let next
    try {
      next = new URL(loc, current)
    } catch (err) {
      console.error("Malformed redirect Location header:", loc, err)
      return new Response("Bad Gateway: malformed upstream redirect", { status: 502 })
    }
    next.hostname = ORIGIN_HOST

    current = next
    count++
  }
}
