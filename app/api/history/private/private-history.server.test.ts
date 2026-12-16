import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/**
 * Private History (0354) on the app side, driven through the REAL routes (/api/history/private, /api/vault) and the REAL
 * lib/private-history/server.ts over an in-memory database. The SQL (policies, counted attempts, locks, sessions,
 * resets) is proven against real PostgreSQL in supabase/tests/0354_private_history.pglite.mjs (62 checks, 6 mutants).
 * Pinned here:
 *   · a LOCKED browser gets titles only — no source link, no picture, no file — from every route, a direct API call
 *     included, and a guest gets nothing at all;
 *   · the vault answers a private file's key with the same 404 as "not kept" until this browser is unlocked, and
 *     Remove / Clear history never delete a private file;
 *   · the PIN: the server decides the format, a wrong PIN opens nothing, the right one sets an httpOnly Strict cookie,
 *     and neither the PIN nor its hash ever leaves for the database as plain digits;
 *   · Move to Private needs a PIN and takes EVERY row of that download; Return / Delete need the unlock session.
 */
let db: FakeDb;
let sessionUser: { id: string; email?: string; email_confirmed_at?: string | null } | null;
const jar = new Map<string, { value: string; opts?: Record<string, unknown> }>();
const kept = new Map<string, number>();
const deleted: string[] = [];
const emails: { to: string; intro: string }[] = [];

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.has(n) ? { value: jar.get(n)!.value } : undefined),
    set: (n: string, value: string, opts?: Record<string, unknown>) => void jar.set(n, { value, opts }),
    delete: (n: string) => void jar.delete(n),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: sessionUser } }) } }) }));
vi.mock("@/lib/rate-limit", () => {
  const open = { limit: async () => ({ success: true }) };
  return { otpLimiter: open, clientId: () => "203.0.113.9" };
});
let plan: "free" | "pro" = "free";
vi.mock("@/lib/monetization/plan", async (orig) => {
  const real = await orig<typeof import("@/lib/monetization/plan")>();
  return { ...real, getUserPlan: async () => plan, getPlanLimits: async () => real.DEFAULT_PLAN_LIMITS };
});
// after(): queued here and run by the test (outside Next there is no request scope to run it in)
const afterTasks: (() => unknown)[] = [];
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void afterTasks.push(fn) }));
vi.mock("@/lib/email/resend", () => ({ hasResend: true, sendProductEmail: async (to: string, m: { intro: string }) => (emails.push({ to, intro: m.intro }), true) }));
vi.mock("@/lib/storage/r2", async (orig) => ({
  ...(await orig<typeof import("@/lib/storage/r2")>()),
  hasPrivateR2: true,
  headPrivate: async (k: string) => (kept.has(k) ? { size: kept.get(k)!, contentType: "video/mp4" } : null),
  presignPrivateGet: async (k: string) => `https://r2.test/get/${k}`,
  presignPrivatePut: async (k: string) => `https://r2.test/put/${k}`,
  deletePrivate: async (k: string) => void (deleted.push(k), kept.delete(k)),
  listPrivatePrefix: async (p: string) => [...kept.keys()].filter((k) => k.startsWith(p)),
}));

