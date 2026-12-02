import { afterEach, describe, expect, it, vi } from "vitest";
import { signToken, verifyToken, subscriptionLink, validWebhookSecret } from "./token";
afterEach(() => vi.unstubAllEnvs());
describe("subscription tokens", () => {
  it.each(["a", "c"] as const)("signs and verifies %s targets within Telegram's 64 character limit", kind => {
    const target = { kind, id: "cm123456789012345678901234" };
    const token = signToken(target, "secret");
    expect(token.length).toBeLessThanOrEqual(64);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(verifyToken(token, "secret")).toEqual(target);
    expect(verifyToken(token, "wrong")).toBeNull();
    expect(verifyToken(token.replace("cm", "cn"), "secret")).toBeNull();
    expect(verifyToken(token.slice(0, -1), "secret")).toBeNull();
    expect(verifyToken(token, "")).toBeNull();
  });
  it("rejects malformed targets and tokens", () => {
    expect(() => signToken({ kind: "a", id: "x/y" }, "secret")).toThrow();
    for (const token of ["", "x".repeat(100), "a_", "a_a_b"]) expect(verifyToken(token, "secret")).toBeNull();
  });
  it("hides links without configuration and never exposes the bot token", () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    expect(subscriptionLink({ kind: "a", id: "id" })).toBeNull();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "private-token"); vi.stubEnv("TELEGRAM_BOT_USERNAME", "test_bot");
    expect(subscriptionLink({ kind: "a", id: "id" })).toMatch(/^https:\/\/t.me\/test_bot\?start=/);
    expect(subscriptionLink({ kind: "a", id: "id" })).not.toContain("private-token");
  });
  it("fails closed for a missing or wrong webhook secret", () => {
    expect(validWebhookSecret(null, "secret")).toBe(false);
    expect(validWebhookSecret("secret", undefined)).toBe(false);
    expect(validWebhookSecret("other", "secret")).toBe(false);
    expect(validWebhookSecret("secret", "secret")).toBe(true);
  });
});
