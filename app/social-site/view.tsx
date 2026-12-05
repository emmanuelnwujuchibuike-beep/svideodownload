import { ArrowRight, ChevronDown, CircleDashed, Compass, MessageCircle, Play, UserRound, Users } from "lucide-react";
import Link from "@/features/subsite/link";

import { CreatorList, PostGrid } from "@/features/social-site/cards";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JOIN, JsonLd, OPEN_FEED, Section } from "@/features/social-site/chrome";
import { getSocialShowcase } from "@/lib/social-site/data";
import { socialPageGraph, socialPageMetadata } from "@/lib/social-site/seo";
import { SOCIAL_APP, SOCIAL_SITE_URL, creatorPath } from "@/lib/social-site/site";

/** Static, rebuilt hourly from the live app's public trending posts. */

const TITLE = "Frenz Social — videos, photos, friends and chats · Frenzsave";
const DESCRIPTION =
  "Frenz Social is the social side of Frenzsave: a feed of videos and photos, Explore, creator profiles, friends, private chats and 24-hour stories. See what is trending, then join in the app.";

export const metadata = socialPageMetadata({ path: "/", title: TITLE, description: DESCRIPTION, absoluteTitle: true });

/** The six parts of Frenz Social, each opening its own place in the app (lib/social-site/site.ts SOCIAL_APP). */
export const SOCIAL_PARTS = [
  { id: "feed", icon: Play, title: "Feed", line: "Videos and photos from the people you follow and the creators trending now, in one scroll.", href: SOCIAL_APP.feed, cta: "Open the Feed" },
  { id: "explore", icon: Compass, title: "Explore", line: "Discover new creators, trending posts and hashtags, by category.", href: "/explore", cta: "See what is trending" },
  { id: "profiles", icon: UserRound, title: "Profiles", line: "Your page: your posts, reposts and collections, a bio, a cover and the look you choose.", href: SOCIAL_APP.profile, cta: "Make your profile" },
  { id: "friends", icon: Users, title: "Friends", line: "Add friends, see people you may know, and keep up with what your friends share.", href: SOCIAL_APP.friends, cta: "Find friends" },
  { id: "chats", icon: MessageCircle, title: "Chats", line: "Private messages and group chats, with photos and videos, read receipts and typing indicators you control.", href: SOCIAL_APP.chats, cta: "Open Chats" },
  { id: "stories", icon: CircleDashed, title: "Stories", line: "Share a moment that disappears after 24 hours, and see who watched it.", href: SOCIAL_APP.story, cta: "Share a story" },
] as const;

export const SOCIAL_FAQ = [
  { q: "What is Frenz Social?", a: "The social side of Frenzsave: a feed of videos and photos, Explore, creator profiles, friends, private chats and stories. It lives in the Frenzsave app at frenzsave.com, next to the downloader and Frenz AI." },
  { q: "Is it free?", a: "Yes. Creating an account, posting, following, chatting and sharing stories are free." },
  { q: "Who appears on this site?", a: "Only public accounts that allow search engines. Every member can turn that off in Settings, Privacy, Search engine indexing, and their profile and posts leave this site at its next hourly refresh." },
  { q: "Can people see my chats or private posts here?", a: "No. Chats, stories, private accounts and posts that are not public never appear on this site, or anywhere outside the app." },
  { q: "Do I need to install anything?", a: "No. Frenzsave runs in your browser on any phone or computer. You can also add it to your home screen to use it like an app." },
] as const;

export default async function SocialHome() {
  const { posts, creators } = await getSocialShowcase(12);
  return (
    <>
      <JsonLd
        data={socialPageGraph({
          path: "/",
          title: TITLE,
          description: DESCRIPTION,
          crumb: "Frenz Social",
          extra: [
            { "@type": "FAQPage", mainEntity: SOCIAL_FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
            ...(creators.length
              ? [{ "@type": "ItemList", "@id": `${SOCIAL_SITE_URL}/#creators`, name: "Creators on Frenz Social", itemListElement: creators.map((c, i) => ({ "@type": "ListItem", position: i + 1, url: `${SOCIAL_SITE_URL}${creatorPath(c.handle)}`, name: c.displayName })) }]
              : []),
          ],
        })}
      />

      <section aria-labelledby="hero" className="pb-6 pt-12 sm:pt-20">
        <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-frenz-violet">Frenz Social</p>
        <h1 id="hero" className="mt-4 max-w-4xl font-brand text-[2.6rem] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[4.25rem]">
          Share it. Watch it. <span className="text-frenz-violet">Talk about it.</span>
        </h1>
        <p className="mt-6 max-w-2xl text-[18px] leading-relaxed text-foreground/75">
          A feed of videos and photos, creators to follow, friends, private chats and stories that last a day. All of it in the Frenzsave app, free, on any phone or computer.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href={OPEN_FEED.href} className={BUTTON_PRIMARY}>
            {OPEN_FEED.label} <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
          <a href={JOIN.href} className={BUTTON_SECONDARY}>
            {JOIN.label}
          </a>
        </div>
      </section>

      <Section id="what" title="Everything in Frenz Social" lead="Six parts, one app. Each opens in Frenzsave.">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SOCIAL_PARTS.map((p) => (
            <li key={p.id} id={p.id} className="flex flex-col rounded-[22px] border border-frenz-line p-5">
              <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-[13px] bg-frenz-violet/10 text-frenz-violet">
                <p.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-4 text-[17px] font-semibold">{p.title}</h3>
              <p className="mt-1.5 flex-1 text-[14.5px] leading-relaxed text-muted-foreground">{p.line}</p>
              <a href={p.href} className="mt-4 inline-flex min-h-[2.75rem] items-center gap-1.5 text-[14.5px] font-semibold text-frenz-violet hover:underline">
                {p.cta} <ArrowRight className="h-4 w-4" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </Section>

      {posts.length ? (
        <Section id="trending" title="Trending now" lead="Public posts getting the most attention on Frenz Social right now. Tap one to watch it.">
          <PostGrid posts={posts} />
          <Link href="/explore" className={`${BUTTON_SECONDARY} mt-6`}>
            See more on Explore <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Section>
      ) : null}

      {creators.length ? (
        <Section id="creators" title="Creators to follow" lead="Public creators behind today's trending posts.">
          <CreatorList creators={creators} />
        </Section>
      ) : null}

      <Section id="faq" title="Questions">
        <div className="divide-y divide-frenz-line rounded-[22px] border border-frenz-line">
          {SOCIAL_FAQ.map(({ q, a }) => (
            <details key={q} className="group px-5 py-1">
              <summary className="flex min-h-[3.25rem] cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              </summary>
              <p className="pb-4 text-[14.5px] leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      <ClosingCta body="Follow creators, add friends, chat and share stories, free in the Frenzsave app." />
    </>
  );
}
