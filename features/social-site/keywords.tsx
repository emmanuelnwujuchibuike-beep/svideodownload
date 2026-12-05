import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/social-site/chrome";
import { KeywordHubView, KeywordPageView, type KeywordChrome } from "@/features/subsite/keyword-page";
import { SOCIAL_KEYWORD_GROUPS, SOCIAL_KEYWORD_PAGES } from "@/lib/social-site/keywords";
import { KEYWORD_HUB } from "@/lib/social-site/keyword-slugs";
import { socialPageGraph, socialPageMetadata } from "@/lib/social-site/seo";
import { socialUrl } from "@/lib/social-site/site";
import { relatedKeywordPages } from "@/lib/subsites/keyword-pages";

/** me.frenzsave.com's keyword pages and their hub (lib/social-site/keywords.ts), in the social site's chrome. */

const chrome: KeywordChrome = { Section, PageIntro, ClosingCta, JsonLd, graph: socialPageGraph };
const pathOf = (slug: string) => `/${slug}`;

const STEPS = [
  { title: "Create your free account", body: "Sign up on frenzsave.com in your browser — no app store needed." },
  { title: "Set up your profile", body: "Add a photo and a bio, and choose your privacy settings." },
  { title: "Find your people", body: "Follow creators, add friends and start a chat." },
  { title: "Post and share", body: "Post videos, photos, reels and stories, and talk about them in comments and chats." },
];
const CLOSING = "Join Frenz Social free and share with the people who matter.";

export const findSocialKeyword = (slug: string) => SOCIAL_KEYWORD_PAGES.find((p) => p.slug === slug);

export function socialKeywordMetadata(slug: string) {
  const p = findSocialKeyword(slug);
  return p ? socialPageMetadata({ path: pathOf(p.slug), title: p.title, description: p.description }) : {};
}

export function SocialKeywordPage({ slug }: { slug: string }) {
  const p = findSocialKeyword(slug);
  if (!p) return null;
  return (
    <KeywordPageView
      page={p}
      path={pathOf(p.slug)}
      group={SOCIAL_KEYWORD_GROUPS.find((g) => g.id === p.group)!}
      chrome={chrome}
      steps={STEPS}
      related={relatedKeywordPages(SOCIAL_KEYWORD_PAGES, p)}
      hub={{ href: KEYWORD_HUB, label: "All Frenz Social guides" }}
      closing={CLOSING}
      pathOf={pathOf}
    />
  );
}

const HUB_TITLE = "Frenz Social guides — posting, chat, friends and privacy";
const HUB_DESCRIPTION = "Every Frenz Social guide: the free social app, reels, stories and sounds, private, group and secret chats, finding friends, and privacy.";
export const socialHubMetadata = socialPageMetadata({ path: KEYWORD_HUB, title: HUB_TITLE, description: HUB_DESCRIPTION });

export function SocialKeywordHub() {
  return (
    <KeywordHubView
      pages={SOCIAL_KEYWORD_PAGES}
      groups={SOCIAL_KEYWORD_GROUPS}
      chrome={chrome}
      path={KEYWORD_HUB}
      title={HUB_TITLE}
      description={HUB_DESCRIPTION}
      h1="Frenz Social guides"
      lead="What Frenz Social does, how to post and chat, and how to keep it private."
      closing={CLOSING}
      pathOf={pathOf}
      urlOf={socialUrl}
    />
  );
}
