import { describe, expect, it, vi } from "vitest";

vi.mock("expo-image-picker", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("@/lib/api", () => ({ getApi: () => ({}) }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => null }));

const { cacheBusted, photoPath } = await import("./profile-photo");

describe("profile photo storage", () => {
  it("uses the website's path: the member's own folder, kind and time, always .jpg", () => {
    expect(photoPath("u1", "avatar", 42)).toBe("u1/avatar-42.jpg");
    expect(photoPath("u1", "banner", 42)).toBe("u1/banner-42.jpg");
  });
  it("adds a cache-buster so the new picture shows at once", () => {
    expect(cacheBusted("https://s/x.jpg", 7)).toBe("https://s/x.jpg?v=7");
    expect(cacheBusted("https://s/x.jpg?t=1", 7)).toBe("https://s/x.jpg?t=1&v=7");
  });
});
