import { describe, expect, it } from "vitest";

import { planBadgeAudience, planBadgeShown } from "./plan-badge";

const rel = (o: Partial<{ isSelf: boolean; isFriend: boolean; viewerFollows: boolean }> = {}) => ({ isSelf: false, isFriend: false, viewerFollows: false, ...o });

describe("0366: who sees the plan badge", () => {
  it("ON by default: no setting = everyone", () => {
    expect(planBadgeAudience(null)).toBe("everyone");
    expect(planBadgeAudience({})).toBe("everyone");
    expect(planBadgeShown("everyone", rel())).toBe(true);
  });
  it("the older switch off means nobody; a stored audience wins", () => {
    expect(planBadgeAudience({ show_plan_badge: false })).toBe("nobody");
    expect(planBadgeAudience({ plan_badge_visibility: "friends", show_plan_badge: true })).toBe("friends");
    expect(planBadgeAudience({ plan_badge_visibility: "bogus" })).toBe("everyone");
  });
  it("🔴 each audience holds", () => {
    expect(planBadgeShown("followers", rel())).toBe(false);
    expect(planBadgeShown("followers", rel({ viewerFollows: true }))).toBe(true);
    expect(planBadgeShown("followers", rel({ isFriend: true }))).toBe(true);
    expect(planBadgeShown("friends", rel({ viewerFollows: true }))).toBe(false);
    expect(planBadgeShown("friends", rel({ isFriend: true }))).toBe(true);
    expect(planBadgeShown("nobody", rel({ isFriend: true, viewerFollows: true }))).toBe(false);
    expect(planBadgeShown("nobody", rel({ isSelf: true }))).toBe(true);
  });
});
