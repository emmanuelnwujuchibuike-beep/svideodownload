/**
 * Reporting Exclusive content (App Review 1.2: content people make needs a way to report it). The website's
 * POST /api/report takes `sub_post`; the server checks the reporter can see the post, and an admin reviews every
 * Exclusive report — no automatic hiding. Blocking a creator is on their profile (⋯ › Block).
 */
import { Alert } from "react-native";

import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";

import { EXCLUSIVE_REPORT_REASONS } from "./exclusive-report-reasons";

export function reportExclusivePost(postId: string): void {
  choose(
    "Report this post",
    EXCLUSIVE_REPORT_REASONS.map((reason) => ({
      label: reason,
      run: () =>
        void getApi()
          .report("sub_post", postId, reason)
          .then(
            () => Alert.alert("Reported", "Thanks — our team reviews every report on Exclusive posts."),
            (e: unknown) => Alert.alert("Not sent", e instanceof Error && e.message ? e.message : "Try again."),
          ),
    })),
  );
}
