import { ArrowRight } from "lucide-react";

import { EnquiryForm } from "@/features/ads-site/enquiry-form";
import { BUTTON_SECONDARY, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { getAdsSiteData } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { SELF_SERVE } from "@/lib/ads-site/site";

export const revalidate = 3600;

const TITLE = "Apply to advertise — managed campaigns for brands and agencies";
const DESCRIPTION =
  "Apply for a managed advertising campaign on Frenzsave. Tell us your budget, target countries, placements and dates, and the Frenzsave Ads team plans the campaign with you.";

export const metadata = adsPageMetadata({ path: "/apply", title: TITLE, description: DESCRIPTION });

export default async function ApplyPage() {
  const data = await getAdsSiteData();
  return (
    <>
      <JsonLd data={pageGraph({ path: "/apply", title: TITLE, description: DESCRIPTION })} />
      <PageIntro
        label="Apply"
        eyebrow="Start advertising"
        title="Start your campaign"
        lead={<p>Two ways in. Launch a self-serve campaign yourself in a few minutes, or send an application and the team plans a managed campaign with you.</p>}
      />

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-[22px] border border-frenz-line p-6">
          <p className="text-[17px] font-semibold">Self-serve — start now</p>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">
            Choose a placement, upload your ad and pay. You sign in with a Frenzsave account on frenzsave.com, where your campaigns and reports live.
          </p>
          <a href={SELF_SERVE.create} className={`${BUTTON_SECONDARY} mt-5`}>
            Create a campaign <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
        </div>
        <div className="rounded-[22px] border border-frenz-violet/40 bg-frenz-violet/[0.03] p-6">
          <p className="text-[17px] font-semibold">Managed — apply below</p>
          <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">
            For brands and agencies with a larger budget, several markets, a launch date or several placements at once. No account needed to apply.
          </p>
        </div>
      </div>

      <Section id="application" title="Campaign application" lead="Every field except the optional ones is needed to plan your campaign. We reply by email.">
        <EnquiryForm kind="application" placements={data.placements.map((p) => p.name)} />
      </Section>
    </>
  );
}
