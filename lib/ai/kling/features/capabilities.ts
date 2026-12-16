/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  KLING — what the models actually accept (PURE, VERIFIED 2026-09-28)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, Part 4 §5: "Use the official Kling API documentation and verify the
 * live API contract before routing production traffic… Do not rely blindly on
 * mirrors or assumptions from previous code. The actual live Kling API contract
 * must be treated as authoritative."
 *
 * It was verified with a real key. The evidence — every probe, every vendor
 * error message quoted verbatim — is in
 * `docs/AI_PROVIDER_MIGRATION_PART4_KLING_CONTRACT.md`.
 *
 * ── 🔴 WHAT PART 3 HAD, AND WHY IT COULD NEVER HAVE WORKED ──────────────────
 *
 * Part 3 built this table from mirrors and marked the request field names ⚠️.
 * Every one of them was wrong:
 *
 *      Part 3 (guessed)            live API (verified)
 *      image_list[]                contents[] with type "image"/"first_frame"
 *      element_list[]              contents[] with type "element"
 *      video_list[] + refer_type   contents[] with type "video"
 *      multi_prompt[] + shot_type  settings.multi_shot
 *      mode: std|pro|4k            settings.resolution: 480p|720p|1080p|4k
 *      sound: on|off               settings.audio: native|off
 *      end_frame                   last_frame
 *      model_name in the body      the model is a PATH segment
 *      callback_url top-level      options.callback_url
 *
 * The last one is the dangerous one: unknown top-level fields are IGNORED, not
 * rejected, so a Part 3 request would have been accepted, generated, BILLED and
 * never called back.
 *
 * ── 🔴 THIS FILE IS NOT character-replace/providers/kling-input.ts ──────────
 *
 * That file holds `KLING_O1_EDIT_LIMITS`, read from **fal.ai's** schema for
 * Kling O1 Video Edit. It is correct for what it describes and is still live
 * behind the fal adapter. It is also wrong for these models, and the two never
 * import each other (a test asserts it).
 */

/** The Omni model. ✅ Accepted; `kling-v3-1-omni` answers "model is not supported". */
export const KLING_OMNI_MODEL_NAME = "kling-v3-omni";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE VIDEO MODELS A MEMBER CAN CHOOSE (owner, 2026-12-05)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner: "the kling model will always be updating so model should not be listed
 * as one, kling 4.0 should include" — and, on 4.0's sound: "the sound off switch
 * should be hidden for 4.0 and user should be directed to use 3.0 omni to
 * generate without sound".
 *
 * So the model is a LIST, newest first, and the next Kling version is one entry
 * here (its id goes in the path: `POST /omni-video/<id>`). Every rule that
 * differs per model is a field, never an `if (model === …)` elsewhere.
 *
 * Kling 4.0 — probed 2026-12-05 on the owner's key. A request with one invalid
 * field is refused before a task exists (no charge), and with the account at
 * zero units a fully VALID request stops at `1102 Account balance not enough`,
 * also before a task — so every row below is the live API's own answer:
 *
 *   accepted ids         `kling-4.0`, `kling-4.0-flash` (`kling-v4`, `kling-v4-omni` → "model is not supported")
 *   body                 the same `contents[]` + `settings{}` as 3.0 Omni
 *   settings.audio       ONLY `native` — `off` and `original` → "audio mode '…' is not supported by the current model"
 *   settings.multi_shot  `false` → "multi_shot cannot be disabled for the current model"
 *   duration             3–30 accepted, 2 and 31 refused (our window stays 3–15, as for 3.0)
 *   resolution           720p, 1080p, 4k accepted (480p refused at generation, as for 3.0)
 *   first_frame, refer_image, base_video, feature_video   accepted (with native sound)
 *
 * ⚠️ Not yet measured: what 4.0 costs per second. Its quote therefore carries no
 * provider-cost estimate (`costMeasured: false`) rather than 3.0's rate — the
 * real units are read back from every finished task.
 */
export interface KlingVideoModel {
  readonly id: string;
  readonly label: string;
  /** One line under the model's name in the picker. */
  readonly blurb: string;
  /** Kling refuses `audio: off` and `original`: every video comes with generated sound. */
  readonly alwaysSound: boolean;
  /** Kling refuses `multi_shot: false`, so the field is never sent as false. */
  readonly multiShotAlwaysOn: boolean;
  /** Our provider-unit rates (lib/ai/kling/pricing.ts) were measured on this model. */
  readonly costMeasured: boolean;
  /**
   * The model the screens point members to. Owner, 2026-12-16: "Recommend users to use Kling 3.0 omini for low
   * cost and still high quality and performance". Exactly one model carries it (video-models.test).
   */
  readonly recommended: boolean;
}

