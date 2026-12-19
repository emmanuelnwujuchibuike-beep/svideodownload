# App Review notes (iPhone)

What to paste into **App Store Connect → App Review Information → Notes** when submitting the
iPhone app, and the facts behind each sentence. Every claim points at the code that makes it
true. If the code changes, change this file in the same commit.

Owner, 2026-12-19: "All AI features must be in the iOS app but with care for App Store
guidelines. Put wordings that make Apple know how it is."

---

## Paste this (edit the demo account line)

> **Frenz** is a social app: posts, reels, stories, chat and profiles, plus Frenz AI tools.
>
> **Demo account:** _email / password here_ (an ordinary member account).
>
> **Frenz AI in this app is free.** Nothing in Frenz AI is sold in the iPhone app. It shows no
> AI prices, credits or plans and doesn't link anywhere to buy them. On iPhone a member can:
> - ask the Frenz assistant questions (Create → Frenz AI → Ask Frenz AI);
> - describe a photo, write a caption for a photo, or translate text, within a free daily
>   allowance (Create → Frenz AI → Photo to words / Write a caption);
> - make one complimentary AI video (3 seconds, 720p) and watch their past AI videos
>   (Create → Frenz AI → Text to video).
>
> Our server enforces this, not just the app: any AI request from the iPhone app that would
> spend credits or money is refused.
>
> **Privacy (5.1.2(i)).** Before first use, the app explains what Frenz AI sends and to whom, and
> asks the member to agree. Text and photos for the assistant and writing tools go to Anthropic
> (Claude). Video descriptions go to Kling AI. Nothing else from the account is sent. A photo
> used by a writing tool is not stored. Settings → Frenz AI Use Policy holds the full text, and so
> does our privacy policy.
>
> **AI safety.** Frenz screens every prompt before it reaches a provider. It refuses sexual
> content, anything sexual involving minors, and sexual deepfakes of real people. The providers
> run their own safety checks too. Every AI result is labelled "Made by AI" and can be reported.
>
> **User-generated content (1.2).** Members agree to the Community Guidelines (zero tolerance
> for objectionable content and abusive users) on the sign-in screen. Posts, comments, chats and
> profiles can be reported. Any member can be blocked from their profile or a chat. Mature posts
> stay covered unless the viewer chooses to see them. Reports go to our moderation team.
> Contact: support@frenzsave.com. The guidelines are in Settings → Community Guidelines.

---

## The facts behind it

| Claim | Where it's true |
|---|---|
| iPhone AI spends nothing; the server refuses paid AI from the iPhone app | `lib/ai/ios-rule.ts`, every AI money route (`lib/ai/ios-rule.test.ts` names them), `createKlingVideoJob({ freeOnly })` in `lib/ai/video/create.ts` |
| No AI price on iPhone; the complimentary video's fixed shape | `apps/mobile/src/features/ai/video-rules.ts` (`canGenerate`, `priceLine`, `FREE_VIDEO`) |
| The Create panel on iPhone opens no website tool | `apps/mobile/src/features/create/create-menu.ts` (`aiPanelTools`) |
| Ask before first use; providers named | `apps/mobile/src/features/ai/ai-consent.ts`; checked against the policy in `ai-iphone.test.ts` |
| Assistant + writing tools call Anthropic; video calls Kling | `app/api/assistant/route.ts`, `app/api/ai/media/route.ts`, `lib/ai/kling` (`lib/sdk/policies.test.ts`) |
| Prompt screen | `lib/ai/prompt-screen.ts`, run in `app/api/assistant`, `app/api/ai/video/quote`, `app/api/ai/video/jobs` |
| "Made by AI" + report | `apps/mobile/src/app/ai-chat.tsx`, `ai-write.tsx`, `ai-video.tsx` |
| Guidelines agreement at sign-in | `apps/mobile/src/app/sign-in.tsx` |
| Report posts / comments / chats / profiles; block | `features/feed/PostMenu.tsx`, `features/comments/CommentParts.tsx`, `features/chat/ChatOptions.tsx`, `app/u/[handle].tsx` |
| Policy text (one source, website + app) | `lib/sdk/policies.ts` → `/guidelines`, `/ai-policy`, app `policy/[id]` |

## Still open before submitting (owner decisions)

- **The wallet's "Add Frenz Coins" shows on iPhone** (the Bachs checkout, owner decision
  2026-12-18, `apps/mobile/README.md` → 3.1.1). Digital coins sold without in-app purchase are
  the most likely reason for a rejection. These notes deliberately say "nothing in **Frenz AI**
  is sold" and not "nothing is sold", because the second would be false while that button
  shows.
- **The 24-hour report review** written in the Community Guidelines is a commitment. Apple
  asks for it, and the moderation team has to keep it.
- **Paid AI tools** (image to video, text to audio, lip sync, character replace, voice cloning)
  aren't on iPhone. They need Apple in-app purchase (backlog: Apple IAP) before they can be.
