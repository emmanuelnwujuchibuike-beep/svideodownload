import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Create Post's server rules, held to the real files (owner brief 2026-11-06). Each check names the protection it guards
 * and includes a broken version that must fail.
 */
const ROOT = process.cwd();
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");
const routes = (() => {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${d}/${e.name}`);
      else if (e.name === "route.ts") out.push(`${d}/${e.name}`);
    }
  };
  walk("app/api/compose");
  return out;
})();

/** A route handler is safe when every exported method goes through composeRoute (sign-in, rate limit, error words). */
const guarded = (code: string) => {
  const handlers = [...code.matchAll(/export (?:async )?function (GET|POST|PATCH|PUT|DELETE)\(request: Request\) \{\n\s*return composeRoute\(/g)].length;
  const exported = [...code.matchAll(/export (?:async )?function (GET|POST|PATCH|PUT|DELETE)\(/g)].length;
  return exported > 0 && handlers === exported;
};

describe("every Create Post route", () => {
  it("there are routes, and each method signs in and rate-limits through composeRoute", () => {
    expect(routes.length).toBeGreaterThanOrEqual(9);
    for (const r of routes) expect(guarded(src(r)), r).toBe(true);
  });
  it("teeth: a handler that skips composeRoute is caught", () => {
    expect(guarded(`export function POST(request: Request) {\n  return NextResponse.json({ ok: true });\n}`)).toBe(false);
  });
  it("never takes the member from the request: the id is the session's", () => {
    for (const r of routes) expect(src(r), r).not.toMatch(/body\.(userId|ownerId|owner_id|publisherId)/);
  });
  it("the wrapper verifies the member with getUser() (cookie or app Bearer), never getSession()", () => {
    const w = src("lib/compose/route.ts");
    expect(w).toContain("await getRequestSupabase(request)");
    expect(w).not.toContain("getSession(");
    // the helper it relies on verifies both ways with the auth server
    const h = src("lib/supabase/request-client.ts");
    expect(h).toContain("client.auth.getUser(token)");
    expect(h).toContain("supabase.auth.getUser()");
    expect(h).not.toContain("getSession(");
  });
});

describe("publish happens once", () => {
  const s = src("lib/compose/server.ts");
  it("the draft is claimed (open → publishing) before anything is written", () => {
    const claim = s.indexOf('.update({ status: "publishing" })');
    expect(claim).toBeGreaterThan(-1);
    expect(s.slice(claim, claim + 200)).toContain('.eq("status", "open")');
    expect(claim).toBeLessThan(s.indexOf("await writePost("));
  });
  it("a second post for the same draft is impossible: the unique client_draft_id answers with the first", () => {
    expect(s).toContain("client_draft_id: d.client_draft_id");
    expect(s).toMatch(/error\?\.code === "23505"[\s\S]{0,300}\.eq\("client_draft_id", d\.client_draft_id\)/);
    expect(src("supabase/migrations/0326_create_post.sql")).toContain("create unique index if not exists posts_client_draft_uidx on public.posts (publisher_id, client_draft_id)");
  });
  it("a failure after the claim puts the draft back and removes the half-made post", () => {
    const c = s.slice(s.indexOf("} catch (e) {", s.indexOf("export async function publishDraft")));
    expect(c.slice(0, 300)).toMatch(/posts"\)\.delete\(\)\.eq\("id", postId\)[\s\S]*status: "open"/);
  });
  it("nothing is published while an item is still uploading", () => {
    expect(s).toMatch(/upload_status !== "uploaded"[\s\S]{0,40}refuse\("uploading", 409, "Hang on, still uploading\."\)/);
  });
});

describe("an upload is believed only from storage", () => {
  const s = src("lib/compose/server.ts");
  it("complete checks the object exists and is the registered size before marking it uploaded", () => {
    const fn = s.slice(s.indexOf("export async function completeMedia"), s.indexOf("export async function updateMedia"));
    expect(fn.indexOf("await headR2(")).toBeGreaterThan(-1);
    expect(fn.indexOf("await headR2(")).toBeLessThan(fn.indexOf('upload_status: "uploaded"'));
    expect(fn).toMatch(/Math\.abs\(head!\.size - Number\(m\.size_bytes\)\)/);
  });
  it("every file lives under the member's own folder", () => {
    expect(s).toContain("const key = `${userId}/posts/${draftId}/${id}/original.${extensionFor(input.mime)}`;");
  });
  it("a GIF is fetched only from GIPHY's media host, and copied into our storage", () => {
    const g = src("app/api/compose/gifs/route.ts");
    expect(g).toContain("/^https:\\/\\/media\\d*\\.giphy\\.com\\//.test(pick.url)");
    expect(g).toContain("addServerMedia(");
  });
});

describe("keys stay on the server, and no model is called (owner, 2026-11-06)", () => {
  it("the GIPHY and Mapbox keys appear in server routes only", () => {
    for (const d of ["features", "components"]) {
      const walk = (dir: string): string[] =>
        readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : []));
      for (const f of walk(d)) expect(src(f), f).not.toMatch(/GIPHY_API_KEY|MAPBOX_TOKEN/);
    }
  });
  it("captions and alt text use the written templates, never an AI model", () => {
    for (const f of ["app/api/compose/captions/route.ts", "lib/compose/rules.ts", "lib/compose/server.ts"]) expect(src(f), f).not.toMatch(/anthropic|claude-|openai|@ai-sdk/i);
  });
});

describe("a caption on its own is a post (owner, 2026-11-27)", () => {
  const s = src("lib/compose/server.ts");
  it("text-only posts are on, and the composer screen lets the Post button through for a caption", () => {
    expect(s).toContain("export const TEXT_ONLY_POSTS = true;");
    expect(src("features/create/post/create-post-screen.tsx")).toContain("(c.jobs.length > 0 || caption.trim().length > 0)");
  });
  it("it is written as the 'text' kind every render path knows (migration 0128) — never an empty 'image'", () => {
    expect(s).toContain('media_kind: !first ? "text" : first.kind === "video" ? "video" : "image",');
    expect(s).toContain("const sourceUrl = first?.url ?? `frenz:text:${d.id}`;");
    // teeth: the kind the database allows for a write-up is 'text'
    expect(src("supabase/migrations/0128_text_only_posts.sql")).toContain("check (media_kind in ('video', 'image', 'audio', 'text'))");
  });
  it("the header row sits BELOW the status bar in the installed app (owner screenshot, 2026-11-27)", () => {
    const screen = src("features/create/post/create-post-screen.tsx");
    const header = screen.slice(screen.indexOf("<header"), screen.indexOf(">", screen.indexOf("<header")));
    expect(header).toContain("min-h-[calc(3.5rem+env(safe-area-inset-top))]");
    expect(header).toContain("pt-[env(safe-area-inset-top)]");
    // teeth: a fixed h-14 with the inset padding on the same box is what pushed the buttons into the clock
    expect(header).not.toMatch(/\bh-14\b/);
  });
  it("an EMPTY draft is still refused", () => {
    expect(s).toContain('if (!caption && !f.poll) refuse("empty", 400, "Write something or add a photo or video.");');
  });
});
