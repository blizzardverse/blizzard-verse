"use client";
import { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch, Checkbox } from "@/components/ui/checkbox";
import type { MonetizationAdminDTO, PlacementStatus } from "@/server/services/admin/ads-monetization";
import { useAdminApi } from "@/components/admin/admin-session";
import { useMutation } from "@/components/admin/client-kit";
import { DateTime, Notice } from "@/components/admin/ui";

const STATUS: Record<PlacementStatus, { label: string; tone: BadgeTone }> = {
  live: { label: "Live", tone: "success" },
  awaiting_approval: { label: "Awaiting approval", tone: "warning" },
  disabled: { label: "Disabled", tone: "neutral" },
  not_configured: { label: "Not configured", tone: "danger" },
  adsense_dashboard: { label: "AdSense dashboard", tone: "frost" },
};

const MODE_TONE = { enabled: "success", awaiting_approval: "warning", disabled: "neutral" } as const;

type Draft = Pick<MonetizationAdminDTO, "h5"> & {
  devices: Record<string, { desktop: boolean; mobile: boolean }>;
  games: Record<string, { interstitial: boolean; rewarded: boolean; providerApproved: boolean }>;
};

function toDraft(d: MonetizationAdminDTO): Draft {
  return {
    h5: d.h5,
    devices: Object.fromEntries(d.slots.map((s) => [s.key, s.devices])),
    games: Object.fromEntries(d.games.map((g) => [g.id, g.flags])),
  };
}

/**
 * Admin → Advertisements: environment status, the seven placements, device toggles per
 * CMS slot, global H5 switches and per-game H5 eligibility. Revenue is NOT shown here:
 * AdSense reports are the source of truth; these are engagement counts only.
 */
