import { describe, expect, it } from "vitest";

import { KLING_MODELS } from "@/lib/ai/kling/config";
import { klingImageToVideoPipeline } from "@/lib/ai/kling/pipelines/image-to-video";
import { klingTextToVideoPipeline } from "@/lib/ai/kling/pipelines/text-to-video";
import { pipelineTarget } from "@/lib/ai/kling/pipelines/types";
import { KLING_PRICING_DEFAULTS, normalizeKlingPricing, type KlingPricingConfig } from "@/lib/ai/kling/pricing";
import { freeVideoQualifies } from "@/lib/ai/video/free-video";
import { textToVideoInputSchema } from "@/lib/ai/video/schemas";

import { KLING_DEFAULT_VIDEO_MODEL, KLING_MODEL_CHOICE, KLING_RECOMMENDED_VIDEO_MODEL, KLING_SILENT_VIDEO_MODEL, KLING_VIDEO_MODELS, klingVideoModel } from "./capabilities";

/*
  Kling 4.0 beside 3.0 Omni (owner, 2026-12-05): "the sound off switch should be hidden for 4.0 and user should be
  directed to use 3.0 omni to generate without sound". Every rule below is the live API's own answer, probed on
  2026-12-05 (lib/ai/kling/features/capabilities.ts, KLING_VIDEO_MODELS): 4.0 refuses `audio: off` / `original`
  and `multi_shot: false`, and takes the same body as 3.0 Omni otherwise.
*/

const pricing: KlingPricingConfig = normalizeKlingPricing({
  ...KLING_PRICING_DEFAULTS,
  matrix: Object.fromEntries(
    Object.entries(KLING_PRICING_DEFAULTS.matrix).map(([k, v]) => [k, { ...v, enabled: true, priceUsdCentsPerSecond: 10, audioSurchargeUsdCentsPerSecond: 5, unitCostUsdCents: 14 }]),
  ),
});
const facts = { width: 1280, height: 720, durationMs: 5000, fps: 30, container: "mov,mp4,m4a,3gp,3g2,mj2", sizeBytes: 5_000_000 };
const t2v = (over: Record<string, unknown> = {}) => ({ prompt: "a paper boat on a lake", options: { aspectRatio: "16:9" as const, durationSeconds: 5, resolution: "720p" as const }, ...over });

describe("the video models a member can choose", () => {
  it("newest first, 4.0 included, every id addressable, and the silent choice is 3.0 Omni", () => {
    expect(KLING_VIDEO_MODELS.map((m) => m.id)).toEqual(["kling-4.0", "kling-v3-omni"]);
    expect(KLING_DEFAULT_VIDEO_MODEL).toBe("kling-4.0");
    for (const m of KLING_VIDEO_MODELS) expect(KLING_MODELS).toContain(m.id);
    expect(KLING_SILENT_VIDEO_MODEL.id).toBe("kling-v3-omni");
    expect(KLING_MODEL_CHOICE).toBe("Kling 4.0 or Kling 3.0 Omni");
  });

  it("exactly one model is recommended, and it is 3.0 Omni — lower cost, still high quality (owner, 2026-12-16)", () => {
    const recommended = (list: readonly { id: string; recommended: boolean }[]) => list.filter((m) => m.recommended).map((m) => m.id);
    expect(recommended(KLING_VIDEO_MODELS)).toEqual(["kling-v3-omni"]);
    expect(KLING_RECOMMENDED_VIDEO_MODEL.id).toBe("kling-v3-omni");
    // teeth: a list that recommends none, or two, is caught
    expect(recommended(KLING_VIDEO_MODELS.map((m) => ({ ...m, recommended: false })))).not.toEqual(["kling-v3-omni"]);
    expect(recommended(KLING_VIDEO_MODELS.map((m) => ({ ...m, recommended: true })))).not.toEqual(["kling-v3-omni"]);
  });

  it("a request naming no model runs 3.0 Omni (a page cached before the choice), and an unknown id never reaches a path", () => {
    expect(klingVideoModel(undefined).id).toBe("kling-v3-omni");
    expect(klingVideoModel("kling-9.9").id).toBe("kling-v3-omni");
    expect(pipelineTarget(klingTextToVideoPipeline, t2v())).toEqual({ model: "kling-v3-omni", endpoint: "/omni-video/kling-v3-omni" });
    expect(pipelineTarget(klingTextToVideoPipeline, t2v({ model: "kling-4.0" }))).toEqual({ model: "kling-4.0", endpoint: "/omni-video/kling-4.0" });
    expect(pipelineTarget(klingImageToVideoPipeline, { firstFrameUrl: "https://x.supabase.co/a.png", model: "kling-4.0" })).toEqual({ model: "kling-4.0", endpoint: "/omni-video/kling-4.0" });
  });

  it("the wire accepts the listed models only (teeth: a guessed id is refused)", () => {
    expect(textToVideoInputSchema.safeParse(t2v({ model: "kling-4.0" })).success).toBe(true);
    expect(textToVideoInputSchema.safeParse(t2v({ model: "kling-v4" })).success).toBe(false);
    expect(klingTextToVideoPipeline.validate(t2v({ model: "kling-v4" } as never)).ok).toBe(false);
  });
});

