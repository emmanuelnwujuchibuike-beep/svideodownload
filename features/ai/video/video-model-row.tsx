"use client";

import { Cpu, ThumbsUp, Volume2 } from "lucide-react";

import { AiSettingRow } from "@/features/ai/design/ai-generate";
import { KLING_RECOMMENDED_VIDEO_MODEL, KLING_SILENT_VIDEO_MODEL, KLING_VIDEO_MODELS, klingVideoModel, type KlingVideoModelId } from "@/lib/ai/kling/features/capabilities";

/**
 * The "Model" row of the creation screens' Settings list (steps 18–19) — a real choice since 2026-12-05.
 *
 * Owner: "the kling model will always be updating so model should not be listed as one, kling 4.0 should
 * include". The options ARE `KLING_VIDEO_MODELS` (lib/ai/kling/features/capabilities.ts), newest first: the
 * next Kling version is one entry there and appears here. The choice travels with the request (`model`), and
 * the server sends it to `/omni-video/<model>`.
 */
export const VIDEO_MODEL_OPTIONS = KLING_VIDEO_MODELS.map((m) => ({ value: m.id as KlingVideoModelId, label: m.label, note: m.recommended ? "Recommended" : undefined }));

export function VideoModelRow({ value, onChange, disabled }: { value: KlingVideoModelId; onChange: (m: KlingVideoModelId) => void; disabled?: boolean }) {
  return <AiSettingRow icon={Cpu} label="Model" value={value} options={VIDEO_MODEL_OPTIONS} onChange={onChange} disabled={disabled} />;
}

/**
 * Under the Settings list while another model is chosen. Owner, 2026-12-16: "Recommend users to use Kling 3.0
 * omini for low cost and still high quality and performance". No number is claimed here — the real price
 * difference is the estimate bar's, which updates the moment the member switches.
 */
export function RecommendedModelNote({ model, onUseRecommended, disabled }: { model: KlingVideoModelId; onUseRecommended: (m: KlingVideoModelId) => void; disabled?: boolean }) {
  const rec = KLING_RECOMMENDED_VIDEO_MODEL;
  if (klingVideoModel(model).id === rec.id) return null;
  return (
    <div className="-mt-2 flex items-start gap-3 rounded-[16px] border border-frenz-violet/25 bg-frenz-violet/5 px-3.5 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-frenz-violet/10 text-frenz-violet">
        <ThumbsUp className="h-[17px] w-[17px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[14px] font-semibold text-frenz-ink">Recommended: {rec.label}</p>
        <p className="m-0 mt-0.5 text-[12.5px] leading-snug text-frenz-muted">Costs fewer credits and still makes high-quality videos fast.</p>
        <button
          type="button"
          onClick={() => onUseRecommended(rec.id as KlingVideoModelId)}
          disabled={disabled}
          className="mt-2 min-h-[36px] rounded-full border border-frenz-line bg-white px-3.5 text-[13px] font-semibold text-frenz-ink active:scale-[0.98] disabled:opacity-55"
        >
          Use {rec.label}
        </button>
      </div>
    </div>
  );
}

/**
 * In place of the Sound switch for a model that always makes sound. Owner, 2026-12-05: "the sound off switch
 * should be hidden for 4.0 and user should be directed to use 3.0 omni to generate without sound" — so the
 * member reads why there is no switch and gets the other model in one tap.
 */
export function AlwaysSoundNote({ model, onUseSilent, disabled }: { model: KlingVideoModelId; onUseSilent: (m: KlingVideoModelId) => void; disabled?: boolean }) {
  const m = klingVideoModel(model);
  if (!m.alwaysSound) return null;
  return (
    <div className="flex items-start gap-3 rounded-[16px] border border-frenz-line bg-frenz-card px-3.5 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-frenz-violet/10 text-frenz-violet">
        <Volume2 className="h-[17px] w-[17px]" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[14px] font-semibold text-frenz-ink">{m.label} always adds sound</p>
        <p className="m-0 mt-0.5 text-[12.5px] leading-snug text-frenz-muted">For a video without sound, use {KLING_SILENT_VIDEO_MODEL.label}.</p>
        <button
          type="button"
          onClick={() => onUseSilent(KLING_SILENT_VIDEO_MODEL.id as KlingVideoModelId)}
          disabled={disabled}
          className="mt-2 min-h-[36px] rounded-full border border-frenz-line bg-white px-3.5 text-[13px] font-semibold text-frenz-ink active:scale-[0.98] disabled:opacity-55"
        >
          Use {KLING_SILENT_VIDEO_MODEL.label}
        </button>
      </div>
    </div>
  );
}
