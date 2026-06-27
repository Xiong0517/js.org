const DOCUSAURUS_PREFIX_RE = /^\/(docs|press|qrcode|search|img|css|js)(\/.*)?$/;
const ORIGIN_HOST = "wechaty.github.io";
const ALLOWED_HOSTS = ["wechaty.js.org", "wechaty-js-org.pages.dev"];
const MAX_REDIRECTS = 5;

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

function addSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    if (!request || !request.url) {
      return new Response("Warmup OK", { status: 200 });
    }

    const url = new URL(request.url);

    // Validate the host to prevent open-proxy abuse
    if (
      !ALLOWED_HOSTS.some(
        (h) => url.hostname === h || url.hostname.endsWith(`.${h}`)
      ) &&
      !url.hostname.endsWith(".pages.dev")
    ) {
      return new Response("Forbidden", { status: 403 });
    }

    const path = url.pathname;

    // ---- Rule 1: Docusaurus ----
    if (DOCUSAURUS_PREFIX_RE.test(path)) {
      return addSecurityHeaders(
        await fetchWithRedirects(makeUpstream(request, `/docusaurus${path}`), request)
      );
    }

    // ---- Rule 2: Jekyll → fallback ----
    const jekyllUrl = makeUpstream(request, `/jekyll${path}`);
    const jekyllRes = await fetchWithRedirects(jekyllUrl, request);

    if (jekyllRes.status !== 404) {
      return addSecurityHeaders(jekyllRes);
    }

    // ---- Fallback ----
    return addSecurityHeaders(
      await fetchWithRedirects(makeUpstream(request, `/docusaurus${path}`), request)
    );
  }
};

function makeUpstream(request, pathname) {
  const u = new URL(request.url);
  u.hostname = ORIGIN_HOST;
  u.pathname = pathname;
  return u;
}

async function fetchWithRedirects(url, request, maxRedirects = MAX_REDIRECTS) {
  let current = new URL(url);
  let count = 0;

  while (true) {
    const res = await fetch(current.toString(), {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: "manual"
    });

    if (![301, 302, 303, 307, 308].includes(res.status)) {
      return res;
    }

    const loc = res.headers.get("Location") || res.headers.get("location");
    if (!loc) return res;
    if (count >= maxRedirects) return new Response("Too many redirects", { status: 508 });

    let next;
    try {
      next = new URL(loc, current);
    } catch {
      return new Response("Bad redirect", { status: 502 });
    }

    // Only follow redirects that stay within the expected origin
    if (next.protocol !== "https:" && next.protocol !== "http:") {
      return new Response("Bad redirect", { status: 502 });
    }
    next.hostname = ORIGIN_HOST;
    current = next;
    count++;
  }
}