export const KLING_VIDEO_MODELS = [
  { id: "kling-4.0", label: "Kling 4.0", blurb: "Newest. Always with sound.", alwaysSound: true, multiShotAlwaysOn: true, costMeasured: false, recommended: false },
  { id: KLING_OMNI_MODEL_NAME, label: "Kling 3.0 Omni", blurb: "Lower cost, still high quality. With or without sound.", alwaysSound: false, multiShotAlwaysOn: false, costMeasured: true, recommended: true },
] as const satisfies readonly KlingVideoModel[];

export type KlingVideoModelId = (typeof KLING_VIDEO_MODELS)[number]["id"];
export const KLING_VIDEO_MODEL_IDS = KLING_VIDEO_MODELS.map((m) => m.id) as [KlingVideoModelId, ...KlingVideoModelId[]];

/** What the screens select first: the newest. */
export const KLING_DEFAULT_VIDEO_MODEL: KlingVideoModelId = KLING_VIDEO_MODELS[0].id;

/**
 * 🔴 A request that names NO model runs 3.0 Omni — not the newest. A page cached
 * before 2026-12-05 sends no model and may send `audio: "off"`, which 4.0 refuses;
 * it was showing "Kling 3.0 Omni", so that is what it gets.
 */
export const KLING_UNNAMED_REQUEST_MODEL: KlingVideoModelId = KLING_OMNI_MODEL_NAME;

/** The model a request runs on. An unknown id is never interpolated into a path: it falls back. */
export function klingVideoModel(id: unknown): KlingVideoModel {
  return KLING_VIDEO_MODELS.find((m) => m.id === id) ?? KLING_VIDEO_MODELS.find((m) => m.id === KLING_UNNAMED_REQUEST_MODEL)!;
}

/** The choice in words, for pages: "Kling 4.0 or Kling 3.0 Omni" — from the list, so copy follows Kling's updates. */
function wordList(words: readonly string[], last: string): string {
  return words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
}
export const KLING_MODEL_CHOICE = wordList(KLING_VIDEO_MODELS.map((m) => m.label), "or");
export const KLING_MODEL_NAMES = wordList(KLING_VIDEO_MODELS.map((m) => m.label), "and");

/** The model the screens recommend — lower cost, still high quality (owner, 2026-12-16). */
export const KLING_RECOMMENDED_VIDEO_MODEL: KlingVideoModel = KLING_VIDEO_MODELS.find((m) => m.recommended)!;

/** The model to choose for a video WITHOUT sound — the first one that can make one. */
export const KLING_SILENT_VIDEO_MODEL: KlingVideoModel = KLING_VIDEO_MODELS.find((m) => !m.alwaysSound)!;

/* ───────────────────────────── settings{} ────────────────────────────────── */

/**
 * `settings.resolution`. ✅ VERIFIED — the vendor lists these itself:
 * `"settings.resolution value 'bogus' is invalid, allowed values: 480p, 720p, 1080p, 4k"`
 *
 * 🔴 Lower-case. `720P` is NOT accepted, which is exactly the sort of thing a
 * mirror gets wrong (Pollo publishes `720P`).
 */
export const KLING_RESOLUTIONS = ["480p", "720p", "1080p", "4k"] as const;
export type KlingResolution = (typeof KLING_RESOLUTIONS)[number];

/**
 * 🔴 THE RESOLUTIONS OMNI WILL ACTUALLY RENDER VIDEO AT.
 *
 * The vendor's `settings.resolution` validator lists four values, but `480p` is
 * then refused at generation time with a DIFFERENT error:
 * `"video resolution value '480p' is invalid"`. Verified 2026-09-28 — the first
 * attempt at the owner's "cheapest settings" was rejected for exactly this.
 *
 * Two lists, because the difference is real and a reader needs both: what the
 * field accepts, and what the model renders. Offering 480p because the enum
 * mentions it would be a refusal after the charge.
 */
export const KLING_VIDEO_RESOLUTIONS = ["720p", "1080p", "4k"] as const;
export type KlingVideoResolution = (typeof KLING_VIDEO_RESOLUTIONS)[number];

/**
 * `settings.aspect_ratio`. ✅ VERIFIED:
 * `"aspect_ratio value '99:1' is invalid, supported values: 16:9, 9:16, 1:1"`
 */
export const KLING_ASPECT_RATIOS = ["16:9", "9:16", "1:1"] as const;
export type KlingAspectRatio = (typeof KLING_ASPECT_RATIOS)[number];

/**
 * Which `settings.audio` values each video input allows (Kling 3.0 Omni API
 * reference, 2026-10-19 audit):
 *
 *   base_video     "does not support generating native audio, that is, the
 *                  audio parameter value cannot be native" → original | off
 *                  (`original` also PROVEN by generation, task 936753170905833539)
 *   feature_video  "Native audio generation is not supported and the audio
 *                  parameter can only be off in this case" → off
 *
 * 🔴 `original` with a feature video was ACCEPTED by a probe (a 200), but the
 * documentation forbids it and no generation ever showed it honoured — and
 * "accepted by the API" is not "read by the model" (the 10-04 lesson). So the
 * documented rule wins.
 */
