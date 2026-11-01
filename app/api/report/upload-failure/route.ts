import { NextResponse } from "next/server";
import { z } from "zod";

import { clientId, securityEventLimiter } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/report/upload-failure — one line in the server log when a browser upload fails for good
 * (lib/storage/client-upload.ts `reportUploadFailure`).
 *
 * Owner, 2026-11-01: "I can't post videos anywhere … only image can post" — the composer showed Safari's bare
 * "Load failed", and nothing on the server recorded which step had failed. This records the surface, the stage
 * (read / presign / put), the HTTP status (0 = no readable answer), the error's name, and the file's TYPE and SIZE.
 *
 * 🔴 Never the file, never an account, never the upload URL — the shape of the failure is all a diagnosis needs. The IP
 * is used for rate limiting only and is not logged. Always answers 204: a report must never become an error the
 * member sees.
 */
const schema = z.object({
  surface: z.string().trim().max(32),
  stage: z.string().trim().max(16),
  status: z.number().int().min(0).max(999),
  cause: z.string().trim().max(40).optional().default(""),
  message: z.string().trim().max(200).optional().default(""),
  type: z.string().trim().max(60).optional().default(""),
  size: z.number().int().min(0).max(10 * 1024 * 1024 * 1024).optional().default(0),
  ext: z.string().trim().max(8).optional().default(""),
  online: z.boolean().nullable().optional(),
});

export async function POST(request: Request) {
  const { success } = await securityEventLimiter.limit(`report-up:${clientId(request.headers)}`);
  if (!success) return new NextResponse(null, { status: 204 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 204 });
  const r = parsed.data;
  const ua = request.headers.get("user-agent") ?? "";
  const device = /iPhone|iPad/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "other";
  const browser = /CriOS|Chrome/.test(ua) ? "chrome" : /Safari/.test(ua) ? "safari" : /Firefox|FxiOS/.test(ua) ? "firefox" : "other";
  // eslint-disable-next-line no-console
  console.warn(
    "[upload-failure]",
    JSON.stringify({ ...r, size_mb: Math.round((r.size / 1048576) * 10) / 10, device, browser }),
  );
  return new NextResponse(null, { status: 204 });
}