const PEPPER = "route-test-pepper-0123456789abcdef0123456789";
const route = await import("./route");
const vaultRoute = await import("../../vault/route");
const server = await import("@/lib/private-history/server");
const { vaultKey } = await import("@/lib/vault/vault");

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const MY_PIN = "4829";
const SECRET = "https://www.tiktok.com/@me/video/7000000000000000001";
const SEP = "~|~";
const post = (body: unknown) => new Request("https://www.frenzsave.com/api/history/private", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const fmt = (formatId: string, kind: string) => [formatId, kind, "720p", "1000", "", ""].join(SEP);

// the database's half of the PIN, at its documented answers (the rules themselves: the PGlite suite)
let pin: { hash: string; salt: string; params: Record<string, unknown> } | null;
let sessions: Map<string, { user: string; tokenHash: string; live: boolean }>;
const rpcArgs: Record<string, unknown>[] = [];

function scriptDb() {
  db.rpc.history_pin_status = () => ({ data: { set: !!pin, locked_until: null, timeout_minutes: 5 }, error: null });
  db.rpc.set_history_pin = (a) => {
    rpcArgs.push(a);
    if (pin) return { data: { ok: false, reason: "exists" }, error: null };
    pin = { hash: String(a.p_hash), salt: String(a.p_salt), params: a.p_params as Record<string, unknown> };
    return { data: { ok: true }, error: null };
  };
  db.rpc.begin_history_pin_attempt = () => (pin ? { data: { ok: true, attempt_id: crypto.randomUUID(), salt: pin.salt.slice(2), params: pin.params, left: 4 }, error: null } : { data: { ok: false, reason: "no_pin" }, error: null });
  db.rpc.unlock_private_history = (a) => {
    rpcArgs.push(a);
    if (!pin || a.p_derived !== pin.hash) return { data: { ok: false, reason: "failed" }, error: null };
    const id = crypto.randomUUID();
    sessions.set(id, { user: String(a.p_user), tokenHash: String(a.p_token_hash), live: true });
    return { data: { ok: true, session_id: id, timeout_minutes: 5 }, error: null };
  };
  db.rpc.private_history_session = (a) => {
    const s = sessions.get(String(a.p_session));
    return { data: { ok: !!s && s.live && s.user === a.p_user && s.tokenHash === a.p_token_hash }, error: null };
  };
  db.rpc.lock_private_history = (a) => {
    for (const [id, s] of sessions) if (s.user === a.p_user && (a.p_session == null || a.p_session === id)) s.live = false;
    return { data: { ok: true }, error: null };
  };
  db.rpc.revoke_private_history_session = (a) => {
    const s = sessions.get(String(a.p_session));
    if (s) s.live = false;
    return { data: { ok: true }, error: null };
  };
  db.rpc.request_history_pin_reset = () => ({ data: { ok: true, issued: true, expires_minutes: 10 }, error: null });
}

beforeEach(() => {
  vi.stubEnv("FRENZ_COIN_PIN_PEPPER", PEPPER);
  sessionUser = { id: ME, email: "me@t.test", email_confirmed_at: "2026-01-01T00:00:00Z" };
  jar.clear();
  kept.clear();
  deleted.length = 0;
  emails.length = 0;
  afterTasks.length = 0;
  rpcArgs.length = 0;
  pin = null;
  plan = "free";
  sessions = new Map();
  db = fakeDb({
    downloads: [
      { id: "aaaaaaaa-0000-4000-8000-000000000001", user_id: ME, source_url: SECRET, platform: "tiktok", title: "my secret", thumbnail: "https://cdn.test/secret.jpg", format: fmt("best", "video"), is_private: true, private_since: "2026-12-15T00:00:00Z", created_at: "2026-12-14T00:00:00Z" },
      { id: "aaaaaaaa-0000-4000-8000-000000000002", user_id: ME, source_url: "https://x.test/normal", platform: "x", title: "normal", thumbnail: null, format: fmt("best", "video"), is_private: false, private_since: null, created_at: "2026-12-13T00:00:00Z" },
      { id: "aaaaaaaa-0000-4000-8000-000000000003", user_id: OTHER, source_url: "https://x.test/theirs", platform: "x", title: "theirs", thumbnail: null, format: fmt("best", "video"), is_private: true, private_since: "2026-12-15T00:00:00Z", created_at: "2026-12-12T00:00:00Z" },
    ],
  });
  scriptDb();
  kept.set(vaultKey(ME, SECRET, "best", "video"), 1234);
});
afterEach(() => vi.unstubAllEnvs());

async function createAndUnlock() {
  expect((await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }))).status).toBe(200);
  const r = await route.POST(post({ action: "unlock", pin: MY_PIN }));
  expect(r.status).toBe(200);
}
const leaks = (body: unknown) => JSON.stringify(body).includes(SECRET) || JSON.stringify(body).includes("secret.jpg") || JSON.stringify(body).includes("r2.test");

