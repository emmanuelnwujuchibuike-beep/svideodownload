import { Mail } from "lucide-react";
import Link from "next/link";

import { EnquiryForm } from "@/features/ads-site/enquiry-form";
import { JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { SELF_SERVE } from "@/lib/ads-site/site";

export const dynamic = "force-static";

const TITLE = "Contact Frenzsave Ads";
const DESCRIPTION = "Contact the Frenzsave Ads team about advertising, partnerships, sponsored content or an existing campaign. Send a message or email hello@frenzsave.com.";

export const metadata = adsPageMetadata({ path: "/contact", title: TITLE, description: DESCRIPTION });

const EMAIL = "hello@frenzsave.com";

export default function ContactPage() {
  return (
    <>
      <JsonLd
        data={pageGraph({
          path: "/contact",
          title: TITLE,
          description: DESCRIPTION,
          extra: [{ "@type": "ContactPage", name: TITLE, mainEntity: { "@type": "ContactPoint", contactType: "sales", email: EMAIL, availableLanguage: "en" } }],
        })}
      />
      <PageIntro
        label="Contact"
        eyebrow="Contact"
        title="Talk to the Frenzsave Ads team"
        lead={<p>Questions about advertising, partnerships, sponsored content or a campaign you are running — send a message and we reply by email.</p>}
      />

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <a href={`mailto:${EMAIL}`} className="rounded-[22px] border border-frenz-line p-6 transition-colors hover:border-foreground/30">
          <Mail className="h-5 w-5 text-frenz-violet" aria-hidden />
          <p className="mt-3 text-[16px] font-semibold">Email</p>
          <p className="mt-1 text-[14.5px] text-muted-foreground">{EMAIL}</p>
        </a>
        <Link href="/apply" className="rounded-[22px] border border-frenz-line p-6 transition-colors hover:border-foreground/30">
          <p className="text-[16px] font-semibold">Planning a campaign?</p>
          <p className="mt-1 text-[14.5px] leading-relaxed text-muted-foreground">Send an application with your budget and dates instead — it reaches the team with everything needed to plan it.</p>
        </Link>
        <a href={SELF_SERVE.campaigns} className="rounded-[22px] border border-frenz-line p-6 transition-colors hover:border-foreground/30">
          <p className="text-[16px] font-semibold">Running a campaign?</p>
          <p className="mt-1 text-[14.5px] leading-relaxed text-muted-foreground">Your results, edits, pauses and extensions are in My campaigns on frenzsave.com.</p>
        </a>
      </div>

      <Section id="send-a-message" title="Send a message">
        <EnquiryForm kind="contact" />
      </Section>
    </>
  );
}
