import type { Metadata } from "next";

import { PolicyPage } from "@/components/legal/policy-page";
import { policyById } from "@/lib/sdk/policies";
import { withSocial } from "@/lib/seo/page-metadata";

// static: the text is code (lib/sdk/policies.ts), shared with the native app
export const dynamic = "force-static";

const policy = policyById("community-guidelines")!;

export const metadata: Metadata = withSocial({
  title: policy.title,
  description: policy.summary,
  alternates: { canonical: "/guidelines" },
});

export default function CommunityGuidelinesPage() {
  return <PolicyPage policy={policy} />;
}