describe("a locked browser learns titles only", () => {
  it("a guest gets nothing", async () => {
    sessionUser = null;
    const g = await (await route.GET()).json();
    expect(g).toEqual({ signedIn: false });
    for (const action of [{ action: "link", id: "aaaaaaaa-0000-4000-8000-000000000001" }, { action: "unprivate", ids: ["aaaaaaaa-0000-4000-8000-000000000001"] }, { action: "delete", ids: ["aaaaaaaa-0000-4000-8000-000000000001"] }, { action: "unlock", pin: MY_PIN }]) {
      expect((await route.POST(post(action))).status).toBe(401);
    }
  });

  it("🔴 PIN set but locked: no link, no picture, no file — by GET or a direct API call", async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    const g = await (await route.GET()).json();
    expect(g.unlocked).toBe(false);
    expect(g.items).toHaveLength(1); // mine only, never OTHER's
    // 🔴 the whole tab is behind the PIN: locked, not even a title — only the id and the one-way fingerprint
    expect(Object.keys(g.items[0]).sort()).toEqual(["id", "match"]);
    expect(JSON.stringify(g)).not.toContain("my secret");
    expect(leaks(g)).toBe(false);
    const link = await route.POST(post({ action: "link", id: "aaaaaaaa-0000-4000-8000-000000000001" }));
    expect(link.status).toBe(401);
    expect(leaks(await link.json())).toBe(false);
    expect((await route.POST(post({ action: "unprivate", ids: ["aaaaaaaa-0000-4000-8000-000000000001"] }))).status).toBe(401);
    expect((await route.POST(post({ action: "delete", ids: ["aaaaaaaa-0000-4000-8000-000000000001"] }))).status).toBe(401);
    expect(db.tables.downloads!.find((r) => r.id === "aaaaaaaa-0000-4000-8000-000000000001")!.is_private).toBe(true);
    expect(deleted).toEqual([]);
  });

  it("🔴 a forged cookie (a real session id, a made-up token) is still locked", async () => {
    await createAndUnlock();
    const [sid] = jar.get("fz_private")!.value.split(".");
    jar.set("fz_private", { value: `${sid}.${"A".repeat(43)}` });
    expect((await (await route.GET()).json()).unlocked).toBe(false);
    expect((await route.POST(post({ action: "link", id: "aaaaaaaa-0000-4000-8000-000000000001" }))).status).toBe(401);
  });

  it("🔴 another member's unlocked cookie opens nothing of mine", async () => {
    await createAndUnlock();
    sessionUser = { id: OTHER };
    expect((await route.POST(post({ action: "link", id: "aaaaaaaa-0000-4000-8000-000000000001" }))).status).toBe(401);
  });
});

