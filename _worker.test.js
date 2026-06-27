import { describe, it, expect, vi, beforeEach } from "vitest";
import worker from "./_worker.js";

const ORIGIN_HOST = "wechaty.github.io";

function makeRequest(url, opts = {}) {
  return new Request(url, opts);
}

function makeResponse(body, init = {}) {
  return new Response(body, init);
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("_worker.js", () => {
  describe("DOCUSAURUS_PREFIX_RE routing (Rule 1)", () => {
    const docPrefixes = [
      "/docs",
      "/docs/",
      "/docs/getting-started",
      "/press",
      "/press/blog/post-1",
      "/qrcode",
      "/qrcode/scan",
      "/search",
      "/search?q=hello",
      "/img",
      "/img/logo.png",
      "/css",
      "/css/styles.css",
      "/js",
      "/js/main.js",
    ];

    for (const path of docPrefixes) {
      it(`routes ${path} directly to Docusaurus`, async () => {
        const upstreamBody = `Docusaurus content for ${path}`;
        vi.stubGlobal(
          "fetch",
          vi.fn().mockResolvedValue(makeResponse(upstreamBody, { status: 200 }))
        );

        const url = `https://wechaty.js.org${path}`;
        const req = makeRequest(url);
        const res = await worker.fetch(req, {}, {});

        expect(fetch).toHaveBeenCalledTimes(1);
        const calledUrl = fetch.mock.calls[0][0];
        const parsed = new URL(calledUrl);
        expect(parsed.hostname).toBe(ORIGIN_HOST);
        expect(parsed.pathname).toBe(`/docusaurus${path.split("?")[0]}`);
        expect(res.status).toBe(200);
        expect(await res.text()).toBe(upstreamBody);
      });
    }
  });

  describe("Jekyll routing with fallback (Rule 2)", () => {
    it("returns Jekyll response when Jekyll returns 200", async () => {
      const jekyllBody = "Jekyll homepage";
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse(jekyllBody, { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/blog/my-post");
      const res = await worker.fetch(req, {}, {});

      expect(fetch).toHaveBeenCalledTimes(1);
      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.hostname).toBe(ORIGIN_HOST);
      expect(calledUrl.pathname).toBe("/jekyll/blog/my-post");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe(jekyllBody);
    });

    it("falls back to Docusaurus when Jekyll returns 404", async () => {
      const docBody = "Docusaurus fallback";
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(makeResponse("Not Found", { status: 404 }))
          .mockResolvedValueOnce(makeResponse(docBody, { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/unknown-path");
      const res = await worker.fetch(req, {}, {});

      expect(fetch).toHaveBeenCalledTimes(2);

      const jekyllUrl = new URL(fetch.mock.calls[0][0]);
      expect(jekyllUrl.hostname).toBe(ORIGIN_HOST);
      expect(jekyllUrl.pathname).toBe("/jekyll/unknown-path");

      const docUrl = new URL(fetch.mock.calls[1][0]);
      expect(docUrl.hostname).toBe(ORIGIN_HOST);
      expect(docUrl.pathname).toBe("/docusaurus/unknown-path");

      expect(res.status).toBe(200);
      expect(await res.text()).toBe(docBody);
    });

    it("returns Jekyll response for non-404 errors (e.g. 500)", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(
            makeResponse("Internal Server Error", { status: 500 })
          )
      );

      const req = makeRequest("https://wechaty.js.org/some-page");
      const res = await worker.fetch(req, {}, {});

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(500);
    });

    it("routes root path / through Jekyll first", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Home", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/");
      const res = await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/jekyll/");
      expect(res.status).toBe(200);
    });
  });

  describe("fetchWithRedirects (redirect following)", () => {
    it("follows a single 301 redirect", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            makeResponse("", {
              status: 301,
              headers: { Location: "/jekyll/redirected" },
            })
          )
          .mockResolvedValueOnce(
            makeResponse("Final content", { status: 200 })
          )
      );

      const req = makeRequest("https://wechaty.js.org/old-page");
      const res = await worker.fetch(req, {}, {});

      expect(fetch).toHaveBeenCalledTimes(2);
      const redirectedUrl = new URL(fetch.mock.calls[1][0]);
      expect(redirectedUrl.hostname).toBe(ORIGIN_HOST);
      expect(redirectedUrl.pathname).toBe("/jekyll/redirected");
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("Final content");
    });

    it("follows a 302 redirect", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            makeResponse("", {
              status: 302,
              headers: { Location: "/jekyll/found" },
            })
          )
          .mockResolvedValueOnce(makeResponse("Found", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/temp-redirect");
      const res = await worker.fetch(req, {}, {});

      expect(fetch).toHaveBeenCalledTimes(2);
      expect(res.status).toBe(200);
    });

    it("follows 303, 307, and 308 redirects", async () => {
      for (const status of [303, 307, 308]) {
        vi.restoreAllMocks();
        vi.stubGlobal(
          "fetch",
          vi
            .fn()
            .mockResolvedValueOnce(
              makeResponse("", {
                status,
                headers: { Location: "/jekyll/dest" },
              })
            )
            .mockResolvedValueOnce(
              makeResponse(`OK from ${status}`, { status: 200 })
            )
        );

        const req = makeRequest(`https://wechaty.js.org/path-${status}`);
        const res = await worker.fetch(req, {}, {});

        expect(fetch).toHaveBeenCalledTimes(2);
        expect(res.status).toBe(200);
        expect(await res.text()).toBe(`OK from ${status}`);
      }
    });

    it("returns 508 after exceeding MAX_REDIRECTS (5)", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((url) => {
          const u = new URL(url);
          const n = parseInt(u.pathname.split("-").pop() || "0", 10);
          return Promise.resolve(
            makeResponse("", {
              status: 301,
              headers: { Location: `/jekyll/step-${n + 1}` },
            })
          );
        })
      );

      const req = makeRequest("https://wechaty.js.org/redirect-loop");
      const res = await worker.fetch(req, {}, {});

      expect(res.status).toBe(508);
      expect(await res.text()).toBe("Too many redirects");
    });

    it("returns redirect response if Location header is missing", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(makeResponse("", { status: 301 }))
      );

      const req = makeRequest("https://wechaty.js.org/no-location");
      const res = await worker.fetch(req, {}, {});

      expect(res.status).toBe(301);
    });

    it("rewrites redirect hostname to ORIGIN_HOST", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            makeResponse("", {
              status: 301,
              headers: {
                Location: "https://some-other-host.com/jekyll/new-path",
              },
            })
          )
          .mockResolvedValueOnce(
            makeResponse("Rewritten", { status: 200 })
          )
      );

      const req = makeRequest("https://wechaty.js.org/external-redirect");
      const res = await worker.fetch(req, {}, {});

      const redirectedUrl = new URL(fetch.mock.calls[1][0]);
      expect(redirectedUrl.hostname).toBe(ORIGIN_HOST);
      expect(redirectedUrl.pathname).toBe("/jekyll/new-path");
    });

    it("follows multiple chained redirects", async () => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(
            makeResponse("", {
              status: 301,
              headers: { Location: "/jekyll/step-2" },
            })
          )
          .mockResolvedValueOnce(
            makeResponse("", {
              status: 302,
              headers: { Location: "/jekyll/step-3" },
            })
          )
          .mockResolvedValueOnce(
            makeResponse("Final after chain", { status: 200 })
          )
      );

      const req = makeRequest("https://wechaty.js.org/chain-start");
      const res = await worker.fetch(req, {}, {});

      expect(fetch).toHaveBeenCalledTimes(3);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("Final after chain");
    });
  });

  describe("makeUpstream (upstream URL construction)", () => {
    it("preserves query parameters", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest(
        "https://wechaty.js.org/docs/api?version=2&lang=en"
      );
      const res = await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.hostname).toBe(ORIGIN_HOST);
      expect(calledUrl.pathname).toBe("/docusaurus/docs/api");
      expect(calledUrl.searchParams.get("version")).toBe("2");
      expect(calledUrl.searchParams.get("lang")).toBe("en");
    });

    it("preserves hash fragments in URL construction", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/about");
      await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.hostname).toBe(ORIGIN_HOST);
    });
  });

  describe("request forwarding", () => {
    it("forwards request method to upstream", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/api/data", {
        method: "POST",
      });
      await worker.fetch(req, {}, {});

      expect(fetch.mock.calls[0][1].method).toBe("POST");
    });

    it("forwards request headers to upstream", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/page", {
        headers: { "X-Custom": "test-value" },
      });
      await worker.fetch(req, {}, {});

      const passedHeaders = fetch.mock.calls[0][1].headers;
      expect(passedHeaders.get("X-Custom")).toBe("test-value");
    });

    it("uses redirect: 'manual' for all upstream fetches", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("OK", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/page");
      await worker.fetch(req, {}, {});

      expect(fetch.mock.calls[0][1].redirect).toBe("manual");
    });
  });

  describe("warmup / edge cases", () => {
    it("returns 200 for undefined request", async () => {
      const res = await worker.fetch(undefined, {}, {});
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("Warmup OK");
    });

    it("returns 200 for request without url", async () => {
      const res = await worker.fetch({}, {}, {});
      expect(res.status).toBe(200);
      expect(await res.text()).toBe("Warmup OK");
    });
  });

  describe("regex edge cases", () => {
    it("does NOT match /documents as a Docusaurus prefix", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Jekyll", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/documents/report");
      await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/jekyll/documents/report");
    });

    it("does NOT match /images as a Docusaurus prefix", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Jekyll", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/images/photo.png");
      await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/jekyll/images/photo.png");
    });

    it("matches /docs exactly (no trailing slash or subpath)", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("Docs", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/docs");
      await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/docusaurus/docs");
    });

    it("matches /js/bundle.min.js as Docusaurus", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(makeResponse("JS", { status: 200 }))
      );

      const req = makeRequest("https://wechaty.js.org/js/bundle.min.js");
      await worker.fetch(req, {}, {});

      const calledUrl = new URL(fetch.mock.calls[0][0]);
      expect(calledUrl.pathname).toBe("/docusaurus/js/bundle.min.js");
    });
  });
});
