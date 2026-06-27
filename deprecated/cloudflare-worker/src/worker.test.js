import { describe, it, expect, vi, beforeEach } from "vitest";
import worker from "./worker.js";

const ORIGIN_HOST = "wechaty.github.io";

function makeRequest(url, opts = {}) {
  return new Request(url, opts);
}

function makeResponse(body, init = {}) {
  return new Response(body, init);
}

function makeCtx() {
  return { waitUntil: vi.fn() };
}

function makeCacheMock({ matchResult = undefined } = {}) {
  const cacheMock = {
    match: vi.fn().mockResolvedValue(matchResult),
    put: vi.fn().mockResolvedValue(undefined),
  };
  vi.stubGlobal("caches", { default: cacheMock });
  return cacheMock;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("deprecated/cloudflare-worker/src/worker.js", () => {
  describe("caching behavior", () => {
    it("returns cached response when cache hits", async () => {
      const cachedRes = makeResponse("Cached!", { status: 200 });
      makeCacheMock({ matchResult: cachedRes });

      const req = makeRequest("https://wechaty.js.org/some-page");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(res).toBe(cachedRes);
      expect(fetch).toBeUndefined;
    });

    it("fetches upstream on cache miss", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Fresh", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/about");
      const ctx = makeCtx();
      const res = await worker.fetch(req, {}, ctx);

      expect(fetch).toHaveBeenCalled();
      expect(res.status).toBe(200);
    });

    it("stores response in edge cache on miss", async () => {
      const cacheMock = makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Fresh", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/about");
      const ctx = makeCtx();
      await worker.fetch(req, {}, ctx);

      expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
      const waitPromise = ctx.waitUntil.mock.calls[0][0];
      await waitPromise;
      expect(cacheMock.put).toHaveBeenCalledTimes(1);
    });
  });

  describe("response headers", () => {
    it("sets Cache-Control header", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/page");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(res.headers.get("Cache-Control")).toBe(
        "public, max-age=600, stale-while-revalidate=60"
      );
    });

    it("sets X-Cache header to MISS on cache miss", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/page");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(res.headers.get("X-Cache")).toBe("MISS");
    });

    it("sets X-Proxy-By header", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/page");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(res.headers.get("X-Proxy-By")).toBe(
        "wechaty.js.org-cloudflare-worker"
      );
    });
  });

  describe("Docusaurus routing (Rule 1)", () => {
    const docPaths = [
      "/docs",
      "/docs/intro",
      "/press",
      "/press/releases",
      "/qrcode",
      "/search",
      "/img/logo.png",
      "/css/main.css",
      "/js/app.js",
    ];

    for (const path of docPaths) {
      it(`routes ${path} to Docusaurus upstream`, async () => {
        makeCacheMock();
        vi.stubGlobal(
          "fetch",
          vi
            .fn()
            .mockResolvedValue(
              makeResponse(`Docusaurus ${path}`, { status: 200 })
            )
        );

        const req = makeRequest(`https://wechaty.js.org${path}`);
        await worker.fetch(req, {}, makeCtx());

        const calledUrl = new URL(fetch.mock.calls[0][0]);
        expect(calledUrl.hostname).toBe(ORIGIN_HOST);
        expect(calledUrl.pathname).toBe(`/docusaurus${path}`);
      });
    }
  });

  describe("Jekyll routing with fallback (Rule 2)", () => {
    it("returns Jekyll response when status is not 404", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Jekyll OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/blog/post");
      const res = await worker.fetch(req, {}, makeCtx());

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/jekyll/blog/post");
      expect(res.status).toBe(200);
    });

    it("falls back to Docusaurus when Jekyll returns 404", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            makeResponse("Not Found", { status: 404 })
          )
          .mockResolvedValueOnce(
            makeResponse("Docusaurus fallback", { status: 200 })
          )
      );

      const req = makeRequest("https://wechaty.js.org/unknown");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(fetch).toHaveBeenCalledTimes(2);
      const jekyllUrl = new URL(fetch.mock.calls[0][0]);
      expect(jekyllUrl.pathname).toBe("/jekyll/unknown");
      const docUrl = new URL(fetch.mock.calls[1][0]);
      expect(docUrl.pathname).toBe("/docusaurus/unknown");
      expect(res.status).toBe(200);
    });
  });

  describe("fetchWithRedirects", () => {
    it("follows redirects and rewrites hostname", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            makeResponse("", {
              status: 301,
              headers: {
                Location: "https://other-host.com/jekyll/new-loc",
              },
            })
          )
          .mockResolvedValueOnce(
            makeResponse("Resolved", { status: 200 })
          )
      );

      const req = makeRequest("https://wechaty.js.org/old");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(fetch).toHaveBeenCalledTimes(2);
      const redirectedUrl = new URL(fetch.mock.calls[1][0]);
      expect(redirectedUrl.hostname).toBe(ORIGIN_HOST);
      expect(res.status).toBe(200);
    });

    it("returns 508 on too many redirects", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url) => {
          const u = new URL(url);
          const n = parseInt(u.pathname.split("-").pop() || "0", 10);
          return Promise.resolve(
            makeResponse("", {
              status: 301,
              headers: { Location: `/jekyll/loop-${n + 1}` },
            })
          );
        })
      );

      const req = makeRequest("https://wechaty.js.org/loop-start");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(res.status).toBe(508);
    });

    it("returns response when redirect has no Location header", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("", { status: 302 }))
      );

      const req = makeRequest("https://wechaty.js.org/no-loc");
      const res = await worker.fetch(req, {}, makeCtx());

      expect(res.status).toBe(302);
    });
  });

  describe("regex edge cases", () => {
    it("does NOT route /documents to Docusaurus", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Jekyll", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/documents/file");
      await worker.fetch(req, {}, makeCtx());

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/jekyll/documents/file");
    });

    it("does NOT route /pressing to Docusaurus", async () => {
      makeCacheMock();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Jekyll", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/pressing/issue");
      await worker.fetch(req, {}, makeCtx());

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/jekyll/pressing/issue");
    });
  });
});
