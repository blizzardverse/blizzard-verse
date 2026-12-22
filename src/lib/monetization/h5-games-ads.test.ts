import { describe, expect, it, vi } from "vitest";
import { BREAK_STATUSES, type AdBreakParams, type FrequencyCaps } from "@/types/monetization";
import { createH5Controller, type H5Clock } from "./h5-games-ads";
import { createSessionPolicy } from "./policy";

const caps: FrequencyCaps = {
  initialGraceSeconds: 60,
  minSecondsBetweenInterstitials: 120,
  maxInterstitialsPerSession: 2,
  maxRewardsPerSession: 2,
  breakTimeoutMs: 8000,
  maxAdDurationMs: 90000,
  rewardPromptTimeoutMs: 30000,
};

function fakeClock(start = 1_000_000) {
  let t = start;
  const timers = new Map<number, { at: number; cb: () => void }>();
  let next = 1;
  const clock: H5Clock = {
    now: () => t,
    setTimeout: (cb, ms) => {
      const id = next++;
      timers.set(id, { at: t + ms, cb });
      return id;
    },
    clearTimeout: (h) => void timers.delete(h as number),
  };
  return {
    clock,
    advance(ms: number) {
      t += ms;
      for (const [id, tm] of [...timers]) {
        if (tm.at <= t) {
          timers.delete(id);
          tm.cb();
        }
      }
    },
  };
}

const visible = () => ({ visible: true, focused: true });
const hooks = () => ({ pauseGame: vi.fn(), resumeGame: vi.fn() });
const prompt = () => {
  const p = { show: vi.fn(), hide: vi.fn() };
  return p;
};

/** A controller whose session started long ago (no grace period). */
function setup(adBreak: ((p: AdBreakParams) => void) | null) {
  const c = fakeClock();
  const events: string[] = [];
  const ctl = createH5Controller({ adBreak, caps, sessionStartedAt: c.clock.now() - 10 * 60_000, clock: c.clock, context: visible, onEvent: (n) => events.push(n) });
  return { ctl, c, events };
}

describe("frequency policy", () => {
  it("enforces grace period, spacing, session cap, busy and visibility", () => {
    const p = createSessionPolicy(caps, 0);
    const ok = { visible: true, focused: true, busy: false };
    expect(p.checkInterstitial(30_000, ok)).toBe("grace_period");
    expect(p.checkInterstitial(61_000, ok)).toBeNull();
    p.recordInterstitial(61_000);
    expect(p.checkInterstitial(100_000, ok)).toBe("too_soon");
    expect(p.checkInterstitial(181_001, ok)).toBeNull();
    p.recordInterstitial(181_001);
    expect(p.checkInterstitial(999_999, ok)).toBe("session_cap");
    expect(p.checkInterstitial(61_000, { ...ok, busy: true })).toBe("busy");
    expect(p.checkInterstitial(61_000, { ...ok, visible: false })).toBe("hidden");
    expect(p.checkReward(0, { ...ok, focused: false })).toBe("hidden");
    p.recordReward(0);
    p.recordReward(0);
    expect(p.checkReward(0, ok)).toBe("session_cap");
  });
});

