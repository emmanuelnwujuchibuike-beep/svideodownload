import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getMonthlyUsers, setMonthlyUsers } from "@/lib/ads-site/monthly-users";
import { MONTHLY_USERS_MAX } from "@/lib/ads-site/monthly-users-line";
import { getAdminUser } from "@/lib/admin/guard";
import { recordConfigChange } from "@/lib/platform/config-audit";

/** Admin → Ads → Monthly users: the "Over ___ users monthly" number on ad.frenzsave.com (lib/ads-site/monthly-users.ts). */

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const schema = z.object({ users: z.number().int().min(0).max(MONTHLY_USERS_MAX) });

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);
  return NextResponse.json({ ok: true, users: await getMonthlyUsers() });
}

export async function PUT(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return bad("Enter a whole number of users (0 hides the line).");
  const before = await getMonthlyUsers();
  let users: number;
  try {
    users = await setMonthlyUsers(parsed.data.users);
  } catch {
    return bad("Couldn't save. Try again.", 500);
  }
  recordConfigChange({ actorId: admin.id, surface: "monthly_users", targetId: "settings", action: "settings.update", before: { users: before }, after: { users } });
  // ad.frenzsave.com's home (app/ads-site — hourly otherwise) shows the new number on its next visit
  revalidatePath("/ads-site");
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true, users });
}