describe("Kling 4.0 always makes sound — silence is 3.0 Omni's", () => {
  it("4.0 asked for no sound is refused before the charge, with the way to get it", () => {
    const v = klingTextToVideoPipeline.validate(t2v({ model: "kling-4.0", options: { ...t2v().options, audio: "off" } }));
    expect(v.ok).toBe(false);
    expect(!v.ok && v.reason).toContain("choose Kling 3.0 Omni");
    // the same request on 3.0 Omni is fine
    expect(klingTextToVideoPipeline.validate(t2v({ model: "kling-v3-omni", options: { ...t2v().options, audio: "off" } })).ok).toBe(true);
  });

  it("4.0 sends native sound and is billed for it — even when the request left sound unset", () => {
    const built = klingTextToVideoPipeline.buildRequest(t2v({ model: "kling-4.0" }));
    expect((built.settings as Record<string, unknown>).audio).toBe("native");
    const four = klingTextToVideoPipeline.quote(t2v({ model: "kling-4.0" }), pricing);
    const three = klingTextToVideoPipeline.quote(t2v({ model: "kling-v3-omni" }), pricing);
    if (!four.ok || !three.ok) throw new Error("both should price");
    expect(four.totalUsdCents - three.totalUsdCents).toBe(5 * 5);
  });

  it("4.0 never gets multi_shot:false — a reference video keeps it off on 3.0 Omni only", () => {
    const withVideo = { referenceVideoUrl: "https://x.supabase.co/v.mp4", referenceVideoMode: "base", referenceVideoFacts: facts };
    const four = klingTextToVideoPipeline.buildRequest(t2v({ model: "kling-4.0", ...withVideo }));
    const three = klingTextToVideoPipeline.buildRequest(t2v({ model: "kling-v3-omni", ...withVideo, options: { ...t2v().options, audio: "original" } }));
    expect(four.settings).not.toHaveProperty("multi_shot");
    expect((three.settings as Record<string, unknown>).multi_shot).toBe(false);
    // 4.0 edits a video WITH generated sound (accepted live); 3.0 Omni's edit refuses generated sound, as before
    expect(klingTextToVideoPipeline.validate(t2v({ model: "kling-4.0", ...withVideo, options: { ...t2v().options, audio: "native" } })).ok).toBe(true);
    expect(klingTextToVideoPipeline.validate(t2v({ model: "kling-v3-omni", ...withVideo, options: { ...t2v().options, audio: "native" } })).ok).toBe(false);
    expect(klingTextToVideoPipeline.validate(t2v({ model: "kling-4.0", multiShot: false })).ok).toBe(false);
  });

  it("4.0's cost was never measured, so its quote carries no provider-cost estimate (3.0 Omni's does)", () => {
    const four = klingTextToVideoPipeline.quote(t2v({ model: "kling-4.0" }), pricing);
    const three = klingTextToVideoPipeline.quote(t2v({ model: "kling-v3-omni" }), pricing);
    expect(four.ok && four.providerCostUsdCents).toBeNull();
    expect(three.ok && three.providerCostUsdCents).not.toBeNull();
  });

  it("the complimentary video (no sound) is 3.0 Omni's — 4.0 is told which model to choose", () => {
    const free = { options: { durationSeconds: 3, resolution: "720p" } };
    expect(freeVideoQualifies({ ...free, model: "kling-v3-omni" }).ok).toBe(true);
    const four = freeVideoQualifies({ ...free, model: "kling-4.0" });
    expect(four.ok).toBe(false);
    expect(!four.ok && four.message).toContain("Kling 3.0 Omni");
  });
});
