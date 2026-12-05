import { ArrowRight } from "lucide-react";
import Link from "@/features/subsite/link";
import type { Metadata } from "next";

import { Avatar, PostGrid, Verified } from "@/features/social-site/cards";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, Section } from "@/features/social-site/chrome";
import type { CreatorPage } from "@/lib/social-site/data";
import { socialPageGraph, socialPageMetadata } from "@/lib/social-site/seo";
import { SOCIAL_SITE_URL, creatorPath } from "@/lib/social-site/site";

/**
 * me.frenzsave.com/@handle — one creator's public page: who they are, their real counts, and their public posts, each
 * opening in the app. Built on first visit and rebuilt hourly; only for an account that is public and allows search
 * engines (lib/social-site/data.ts getCreatorPage — any other handle answers 404, never a stub).
 */

const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

const titleOf = (c: CreatorPage) => `${c.displayName} (@${c.handle})`;

function descriptionOf(c: CreatorPage): string {
  const counts = `${compact(c.followers)} ${c.followers === 1 ? "follower" : "followers"}`;
  return c.bio ? `${c.bio} · ${counts} on Frenz Social.` : `${c.displayName} (@${c.handle}) on Frenz Social: ${counts}. Watch their videos and photos and follow them in the Frenzsave app.`;
}

export function creatorMetadata(c: CreatorPage): Metadata {
  return socialPageMetadata({ path: creatorPath(c.handle), title: titleOf(c), description: descriptionOf(c) });
}

export default function CreatorView({ creator: c }: { creator: CreatorPage }) {
  const path = creatorPath(c.handle);
  const url = `${SOCIAL_SITE_URL}${path}`;
  return (
    <>
      <JsonLd
        data={socialPageGraph({
          path,
          title: titleOf(c),
          description: descriptionOf(c),
          crumb: `@${c.handle}`,
          extra: [
            {
              "@type": "ProfilePage",
              "@id": `${url}#profile`,
              url,
              mainEntity: {
                "@type": "Person",
                name: c.displayName,
                alternateName: `@${c.handle}`,
                ...(c.bio ? { description: c.bio } : {}),
                ...(c.avatarUrl ? { image: c.avatarUrl } : {}),
                sameAs: [c.appHref],
                interactionStatistic: [{ "@type": "InteractionCounter", interactionType: "https://schema.org/FollowAction", userInteractionCount: c.followers }],
              },
            },
          ],
        })}
      />

      <section aria-labelledby="creator" className="pb-4 pt-10 sm:pt-14">
        <div className="flex items-center gap-4 sm:gap-6">
          <Avatar author={c} size={96} />
          <div className="min-w-0">
            <h1 id="creator" className="flex items-center gap-2 font-brand text-[1.9rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2.5rem]">
              <span className="truncate">{c.displayName}</span>
              {c.isVerified ? <Verified /> : null}
            </h1>
            <p className="mt-1 text-[15px] text-muted-foreground">@{c.handle}</p>
          </div>
        </div>
        {c.bio ? <p className="mt-5 max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-foreground/85">{c.bio}</p> : null}
        <dl className="mt-5 flex gap-6 text-[15px]">
          <div>
            <dt className="sr-only">Followers</dt>
            <dd>
              <span className="font-semibold tabular-nums">{compact(c.followers)}</span> <span className="text-muted-foreground">{c.followers === 1 ? "follower" : "followers"}</span>
            </dd>
          </div>
          <div>
            <dt className="sr-only">Following</dt>
            <dd>
              <span className="font-semibold tabular-nums">{compact(c.following)}</span> <span className="text-muted-foreground">following</span>
            </dd>
          </div>
        </dl>
        <div className="mt-7 flex flex-wrap gap-3">
          <a href={c.appHref} className={BUTTON_PRIMARY}>
            Follow in Frenz <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
          <Link href="/explore" className={BUTTON_SECONDARY}>
            Explore more creators
          </Link>
        </div>
      </section>

      {c.posts.length ? (
        <Section id="posts" title="Posts" className="mt-12" lead={`Public posts by ${c.displayName}. Tap one to watch it.`}>
          <PostGrid posts={c.posts} showAuthor={false} />
        </Section>
      ) : (
        <Section id="posts" title="Posts" className="mt-12" lead={`${c.displayName} has no public posts yet.`}>
          <a href={c.appHref} className={BUTTON_SECONDARY}>
            See their profile in the app
          </a>
        </Section>
      )}

      <ClosingCta title={`Follow ${c.displayName}`} body="Follow, comment, chat and share stories, free in the Frenzsave app." primary={{ href: c.appHref, label: "Open in Frenz" }} />
    </>
  );
}
