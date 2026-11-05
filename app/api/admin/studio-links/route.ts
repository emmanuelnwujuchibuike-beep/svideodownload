import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getAdminUser } from "@/lib/admin/guard";
import {
  STUDIO_DESCRIPTION_MAX,
  STUDIO_MAX_LINKS,
  STUDIO_TITLE_MAX,
  STUDIO_URL_MAX,
  cleanHttpsUrl,
  fetchOg,
  getStudioLinks,
  rehostImage,
  setStudioLinks,
  type StudioLink,
} from "@/lib/more-from-studio/links";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin-only: manage the "More from Frenz Studio" links (lib/more-from-studio/links-model.ts).
 *
 *  add      { url }                 — fetches the site's og:title / og:description / og:image once, copies the image to R2
 *  refresh  { id }                  — the same fetch again, for a site that changed its preview
 *  update   { id, title?, description?, enabled? }
 *  move     { id, direction }       — up / down in the modal's order
 *  remove   { id }
 *
 * Every successful write drops the cached landing / Download HTML (`revalidatePath("/", "layout")`, the same call the
 * landing settings route makes), so the change shows on the next request with no timer running in between.
 */
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), url: z.string().trim().min(1).max(STUDIO_URL_MAX) }),
  z.object({ action: z.literal("refresh"), id: z.string().min(1).max(40) }),
  z.object({
    action: z.literal("update"),
    id: z.string().min(1).max(40),
    title: z.string().trim().max(STUDIO_TITLE_MAX).optional(),
    description: z.string().trim().max(STUDIO_DESCRIPTION_MAX).optional(),
    enabled: z.boolean().optional(),
  }),
  z.object({ action: z.literal("move"), id: z.string().min(1).max(40), direction: z.enum(["up", "down"]) }),
  z.object({ action: z.literal("remove"), id: z.string().min(1).max(40) }),
]);

function withScheme(raw: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const input = parsed.data;

  const current = await getStudioLinks();
  let links: StudioLink[] = current.links.map((l) => ({ ...l }));
  const index = "id" in input ? links.findIndex((l) => l.id === input.id) : -1;
  if ("id" in input && index < 0) return NextResponse.json({ error: "That link no longer exists." }, { status: 404 });

  try {
    switch (input.action) {
      case "add": {
        if (links.length >= STUDIO_MAX_LINKS) return NextResponse.json({ error: `Up to ${STUDIO_MAX_LINKS} links.` }, { status: 400 });
        const typed = cleanHttpsUrl(withScheme(input.url));
        if (!typed) return NextResponse.json({ error: "Use an https:// link." }, { status: 400 });
        const id = crypto.randomUUID().slice(0, 8);
        const og = await fetchOg(typed);
        // stored where the site really lands, so the tap skips the redirect (fetchOg)
        const url = og.finalUrl;
        if (links.some((l) => l.url === url)) return NextResponse.json({ error: "That link is already in the list." }, { status: 400 });
        const image = await rehostImage(og.image, id);
        const host = new URL(url).hostname.replace(/^www\./, "");
        links.push({ id, url, title: og.title || host, description: og.description, image, siteName: og.siteName || host, enabled: true });
        break;
      }
      case "refresh": {
        const link = links[index]!;
        const og = await fetchOg(link.url);
        links[index] = {
          ...link,
          title: og.title || link.title,
          description: og.description || link.description,
          image: og.image ? await rehostImage(og.image, link.id) : link.image,
          siteName: og.siteName || link.siteName,
        };
        break;
      }
      case "update": {
        const link = links[index]!;
        links[index] = {
          ...link,
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        };
        break;
      }
      case "move": {
        const to = input.direction === "up" ? index - 1 : index + 1;
        if (to >= 0 && to < links.length) [links[index], links[to]] = [links[to]!, links[index]!];
        break;
      }
      case "remove":
        links = links.filter((l) => l.id !== input.id);
        break;
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? `Couldn't read that site: ${e.message}` : "Couldn't read that site." }, { status: 502 });
  }

  try {
    const saved = await setStudioLinks({ links });
    revalidatePath("/", "layout");
    return NextResponse.json({ ok: true, links: saved.links });
  } catch {
    return NextResponse.json({ error: "Couldn't save." }, { status: 500 });
  }
}