describe("H5 interstitial", () => {
  it("pauses on beforeAd, resumes once, reports shown", async () => {
    const { ctl, events } = setup((p) => {
      p.beforeAd?.();
      p.afterAd?.();
      p.adBreakDone?.({ breakStatus: "viewed" });
    });
    const h = hooks();
    const r = await ctl.requestInterstitial({ id: "a1", name: "wave-2", hooks: h });
    expect(r.outcome).toBe("shown");
    expect(h.pauseGame).toHaveBeenCalledTimes(1);
    expect(h.resumeGame).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["ad_requested", "ad_completed"]);
    expect(ctl.busy).toBe(false);
  });

  it.each(BREAK_STATUSES.filter((s) => s !== "viewed" && s !== "dismissed"))("adBreakDone with %s (no ad) → unavailable, game never paused", async (status) => {
    const { ctl } = setup((p) => p.adBreakDone?.({ breakStatus: status }));
    const h = hooks();
    const r = await ctl.requestInterstitial({ id: `s-${status}`, name: "x", hooks: h });
    expect(r).toMatchObject({ outcome: "unavailable", breakStatus: status });
    expect(h.pauseGame).not.toHaveBeenCalled();
    expect(h.resumeGame).not.toHaveBeenCalled();
  });

  it("times out when Google never calls back, and when the ad never ends", async () => {
    const { ctl, c } = setup(() => {});
    const p1 = ctl.requestInterstitial({ id: "t1", name: "x", hooks: hooks() });
    c.advance(8000);
    expect((await p1).outcome).toBe("timeout");

    let params: AdBreakParams | null = null;
    const s2 = setup((p) => {
      params = p;
      p.beforeAd?.();
    });
    const h = hooks();
    const p2 = s2.ctl.requestInterstitial({ id: "t2", name: "x", hooks: h });
    s2.c.advance(10_000); // first timer was replaced by the max-ad-duration timer
    expect(s2.ctl.busy).toBe(true);
    s2.c.advance(90_000);
    expect((await p2).outcome).toBe("timeout");
    expect(h.resumeGame).toHaveBeenCalledTimes(1);
    // late callbacks are ignored
    (params as AdBreakParams | null)?.adBreakDone?.({ breakStatus: "viewed" });
    expect(h.resumeGame).toHaveBeenCalledTimes(1);
  });

  it("no concurrent breaks; caps apply after an ad was shown", async () => {
    let release: (() => void) | null = null;
    const { ctl, c } = setup((p) => {
      p.beforeAd?.();
      release = () => p.adBreakDone?.({ breakStatus: "viewed" });
    });
    const first = ctl.requestInterstitial({ id: "c1", name: "x", hooks: hooks() });
    const second = await ctl.requestInterstitial({ id: "c2", name: "x", hooks: hooks() });
    expect(second).toMatchObject({ outcome: "skipped", skipReason: "busy" });
    (release as (() => void) | null)?.();
    expect((await first).outcome).toBe("shown");
    expect((await ctl.requestInterstitial({ id: "c3", name: "x", hooks: hooks() })).skipReason).toBe("too_soon");
    c.advance(121_000);
    // the same request id is never processed twice
    expect((await ctl.requestInterstitial({ id: "c1", name: "x", hooks: hooks() })).skipReason).toBe("busy");
  });

  it("adBreak throwing or missing script → unavailable", async () => {
    const { ctl } = setup(() => {
      throw new Error("blocked");
    });
    expect((await ctl.requestInterstitial({ id: "e1", name: "x", hooks: hooks() })).outcome).toBe("unavailable");
    const none = setup(null);
    expect((await none.ctl.requestInterstitial({ id: "e2", name: "x", hooks: hooks() })).outcome).toBe("unavailable");
  });

  it("respects the session grace period", async () => {
    const c = fakeClock();
    const adBreak = vi.fn();
    const ctl = createH5Controller({ adBreak, caps, sessionStartedAt: c.clock.now(), clock: c.clock, context: visible });
    expect((await ctl.requestInterstitial({ id: "g1", name: "x", hooks: hooks() })).skipReason).toBe("grace_period");
    expect(adBreak).not.toHaveBeenCalled();
  });
});