describe("the vault keeps a private file behind the PIN", () => {
  const vget = () => vaultRoute.GET(new Request(`https://www.frenzsave.com/api/vault?url=${encodeURIComponent(SECRET)}&formatId=best&kind=video`));
  it("🔴 locked: the same 404 as 'not kept'; unlocked: the short link", async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    const locked = await vget();
    expect(locked.status).toBe(404);
    expect(leaks(await locked.json())).toBe(false);
    await route.POST(post({ action: "unlock", pin: MY_PIN }));
    const open = await vget();
    expect(open.status).toBe(200);
    expect((await open.json()).url).toContain("r2.test/get/");
  });
  it("🔴 Remove and Clear history never delete a private file", async () => {
    const normalKey = vaultKey(ME, "https://x.test/normal", "best", "video");
    kept.set(normalKey, 10);
    const del = (body: unknown) => vaultRoute.DELETE(new Request("https://www.frenzsave.com/api/vault", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect((await del({ items: [{ url: SECRET, formatId: "best", kind: "video" }] })).status).toBe(200);
    expect((await del({ all: true })).status).toBe(200);
    expect(deleted).toEqual([normalKey]);
    expect(kept.has(vaultKey(ME, SECRET, "best", "video"))).toBe(true);
  });
  it("can't tell what is private (database down): fail closed", async () => {
    db.failOn.downloads = "connection refused";
    expect((await vget()).status).toBe(404);
  });
});

describe("the PIN", () => {
  it("the server decides the format: 4-6 digits, not repeated, not a run", () => {
    for (const bad of ["123", "1234567", "12a4", "", null, 4829, "1111", "1234", "9876", "567890"]) expect(server.privatePinProblem(bad)).not.toBeNull();
    for (const good of ["4829", "48291", "482915", "1357"]) expect(server.privatePinProblem(good)).toBeNull();
  });

  it("a wrong PIN opens nothing; the right one sets an httpOnly, SameSite=Strict cookie; no plain PIN reaches the database", async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    expect((await route.POST(post({ action: "unlock", pin: "5937" }))).status).toBe(401);
    expect(jar.has("fz_private")).toBe(false);
    expect((await route.POST(post({ action: "unlock", pin: MY_PIN }))).status).toBe(200);
    const c = jar.get("fz_private")!;
    expect(c.opts).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/" });
    expect(JSON.stringify(rpcArgs)).not.toContain(MY_PIN);
    expect(JSON.stringify(rpcArgs)).not.toContain(c.value.split(".")[1]); // the token itself is never stored, only its HMAC
  });

  it("no pepper configured: nothing is asked (fail closed)", async () => {
    vi.stubEnv("FRENZ_COIN_PIN_PEPPER", "");
    expect((await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }))).status).toBe(503);
    expect((await route.POST(post({ action: "unlock", pin: MY_PIN }))).status).toBe(503);
  });

  it("Lock ends this browser's session, even signed out", async () => {
    await createAndUnlock();
    sessionUser = null;
    expect((await route.POST(post({ action: "lock" }))).status).toBe(200);
    expect(jar.has("fz_private")).toBe(false);
    sessionUser = { id: ME };
    expect([...sessions.values()].every((s) => !s.live)).toBe(true);
  });

  it("Forgot PIN emails a code only to the confirmed address, and the answer never says whether it was sent", async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    const r = await (await route.POST(post({ action: "reset_request" }))).json();
    expect(r.ok).toBe(true);
    expect(emails).toHaveLength(1);
    expect(emails[0]!.to).toBe("me@t.test");
    sessionUser = { id: ME, email: "me@t.test", email_confirmed_at: null };
    const again = await (await route.POST(post({ action: "reset_request" }))).json();
    expect(again).toEqual(r);
    expect(emails).toHaveLength(1);
  });
});

describe("Private storage: Free keeps up to 1 GB (owner 2026-12-15)", () => {
  const GB = 1024 ** 3;
  const mb = (n: number) => n * 1024 ** 2;
  const item = { url: "https://x.test/normal", formatId: "best", kind: "video", platform: "x", title: "normal" };
  beforeEach(async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    db.tables.downloads!.find((r) => r.source_url === SECRET)!.private_bytes = mb(900); // already private
    kept.set(vaultKey(ME, item.url, "best", "video"), mb(200)); // the one to move
  });
  it("🔴 a move that would pass 1 GB on Free is refused, and nothing changes", async () => {
    const r = await route.POST(post({ action: "move", items: [item] }));
    expect(r.status).toBe(403);
    const j = await r.json();
    expect(j.reason).toBe("storage_full");
    expect(j.error).toContain("1 GB");
    expect(db.tables.downloads!.find((x) => x.source_url === item.url)!.is_private).toBe(false);
  });
  it("🔴 the upload itself is refused when it would pass 1 GB", async () => {
    kept.delete(vaultKey(ME, item.url, "best", "video"));
    const r = await route.POST(post({ action: "prepare", url: item.url, formatId: "best", kind: "video", size: mb(200) }));
    expect(r.status).toBe(403);
    expect(JSON.stringify(await r.json())).not.toContain("r2.test/put");
  });
  it("within 1 GB it moves, and the item's size is counted", async () => {
    kept.set(vaultKey(ME, item.url, "best", "video"), mb(50));
    expect((await route.POST(post({ action: "move", items: [item] }))).status).toBe(200);
    expect(db.tables.downloads!.find((x) => x.source_url === item.url)).toMatchObject({ is_private: true, private_bytes: mb(50) });
    const g = await (await route.GET()).json();
    expect(g.storage).toEqual({ used: mb(950), limit: GB });
  });
  it("Pro has no cap", async () => {
    plan = "pro";
    expect((await route.POST(post({ action: "move", items: [item] }))).status).toBe(200);
    expect((await (await route.GET()).json()).storage.limit).toBeNull();
  });
  it("Return to History frees the space", async () => {
    kept.set(vaultKey(ME, item.url, "best", "video"), mb(50));
    await route.POST(post({ action: "move", items: [item] }));
    await route.POST(post({ action: "unlock", pin: MY_PIN }));
    const id = (await (await route.GET()).json()).items.find((i: { url: string }) => i.url === item.url).id;
    await route.POST(post({ action: "unprivate", ids: [id] }));
    expect((await (await route.GET()).json()).storage.used).toBe(mb(900));
  });
});

