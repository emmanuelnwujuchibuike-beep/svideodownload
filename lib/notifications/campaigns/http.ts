import "server-only";

import { NextResponse } from "next/server";

/** Read a JSON body, or null when it is not one (the route answers 400). */
export async function jsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = (await request.json()) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
export const ok = (body: unknown) => NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