export const KLING_AUDIO_FOR_VIDEO_INPUT = {
  base: ["original", "off"],
  feature: ["off"],
} as const satisfies Record<"base" | "feature", readonly KlingAudioMode[]>;

/**
 * `settings.audio`. ✅ VERIFIED the vendor accepts three names —
 * `"allowed values: native, off, original"`.
 *
 * 🔴 `original` = KEEP THE REFERENCE VIDEO'S OWN SOUND (2026-10-07, owner:
 * "reference videos don't take the audio from the reference video"). The
 * 10-04 refusal ("not supported by the current model") was a request with NO
 * video — there is no original sound to keep. With a `base_video` or a
 * `feature_video` it is accepted, and it was settled by GENERATION, not by a
 * 200: a 3 s clip carrying a 440 Hz tone, edited with `audio: "original"`,
 * came back with that tone (spectral centroid 457 Hz vs 462 Hz, a pure tone in
 * both) and was billed 2.7 units — the plain 0.9 units/s of a reference video,
 * so no sound surcharge (task 936753170905833539). Valid ONLY with a reference
 * video: lib/ai/kling/features/shared.ts refuses it otherwise, before a charge.
 */
export const KLING_AUDIO_MODES_VENDOR = ["native", "off", "original"] as const;
export const KLING_AUDIO_MODES = ["native", "off", "original"] as const;
export type KlingAudioMode = (typeof KLING_AUDIO_MODES)[number];

/**
 * ✅ VERIFIED: `aspect_ratio` is REQUIRED unless a first frame is supplied —
 * `"Aspect ratio must be specified unless a first frame is provided or the task
 * is video editing"`. Named here because two handlers depend on it.
 */
export const KLING_ASPECT_RATIO_REQUIRED_WITHOUT_FIRST_FRAME = true;

export const KLING_OMNI = {
  /**
   * ⚠️ 3–15 s is the model guide's window, and the vendor does **NOT** enforce
   * it: `settings.duration` of `0`, `1` and `20` were all accepted, and only a
   * non-numeric value is refused.
   *
   * 🔴 So this ceiling is OURS to enforce. An unenforced range is a member
   * charged for a 20-second request the model may silently truncate, or a
   * 1-second one they did not mean.
   */
  duration: { minSeconds: 3, maxSeconds: 15, defaultSeconds: 5 },
  /** ⚠️ 2500 from the model guide; the vendor did not reject a longer prompt in probing. Enforced by us. */
  prompt: { maxChars: 2500 },
  resolutions: KLING_RESOLUTIONS,
  defaultResolution: "720p" as KlingResolution,
  aspectRatios: KLING_ASPECT_RATIOS,
  defaultAspectRatio: "16:9" as KlingAspectRatio,
  audioModes: KLING_AUDIO_MODES,

  /**
   * ✅ `contents[].type` — the COMPLETE accepted set. Anything else answers
   * `contents[i].type value '<x>' is invalid`.
   */
  // refer_image, base_video, feature_video: found by probing 2026-10-06 and settled by generation — the reference types Omni actually reads (`image`/`video` are accepted and IGNORED)
  contentTypes: ["prompt", "image", "video", "element", "first_frame", "last_frame", "voice", "refer_image", "base_video", "feature_video"] as const,

  /** ⚠️ Image limits from the model guide (min 300 px, 10 MB, jpg/png). Not vendor-verified. */
  images: {
    max: 7,
    /**
     * 🔴 THE CEILING IS CONDITIONAL, AND THIS IS THE HALF THAT WAS MISSING
     * (2026-10-04).
     *
     * The vendor's own wording: "reference_images: Up to 7 reference images
     * (up to 4 when also using a reference video)". Confirmed against two
     * independent publications of the model's schema.
     *
     * So attaching a reference video does not just add an input — it LOWERS
     * how many images may travel with it. A UI that offers seven slots and
     * then lets somebody attach a video has built a request the API refuses,
     * after they composed it. `klingMaxReferenceImages()` below is the one
     * place that answers the question, so the picker, the validator and the
     * quote cannot disagree about it.
     */
    maxWithReferenceVideo: 4,
    minEdgePx: 300,
    maxBytes: 10 * 1024 * 1024,
    mimeTypes: ["image/jpeg", "image/png"] as const,
    extensions: [".jpg", ".jpeg", ".png"] as const,
  },

  /**
   * The reference/base video's own limits. Note they are NOT the output's window.
   *
   * 🔴 Read from Kling's OWN 3.0 Omni API reference (2026-10-19 audit), and where
   * its two documents disagree the STRICTER value is kept, because a refusal
   * before the quote is a sentence while a refusal at Kling is a refund:
   *
   *   duration   API reference 3–15.5 s, user guide 3–10 s      → 3–10 s
   *   frame      "width and height between 700px and 4553px, total pixel
   *              area not exceeding 8294400"; guide "resolution ≤ 2k" → 700 px
   *              shortest side, 2560 px longest, 8,294,400 px area
   *   aspect     "between 0.4 and 2" (the legacy page said 1:2.5–2.5:1) → 0.4–2
   *   frame rate "24fps to 60fps (the frame rate for generating videos is 24fps)"
   *   format     ".mp4, .mov" · size ≤ 200 MB · exactly one video
   *
   * These are checked against facts the WORKER measured (ffprobe), never the
   * browser's claim — see `validateReferenceVideoFacts` in shared.ts.
   */
  video: {
    minSeconds: 3,
    maxSeconds: 10,
    maxBytes: 200 * 1024 * 1024,
    minEdgePx: 700,
    maxEdgePx: 2560,
    maxPixels: 8_294_400,
    minAspect: 0.4,
    maxAspect: 2,
    /** Compared after rounding, so 23.976 and 59.94 fps (common phone and film rates) count as 24 and 60. */
    minFps: 24,
    maxFps: 60,
    /** ffprobe's `format_name` for both is "mov,mp4,m4a,3gp,3g2,mj2". */
    containers: ["mp4", "mov"] as const,
    maxCount: 1,
  },
} as const;

