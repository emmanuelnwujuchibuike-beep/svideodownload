import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  daysUntil,
  DELETION_GRACE_DAYS,
  LOCK_SCREEN,
  MIN_PASSWORD,
  NOTIFICATION_CATEGORIES,
  PRESENCE,
  PRIVACY_GROUPS,
  withKeyword,
} from "./spec";

const root = resolve(__dirname, "../../../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

/** The values app/api/privacy accepts for each key, read from its zod schema. */
function privacySchema(): Map<string, "boolean" | string[]> {
  const src = read("app/api/privacy/route.ts");
  const named = (name: string) => {
    const m = src.match(new RegExp(`const ${name} = z\\.enum\\(\\[([^\\]]+)\\]\\)`));
    return m ? [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!) : null;
  };
  const constList = (file: string, name: string) => {
    const m = read(file).match(new RegExp(`export const ${name} = \\[([^\\]]+)\\]`));
    return m ? [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!) : null;
  };
  const out = new Map<string, "boolean" | string[]>();
  for (const m of src.matchAll(/^\s+(\w+): (.+)\.optional\(\),$/gm)) {
    const [key, expr] = [m[1]!, m[2]!];
    if (expr === "z.boolean()") out.set(key, "boolean");
    else if (/^\w+$/.test(expr) && named(expr)) out.set(key, named(expr)!);
    else if (expr.startsWith("z.enum([")) out.set(key, [...expr.matchAll(/"([^"]+)"/g)].map((x) => x[1]!));
    else if (expr === "z.enum(REQUEST_POLICIES)") out.set(key, constList("lib/social/friend-requests/trust.ts", "REQUEST_POLICIES")!);
    else if (expr === "z.enum(FOLLOW_POLICIES)") out.set(key, constList("lib/social/follow-policy.ts", "FOLLOW_POLICIES")!);
    else if (expr === "z.enum(PLAN_BADGE_AUDIENCES)") out.set(key, constList("lib/social/plan-badge.ts", "PLAN_BADGE_AUDIENCES")!);
  }
  return out;
}

describe("settings spec matches what the server accepts", () => {
  const schema = privacySchema();

  it("reads the privacy schema (guard against a parser that finds nothing)", () => {
    expect(schema.get("allow_indexing")).toBe("boolean");
    expect(schema.get("follow_policy")).toContain("approval");
    expect(schema.size).toBeGreaterThan(20);
  });

  it("every privacy row is a key the server takes, with values it accepts", () => {
    for (const row of PRIVACY_GROUPS.flatMap((g) => g.rows)) {
      const accepted = schema.get(row.key);
      expect(accepted, row.key).toBeDefined();
      if (row.kind === "toggle") expect(accepted, row.key).toBe("boolean");
      else expect([...row.choices.map((c) => c.value)].sort(), row.key).toEqual([...(accepted as string[])].sort());
    }
  });

  it("would fail on a value the server rejects (teeth)", () => {
    const bad = { key: "comments_policy", choices: [{ value: "friends" }] };
    expect(schema.get(bad.key)).not.toContain(bad.choices[0]!.value);
  });

  it("notification categories are the registry's", () => {
    const src = read("lib/platform/notifications-registry.ts");
    const union = src.match(/export type NotificationCategory =([^;]+);/)![1]!;
    expect(NOTIFICATION_CATEGORIES.map((c) => c.key).sort()).toEqual([...union.matchAll(/"([^"]+)"/g)].map((x) => x[1]!).sort());
  });

  it("lock-screen choices are the server's", () => {
    expect(read("app/api/notification-settings/route.ts")).toContain(`lockScreen: z.enum([${LOCK_SCREEN.map((l) => `"${l.value}"`).join(", ")}])`);
  });

  it("online statuses are the server's", () => {
    expect(read("lib/social/presence-status.ts")).toContain(`export type PresenceStatus = ${PRESENCE.map((p) => `"${p.value}"`).join(" | ")};`);
  });

  it("deletion grace period is the server's", () => {
    expect(read("lib/account/deletion.ts")).toContain(`export const ACCOUNT_DELETION_GRACE_DAYS = ${DELETION_GRACE_DAYS};`);
  });

  it("password minimum is the server's", () => {
    expect(read("lib/auth/password-code.ts")).toContain(`export const MIN_MEMBER_PASSWORD_LENGTH = ${MIN_PASSWORD};`);
  });
});

describe("helpers", () => {
  it("adds filter words like the website", () => {
    expect(withKeyword(["spam"], "  SPAM ")).toEqual(["spam"]);
    expect(withKeyword([], "  Rude ")).toEqual(["rude"]);
    expect(withKeyword(Array.from({ length: 50 }, (_, i) => `w${i}`), "x")).toHaveLength(50);
    expect(withKeyword([], "   ")).toEqual([]);
  });

  it("counts whole days left, never negative", () => {
    const now = Date.UTC(2026, 0, 1);
    expect(daysUntil(new Date(now + 29.2 * 864e5).toISOString(), now)).toBe(30);
    expect(daysUntil(new Date(now - 864e5).toISOString(), now)).toBe(0);
  });
});

describe("Stories and Discovery match the website", () => {
  it("offers the website's story choices, in its words", async () => {
    const { STORY_AUDIENCE, STORY_REPLIES } = await import("./spec");
    const src = read("lib/social/story-settings.ts");
    for (const o of [...STORY_AUDIENCE, ...STORY_REPLIES]) {
      expect(src).toContain(`key: "${o.value}", label: "${o.label}", blurb: "${o.hint}"`);
    }
  });
  it("offers exactly the website's optional search fields", async () => {
    const { DISCOVERY_FIELDS } = await import("./spec");
    const src = read("lib/discovery/fields.ts");
    const optional = [...src.matchAll(/key: "(\w+)",\s+label: "([^"]+)",\s+blurb: "([^"]+)",[\s\S]*?required: (true|false)/g)].filter((m) => m[4] === "false");
    expect(DISCOVERY_FIELDS.map((f) => [f.key, f.label, f.hint])).toEqual(optional.map((m) => [m[1], m[2], m[3]]));
  });
  it("turns a field on and off", async () => {
    const { toggledField } = await import("./spec");
    expect(toggledField(["headline"], "city", true)).toEqual(["headline", "city"]);
    expect(toggledField(["headline", "city"], "city", false)).toEqual(["headline"]);
    expect(toggledField(["city"], "city", true)).toEqual(["city"]);
  });
});