describe("H5 rewarded", () => {
  function rewardAd(script: (p: AdBreakParams, showAd: () => void) => void) {
    return (p: AdBreakParams) => {
      const showAd = () => {
        p.beforeAd?.();
        script(p, showAd);
      };
      p.beforeReward?.(showAd);
    };
  }

  it("grants only after adViewed, exactly once", async () => {
    const { ctl, events } = setup(
      rewardAd((p) => {
        p.adViewed?.();
        p.adViewed?.();
        p.afterAd?.();
        p.adBreakDone?.({ breakStatus: "viewed" });
        p.adBreakDone?.({ breakStatus: "viewed" });
      }),
    );
    const h = hooks();
    const pr = prompt();
    pr.show.mockImplementation(({ accept }: { accept: () => void }) => accept());
    const r = await ctl.requestReward({ id: "r1", name: "extra-life", label: "Extra life", hooks: h, prompt: pr });
    expect(r.outcome).toBe("granted");
    expect(events.filter((e) => e === "ad_reward_completed")).toHaveLength(1);
    expect(events).toEqual(["ad_requested", "ad_reward_prompt", "ad_reward_accepted", "ad_reward_completed"]);
    expect(h.pauseGame).toHaveBeenCalledTimes(1);
    expect(h.resumeGame).toHaveBeenCalledTimes(1);
    // replaying the same request id never grants again
    expect((await ctl.requestReward({ id: "r1", name: "extra-life", label: "x", hooks: h, prompt: pr })).outcome).toBe("unavailable");
  });

  it("showAdFn is never called unless the player accepts; decline → dismissed", async () => {
    const showSpy = vi.fn();
    const { ctl } = setup((p) => p.beforeReward?.(showSpy));
    const pr = prompt();
    pr.show.mockImplementation(({ decline }: { decline: () => void }) => decline());
    const r = await ctl.requestReward({ id: "r2", name: "extra-life", label: "x", hooks: hooks(), prompt: pr });
    expect(r).toMatchObject({ outcome: "dismissed", breakStatus: "declined" });
    expect(showSpy).not.toHaveBeenCalled();
    expect(pr.hide).toHaveBeenCalled();
  });

  it("adDismissed → no reward", async () => {
    const { ctl } = setup(
      rewardAd((p) => {
        p.adDismissed?.();
        p.afterAd?.();
        p.adBreakDone?.({ breakStatus: "dismissed" });
      }),
    );
    const pr = prompt();
    pr.show.mockImplementation(({ accept }: { accept: () => void }) => accept());
    expect((await ctl.requestReward({ id: "r3", name: "extra-life", label: "x", hooks: hooks(), prompt: pr })).outcome).toBe("dismissed");
  });

  it.each(BREAK_STATUSES.filter((s) => s !== "viewed" && s !== "dismissed"))("no beforeReward, adBreakDone %s → unavailable, prompt never shown", async (status) => {
    const { ctl } = setup((p) => p.adBreakDone?.({ breakStatus: status }));
    const pr = prompt();
    const r = await ctl.requestReward({ id: `u-${status}`, name: "extra-life", label: "x", hooks: hooks(), prompt: pr });
    expect(r).toMatchObject({ outcome: "unavailable", breakStatus: status });
    expect(pr.show).not.toHaveBeenCalled();
  });

  it("prompt left unanswered times out as dismissed; silent API times out as unavailable", async () => {
    const s1 = setup((p) => p.beforeReward?.(() => {}));
    const pr = prompt();
    const p1 = s1.ctl.requestReward({ id: "p1", name: "extra-life", label: "x", hooks: hooks(), prompt: pr });
    s1.c.advance(30_000);
    expect((await p1).outcome).toBe("dismissed");
    expect(pr.hide).toHaveBeenCalled();

    const s2 = setup(() => {});
    const p2 = s2.ctl.requestReward({ id: "p2", name: "extra-life", label: "x", hooks: hooks(), prompt: prompt() });
    s2.c.advance(8000);
    expect((await p2).outcome).toBe("unavailable");
  });

  it("viewed but adBreakDone never arrives → still granted once at timeout, game resumed", async () => {
    const { ctl, c } = setup(rewardAd((p) => p.adViewed?.()));
    const h = hooks();
    const pr = prompt();
    pr.show.mockImplementation(({ accept }: { accept: () => void }) => accept());
    const pending = ctl.requestReward({ id: "v1", name: "extra-life", label: "x", hooks: h, prompt: pr });
    c.advance(90_000);
    expect((await pending).outcome).toBe("granted");
    expect(h.resumeGame).toHaveBeenCalledTimes(1);
  });

  it("session reward cap", async () => {
    const { ctl } = setup(
      rewardAd((p) => {
        p.adViewed?.();
        p.adBreakDone?.({ breakStatus: "viewed" });
      }),
    );
    const pr = prompt();
    pr.show.mockImplementation(({ accept }: { accept: () => void }) => accept());
    for (const id of ["k1", "k2"]) expect((await ctl.requestReward({ id, name: "e", label: "x", hooks: hooks(), prompt: pr })).outcome).toBe("granted");
    expect((await ctl.requestReward({ id: "k3", name: "e", label: "x", hooks: hooks(), prompt: pr })).skipReason).toBe("session_cap");
  });

  it("dispose settles in-flight requests without granting", async () => {
    const { ctl } = setup((p) => p.beforeReward?.(() => {}));
    const pr = prompt();
    const pending = ctl.requestReward({ id: "d1", name: "e", label: "x", hooks: hooks(), prompt: pr });
    ctl.dispose();
    expect((await pending).outcome).toBe("unavailable");
  });
});
