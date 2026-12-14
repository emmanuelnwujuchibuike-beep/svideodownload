import Link from "@/features/subsite/link";

import { Faq, PlacementCard, faqLd, servicesLd, type FaqItem } from "@/features/ads-site/blocks";
import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { getAdsSiteData } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";


const TITLE = "Ad placements — banners, full-screen and video ads";
const DESCRIPTION =
  "Every Frenzsave ad placement open for booking: where it appears, its format, how it is billed and the creative it needs. Banners in the Feed and Reels, full-screen and reward video ads.";

export const metadata = adsPageMetadata({ path: "/ad-placements", title: TITLE, description: DESCRIPTION });

const FAQ: FaqItem[] = [
  { q: "Will my ad be the only one in a placement?", a: "No. Each placement rotates the live campaigns booked for it, so several advertisers share it. All slots puts your ad into the rotation of every placement at once." },
  { q: "Can people close a full-screen ad?", a: "Yes. The close button is there from the first frame, videos play muted and stop when closed, and each full-screen moment has a minimum gap so the same person isn't shown one over and over." },
  { q: "What is a reward video?", a: "A video someone chooses to watch to unlock an HD or batch download. It is shown only to people who opted in, and it counts as completed only when it really plays to the end." },
  { q: "How is my image fitted to each screen?", a: "Images are resized to fit each placement without cropping, so keep important text away from the edges. The requirements for each placement are listed on its card." },
];

export default async function PlacementsPage() {
  const data = await getAdsSiteData();
  const reachShown = data.placements.some((p) => p.reachPercent !== null);
  return (
    <>
      <JsonLd data={pageGraph({ path: "/ad-placements", title: TITLE, description: DESCRIPTION, extra: [...servicesLd(data), faqLd(FAQ)] })} />
      <PageIntro
        page="/ad-placements"
        label="Ad placements"
        eyebrow="Ad placements"
        title="Where your ad appears"
        lead={<p>Every placement below is open for booking today. Each one explains where it shows, its format, how it is billed and what your creative needs.</p>}
      />

      {data.placements.length ? (
        <>
          <nav aria-label="Placements" className="mt-6 flex flex-wrap gap-2">
            {data.placements.map((p) => (
              <a key={p.code} href={`#${p.code}`} className="rounded-full border border-frenz-line px-3.5 py-1.5 text-[13.5px] font-medium hover:bg-frenz-fill">
                {p.name}
              </a>
            ))}
          </nav>
          {reachShown ? (
            <p className="mt-6 max-w-2xl text-[13.5px] text-muted-foreground">
              Reach is the share of all page views over the last {data.reachWindowDays} days that were on pages where the placement appears, measured by Frenzsave&apos;s own analytics.
            </p>
          ) : null}
          <div className="mt-8 grid gap-5">
            {data.placements.map((p) => (
              <PlacementCard key={p.code} p={p} />
            ))}
          </div>
        </>
      ) : (
        <p className="mt-10 rounded-[22px] border border-frenz-line p-6 text-[15px]">
          No placements are open for booking right now. <Link href="/contact" className="font-semibold text-frenz-violet">Contact the team</Link> about upcoming inventory.
        </p>
      )}

      <Section id="faq" title="Placement questions">
        <Faq items={FAQ} />
      </Section>

      <ClosingCta body="Pick a placement and launch a self-serve campaign, or apply for a managed campaign across several placements." />
    </>
  );
}
