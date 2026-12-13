import { beforeEach, describe, expect, it, vi } from "vitest";

import { looksLikeWorkerOutage, reportWorkerOutage, resetWorkerDownProbeGap, workerDownKey, WORKER_DOWN_WINDOW_MS } from "@/lib/ops/worker-down-alert";

/** The owner's ask (2026-12-13): an email the moment downloads fail because the server (Railway) is down. */
const res = (status: number, type = "text/html") => ({ status, headers: new Headers({ "content-type": type }) });
const NOW = Date.UTC(2026, 11, 13, 10, 0);

describe("worker-down alert", () => {
  beforeEach(() => resetWorkerDownProbeGap());

  it("a gateway page is an outage; our own JSON refusal and a 4xx are not", () => {
    expect(looksLikeWorkerOutage(res(502))).toBe(true);
    expect(looksLikeWorkerOutage(res(503))).toBe(true);
    expect(looksLikeWorkerOutage(res(504, ""))).toBe(true);
    expect(looksLikeWorkerOutage(res(503, "application/json"))).toBe(false);
    expect(looksLikeWorkerOutage(res(429))).toBe(false);
    expect(looksLikeWorkerOutage(res(200, "video/mp4"))).toBe(false);
  });

  it("the server not answering the health check emails the admin, once per window key", async () => {
    const send = vi.fn().mockResolvedValue("sent");
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED") }));
    const out = await reportWorkerOutage({ source: "download", detail: "no answer from the server" }, { fetchImpl, send, now: NOW });
    expect(out).toBe("sent");
    expect(send).toHaveBeenCalledTimes(1);
    const [key, kind, subject, html] = send.mock.calls[0] as [string, string, string, string];
    expect(key).toBe(workerDownKey(NOW));
    expect(kind).toBe("worker_down");
    expect(subject).toMatch(/download server \(Railway\) is down/);
    expect(html).toContain("ECONNREFUSED");
  });

  it("teeth: a server that answers its health check sends no email (one member's bad network is not an outage)", async () => {
    const send = vi.fn().mockResolvedValue("sent");
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{"status":"ok"}', { status: 200 }));
    expect(await reportWorkerOutage({ source: "browser download" }, { fetchImpl, send, now: NOW })).toBe("up");
    expect(send).not.toHaveBeenCalled();
  });

  it("a health check answering 502 is down", async () => {
    const send = vi.fn().mockResolvedValue("sent");
    const fetchImpl = vi.fn().mockResolvedValue(new Response("Application failed to respond", { status: 502 }));
    expect(await reportWorkerOutage({ source: "preview" }, { fetchImpl, send, now: NOW })).toBe("sent");
  });

  it("a burst of failures on one instance probes once; the key changes every 10 minutes", async () => {
    const send = vi.fn().mockResolvedValue("sent");
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await reportWorkerOutage({ source: "download" }, { fetchImpl, send, now: NOW });
    expect(await reportWorkerOutage({ source: "download" }, { fetchImpl, send, now: NOW + 1000 })).toBe("throttled");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(workerDownKey(NOW)).not.toBe(workerDownKey(NOW + WORKER_DOWN_WINDOW_MS));
  });
});
