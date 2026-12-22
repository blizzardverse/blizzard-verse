"use client";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input, Select } from "@/components/ui/input";
import { AD_SLOT_INFO } from "@/server/services/admin/constants";
import type { AdPlacementAdminDTO } from "@/server/services/admin/dto";
import { useAdminApi } from "../admin-session";
import { useMutation } from "../client-kit";
import { ImageField } from "../image-field";
import { DateTime, Notice } from "../ui";

/** AdSense is refused next to the game viewport/controls (server enforces the same rule). */
const HOUSE_ONLY = new Set<AdPlacementAdminDTO["key"]>(["pre_game", "post_game"]);

function PlacementCard({ initial, publisherId }: { initial: AdPlacementAdminDTO; publisherId: string | null }) {
  const api = useAdminApi();
  const m = useMutation();
  const [p, setP] = useState(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const dirty = JSON.stringify(p) !== saved;
  const info = AD_SLOT_INFO[p.key];
  const id = `ad-${p.key}`;
  const house = p.house ?? { imageUrl: "", href: "", alt: "" };
  const adsense = p.adsense ?? { client: "", slot: "", format: "auto" as const };

  async function save() {
    const body = {
      name: p.name,
      enabled: p.enabled,
      provider: p.provider,
      house: p.provider === "house" ? house : null,
      adsense: p.provider === "adsense" ? { slot: adsense.slot, format: adsense.format } : null,
      skipAfterSeconds: p.skipAfterSeconds,
    };
    const r = await m.run(() => api.put<{ placement: AdPlacementAdminDTO }>(`/api/admin/ads/${p.key}`, body), { success: `${info.label} saved` });
    if (r) {
      setP(r.placement);
      setSaved(JSON.stringify(r.placement));
    }
  }

  return (
    <section aria-labelledby={`${id}-h`} className="rounded-md border border-line bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <h2 id={`${id}-h`} className="flex items-center gap-2 text-[0.9375rem] font-semibold text-fg">
            {info.label} {p.enabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
          </h2>
          <p className="text-xs text-muted">{info.hint} {p.updatedAt ? <>Saved <DateTime iso={p.updatedAt} />.</> : "Not configured."}</p>
        </div>
        <Button size="sm" variant="primary" loading={m.busy} disabled={!dirty} onClick={save}>Save</Button>
      </header>
      <div className="flex flex-col gap-4 px-4 py-4">
        {m.formError && Object.keys(m.errors).length === 0 ? <p role="alert" className="text-sm text-danger">{m.formError}</p> : null}
        {m.err("provider") ? <p role="alert" className="text-sm text-danger">{m.err("provider")}</p> : null}
        <Switch id={`${id}-on`} label="Enabled" checked={p.enabled} onChange={(e) => setP({ ...p, enabled: e.target.checked })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={`${id}-name`} label="Name" error={m.err("name")}>
            <Input value={p.name} maxLength={60} onChange={(e) => setP({ ...p, name: e.target.value })} />
          </FormField>
          <FormField id={`${id}-prov`} label="Provider" error={m.err("provider")}>
            <Select value={p.provider} onChange={(e) => setP({ ...p, provider: e.target.value === "adsense" ? "adsense" : "house" })}>
              <option value="house">House ad (your own image + link)</option>
              {HOUSE_ONLY.has(p.key) && p.provider !== "adsense" ? null : <option value="adsense">Google AdSense</option>}
            </Select>
          </FormField>
        </div>
        {p.provider === "house" ? (
          <div className="flex flex-col gap-4">
            <ImageField label="Ad image" value={house.imageUrl || null} onChange={(v) => setP({ ...p, house: { ...house, imageUrl: v ?? "" } })} error={m.err("house.imageUrl") ?? m.err("house")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id={`${id}-href`} label="Link" hint="/path or https:// URL" error={m.err("house.href")}>
                <Input value={house.href} maxLength={500} onChange={(e) => setP({ ...p, house: { ...house, href: e.target.value } })} />
              </FormField>
              <FormField id={`${id}-alt`} label="Alt text" error={m.err("house.alt")}>
                <Input value={house.alt} maxLength={120} onChange={(e) => setP({ ...p, house: { ...house, alt: e.target.value } })} />
              </FormField>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id={`${id}-client`} label="Publisher id" hint="From NEXT_PUBLIC_ADSENSE_PUBLISHER_ID (read-only)">
              <Input value={publisherId ?? "not set"} readOnly aria-readonly="true" spellCheck={false} />
            </FormField>
            <FormField id={`${id}-slot`} label="Slot id" hint="Empty = use NEXT_PUBLIC_ADSENSE_SLOT_*" error={m.err("adsense.slot")}>
              <Input value={adsense.slot} maxLength={20} inputMode="numeric" onChange={(e) => setP({ ...p, adsense: { ...adsense, slot: e.target.value.trim() } })} />
            </FormField>
            <FormField id={`${id}-fmt`} label="Format" error={m.err("adsense.format")}>
              <Select value={adsense.format} onChange={(e) => setP({ ...p, adsense: { ...adsense, format: e.target.value === "rectangle" ? "rectangle" : e.target.value === "horizontal" ? "horizontal" : "auto" } })}>
                <option value="auto">Responsive (auto)</option>
                <option value="rectangle">Rectangle</option>
                <option value="horizontal">Horizontal</option>
              </Select>
            </FormField>
          </div>
        )}
        {p.key === "pre_game" ? (
          <FormField id={`${id}-skip`} label="Skippable after (seconds)" hint="0 = skippable immediately; at most 30." error={m.err("skipAfterSeconds")}>
            <Input type="number" min={0} max={30} className="w-32" value={p.skipAfterSeconds} onChange={(e) => setP({ ...p, skipAfterSeconds: Math.max(0, Math.min(30, Math.trunc(Number(e.target.value) || 0))) })} />
          </FormField>
        ) : null}
      </div>
    </section>
  );
}

export function AdsManager({ items, adsEnabled, canEditSettings, publisherId = null }: { items: AdPlacementAdminDTO[]; adsEnabled: boolean; canEditSettings: boolean; publisherId?: string | null }) {
  return (
    <div className="flex flex-col gap-5">
      {!adsEnabled ? (
        <Notice tone="warning">
          The ads master switch is off, so no placement is shown publicly.{" "}
          {canEditSettings ? <Link href="/admin/settings" className="text-frost underline-offset-4 hover:underline">Turn it on in Settings</Link> : "An admin with settings access can turn it on."}
        </Notice>
      ) : null}
      <div className="grid gap-5 xl:grid-cols-2">
        {items.map((p) => (
          <PlacementCard key={p.key} initial={p} publisherId={publisherId} />
        ))}
      </div>
    </div>
  );
}