export function MonetizationPanel({ initial }: { initial: MonetizationAdminDTO }) {
  const api = useAdminApi();
  const m = useMutation();
  const [data, setData] = useState(initial);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(data));
  const e = data.env;

  async function save() {
    const body = {
      devices: draft.devices,
      h5: draft.h5,
      games: Object.entries(draft.games).map(([id, f]) => ({ id, ...f })),
    };
    const r = await m.run(() => api.put<{ monetization: MonetizationAdminDTO }>("/api/admin/ads/monetization", body), { success: "Monetization settings saved" });
    if (r) {
      setData(r.monetization);
      setDraft(toDraft(r.monetization));
    }
  }

  return (
    <section aria-labelledby="mon-h" className="flex flex-col gap-5 rounded-md border border-line bg-surface p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="mon-h" className="text-[0.9375rem] font-semibold text-fg">
            Google AdSense &amp; H5 Games Ads
          </h2>
          <p className="text-xs text-muted">
            Environment variables decide what can run; settings here can only narrow it. {data.updatedAt ? <>Saved <DateTime iso={data.updatedAt} />.</> : null} Setup guide: docs/MONETIZATION_SETUP.md.
          </p>
        </div>
        <Button size="sm" variant="primary" loading={m.busy} disabled={!dirty} onClick={save}>
          Save
        </Button>
      </header>

      {m.formError ? (
        <p role="alert" className="text-sm text-danger">
          {m.formError} {Object.values(m.errors).join(" ")}
        </p>
      ) : null}
      {data.envIssues.length ? (
        <Notice tone="danger">
          Invalid monetization environment: {data.envIssues.map((i) => `${i.key} ${i.message}`).join("; ")}.
        </Notice>
      ) : null}
      {!data.adsMasterEnabled ? <Notice tone="warning">The site-wide ads switch (Settings) is off: no AdSense placement or H5 ad runs.</Notice> : null}

      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs text-muted">Website ads (NEXT_PUBLIC_ADS_MODE)</dt>
          <dd className="mt-1">
            <Badge tone={MODE_TONE[e.adsMode]}>{e.adsMode}</Badge>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">H5 Games Ads (NEXT_PUBLIC_H5_GAMES_ADS)</dt>
          <dd className="mt-1 flex flex-wrap gap-1.5">
            <Badge tone={MODE_TONE[e.h5Mode]}>{e.h5Mode}</Badge>
            {e.h5TestMode && e.h5Mode === "enabled" ? <Badge tone="ember">test mode</Badge> : null}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Publisher id</dt>
          <dd className="mt-1 font-mono text-xs text-fg">{e.publisherId ?? <span className="text-danger">not set</span>}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Consent · Auto ads · frequency hint</dt>
          <dd className="mt-1 text-xs text-fg">
            {e.consentSource === "google_cmp" ? "Google CMP" : "Site banner"} · {e.autoAds ? "on" : "off"} · {e.h5FrequencyHint}
          </dd>
        </div>
      </dl>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-fg">Placements</h3>
        <ul className="divide-y divide-line rounded-sm border border-line">
          {data.placements.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg">{p.label}</p>
                <p className="text-xs text-muted">
                  {p.description} {p.detail}
                </p>
              </div>
              <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-fg">Devices per ad slot</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b border-line">
                <th className="py-2 pr-3 font-medium">Slot</th>
                <th className="py-2 pr-3 font-medium">Provider</th>
                <th className="py-2 pr-3 font-medium">Ad unit</th>
                <th className="py-2 pr-3 font-medium">Desktop</th>
                <th className="py-2 pr-3 font-medium">Mobile</th>
              </tr>
            </thead>
            <tbody>
              {data.slots.map((s) => {
                const d = draft.devices[s.key] ?? { desktop: true, mobile: true };
                return (
                  <tr key={s.key} className="border-b border-line align-top">
                    <td className="py-2 pr-3 text-fg">
                      {s.label} {s.enabled ? null : <span className="text-xs text-muted">(off)</span>}
                    </td>
                    <td className="py-2 pr-3 text-muted">{s.provider === "adsense" ? "AdSense" : "House"}</td>
                    <td className="py-2 pr-3 text-xs">
                      {s.provider === "adsense" ? (
                        s.blocker ? <span className="text-warning">{s.blocker}</span> : <span className="font-mono text-fg">{s.effectiveSlot} ({s.slotSource})</span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <Checkbox id={`dev-${s.key}-d`} label={<span className="sr-only">Desktop for {s.label}</span>} checked={d.desktop} onChange={(ev) => setDraft({ ...draft, devices: { ...draft.devices, [s.key]: { ...d, desktop: ev.target.checked } } })} />
                    </td>
                    <td className="py-2 pr-3">
                      <Checkbox id={`dev-${s.key}-m`} label={<span className="sr-only">Mobile for {s.label}</span>} checked={d.mobile} onChange={(ev) => setDraft({ ...draft, devices: { ...draft.devices, [s.key]: { ...d, mobile: ev.target.checked } } })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-fg">H5 Games Ads (in-game)</h3>
        <Switch id="h5-int" label="Interstitials between levels" description="adBreak type “next” at genuine level/wave transitions declared by the game." checked={draft.h5.interstitial} onChange={(ev) => setDraft({ ...draft, h5: { ...draft.h5, interstitial: ev.target.checked } })} />
        <Switch id="h5-rew" label="Rewarded ads (extra life / continue)" description="Player-initiated only; reward granted after the ad is fully viewed." checked={draft.h5.rewarded} onChange={(ev) => setDraft({ ...draft, h5: { ...draft.h5, rewarded: ev.target.checked } })} />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr className="border-b border-line">
                <th className="py-2 pr-3 font-medium">Game</th>
                <th className="py-2 pr-3 font-medium">Declared by the game</th>
                <th className="py-2 pr-3 font-medium">Interstitial</th>
                <th className="py-2 pr-3 font-medium">Rewarded</th>
                <th className="py-2 pr-3 font-medium">Effective</th>
              </tr>
            </thead>
            <tbody>
              {data.games.map((g) => {
                const f = draft.games[g.id] ?? { interstitial: false, rewarded: false, providerApproved: false };
                const thirdParty = g.sourceType !== "package";
                const set = (patch: Partial<typeof f>) => setDraft({ ...draft, games: { ...draft.games, [g.id]: { ...f, ...patch } } });
                return (
                  <tr key={g.id} className="border-b border-line align-top">
                    <td className="py-2 pr-3 text-fg">
                      {g.title} <span className="text-xs text-muted">{thirdParty ? `(${g.sourceType})` : ""}</span>
                    </td>
                    <td className="py-2 pr-3 text-xs text-muted">
                      {thirdParty
                        ? "Third-party: website-level ads only"
                        : g.manifest
                          ? [g.manifest.interstitial ? "level transitions" : null, ...g.manifest.rewarded.map((r) => `reward “${r.label}”`)].filter(Boolean).join(", ") || "nothing"
                          : "nothing (no genuine transitions)"}
                    </td>
                    <td className="py-2 pr-3">
                      <Checkbox id={`g-${g.id}-i`} label={<span className="sr-only">Interstitial for {g.title}</span>} disabled={thirdParty || !g.manifest?.interstitial} checked={f.interstitial} onChange={(ev) => set({ interstitial: ev.target.checked })} />
                    </td>
                    <td className="py-2 pr-3">
                      {thirdParty ? (
                        <Checkbox id={`g-${g.id}-p`} label={<span className="text-xs text-muted">Provider-approved integration</span>} checked={f.providerApproved} onChange={(ev) => set({ providerApproved: ev.target.checked })} />
                      ) : (
                        <Checkbox id={`g-${g.id}-r`} label={<span className="sr-only">Rewarded for {g.title}</span>} disabled={!g.manifest?.rewarded.length} checked={f.rewarded} onChange={(ev) => set({ rewarded: ev.target.checked })} />
                      )}
                    </td>
                    <td className="py-2 pr-3 text-xs">
                      {g.eligibility.reason ? (
                        <span className="text-muted">{g.eligibility.reason}</span>
                      ) : (
                        <span className="text-success">{[g.eligibility.interstitial ? "interstitial" : null, g.eligibility.rewarded.length ? "rewarded" : null].filter(Boolean).join(" + ")}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-sm font-semibold text-fg">Ad engagement (last 30 days)</h3>
        <p className="mb-2 text-xs text-muted">First-party event counts from consenting visitors. These are not impressions or earnings — use AdSense reports for revenue.</p>
        <ul className="grid gap-2 text-sm sm:grid-cols-4">
          {data.engagement.map((x) => (
            <li key={x.name} className="rounded-sm border border-line px-3 py-2">
              <span className="block font-mono text-xs text-muted">{x.name}</span>
              <span className="tabular-nums text-fg">{x.count.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
