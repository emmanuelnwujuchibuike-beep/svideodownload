/** Frenz AI's free writing tools in the app (app/ai-write.tsx → /api/ai/media). Uses, never money. */
import { FrenzsaveError, type AiWriteInput, type AiWriteResult } from "@frenzsave/sdk";

export type WriteToolId = "describe" | "caption" | "translate";

export const WRITE_TOOLS: { id: WriteToolId; label: string; hint: string; needs: "photo" | "text" }[] = [
  { id: "describe", label: "Describe a photo", hint: "Frenz AI says what's in the photo — handy as alt text.", needs: "photo" },
  { id: "caption", label: "Write a caption", hint: "Frenz AI writes a caption for the photo you pick.", needs: "photo" },
  { id: "translate", label: "Translate", hint: "Paste text and say which language you want.", needs: "text" },
];

export function writeTool(id: string | undefined): (typeof WRITE_TOOLS)[number] {
  return WRITE_TOOLS.find((t) => t.id === id) ?? WRITE_TOOLS[0]!;
}

/** The route takes a still of up to ~1.5 MB of base64 (MAX_FRAME_CHARS in app/api/ai/media/route.ts). */
export const FRAME_MAX_CHARS = 1_500_000;
export const TEXT_MAX = 2000;

/** What goes to the server: a photo as one data-URL frame, or the text with the target language. */
export function writeInput(tool: WriteToolId, o: { base64?: string | null; mime?: string | null; text?: string; language?: string }): AiWriteInput | null {
  if (tool === "translate") {
    const text = (o.text ?? "").trim().slice(0, TEXT_MAX - 60);
    if (!text) return null;
    const lang = (o.language ?? "").trim().slice(0, 40);
    return { tool, mediaKind: "image", text: lang ? `Target language: ${lang}\n\n${text}` : text };
  }
  if (!o.base64) return null;
  const mime = o.mime === "image/png" || o.mime === "image/webp" ? o.mime : "image/jpeg";
  const frame = `data:${mime};base64,${o.base64}`;
  if (frame.length > FRAME_MAX_CHARS) return null;
  return { tool, mediaKind: "image", frames: [frame] };
}

/** "3 of 10 free uses left today" — the free daily allowance, said as uses. */
export function allowanceLine(credits: AiWriteResult["credits"] | null | undefined): string | null {
  if (!credits || !Number.isFinite(credits.limit) || credits.limit <= 0) return null;
  const left = Math.max(0, credits.limit - credits.used);
  return `${left} of ${credits.limit} free uses left today`;
}

/** The server's reason in words a person can act on. A used-up day never mentions buying or upgrading. */
export function writeError(e: unknown): string {
  if (e instanceof FrenzsaveError) {
    const code = (e.details as { code?: unknown } | undefined)?.code;
    if (code === "QUOTA" || e.status === 429) return code === "QUOTA" ? "You've used today's free Frenz AI uses. They come back tomorrow." : "You're going a bit fast. Give it a moment.";
    if (e.code !== "network" && e.code !== "timeout" && e.message) return e.message;
  }
  return "Frenz AI couldn't answer. Check your connection and try again.";
}
