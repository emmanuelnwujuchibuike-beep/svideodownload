/**
 * The SDK's transport, on its own: auth (Bearer + client tag + install id), timeouts, retries, in-flight GET dedupe
 * and FrenzsaveError. FrenzsaveClient (./client.ts) extends it with every typed endpoint.
 *
 * Why apart: a web page that only calls `action()` (the home feed, lib/sdk/browser-actions.ts) imports this, not the
 * whole client — a class's methods are never tree-shaken, and the client's hundreds of them put /home over its
 * cold-entry budget (lib/perf/budget.test.ts, 2026-12-19).
 */
import { FrenzsaveError } from "./error";
import type { ApiEnvelope } from "./types";

export type TokenProvider = () => string | null | undefined | Promise<string | null | undefined>;

export interface FrenzsaveClientOptions {
  /** API origin, e.g. "https://frenzsave.com" (no trailing slash needed). */
  baseUrl: string;
  /** Returns the current Supabase access token, or null when signed out. */
  getToken?: TokenProvider;
  /** Override fetch (tests, custom agents). Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Per-request timeout in ms. Default 15000. */
  timeoutMs?: number;
  /** Max automatic retries for transient failures. Default 2. */
  maxRetries?: number;
  /** Client tag sent as X-Client (e.g. "web", "ios", "android", "desktop"). */
  client?: string;
  /**
   * 0359: the native app's random install id (kept in the Keychain), sent as X-Frenz-Device so free saves are
   * counted per phone as well as per account. The server stores only a keyed hash of it. Not set on the website.
   */
  getDeviceId?: () => Promise<string | null>;
}

export { FrenzsaveError };

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  signal?: AbortSignal;
  /** Skip in-flight dedup (default: dedupe GETs only). */
  noDedupe?: boolean;
  /** This request's own timeout, for slow work such as reading a pasted link (default: the client's). */
  timeoutMs?: number;
}

const RETRYABLE = new Set(["network", "timeout", "upstream_error", "unavailable", "rate_limited"]);
/** Plain action reads: retried on a dropped connection or a 5xx, three times, waiting a little longer each time. */
const ACTION_RETRYABLE = new Set(["network", "timeout", "upstream_error"]);
const ACTION_READ_RETRIES = 3;
const ACTION_BACKOFF_MS = [400, 1200, 2500];

export class FrenzsaveTransport {
  protected readonly baseUrl: string;
  protected readonly getToken?: TokenProvider;
  protected readonly fetchImpl: typeof fetch;
  protected readonly timeoutMs: number;
  protected readonly maxRetries: number;
  protected readonly client?: string;
  protected readonly getDeviceIdImpl?: () => Promise<string | null>;
  protected readonly inflight = new Map<string, Promise<unknown>>();

  constructor(opts: FrenzsaveClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.getToken = opts.getToken;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.client = opts.client;
    this.getDeviceIdImpl = opts.getDeviceId;
  }

  /** The app's install id (0359), or null — for downloads that send their own headers. */
  async deviceId(): Promise<string | null> {
    return this.getDeviceIdImpl ? await this.getDeviceIdImpl().catch(() => null) : null;
  }

  /** The client tag this SDK sends as X-Client, for a request it doesn't make itself. */
  clientTag(): string | null {
    return this.client ?? null;
  }

  /** The current Bearer token, for a request the SDK doesn't make itself (a native file download). */
  async bearerToken(): Promise<string | null> {
    return this.getToken ? ((await this.getToken()) ?? null) : null;
  }

  /**
   * Call a plain REST action route (the existing `{ ok: true, ... }` / `{ error }`
   * endpoints, not the enveloped `/api/v1/app/*` ones). Injects auth + client tag,
   * applies the timeout, and normalizes failures into a FrenzsaveError.
   */
  async action<T = { ok: true }>(
    path: string,
    opts: { method?: RequestOptions["method"]; body?: unknown; query?: RequestOptions["query"]; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T> {
    // A read is retried when the connection drops or the server stumbles — the phone's radio is often not ready
    // for the first request after the app opens. A write never is: it might have landed, and must not run twice.
    const read = (opts.method ?? (opts.body !== undefined ? "POST" : "GET")) === "GET";
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.actionOnce<T>(path, opts);
      } catch (err) {
        const retriable = read && err instanceof FrenzsaveError && ACTION_RETRYABLE.has(err.code);
        if (!retriable || attempt >= ACTION_READ_RETRIES || opts.signal?.aborted) throw err;
        await sleep(ACTION_BACKOFF_MS[attempt] ?? 2500, opts.signal);
      }
    }
  }

