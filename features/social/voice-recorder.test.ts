import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storage/client-upload", () => ({ uploadPostMedia: vi.fn() }));

import { microphoneErrorMessage } from "@/features/social/voice-recorder";

/**
 * Owner, 2026-12-13 (iPhone Safari, microphone already on Allow): the recorder said "check your permission" for every
 * failure. Only a real refusal may say the microphone is off.
 */
const err = (name: string) => Object.assign(new Error(name), { name });

describe("voice note microphone message", () => {
  it("only a real refusal talks about the permission", () => {
    expect(microphoneErrorMessage(err("NotAllowedError"))).toMatch(/Microphone access is off/);
    expect(microphoneErrorMessage(new DOMException("x", "NotAllowedError"))).toMatch(/Microphone access is off/);
  });

  it("teeth: a busy or missing microphone, or anything else, never blames the permission", () => {
    for (const name of ["NotReadableError", "AbortError", "NotFoundError", "NotSupportedError", "TypeError", ""]) {
      expect(microphoneErrorMessage(err(name)), name).not.toMatch(/access is off|permission/i);
    }
    expect(microphoneErrorMessage(err("NotReadableError"))).toMatch(/busy/);
    expect(microphoneErrorMessage(null)).toMatch(/Try again/);
  });
});
