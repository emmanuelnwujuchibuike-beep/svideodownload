/**
 * The SDK's error, on its own. A page that only checks `e instanceof FrenzsaveError` imports it from here, not from
 * "@/lib/sdk": that index pulls in the whole FrenzsaveClient class (every method, none tree-shaken), which put the
 * entire client into the /home bundle by way of the repost sheet (lib/perf/budget.test.ts caught it, 2026-12-19).
 */
export class FrenzsaveError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  readonly requestId?: string;
  constructor(code: string, message: string, status: number, details?: unknown, requestId?: string) {
    super(message);
    this.name = "FrenzsaveError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}