describe("0356 not applied yet (live on 2026-12-15): Private still works, and the 1 GB cap still holds", () => {
  const GB = 1024 ** 3;
  const mb = (n: number) => n * 1024 ** 2;
  const item = { url: "https://x.test/normal", formatId: "best", kind: "video", platform: "x", title: "normal" };
  // the database as it is live: no downloads.private_bytes — any read or write naming it answers 42703
  beforeEach(async () => {
    const real = db.client() as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
    const missing = { data: null, error: { code: "42703", message: "column downloads.private_bytes does not exist" } };
    const broken = { then: (res: (r: unknown) => unknown) => Promise.resolve(missing).then(res), select: () => broken, single: () => broken, in: () => broken, eq: () => broken, order: () => broken, range: () => broken };
    db.client = () => ({
      ...real,
      rpc: (real as unknown as { rpc: unknown }).rpc,
      from: (t: string) => {
        const b = real.from(t);
        return new Proxy(b, {
          get(target, k) {
            if (k === "select") return (cols?: string, o?: unknown) => (String(cols ?? "").includes("private_bytes") ? broken : (target.select as (...a: unknown[]) => unknown)(cols, o));
            if (k === "update" || k === "insert") return (v: Record<string, unknown>) => ("private_bytes" in v ? broken : (target[k] as (v: unknown) => unknown)(v));
            return target[k as string];
          },
        });
      },
    });
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
  });
  it("🔴 Move to Private works (it answered 503 live)", async () => {
    kept.set(vaultKey(ME, item.url, "best", "video"), mb(10));
    expect((await route.POST(post({ action: "move", items: [item] }))).status).toBe(200);
    expect(db.tables.downloads!.find((x) => x.source_url === item.url)!.is_private).toBe(true);
  });
  it("🔴 the cap is measured from the kept files instead, so Free still stops at 1 GB", async () => {
    kept.set(vaultKey(ME, SECRET, "best", "video"), mb(900)); // the private item already kept
    kept.set(vaultKey(ME, item.url, "best", "video"), mb(200));
    const r = await route.POST(post({ action: "move", items: [item] }));
    expect(r.status).toBe(403);
    expect((await (await route.GET()).json()).storage).toEqual({ used: mb(900), limit: GB });
  });
});

