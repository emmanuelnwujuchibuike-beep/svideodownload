"use client";

import { StableAvatar } from "@/components/ui/stable-avatar";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { captureThreadLayout, isAdminDevice, watchThreadLayout } from "@/features/social/thread-layout-capture";

import { CHAT_OPTIONS_EVENT } from "@/features/social/chat-options-event";

import { useQuery } from "@/features/data";
import { usePresence } from "@/features/friends/use-presence";
import { ChatStreakBadge } from "@/features/social/chat-streak";
import { INBOX_KEY, loadInbox, type Inbox } from "@/features/social/inbox";
import { GroupAvatarStack } from "@/features/social/group-avatar-stack";
import { PresenceBadge } from "@/features/social/presence-badge";
import { ThreadHeaderMenu } from "@/features/social/thread-header-menu";
import { useThreadAppearance } from "@/features/social/thread-appearance-context";
import { ThreadOptionsSheet } from "@/features/social/thread-options-sheet";
import { haptic } from "@/lib/motion/haptics";
import { THEME_HEADER_CLASS } from "@/lib/social/message-meta";
import type { ConversationMember, ConversationType, MemberRole, OtherUser } from "@/lib/social/messages";
import { createClient } from "@/lib/supabase/client";
import { FROSTED_GLASS } from "@/features/ui/floating-glass";
import { cn } from "@/lib/utils";
import { ChevronLeftIcon, DotsIcon } from "@/features/frenz-ui/icons";
import { VerifiedBadge } from "@/features/frenz-ui/primitives";
import { profilePath } from "@/lib/social/profile-url";

/**
 * The thread header, lifted out of the server-rendered page so a group
 * rename/avatar-change/roster-change can update it LIVE — "Live Conversation
 * Updates" (Part 3 spec) means the header too, not just the message list.
 * Direct threads don't need this (their only live element, online/typing
 * status, is already handled by PresenceBadge) — this component only opens
 * its own realtime subscription for `type === "group"`.
 */

