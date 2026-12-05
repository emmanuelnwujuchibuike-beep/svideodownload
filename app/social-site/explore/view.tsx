import { ArrowRight } from "lucide-react";

import { CreatorList, PostGrid } from "@/features/social-site/cards";
import { BUTTON_PRIMARY, ClosingCta, JsonLd, PageIntro, Section } from "@/features/social-site/chrome";
import { getSocialShowcase } from "@/lib/social-site/data";
import { socialPageGraph, socialPageMetadata } from "@/lib/social-site/seo";
import { SOCIAL_APP } from "@/lib/social-site/site";

/** Static, rebuilt hourly from the live app's public trending posts. */

const TITLE = "Explore trending videos and photos";
const DESCRIPTION = "The public videos and photos trending on Frenz Social right now, and the creators behind them. Tap any post to watch it right here.";

export const metadata = socialPageMetadata({ path: "/explore", title: TITLE, description: DESCRIPTION });

export default async function SocialExplore() {
  const { posts, creators } = await getSocialShowcase(36);
  return (
    <>
      <JsonLd data={socialPageGraph({ path: "/explore", title: TITLE, description: DESCRIPTION, crumb: "Explore" })} />
      <PageIntro label="Explore" eyebrow="Explore" title="Trending on Frenz Social" lead="Public posts getting the most attention right now, refreshed every hour. Tap one to watch it here; like and comment in the app.">
        <a href={SOCIAL_APP.explore} className={`${BUTTON_PRIMARY} mt-8`}>
          Explore in the app <ArrowRight className="h-4 w-4" aria-hidden />
        </a>
      </PageIntro>

      {posts.length ? (
        <Section id="posts" title="Trending posts" className="mt-12">
          <PostGrid posts={posts} />
        </Section>
      ) : (
        <Section id="posts" title="Trending posts" className="mt-12" lead="Nothing to show here at the moment. The app always has the full Explore.">
          <a href={SOCIAL_APP.explore} className={BUTTON_PRIMARY}>
            Open Explore <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
        </Section>
      )}

      {creators.length ? (
        <Section id="creators" title="Creators to follow">
          <CreatorList creators={creators} />
        </Section>
      ) : null}

      <ClosingCta body="See everything on Explore, follow creators and save what you like, free in the Frenzsave app." />
    </>
  );
}
