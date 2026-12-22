import { afterEach, describe, expect, it } from "vitest";
import { analyticsAllowed, uuid } from "./analytics";
import { consentStore, createMemoryBackend, setStorageBackend } from "./storage";

afterEach(() => setStorageBackend(null));

describe("analytics consent", () => {
  it("opt-in requires an explicit grant; notice runs unless declined", () => {
    setStorageBackend(createMemoryBackend());
    expect(analyticsAllowed("opt-in")).toBe(false);
    expect(analyticsAllowed("notice")).toBe(true);
    consentStore.set({ value: "granted", at: 1 });
    expect(analyticsAllowed("opt-in")).toBe(true);
    consentStore.set({ value: "denied", at: 2 });
    expect(analyticsAllowed("opt-in")).toBe(false);
    expect(analyticsAllowed("notice")).toBe(false);
  });

  it("generates RFC 4122 v4 ids", () => {
    expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
