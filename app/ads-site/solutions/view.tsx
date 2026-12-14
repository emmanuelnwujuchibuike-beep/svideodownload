import Link from "@/features/subsite/link";
import { JsonLd, PageIntro, Section, ClosingCta } from "@/features/ads-site/chrome";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { adsUrl } from "@/lib/ads-site/site";
import { adTopicPath, AD_TOPICS, TOPIC_GROUPS, type TopicGroup } from "@/lib/ads-site/topics";

/** ad.frenzsave.com/solutions — every keyword page, by what the advertiser is looking for. */

const TITLE = "Advertising solutions — by place, audience, format and goal";
const DESCRIPTION =
  "Every way to advertise on Frenzsave: ads in your country or city, ads that reach people by interest, video, banner and full-screen formats, and affordable campaigns for every goal.";

export const metadata = adsPageMetadata({ path: "/solutions", title: TITLE, description: DESCRIPTION });

const ORDER: TopicGroup[] = ["location", "interest", "format", "goal"];

export default function SolutionsPage() {
  return (
    <>
      <JsonLd
        data={pageGraph({
          path: "/solutions",
          title: TITLE,
          description: DESCRIPTION,
          extra: [{ "@type": "ItemList", itemListElement: AD_TOPICS.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.h1, url: adsUrl(adTopicPath(t.slug)) })) }],
        })}
      />
      <PageIntro
        page="/solutions"
        label="Solutions"
        eyebrow="Advertising solutions"
        title="Find the campaign that fits"
        lead={<p>Reach people worldwide or only where you sell, match your ad to what people save, and choose the format and the budget that suit you.</p>}
      />
      {ORDER.map((g) => (
        <Section key={g} id={g} title={TOPIC_GROUPS[g].title} lead={TOPIC_GROUPS[g].lead}>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {AD_TOPICS.filter((t) => t.group === g).map((t) => (
              <li key={t.slug}>
                <Link href={adTopicPath(t.slug)} className="block h-full rounded-[22px] border border-frenz-line p-5 hover:bg-frenz-fill">
                  <span className="block text-[15.5px] font-semibold">{t.h1}</span>
                  <span className="mt-1.5 block text-[13.5px] leading-relaxed text-muted-foreground">{t.lead}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ))}
      <ClosingCta body="Not sure which fits? Start a self-serve campaign, or apply and we'll plan it with you." />
    </>
  );
}
