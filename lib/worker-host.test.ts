import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isWorkerHost, routeWorkerHost } from "./worker-host";

const W = "svideodownload-production-640e5ec3.up.railway.app";
const r = (host: string, path: string, search = "") => routeWorkerHost({ host, path, search });

describe("the worker's address is never a second copy of the site (Google indexed it, 2026-12-05)", () => {
  it("every page on a worker host moves permanently to the same address on frenzsave.com", () => {
    expect(r(W, "/")).toEqual({ kind: "redirect", to: "https://frenzsave.com/" });
    expect(r(W, "/advertise/rules", "?ref=x")).toEqual({ kind: "redirect", to: "https://frenzsave.com/advertise/rules?ref=x" });
    expect(r(`${W}:8080`, "/tiktok-downloader")).toEqual({ kind: "redirect", to: "https://frenzsave.com/tiktok-downloader" });
  });

  it("robots.txt on a worker host disallows everything", () => {
    expect(r(W, "/robots.txt")).toEqual({ kind: "robots", body: "User-agent: *\nDisallow: /\n" });
  });

  it("🔴 the worker's real job passes untouched: every /api/ call and Next's files", () => {
    for (const p of ["/api/metadata", "/api/download", "/api/internal/ai/finalize", "/api/health", "/_next/static/chunks/a.js"]) expect(r(W, p), p).toEqual({ kind: "pass" });
  });

  it("teeth: the real site and the subdomains are never touched", () => {
    for (const h of ["frenzsave.com", "www.frenzsave.com", "ad.frenzsave.com", "me.frenzsave.com", "localhost:3456", "svideodownload.vercel.app", "evil.com/.up.railway.app.example"]) {
      expect(r(h, "/advertise/rules"), h).toEqual({ kind: "pass" });
    }
    expect(isWorkerHost("x.UP.RAILWAY.APP")).toBe(true);
  });

  it("runs first in the middleware, before anything reads a session", () => {
    const mw = readFileSync("middleware.ts", "utf8");
    const at = mw.indexOf("routeWorkerHost(");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(mw.indexOf("routeSubsites(SUBSITES"));
  });
});