export function ThreadHeader({
  conversationId,
  viewerId,
  type,
  initialTitle,
  initialAvatarUrl,
  initialMembers,
  viewerRole,
  other,
  onlyAdminsCanSend = false,
  initialDisappearAfterSeconds = null,
}: {
  conversationId: string;
  viewerId: string;
  type: ConversationType;
  initialTitle: string | null;
  initialAvatarUrl: string | null;
  initialMembers: ConversationMember[];
  viewerRole: MemberRole | null;
  other: OtherUser | null;
  onlyAdminsCanSend?: boolean;
  initialDisappearAfterSeconds?: number | null;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl);
  const [memberCount, setMemberCount] = useState(initialMembers.length);
  const [members, setMembers] = useState(initialMembers);
  const otherOnline = usePresence().has(other?.id ?? "");
  const [optionsOpen, setOptionsOpen] = useState(false);
  // a press and hold on the thread's empty background opens these same options (conversation-room.tsx)
  useEffect(() => {
    const open = () => {
      haptic("light");
      setOptionsOpen(true);
    };
    window.addEventListener(CHAT_OPTIONS_EVENT, open);
    return () => window.removeEventListener(CHAT_OPTIONS_EVENT, open);
  }, []);
  // the chat streak from the inbox the app already holds (the bottom nav keeps it loaded) — no request of its own
  const { data: inbox } = useQuery<Inbox>(INBOX_KEY, loadInbox, { revalidateOnFocus: false });
  const streakDays = inbox?.conversations.find((c) => c.id === conversationId)?.streakDays ?? 0;
  // 2026-10-07 (owner: "remove the voice call and video call buttons since they haven't been implemented — I don't want a coming soon"):
  // the placeholder call buttons are gone, and with them the per-chat /api/block read that only decided whether to hide them.
  // Live theme/wallpaper from the shared ThreadAppearanceProvider (wraps this
  // header + ConversationRoom together) — real bug fixed 2026-07-14: this
  // used to only ever read the static SSR `initialTheme`/`initialWallpaperUrl`
  // props, with no live update, AND the wallpaper never painted anywhere near
  // the header at all (a solid `bg-background`/`bg-white` bar sat on top of
  // it) — the owner's "full screen, top 0 bottom 0 just like chat theme" ask.
  // The provider now paints the wallpaper on the shared outer container;
  // this header just needs to go translucent to let it show through.
  const { theme: liveTheme, wallpaperUrl: liveWallpaperUrl } = useThreadAppearance();
  const wallpaperActive = !!liveWallpaperUrl;
  // Neither a color theme nor a custom wallpaper is set — the WhatsApp-style
  // light default (owner ask: "make the message page background color to be
  // white like whatsapp"), regardless of the app's own dark mode, matching
  // the message area's own `useLightDefault`.
  const forceLight = !liveTheme && !wallpaperActive;
  // Text/icon color forces to a readable dark neutral whenever the surface
  // ISN'T the app's normal theme-reactive background — the plain light
  // default AND a photo wallpaper both need this; only an active Chat Theme
  // (whose wash is subtle enough to keep normal theme-aware text) doesn't.
  const forceDarkText = forceLight || wallpaperActive;
  const themeHeaderClass = liveTheme && !wallpaperActive ? THEME_HEADER_CLASS[liveTheme] : null;

  useEffect(() => {
    if (type !== "group") return;
    const supabase = createClient();
    let cancelled = false;

    const refreshRoster = () => {
      void fetch(`/api/conversations/${conversationId}/members`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d?.members) return;
          setMembers(d.members);
          setMemberCount(d.members.length);
        })
        .catch(() => {});
    };

    const channel = supabase
      .channel(`thread-header:${conversationId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "conversations", filter: `id=eq.${conversationId}` },
        (payload) => {
          const row = payload.new as { title?: string | null; avatar_url?: string | null };
          if (row.title !== undefined) setTitle(row.title);
          if (row.avatar_url !== undefined) setAvatarUrl(row.avatar_url);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "conversation_members", filter: `conversation_id=eq.${conversationId}` },
        refreshRoster,
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [conversationId, type]);

  // three quick taps on the name area: a layout capture for an admin's screenshot (thread-layout-capture.ts) — measures only
  const headerRef = useRef<HTMLDivElement>(null);
  const taps = useRef<number[]>([]);
  const [capture, setCapture] = useState<string | null>(null);
  // and by itself, with no taps: an admin phone reports when the header lands under the clock (measure-only)
  useEffect(() => (headerRef.current ? watchThreadLayout(headerRef.current) : undefined), []);
  const onCaptureTap = () => {
    if (!isAdminDevice() || !headerRef.current) return;
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 700), now];
    if (taps.current.length >= 3) {
      taps.current = [];
      setCapture(captureThreadLayout(headerRef.current));
    }
  };

  return (
    // Owner mockup: the header blends seamlessly into the thread background
    // (same dark surface, no dividing card/border) — was a distinct bordered
    // `bg-card` bar, a visibly different look from the reference image.
    // `forceLight` matches it to the message area's WhatsApp-style default
    // instead — a real screenshot showed a dark header sitting directly
    // above a forced-light message list otherwise, a visible seam.
    <div
      ref={headerRef}
      onClickCapture={onCaptureTap}
      className={cn(
        // `shrink-0` + `z-10`: this header is the first child of the thread's
        // flex column, with the scrolling message list as its flex-1 sibling.
        // Without `shrink-0` a tall keyboard-shrunken container can compress
        // the header itself rather than the list (owner, 2026-07-16: the top
        // section must stay fixed "even when the placeholder and keyboard is
        // opened"). The container's re-anchoring to the visual viewport is
        // handled in ThreadAppearanceProvider — see useKeyboardViewportPin.
        // the design's header (design/Chat.dc.html, 2026-10-18): back, avatar, name + seal, presence, then the options circle
        // 🔴 pb-2, NEVER py-2 (2026-11-05, measured on the owner's phone: padding-top 8px, env inset 59). `.py-2` is in
        // TWO of the page's stylesheets; when the later one loads, its padding-top beats this pt-[…safe-top] (same
        // specificity, later wins) and the header slides under the clock — only after certain pages, so it came and went.
        // With no py-* here, the safe-area padding is the only top padding there is.
        "frenz-ui frenz-thread-header relative z-10 flex shrink-0 items-center gap-1.5 border-b pb-2 pl-1 pr-2 pt-[calc(0.5rem+var(--frenz-safe-top))] lg:pt-2",
        /*
          🔴 BLUR IS NOW THE DEFAULT, NOT JUST THE WALLPAPER CASE (owner,
          2026-08-16, with a reference screenshot: "make the top nav be like
          in the screenshot, exactly, the blur, full edge to safe area blur
          and everything").

          Blur was already an accepted pattern here (the wallpaper-active
          case has used `backdrop-blur-md` for a while) — only `forceLight`
          and the color-theme case were still a flat, opaque fill. All three
          now go translucent + blurred, so the header reads the same
          frosted-glass way regardless of which background state a thread is
          in. The safe-area strip gets it for free: the padding that reserves
          that space is INSIDE this element, so its background — now a blur —
          already extends under the status bar with it, no separate layer
          needed.
        */
        // 🔴 the divider is the default background's light line — over a wallpaper it read as a white stripe
        // (owner, 2026-10-23: "the white line of the default background still shows"), so a wallpaper has none
        wallpaperActive
          ? "!border-b-transparent !shadow-none bg-white/55 backdrop-blur-sm"
          : forceLight
            ? "border-frenz-line bg-white/90 backdrop-blur-sm"
            : cn("border-frenz-line bg-background/70 backdrop-blur-sm", themeHeaderClass),
      )}
    >
      {/* (the decorative corner glow that sat here is gone — owner, 2026-10-18: no washes or glows) */}
      {/* Owner, 2026-10-31 ("all buttons in the message and chat page … same floating glass"): the feed header's frosted
          glass circle — supersedes the plain icon of the earlier mockup. */}
      <Link
        href="/messages"
        aria-label="Back to messages"
        className={cn("relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full lg:hidden", FROSTED_GLASS)}
      >
        <ChevronLeftIcon size={22} strokeWidth={2.4} />
      </Link>
      {type === "group" ? (
        <div className="relative flex min-w-0 flex-1 items-center gap-2.5">
          {avatarUrl ? (
            <StableAvatar src={avatarUrl} width={42} height={42} loading="eager" className="h-[42px] w-[42px] shrink-0 rounded-full object-cover" />
          ) : (
            <GroupAvatarStack avatars={members.map((m) => ({ avatarUrl: m.avatarUrl, displayName: m.displayName }))} size="lg" />
          )}
          <span className="min-w-0">
            <span className={cn("block truncate font-heading text-base font-bold", forceDarkText && "text-neutral-900")}>{title ?? "Group chat"}</span>
            <span className={cn("block text-xs font-semibold text-frenz-muted", forceDarkText && "!text-neutral-500")}>{memberCount} members</span>
          </span>
        </div>
      ) : other ? (
        <Link href={`${profilePath(other.handle)}`} className="relative flex min-w-0 flex-1 items-center gap-2.5">
          <span className="relative shrink-0">
            {other.avatarUrl ? (
              // the inbox's own small, cached render (~3 KB) — the raw original painted in strips on a slow network (owner, 2026-10-28)
              <StableAvatar src={other.avatarUrl} width={42} height={42} loading="eager" className="h-[42px] w-[42px] rounded-full object-cover" />
            ) : (
              <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-frenz-gradient font-heading text-lg font-extrabold text-white">
                {other.displayName.charAt(0).toUpperCase()}
              </span>
            )}
            {/* The mockup's presence dot rides the avatar's corner */}
            {otherOnline ? <span role="img" aria-label="Online" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white" /> : null}
          </span>
          <span className="min-w-0">
            <span className={cn("flex items-center gap-[5px] font-heading text-base font-bold", forceDarkText && "text-neutral-900")}>
              <span className="truncate">{other.displayName}</span>
              {other.isVerified ? <VerifiedBadge size={15} /> : null}
              {/* the two of you, 2+ days in a row (0200) — both people see it beside the other's name */}
              <ChatStreakBadge days={streakDays} />
            </span>
            <PresenceBadge userId={other.id} handle={other.handle} forceLight={forceDarkText} />
          </span>
        </Link>
      ) : (
        <span className="text-sm font-semibold text-muted-foreground">Unknown</span>
      )}

      {/* Voice/video call — the mockup's two header circles. Calls aren't
          built yet (no WebRTC signaling exists anywhere in this codebase);
          these are honest placeholders that say so rather than dead icons,
          and the buttons keep the mockup's layout ready for the real
          feature. Direct threads only, like the mockup. */}
      {type === "direct" && other ? (
        /*
          🔴 3D WHITE PILL BUTTONS (owner, 2026-08-16, with a reference
          screenshot: "make the buttons to be 3d and design exactly like in
          the screenshot but the structure and arrangements shouldn't be
          exactly, it should be arranged and style as it is already").

          Only the BUTTON TREATMENT comes from the reference — a filled
          white circle with a soft shadow per icon, reading as raised off
          the blurred header — not its layout (the reference's own back-
          arrow-plus-count pill and icon order are NOT copied; this keeps
          this app's existing arrangement: bare back arrow, avatar+name,
          then this icon cluster). White/dark-icon unconditionally, like the
          rest of this header's WhatsApp-style light default, rather than
          theme-reactive — the reference is one deliberate light look, not a
          state that should invert in dark mode.
        */
        <span className="relative ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label="Conversation options"
            onClick={() => {
              haptic("light");
              setOptionsOpen(true);
            }}
            className={cn("flex h-11 w-11 items-center justify-center rounded-full", FROSTED_GLASS)}
          >
            <DotsIcon size={20} />
          </button>
          <ThreadOptionsSheet
            conversationId={conversationId}
            otherUserId={other.id}
            otherHandle={other.handle}
            otherName={other.displayName}
            otherAvatarUrl={other.avatarUrl}
            otherBannerUrl={other.bannerUrl ?? null}
            otherIsVerified={other.isVerified}
            initialTheme={liveTheme}
            initialWallpaperUrl={liveWallpaperUrl}
            initialDisappearAfterSeconds={initialDisappearAfterSeconds}
            open={optionsOpen}
            onClose={() => setOptionsOpen(false)}
          />
        </span>
      ) : null}

      {type === "group" ? (
        <ThreadHeaderMenu
          conversationId={conversationId}
          viewerId={viewerId}
          viewerRole={viewerRole}
          initialTitle={title}
          initialOnlyAdminsCanSend={onlyAdminsCanSend}
        />
      ) : null}
      {capture ? (
        <button type="button" onClick={() => setCapture(null)} className="fixed inset-x-2 top-24 z-[100] whitespace-pre-wrap rounded-xl bg-black/85 p-3 text-left font-mono text-[10px] leading-tight text-white">
          {capture + "\n(tap to close)"}
        </button>
      ) : null}
    </div>
  );
}
