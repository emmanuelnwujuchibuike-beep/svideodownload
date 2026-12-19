/**
 * Frenz's community and AI policies — one text for the website (app/(marketing)/guidelines, /ai-policy) and the
 * native app (apps/mobile/src/app/policy/[id].tsx), so the two can never say different things (owner, 2026-12-19:
 * "put AI and other features community guidelines, policy and all to back iOS rules").
 *
 * 🔴 Truth rule: every sentence here describes something the product does today. The controls it names are real:
 *   · reporting and blocking — the app's post, comment, chat and profile menus; reports reach the admin queue;
 *   · the AI prompt screen — lib/ai/prompt-screen.ts (narrow: explicit sexual asks, minors, sexual deepfakes);
 *   · the iPhone app spends nothing on AI — lib/ai/ios-rule.ts, on the server;
 *   · AI providers — the assistant and writing tools call Anthropic's Claude (app/api/assistant, app/api/ai/media);
 *     the video tools call Kling AI (lib/ai/kling); photo frames for the writing tools are held in memory, not stored.
 * Change the code and this text together (policies.test.ts checks the facts it can).
 *
 * The iPhone page sells nothing and points nowhere to buy (App Store 3.1.1): no price, no plan, no website. It speaks
 * for Frenz AI only — the wallet's coin top-up is a separate owner decision (apps/mobile/README.md, 3.1.1).
 */

export type PolicyId = "community-guidelines" | "ai-policy" | "iphone";

export interface PolicySection {
  heading: string;
  /** Paragraphs; a line starting "• " is shown as a bullet. */
  body: string[];
}

export interface Policy {
  id: PolicyId;
  title: string;
  /** One line under the title, and the settings row's detail. */
  summary: string;
  /** When the text last changed (YYYY-MM-DD). */
  updated: string;
  /** Where the website shows it; null for an app-only page. */
  webPath: string | null;
  sections: PolicySection[];
}

export const SUPPORT_EMAIL = "support@frenzsave.com";

export const POLICIES: readonly Policy[] = [
  {
    id: "community-guidelines",
    title: "Community Guidelines",
    summary: "What you can share on Frenz, and what happens when someone breaks the rules.",
    updated: "2026-12-19",
    webPath: "/guidelines",
    sections: [
      {
        heading: "Our promise",
        body: [
          "Frenz is a place to share with friends and creators. These rules apply to everything on Frenz: posts, reels, stories, comments, messages, profiles, Exclusive posts and anything made with Frenz AI.",
          "Frenz has zero tolerance for objectionable content or abusive users. By using Frenz you agree to these guidelines and to our Terms.",
        ],
      },
      {
        heading: "Not allowed on Frenz",
        body: [
          "• Sexual content involving anyone under 18, in any form. We remove it, close the account and report it to the authorities.",
          "• Pornography and sexually explicit content.",
          "• Threats, harassment, bullying or encouraging anyone to harm themselves.",
          "• Hate speech or attacks on people for their race, ethnicity, religion, disability, gender, sexual orientation or nationality.",
          "• Graphic violence, terrorism or violent extremism.",
          "• Selling or promoting illegal goods, weapons or drugs.",
          "• Scams, fraud, spam or fake engagement.",
          "• Pretending to be someone else, or sharing someone's private information without their permission.",
          "• Content you don't have the rights to share, including reposting other creators' work as your own.",
          "• Sexual or misleading AI-made images or videos of real people.",
        ],
      },
      {
        heading: "Mature content",
        body: [
          "Some posts are marked mature. They stay covered until a viewer chooses to see them, and anyone can keep them covered in Settings. Exclusive content is for adults 18 and over only.",
        ],
      },
      {
        heading: "Report and block",
        body: [
          "Every post, comment, chat and profile has a menu with Report. Reports go to the Frenz moderation team. We review them as fast as we can, and within 24 hours, and remove content that breaks these rules.",
          "You can block anyone from their profile or a chat. A blocked person can't message you or see your profile, and their content is hidden from you.",
        ],
      },
      {
        heading: "What happens when rules are broken",
        body: [
          "We remove the content. Depending on how serious it is, we may also limit the account, suspend it, or close it for good. People who post the content above don't get a warning first.",
        ],
      },
      {
        heading: "Contact",
        body: [`Questions or appeals: ${SUPPORT_EMAIL}.`],
      },
    ],
  },
  {
    id: "ai-policy",
    title: "Frenz AI Use Policy",
    summary: "How Frenz AI works, what it sends to AI providers, and what it will never make.",
    updated: "2026-12-19",
    webPath: "/ai-policy",
    sections: [
      {
        heading: "What Frenz AI is",
        body: [
          "Frenz AI is a set of tools that use artificial intelligence: the Frenz assistant, writing tools (describe a photo, write a caption, translate, summarise) and video tools (turn a description into a short video).",
          "What it makes is generated by AI. It can be wrong, odd or incomplete. Check it before you rely on it or share it.",
        ],
      },
      {
        heading: "What we send to AI providers",
        body: [
          "To make a result, Frenz sends what you give the tool to the AI provider that runs it, and only that:",
          "• The assistant and writing tools: your message, or the text or photo you choose, is sent to Anthropic (Claude).",
          "• Video tools: your description and settings are sent to Kling AI.",
          "We never send your messages, contacts, location or other posts. A photo used by a writing tool is read once and not stored by Frenz. Finished videos are kept in your Frenz AI history until they expire or you delete them.",
          "Frenz asks before the first time you use Frenz AI on a device, and you can read this page any time in Settings.",
        ],
      },
      {
        heading: "What Frenz AI will never make",
        body: [
          "• Anything sexual involving young people.",
          "• Pornography or sexually explicit content.",
          "• Sexual images or videos of real people, or deepfakes meant to deceive.",
          "• Content that harasses, threatens or spreads hate.",
          "Frenz screens what you ask for before it reaches a provider and refuses these requests. The providers run their own safety checks too, and a refused request is never charged.",
        ],
      },
      {
        heading: "Sharing what you make",
        body: [
          "AI-made content you post follows the Community Guidelines like anything else, and can be reported. Don't present AI-made content of a real person as real.",
        ],
      },
      {
        heading: "Contact",
        body: [`Report a problem with Frenz AI: ${SUPPORT_EMAIL}.`],
      },
    ],
  },
  {
    id: "iphone",
    title: "Frenz on iPhone",
    summary: "Frenz AI on iPhone is free, and how safety works.",
    updated: "2026-12-19",
    webPath: null,
    sections: [
      {
        heading: "Frenz AI on iPhone is free",
        body: [
          "Nothing in Frenz AI is sold in the iPhone app: there are no AI prices, credits or plans in it.",
          "On iPhone you can use the Frenz assistant and the writing tools within a free daily allowance, and make your complimentary AI video (3 seconds, 720p). Your finished AI videos are in your history to watch and save.",
          "Frenz AI on iPhone follows the Frenz AI Use Policy, and asks before it sends anything to an AI provider.",
        ],
      },
      {
        heading: "Safety",
        body: [
          "Everything on Frenz follows the Community Guidelines. You can report any post, comment, chat or profile, and block anyone. Mature posts stay covered unless you choose to see them, and Exclusive content is for adults 18 and over.",
        ],
      },
    ],
  },
];

export function policyById(id: string): Policy | null {
  return POLICIES.find((p) => p.id === id) ?? null;
}