export type KlingContentType = (typeof KLING_OMNI.contentTypes)[number];

/**
 * How many reference images may travel with this request.
 *
 * 🔴 ONE function, because the answer depends on something the caller might not
 * think to ask about: attaching a reference video drops the ceiling from 7 to
 * 4. The slot picker, the pipeline's validator and the quote all ask here, so
 * none of them can offer, accept or price a combination the vendor refuses.
 */
export function klingMaxReferenceImages(hasReferenceVideo: boolean): number {
  return hasReferenceVideo ? KLING_OMNI.images.maxWithReferenceVideo : KLING_OMNI.images.max;
}

/* ───────────────────────────── lip sync ──────────────────────────────────── */

/**
 * ✅ VERIFIED: `POST /v1/videos/lip-sync` is a real, separate endpoint with its
 * own request shape. Part 3 declared Lip Sync unavailable because it is not an
 * Omni mode — true, and exactly the inference the owner's §6 forbade.
 */
export const KLING_LIP_SYNC = {
  /** ✅ `"input.mode value 'x' is invalid, allowed values: text2video, audio2video"` */
  modes: ["audio2video", "text2video"] as const,
  /** ✅ `"input.audio_type value 'bogus' is invalid, allowed values: file, url"` */
  audioTypes: ["url", "file"] as const,
  /**
   * 🔴 ✅ `"input.voice_language value 'bogus' is invalid, allowed values: zh, en"`
   *
   * TWO languages. Frenz AI's Text to Audio offers far more through ElevenLabs,
   * so Kling's NATIVE text-driven lip sync is a two-language feature and the
   * multilingual path is "ElevenLabs makes the speech, then `audio2video`" — a
   * separate billed operation, never a hidden chained stage (§3).
   */
  voiceLanguages: ["zh", "en"] as const,
  /** ✅ `"input.voiceSpeed: must be less than or equal to 2.0"` — note the vendor's internal camelCase. */
  voiceSpeed: { min: 0.8, max: 2.0, default: 1 },
} as const;

export type KlingLipSyncMode = (typeof KLING_LIP_SYNC.modes)[number];
export type KlingLipSyncAudioType = (typeof KLING_LIP_SYNC.audioTypes)[number];
export type KlingLipSyncVoiceLanguage = (typeof KLING_LIP_SYNC.voiceLanguages)[number];

/* ───────────────────────────── helpers ───────────────────────────────────── */

/**
 * Omni's placeholder syntax: a prompt names a reference by position rather than
 * describing it. Exposed as functions so the numbering lives in one place — an
 * off-by-one here points the model at the wrong person.
 *
 * ⚠️ From the model guide, not vendor-verified (it cannot be, without a usable
 * `element`; see the contract document §2.4).
 */
export function klingElementRef(oneBasedIndex: number): string {
  return `<<<element_${oneBasedIndex}>>>`;
}
export function klingVideoRef(oneBasedIndex: number): string {
  return `<<<video_${oneBasedIndex}>>>`;
}

/** Seconds as `settings.duration`. ✅ A number and a numeric string are both accepted; a number is sent. */
export function klingDurationValue(seconds: number): number {
  return Math.round(seconds);
}
