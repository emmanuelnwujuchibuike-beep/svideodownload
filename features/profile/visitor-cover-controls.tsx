"use client";

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";

import { Portal } from "@/components/ui/portal";
import { CreatorNotificationsButton } from "@/features/social/creator-notifications-button";
import { ProfileActions } from "@/features/social/profile-actions";
import { FLOATING_GLASS } from "@/features/ui/floating-glass";
import { useBodyScrollLocked } from "@/lib/dom/use-body-scroll-locked";

const CIRCLE = `pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full ${FLOATING_GLASS}`;

/**
 * The visitor profile's floating cover controls — the counterpart of the
 * owner's `ProfileCoverControls`.
 *
 * Owner, 2026-12-17 (with a screenshot): the bell and the ⋯ moved out of the
 * action row to the top right, side by side, and a back button went top left.
 * Same rules as the owner's bar: fixed and portalled to <body> so it stays
 * pinned while the profile scrolls, offset by `--frenz-safe-top` so it never
 * sits in the notch, and gone while an overlay (a reel, a post) covers the page.
 *
 * `lg:hidden`: on a laptop the app shell gives the back/nav chrome, and the
 * page keeps the bell and ⋯ in its action row there.
 */
export function VisitorCoverControls({
  targetId,
  handle,
  initialBlocked,
  showNotifications,
  showActions,
}: {
  targetId: string;
  handle: string;
  initialBlocked: boolean;
  /** the bell — signed-in visitors only */
  showNotifications: boolean;
  /** the ⋯ menu (copy link, block) — signed-in visitors only */
  showActions: boolean;
}) {
  const router = useRouter();
  const covered = useBodyScrollLocked();
  if (covered) return null;

  return (
    <Portal>
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-[70] flex items-start justify-between px-3 lg:hidden"
        style={{ paddingTop: "calc(var(--frenz-safe-top, 0px) + 0.75rem)" }}
      >
        <button
          type="button"
          aria-label="Back"
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          className={`${CIRCLE} transition active:scale-95`}
        >
          <ChevronLeft className="h-[22px] w-[22px]" strokeWidth={2.2} />
        </button>

        {showNotifications || showActions ? (
          <div className="pointer-events-auto flex items-center gap-2">
            {showNotifications ? <CreatorNotificationsButton userId={targetId} handle={handle} className={CIRCLE} /> : null}
            {showActions ? <ProfileActions targetId={targetId} handle={handle} initialBlocked={initialBlocked} className={CIRCLE} /> : null}
          </div>
        ) : null}
      </div>
    </Portal>
  );
}
