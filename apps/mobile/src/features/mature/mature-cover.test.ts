/**
 * Mature posts in the app (owner, 2026-12-19): a covered post shows a solid cover with an eye that leads to Settings,
 * and turning mature posts on asks first. The server sends nothing of a covered post (lib/social/mature.ts); these
 * guards keep every surface drawing the cover, and keep the switch behind its confirm pop-up.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { FrenzsaveError } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { isAgeRequired, MATURE_ABOUT, MATURE_CONFIRM, MATURE_COVER, MATURE_SETTINGS_PATH } from "@/features/exclusive/exclusive-rules";

const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** Every place a covered post or tile can show, and the condition that must put the cover there. */
const SURFACES: { file: string; when: RegExp }[] = [
  { file: "features/feed/FeedCard.tsx", when: /item\.covered \?[\s\S]{0,200}<MatureCover/ },
  { file: "app/reels.tsx", when: /item\.covered \? <MatureCover/ },
  { file: "app/watch.tsx", when: /v\.covered \|\| post\?\.covered \? <MatureCover/ },
  { file: "components/PostGrid.tsx", when: /t\.covered \?[\s\S]{0,40}<MatureCover size="tile"/ },
  { file: "features/explore/DiscoverParts.tsx", when: /if \(v\.covered\) return <MatureCover size="tile"/ },
];

/** The problems with a surface's source: no cover drawn for a covered item. */
function coverProblems(code: string, when: RegExp): string[] {
  const out: string[] = [];
  if (!/import \{ MatureCover \} from "@\/features\/mature\/MatureCover"/.test(code)) out.push("MatureCover isn't imported");
  if (!when.test(code)) out.push("a covered item isn't drawn with MatureCover");
  return out;
}

describe("the mature cover", () => {
  it.each(SURFACES)("$file draws the cover for a covered post", ({ file, when }) => {
    expect(coverProblems(src(file), when)).toEqual([]);
  });

  it("catches a surface that forgot the cover (teeth)", () => {
    const bad = `import { Image } from "react-native";\nexport const Card = ({ item }) => <Image source={{ uri: item.thumbnailUrl }} />;`;
    expect(coverProblems(bad, SURFACES[0]!.when)).toEqual(["MatureCover isn't imported", "a covered item isn't drawn with MatureCover"]);
  });

  it("is solid (no picture under it), has the eye, and leads to Settings → Mature content", () => {
    const code = src("features/mature/MatureCover.tsx");
    expect(code).toMatch(/backgroundColor: theme\.colors\.mediaInk/);
    expect(code).toMatch(/name="eye-off-outline"/);
    expect(code).toMatch(/router\.push\(MATURE_SETTINGS_PATH\)/);
    expect(code).not.toMatch(/<Image|blurRadius/);
    expect(MATURE_SETTINGS_PATH).toBe("/account/mature");
    expect(src("app/account/[section].tsx")).toMatch(/mature: "Mature content"/);
    expect(MATURE_COVER.body).toMatch(/Settings/);
  });

  it("grids carry the covered flag through (the server's tile → GridTile → DiscoverVideo)", () => {
    expect(src("components/PostGrid.tsx")).toMatch(/covered\?: true;/);
    expect(src("features/explore/discover.ts").match(/covered: true as const/g)?.length).toBe(2);
  });
});

describe("turning mature posts on", () => {
  const section = () => {
    const code = src("features/settings/sections.tsx");
    const start = code.indexOf("export function MatureSection");
    return code.slice(start, code.indexOf("export function GhostSection"));
  };

  it("asks first: the switch only saves `true` from the pop-up's Turn on button", () => {
    const code = section();
    expect(code).toMatch(/Alert\.alert\(MATURE_CONFIRM\.title, MATURE_CONFIRM\.body/);
    expect(code).toMatch(/\{ text: "Turn on", onPress: \(\) => commit\(true\) \}/);
    // the only commit(true) is the pop-up's
    expect(code.match(/commit\(true\)/g)?.length).toBe(1);
    // under 18 (or not checked yet) goes to the age check, never to the pop-up
    expect(code.indexOf('if (!adult) return router.push("/age")')).toBeLessThan(code.indexOf("Alert.alert(MATURE_CONFIRM"));
  });

  it("uses the website's words for the pop-up", () => {
    const web = readFileSync(resolve(__dirname, "../../../../../features/account/discovery-controls.tsx"), "utf8");
    expect(web).toContain(`"${MATURE_CONFIRM.title}\\n\\n${MATURE_CONFIRM.body}"`);
  });

  it("on iPhone opens frenzsave.com (App Review 1.2) and reads the setting again on return", () => {
    const code = section();
    expect(code).toMatch(/openExternal\(`\$\{env\.apiBaseUrl\}\/account\/personalization`/);
    expect(code).toMatch(/AppState\.addEventListener\("change"/);
    expect(code).toMatch(/clearFeedCache\(\)/);
  });

  it("knows the server's 'confirm your age first' answer", () => {
    expect(isAgeRequired(new FrenzsaveError("bad_request", "Confirm you're 18", 403, { error: "x", code: "age_required" }))).toBe(true);
    expect(isAgeRequired(new FrenzsaveError("bad_request", "nope", 403, { code: "other" }))).toBe(false);
    expect(isAgeRequired(new FrenzsaveError("bad_request", "nope", 400, { code: "age_required" }))).toBe(false);
    expect(isAgeRequired(new Error("age_required"))).toBe(false);
  });

  it("says what Mature means: non-sexual nudity allowed, sexual content never", () => {
    expect(MATURE_ABOUT).toMatch(/non-sexual nudity/);
    expect(MATURE_ABOUT).toMatch(/never allows sexually explicit/);
  });
});

describe("marking a post mature", () => {
  it("the post and reel composers have the switch; the story composer doesn't send it", () => {
    expect(src("features/create/PostComposer.tsx")).toMatch(/title="Mature content"[\s\S]{0,80}value=\{f\.mature\}/);
    const single = src("features/create/SingleComposer.tsx");
    expect(single).toMatch(/\.\.\.\(reel && mature \? \{ mature: true \} : \{\}\)/);
    expect(single).toMatch(/\{reel \? \(\s*<FormGroup>\s*<SwitchRow title="Mature content"/);
  });

  it("your own post's menu can mark it", () => {
    expect(src("features/feed/PostMenu.tsx")).toMatch(/item\.isOwner \?[\s\S]{0,600}setPostMature\(item\.id, on\)/);
  });
});
