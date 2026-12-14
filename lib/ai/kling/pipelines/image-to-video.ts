import { KLING_OMNI_VIDEO_PATH } from "@/lib/ai/kling/config";
import { KLING_OMNI, KLING_OMNI_MODEL_NAME } from "@/lib/ai/kling/features/capabilities";
import { klingImageToVideo, type KlingImageToVideoInput } from "@/lib/ai/kling/features/image-to-video";
import { quoteKling, type KlingPricingConfig, type KlingQuote } from "@/lib/ai/kling/pricing";
import type { KlingSupportedPipeline } from "@/lib/ai/kling/pipelines/types";
import { modelOf, quoteForModel, soundBilled } from "@/lib/ai/kling/features/shared";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  IMAGE → VIDEO — its own pipeline (§6)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * ✅ VERIFIED END TO END: a reachable portrait sent as `first_frame` came back
 * ANIMATED AND FAITHFUL — same person, clothing, lighting and background.
 *
 *     POST /omni-video/kling-v3-omni
 *     { contents: [ {type:"prompt"}?, {type:"first_frame",url}, {type:"last_frame",url}? ],
 *       settings: { … } }
 *
 * ── 🔴 SEPARATE FROM REFERENCE IMAGE, AND NOT BY CONVENTION ────────────────
 *
 * §7 requires the two to be different pipelines. On this API they are not merely
 * different requests — Reference Image does not exist at all (a plain `image`
 * item is never fetched; see pipelines/unsupported.ts). So this pipeline handles
 * FRAMES only: the picture the clip literally opens on, and optionally the one it
 * ends on. It never pretends a frame is a subject reference.
 *
 * ── Quality (§6, §19, §32) ─────────────────────────────────────────────────
 *
 * The image is handed to Kling as a URL and is NOT re-encoded, resized or
 * recompressed by us. Kling fetches it itself — proven, because an unreachable
 * URL makes the task fail with "Something went wrong when we tried to get the
 * contents of the file." Validation is therefore a REFUSAL (a sentence before the
 * charge), never a transformation. The only processing this feature can justify
 * is none.
 */
export const klingImageToVideoPipeline: KlingSupportedPipeline<KlingImageToVideoInput> = {
  feature: "image_to_video",
  supported: true,
  label: "Image to Video",
  aiFeature: "ai_image_to_video",
  endpoint: `${KLING_OMNI_VIDEO_PATH}/${KLING_OMNI_MODEL_NAME}`,
  model: KLING_OMNI_MODEL_NAME,
  // the member's choice (KLING_VIDEO_MODELS); a request naming none runs 3.0 Omni
  modelFor: (input) => modelOf(input).id,
  pricedAs: "image_to_video",
  complimentary: true,

  validate: (input) => klingImageToVideo.validate(input),
  buildRequest: (input) => klingImageToVideo.buildRequest(input),

  quote(input, pricing: KlingPricingConfig): KlingQuote {
    const asked = input.options?.durationSeconds ?? 5;
    /*
      An EDIT of a reference video comes back at the length of that clip, not
      the asked one, and Kling bills that length (asked 3 s, got 5.04 s, billed
      4.5 units; 2026-10-06). So an edit is priced on the longer of the two,
      and an unmeasured clip on the longest one Kling accepts: never a guess
      that undercharges. Image to Video never edits (its video is motion only).
    */
    const editing = false;
    const seconds = editing ? Math.max(asked, Math.min(KLING_OMNI.video.maxSeconds, input.referenceVideoSeconds ?? KLING_OMNI.video.maxSeconds)) : asked;
    return quoteForModel(input, quoteKling(pricing, {
      feature: "image_to_video",
      // the cost + markup price follows the model (Kling 4.0 bills its own units, 2026-12-14)
      model: modelOf(input).id,
      resolution: input.options?.resolution ?? "720p",
      seconds,
      // 4.0 always makes sound, so it is always billed (owner 2026-12-05: silence is 3.0 Omni's)
      audio: soundBilled(input),
      /*
        🔴 The references are PRICED, at the operator's rate (2026-10-04). They are
        counted here and nowhere else: the browser sends what it attached, the
        pipeline already refused a count the vendor would not accept, and
        `quoteKling` turns the count into money. A surcharge applied in the UI
        instead would be the frontend deciding the price, which §13 forbids.
      */
      referenceImages: input.referenceImageUrls?.length ?? 0,
      referenceVideo: !!input.referenceVideoUrl,
    }));
  },
};
