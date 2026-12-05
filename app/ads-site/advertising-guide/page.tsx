import { Faq, Steps, faqLd, type FaqItem } from "@/features/ads-site/blocks";
import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { ADVERTISING_RULES, ADVERTISING_RULES_VERSION, AUTOMATED_VALIDATION_NOTICE, TRAFFIC_QUALITY_NOTE, TRAFFIC_QUALITY_POLICY, VIEWS_DELIVERY_TERMS } from "@/lib/ads-platform/rules";
import { longDate } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { adsUrl } from "@/lib/ads-site/site";

/**
 * The advertising guide — how a campaign works, what makes a good ad, and the Advertising Rules every advertiser agrees
 * to before paying (the same text the application shows: lib/ads-platform/rules.ts). It replaces frenzsave.com's
 * /advertise/rules and /advertise/campaign-guide; the dashboard's links to #traffic-quality and #views-delivery land here.
 */
export const dynamic = "force-static";

const TITLE = "Advertising guide and rules";
const DESCRIPTION =
  "How to advertise on Frenzsave step by step, what makes an ad work, how views and clicks are counted, and the Advertising Rules every campaign must follow.";

export const metadata = adsPageMetadata({ path: "/advertising-guide", title: TITLE, description: DESCRIPTION });

const STEPS = [
  { title: "Choose a placement", body: "Pick where your ad shows and how it is billed: a number of days, or a number of views." },
  { title: "Prepare your ad", body: "Upload an image or a short video, add a headline, a short description and the link people will open." },
  { title: "Review and pay", body: "Check the preview, the price and the rules, then pay on our payment partner's secure checkout." },
  { title: "Checks, then live", body: "Your ad and link are checked automatically. If everything passes, the campaign starts on its own." },
];

const FAQ: FaqItem[] = [
  { q: "How quickly does a campaign go live?", a: "Usually soon after the payment is confirmed, once the automated checks pass. If an ad needs a manual look, that takes longer, and you are told." },
  { q: "Can I change my ad while it is running?", a: "Yes. Replace the image or video, or edit the words and link. The current ad keeps showing until the new one passes its checks." },
  { q: "Can I pause a campaign?", a: "Yes. Pausing doesn't stop the clock: a fixed campaign still ends on its end date." },
  { q: "What happens if my ad is refused?", a: "You are told why. If it is refused before it starts, contact support and we will help, and refunds go back through the payment provider you paid with." },
];

export default function GuidePage() {
  const updated = longDate(`${ADVERTISING_RULES_VERSION}T00:00:00Z`);
  return (
    <>
      <JsonLd
        data={pageGraph({
          path: "/advertising-guide",
          title: TITLE,
          description: DESCRIPTION,
          extra: [
            faqLd(FAQ),
            {
              "@type": "HowTo",
              name: "How to run an ad campaign on Frenzsave",
              url: adsUrl("/advertising-guide"),
              step: STEPS.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.body })),
            },
          ],
        })}
      />
      <PageIntro
        label="Advertising guide"
        eyebrow="Advertising guide"
        title="How to advertise on Frenzsave"
        lead={<p>Everything you need to plan, create and run a campaign — and the rules that keep Frenzsave a safe place for the people who see your ad.</p>}
      >
        <nav aria-label="On this page" className="mt-8 flex flex-wrap gap-2">
          {[
            ["#steps", "The steps"],
            ["#good-ad", "What makes a good ad"],
            ["#rules", "Advertising rules"],
            ["#traffic-quality", "How results are counted"],
            ["#views-delivery", "Views campaigns"],
          ].map(([href, label]) => (
            <a key={href} href={href} className="rounded-full border border-frenz-line px-3.5 py-1.5 text-[13.5px] font-medium hover:bg-frenz-fill">
              {label}
            </a>
          ))}
        </nav>
      </PageIntro>

      <Section id="steps" title="The steps" lead="Self-serve from start to finish. You need a Frenzsave account only to upload your ad and pay, so the campaign belongs to you.">
        <Steps steps={STEPS} />
      </Section>

      <Section id="good-ad" title="What makes a good ad">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ["One clear message", ["One idea and one action.", "Text big enough to read on a phone.", "Keep important content away from the edges — images are fitted, never cropped."]],
            ["Video that works muted", ["Show your product in the first two seconds.", "Add captions or on-screen text.", "Upload MP4 or MOV; it is converted for every device."]],
            ["A link that keeps the promise", ["Send people to a page that matches the ad.", "Shortened and blocked links are refused.", "Test one message at a time to learn what works."]],
          ].map(([title, items]) => (
            <div key={title as string} className="rounded-[22px] border border-frenz-line p-6">
              <h3 className="text-[16px] font-semibold">{title as string}</h3>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-muted-foreground">
                {(items as string[]).map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section
        id="rules"
        title="Frenzsave Advertising Rules"
        lead={
          <p>
            Every advertiser agrees to these rules before an ad can be paid for. {AUTOMATED_VALIDATION_NOTICE}
            {updated ? ` Last updated ${updated}.` : ""}
          </p>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          {ADVERTISING_RULES.map((r, i) => (
            <section key={r.id} id={r.id} aria-labelledby={`rule-${r.id}`} className="scroll-mt-24 rounded-[22px] border border-frenz-line p-6">
              <h3 id={`rule-${r.id}`} className="text-[16px] font-semibold">
                <span className="mr-2 tabular-nums text-frenz-violet">{i + 1}.</span>
                {r.title}
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed">{r.intro}</p>
              {r.items.length ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-relaxed text-muted-foreground">
                  {r.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      </Section>

      <Section id="traffic-quality" title="How your results are counted" className="scroll-mt-24">
        <dl className="grid gap-4 md:grid-cols-2">
          {TRAFFIC_QUALITY_POLICY.map((t) => (
            <div key={t.term} className="rounded-[22px] border border-frenz-line p-6">
              <dt className="text-[15px] font-semibold">{t.term}</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{t.meaning}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 max-w-3xl text-[14px] leading-relaxed text-muted-foreground">{TRAFFIC_QUALITY_NOTE}</p>
      </Section>

      <Section id="views-delivery" title="Views campaigns: delivery terms" className="scroll-mt-24">
        <dl className="grid gap-4 md:grid-cols-2">
          {VIEWS_DELIVERY_TERMS.map((t) => (
            <div key={t.term} className="rounded-[22px] border border-frenz-line p-6">
              <dt className="text-[15px] font-semibold">{t.term}</dt>
              <dd className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{t.meaning}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="faq" title="Campaign questions">
        <Faq items={FAQ} />
      </Section>

      <ClosingCta body="Ready to start? Launch a self-serve campaign in a few minutes, or apply for a managed one." />
    </>
  );
}
