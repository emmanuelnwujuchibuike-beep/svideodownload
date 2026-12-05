import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ai-site/chrome";
import { KeywordHubView, KeywordPageView, type KeywordChrome } from "@/features/subsite/keyword-page";
import { AI_KEYWORD_GROUPS, AI_KEYWORD_PAGES } from "@/lib/ai-site/keywords";
import { KEYWORD_HUB } from "@/lib/ai-site/keyword-slugs";
import { aiPageGraph, aiPageMetadata, aiUrlOf } from "@/lib/ai-site/seo";
import { relatedKeywordPages } from "@/lib/subsites/keyword-pages";

/** ai.frenzsave.com's keyword pages and their hub (lib/ai-site/keywords.ts), in the AI site's chrome. */

const chrome: KeywordChrome = { Section, PageIntro, ClosingCta, JsonLd, graph: aiPageGraph };
const pathOf = (slug: string) => `/${slug}`;

const STEPS = [
  { title: "Choose a tool", body: "Text to video, image to video, lip sync, text to speech or voice cloning." },
  { title: "Add what it needs", body: "A prompt, a photo, a video or a script — and the options, such as length, shape and quality." },
  { title: "Check the price", body: "The exact price of that request is shown before you confirm. Nothing is charged until you do." },
  { title: "Download it", body: "Your creation is made in the background and appears in your library, ready to download." },
];

export const findAiKeyword = (slug: string) => AI_KEYWORD_PAGES.find((p) => p.slug === slug);

export function aiKeywordMetadata(slug: string) {
  const p = findAiKeyword(slug);
  return p ? aiPageMetadata({ path: pathOf(p.slug), title: p.title, description: p.description }) : {};
}

export function AiKeywordPage({ slug }: { slug: string }) {
  const p = findAiKeyword(slug);
  if (!p) return null;
  return (
    <KeywordPageView
      page={p}
      path={pathOf(p.slug)}
      group={AI_KEYWORD_GROUPS.find((g) => g.id === p.group)!}
      chrome={chrome}
      steps={STEPS}
      related={relatedKeywordPages(AI_KEYWORD_PAGES, p)}
      hub={{ href: KEYWORD_HUB, label: "All Frenz AI guides" }}
      closing="Sign in on frenzsave.com, pick a tool, and see the price of your creation before anything is made."
      pathOf={pathOf}
    />
  );
}

const HUB_TITLE = "Frenz AI guides — AI video, voice and lip sync";
const HUB_DESCRIPTION = "Every Frenz AI guide in one place: AI video from text and photos, clips for TikTok, Reels and Shorts, AI voices, lip sync and prompt tips.";
export const aiHubMetadata = aiPageMetadata({ path: KEYWORD_HUB, title: HUB_TITLE, description: HUB_DESCRIPTION });

export function AiKeywordHub() {
  return (
    <KeywordHubView
      pages={AI_KEYWORD_PAGES}
      groups={AI_KEYWORD_GROUPS}
      chrome={chrome}
      path={KEYWORD_HUB}
      title={HUB_TITLE}
      description={HUB_DESCRIPTION}
      h1="Frenz AI guides"
      lead="What you can make with Frenz AI, for the places you post, and how to get better results."
      closing="Sign in on frenzsave.com, pick a tool, and see the price of your creation before anything is made."
      pathOf={pathOf}
      urlOf={aiUrlOf}
    />
  );
}