  private async actionOnce<T>(
    path: string,
    opts: { method?: RequestOptions["method"]; body?: unknown; query?: RequestOptions["query"]; signal?: AbortSignal; timeoutMs?: number },
  ): Promise<T> {
    const url = this.buildUrl(path, opts.query);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.client) headers["X-Client"] = this.client;
    // the app's install id rides on the action routes too: Frenz AI's complimentary creation counts it per phone (the
    // app keeps no cookie, so without it every quote read "pending" and nothing was ever free — 2026-12-19)
    const device = await this.deviceId();
    if (device) headers["X-Frenz-Device"] = device;
    const token = this.getToken ? await this.getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";

    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new DOMExceptionLike("timeout")), opts.timeoutMs ?? this.timeoutMs);

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        // no method given: a read is GET, a call with a body is POST (reads used to go out as POST and were refused)
        method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timedOut = (e as { message?: string })?.message === "timeout" || ctrl.signal.reason === "timeout";
      throw new FrenzsaveError(timedOut ? "timeout" : "network", timedOut ? "Request timed out." : "Network request failed.", 0);
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }

    let json: Record<string, unknown> | null = null;
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      /* non-JSON */
    }
    if (res.ok) return (json ?? { ok: true }) as T;
    // compose routes answer { error: code, message: words }; the others { error: words }
    const message = typeof json?.message === "string" ? (json.message as string) : typeof json?.error === "string" ? (json.error as string) : `Request failed (${res.status}).`;
    // the JSON body rides along as `details` (e.g. account deletion's 409 lists its `reasons`)
    throw new FrenzsaveError(res.status >= 500 ? "upstream_error" : "bad_request", message, res.status, json ?? undefined);
  }

  /* ------------------------------ internals ------------------------------ */

  protected async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return (await this.requestEnvelope<T>(path, options)).data;
  }

  protected requestEnvelope<T>(path: string, options: RequestOptions = {}): Promise<{ data: T; meta?: ApiEnvelopeMeta }> {
    const method = options.method ?? "GET";
    const url = this.buildUrl(path, options.query);
    const dedupe = method === "GET" && !options.noDedupe;

    if (dedupe) {
      const existing = this.inflight.get(url) as Promise<{ data: T; meta?: ApiEnvelopeMeta }> | undefined;
      if (existing) return existing;
    }

    const promise = this.execute<T>(method, url, options).finally(() => {
      if (dedupe) this.inflight.delete(url);
    });
    if (dedupe) this.inflight.set(url, promise);
    return promise;
  }

  private async execute<T>(method: string, url: string, options: RequestOptions): Promise<{ data: T; meta?: ApiEnvelopeMeta }> {
    let attempt = 0;
    for (;;) {
      try {
        return await this.once<T>(method, url, options);
      } catch (err) {
        const retriable = err instanceof FrenzsaveError && RETRYABLE.has(err.code);
        if (!retriable || attempt >= this.maxRetries || options.signal?.aborted) throw err;
        const backoff = Math.min(2000, 250 * 2 ** attempt) + Math.random() * 150;
        await sleep(backoff, options.signal);
        attempt++;
      }
    }
  }

  private async once<T>(method: string, url: string, options: RequestOptions): Promise<{ data: T; meta?: ApiEnvelopeMeta }> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.client) headers["X-Client"] = this.client;
    const device = await this.deviceId();
    if (device) headers["X-Frenz-Device"] = device;
    const token = this.getToken ? await this.getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    // Compose the caller's signal with our timeout.
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new DOMExceptionLike("timeout")), options.timeoutMs ?? this.timeoutMs);

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timedOut = (e as { message?: string })?.message === "timeout" || ctrl.signal.reason === "timeout";
      throw new FrenzsaveError(timedOut ? "timeout" : "network", timedOut ? "Request timed out." : "Network request failed.", 0);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    }

    const requestId = res.headers.get("X-Request-Id") ?? undefined;
    let json: ApiEnvelope<T> | null = null;
    try {
      json = (await res.json()) as ApiEnvelope<T>;
    } catch {
      /* non-JSON body */
    }

    if (json && json.ok) return { data: json.data, meta: json.meta };
    if (json && !json.ok) {
      throw new FrenzsaveError(json.error.code, json.error.message, res.status, json.error.details, requestId);
    }
    // Non-enveloped failure (proxy error, etc.).
    throw new FrenzsaveError(res.status >= 500 ? "upstream_error" : "bad_request", `Unexpected response (${res.status}).`, res.status, undefined, requestId);
  }

  protected buildUrl(path: string, query?: RequestOptions["query"]): string {
    const u = new URL(path.startsWith("http") ? path : `${this.baseUrl}${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
      }
    }
    return u.toString();
  }
}

type ApiEnvelopeMeta = NonNullable<Extract<ApiEnvelope<unknown>, { ok: true }>["meta"]>;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new FrenzsaveError("network", "Aborted.", 0));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new FrenzsaveError("network", "Aborted.", 0));
    }, { once: true });
  });
}

/** Minimal stand-in so `abort(reason)` carries a recognizable message everywhere. */
class DOMExceptionLike extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AbortError";
  }
}

