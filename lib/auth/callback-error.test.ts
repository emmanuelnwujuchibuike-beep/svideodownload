import { describe, expect, it } from "vitest";

import { callbackError } from "./callback-error";

describe("what /login says when a sign-in comes back unfinished", () => {
  it("says nothing on a normal visit", () => {
    expect(callbackError(undefined, undefined)).toBeNull();
    expect(callbackError("something-else", "access_denied")).toBeNull();
  });

  it("a cancel at Google or X", () => {
    expect(callbackError("callback", "access_denied")).toMatch(/cancelled/);
  });

  it("an X account with no email is told to use Google or email — never a silent failure", () => {
    expect(callbackError("callback", "Error getting user email from external provider")).toMatch(/X account didn't share an email/);
  });

  it("an expired email link is NOT mistaken for the X email case", () => {
    expect(callbackError("callback", "Email link is invalid or has expired")).toMatch(/expired/);
  });

  it("anything else gets the generic line, never the raw reason", () => {
    const m = callbackError("callback", "<script>x</script>");
    expect(m).toBe("Sign-in didn't finish. Please try again.");
  });
});
