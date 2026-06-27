import {
  isDocusaurusPath,
  makeUpstreamUrl,
  fetchWithRedirects,
} from "./src/proxy-utils.js";

export default {
  async fetch(request, env, ctx) {
    if (!request || !request.url) {
      return new Response("Warmup OK", { status: 200 });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // ---- Rule 1: Docusaurus ----
    if (isDocusaurusPath(path)) {
      return fetchWithRedirects(makeUpstreamUrl(request.url, `/docusaurus${path}`), request);
    }

    // ---- Rule 2: Jekyll → fallback ----
    const jekyllRes = await fetchWithRedirects(
      makeUpstreamUrl(request.url, `/jekyll${path}`),
      request,
    );

    if (jekyllRes.status !== 404) {
      return jekyllRes;
    }

    // ---- Fallback to Docusaurus ----
    return fetchWithRedirects(makeUpstreamUrl(request.url, `/docusaurus${path}`), request);
  },
};