describe("moving items", () => {
  const item = { url: "https://x.test/normal", formatId: "best", kind: "video", platform: "x", title: "normal" };
  it("Move to Private needs a PIN first", async () => {
    const r = await route.POST(post({ action: "move", items: [item] }));
    expect(r.status).toBe(409);
    expect(db.tables.downloads!.find((x) => x.source_url === item.url)!.is_private).toBe(false);
  });
  it("🔴 takes EVERY row of that download (a duplicate left behind would keep it in normal History), never another member's", async () => {
    db.tables.downloads!.push({ id: "aaaaaaaa-0000-4000-8000-000000000004", user_id: ME, source_url: item.url, platform: "x", title: "dup", format: fmt("best", "video"), is_private: false, created_at: "2026-12-11T00:00:00Z" });
    db.tables.downloads!.push({ id: "aaaaaaaa-0000-4000-8000-000000000005", user_id: OTHER, source_url: item.url, platform: "x", title: "theirs", format: fmt("best", "video"), is_private: false, created_at: "2026-12-11T00:00:00Z" });
    db.tables.downloads!.push({ id: "aaaaaaaa-0000-4000-8000-000000000006", user_id: ME, source_url: item.url, platform: "x", title: "audio", format: fmt("best", "audio"), is_private: false, created_at: "2026-12-11T00:00:00Z" });
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    kept.set(vaultKey(ME, item.url, "best", "video"), 10);
    expect((await route.POST(post({ action: "move", items: [item] }))).status).toBe(200);
    const byId = (id: string) => db.tables.downloads!.find((r) => r.id === id)!.is_private;
    expect(byId("aaaaaaaa-0000-4000-8000-000000000002")).toBe(true);
    expect(byId("aaaaaaaa-0000-4000-8000-000000000004")).toBe(true);
    expect(byId("aaaaaaaa-0000-4000-8000-000000000005")).toBe(false); // OTHER's
    expect(byId("aaaaaaaa-0000-4000-8000-000000000006")).toBe(false); // another format of it
    // unlocked, the Private list shows it once, and Return takes both rows back
    await route.POST(post({ action: "unlock", pin: MY_PIN }));
    const g = await (await route.GET()).json();
    expect(g.items.filter((i: { url: string }) => i.url === item.url)).toHaveLength(1);
    const id = g.items.find((i: { url: string }) => i.url === item.url).id;
    expect((await route.POST(post({ action: "unprivate", ids: [id] }))).status).toBe(200);
    expect(byId("aaaaaaaa-0000-4000-8000-000000000002")).toBe(false);
    expect(byId("aaaaaaaa-0000-4000-8000-000000000004")).toBe(false);
  });
  it("🔴 an item not saved to Private storage is refused — it would only ever load from its source", async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    const r = await route.POST(post({ action: "move", items: [item] }));
    expect(r.status).toBe(409);
    expect((await r.json()).reason).toBe("not_saved");
    expect(db.tables.downloads!.find((x) => x.source_url === item.url)!.is_private).toBe(false);
  });
  it("never synced on this device: the private row is created on the server", async () => {
    await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }));
    const fresh = { ...item, url: "https://x.test/fresh" };
    kept.set(vaultKey(ME, fresh.url, "best", "video"), 10);
    expect((await route.POST(post({ action: "move", items: [fresh] }))).status).toBe(200);
    expect(db.tables.downloads!.find((r) => r.source_url === fresh.url)).toMatchObject({ user_id: ME, is_private: true });
  });
  it("unlocked Delete removes the row and its kept file", async () => {
    await createAndUnlock();
    const r = await (await route.POST(post({ action: "delete", ids: ["aaaaaaaa-0000-4000-8000-000000000001"] }))).json();
    expect(r.removed).toBe(1);
    expect(db.tables.downloads!.some((x) => x.source_url === SECRET)).toBe(false);
    expect(deleted).toEqual([vaultKey(ME, SECRET, "best", "video")]);
  });
});

describe("admins see a new Private PIN (owner 2026-12-16)", () => {
  it("a PIN set up writes one private_pin_set row for Live activity, with the plan", async () => {
    expect((await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: MY_PIN }))).status).toBe(200);
    for (const t of afterTasks.splice(0)) await t();
    const rows = (db.tables.events ?? []).filter((r) => r.type === "private_pin_set");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ user_id: ME, metadata: { plan: "free" } });
  });
  it("teeth: a refused PIN (the two do not match) writes nothing", async () => {
    expect((await route.POST(post({ action: "set_pin", pin: MY_PIN, confirm: "9999" }))).status).toBe(400);
    for (const t of afterTasks.splice(0)) await t();
    expect((db.tables.events ?? []).filter((r) => r.type === "private_pin_set")).toHaveLength(0);
  });
});
