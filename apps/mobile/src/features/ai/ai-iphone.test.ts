import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { FrenzsaveError, POLICIES } from "@frenzsave/sdk";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("@/lib/secure-storage", () => ({ secureStore: () => ({ getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined }) }));
vi.mock("@/components/ui", () => ({}));

const { AI_CONSENT_BODY } = await import("./ai-consent");
const { reportReplyUrl, turnsToSend } = await import("./assistant-rules");
const { allowanceLine, FRAME_MAX_CHARS, writeError, writeInput, writeTool } = await import("./write-rules");
const { aiPanelTools, FREE_AI_TOOLS } = await import("../create/create-menu");

const app = (p: string) => readFileSync(resolve(__dirname, "../../app", p), "utf8");
const SELLING = /\$|₦|price|buy|purchase|subscribe|upgrade|\bpro\b|credits?\b|website/i;

describe("Frenz AI on iPhone", () => {
  it("the Create panel on iPhone holds only in-app tools and opens no website", () => {
    const ios = aiPanelTools("ios");
    expect(ios.map((t) => t.id)).toEqual(["text-to-video", "image-to-video", "lip-sync", "voice-clone", "ask", "describe", "caption"]);
    for (const t of ios) expect(t.route, t.id).toBeTruthy();
    // Android keeps the website's tools
    expect(aiPanelTools("android").some((t) => t.id === "lip-sync")).toBe(true);
    // the screen never opens a website tool on iPhone
    expect(app("(tabs)/create.tsx")).toMatch(/if \(t\.path && !ios\) void openExternal/);
  });

  it("every in-app tool's screen exists", () => {
    for (const t of [...FREE_AI_TOOLS, ...aiPanelTools("ios")]) {
      const file = `${t.route!.split("?")[0]!.slice(1)}.tsx`;
      expect(() => app(file), file).not.toThrow();
    }
  });

  it("every AI screen asks before it sends anything", () => {
    for (const f of ["ai-chat.tsx", "ai-write.tsx", "ai-video.tsx", "ai-lip-sync.tsx", "ai-voice-clone.tsx"]) expect(app(f), f).toMatch(/await ensureAiConsent\(router\)/);
    // teeth: a screen without the ask fails
    expect("const send = async () => { await getApi().assistant([]) }").not.toMatch(/await ensureAiConsent\(router\)/);
  });

  it("the notice names the same providers as the AI Use Policy, and sells nothing", () => {
    const policy = POLICIES.find((p) => p.id === "ai-policy")!.sections.flatMap((s) => s.body).join(" ");
    for (const who of ["Anthropic (Claude)", "Kling AI"]) {
      expect(AI_CONSENT_BODY).toContain(who);
      expect(policy).toContain(who);
    }
    expect(AI_CONSENT_BODY).not.toMatch(SELLING);
  });

  it("no AI screen shows a price or points elsewhere to buy on iPhone", () => {
    // the words a person can read: string literals and JSX text, not identifiers such as `out.credits`
    const words = (src: string) => [...src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").matchAll(/"([^"\n]*)"|>([^<>{}\n]+)</g)].map((m) => m[1] ?? m[2]).join(" | ");
    for (const f of ["ai-chat.tsx", "ai-write.tsx"]) expect(words(app(f)), f).not.toMatch(/credits?\b|price|upgrade|subscribe|buy/i);
    // teeth
    expect(words('<AppText>Buy more credits</AppText>')).toMatch(/credits?\b/i);
  });
});

describe("assistant rules", () => {
  it("sends the last turns, starting with the member", () => {
    const turns = Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: String(i) }));
    const sent = turnsToSend(turns);
    expect(sent.length).toBeLessThanOrEqual(12);
    expect(sent[0]!.role).toBe("user");
    expect(turnsToSend([{ role: "assistant", content: "hi" }])).toEqual([]);
  });
  it("a report quotes the reply to support", () => {
    const url = reportReplyUrl("bad answer");
    expect(url.startsWith("mailto:support@frenzsave.com?")).toBe(true);
    expect(decodeURIComponent(url)).toContain("bad answer");
  });
});

describe("writing tool rules", () => {
  it("builds a frame from a photo, and refuses one too large", () => {
    expect(writeInput("describe", { base64: "abc", mime: "image/png" })).toEqual({ tool: "describe", mediaKind: "image", frames: ["data:image/png;base64,abc"] });
    expect(writeInput("caption", { base64: "a".repeat(FRAME_MAX_CHARS), mime: null })).toBeNull();
    expect(writeInput("caption", {})).toBeNull();
  });
  it("sends text with the target language for translate", () => {
    expect(writeInput("translate", { text: "  hola ", language: "French" })).toEqual({ tool: "translate", mediaKind: "image", text: "Target language: French\n\nhola" });
    expect(writeInput("translate", { text: " " })).toBeNull();
  });
  it("says the allowance as free uses, never money", () => {
    expect(allowanceLine({ used: 3, limit: 10 })).toBe("7 of 10 free uses left today");
    expect(allowanceLine({ used: 12, limit: 10 })).toBe("0 of 10 free uses left today");
    expect(allowanceLine(null)).toBeNull();
  });
  it("a used-up day never mentions buying", () => {
    const quota = new FrenzsaveError("bad_request", "You've used today's Frenz AI credits.", 429, { code: "QUOTA" });
    expect(writeError(quota)).toBe("You've used today's free Frenz AI uses. They come back tomorrow.");
    expect(writeError(quota)).not.toMatch(SELLING);
  });
  it("an unknown tool falls back to the first", () => {
    expect(writeTool("nope").id).toBe("describe");
    expect(writeTool("translate").id).toBe("translate");
  });
});
