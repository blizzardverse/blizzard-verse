"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { tryJsonParse } from "@/lib/security/json";
import type { SettingsDTO } from "@/server/services/admin/dto";
import { AdminIcon } from "../admin-icons";
import { useAdminApi } from "../admin-session";
import { useMutation } from "../client-kit";
import { Panel } from "../ui";

type SecurityEditable = Omit<SettingsDTO["security"], "lockdown">;
type Editable = Omit<SettingsDTO, "defaultSeo" | "googleSiteVerification" | "security"> & { security: SecurityEditable };

function pick(s: SettingsDTO): Editable {
  return {
    brandName: s.brandName,
    tagline: s.tagline,
    logoText: s.logoText,
    contactEmail: s.contactEmail ?? null,
    businessAddress: s.businessAddress ?? null,
    social: s.social,
    analytics: s.analytics,
    embedAllowlist: s.embedAllowlist,
    ads: s.ads,
    leaderboards: s.leaderboards,
    reviews: s.reviews,
    security: { requireMfa: s.security.requireMfa, jit: { ...s.security.jit }, autoResponse: { ...s.security.autoResponse } },
  };
}

/** `elevated`: the session currently holds settings.write; saving without it opens the elevation dialog. */
export function SettingsForm({ initial, elevated = false, productionMfa = false }: { initial: SettingsDTO; elevated?: boolean; productionMfa?: boolean }) {
  const api = useAdminApi();
  const router = useRouter();
  const m = useMutation();
  const [s, setS] = useState<Editable>(() => pick(initial));
  const [saved, setSaved] = useState(() => JSON.stringify(pick(initial)));
  const [allowText, setAllowText] = useState(initial.embedAllowlist.join("\n"));
  const dirty = JSON.stringify(s) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await m.run(() => api.put<{ settings: SettingsDTO }>("/api/admin/settings", { ...s, security: { ...s.security, requireMfa: s.security.requireMfa || productionMfa } }), { success: "Settings saved" });
    if (r) {
      const next = pick(r.settings);
      setS(next);
      setSaved(JSON.stringify(next));
      setAllowText(next.embedAllowlist.join("\n"));
      router.refresh();
    }
  }

  const allowErr = Object.entries(m.errors).find(([k]) => k.startsWith("embedAllowlist"));

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-5">
      <Panel title="Brand">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="s-brand" label="Brand name" required error={m.err("brandName")}>
            <Input value={s.brandName} maxLength={60} onChange={(e) => setS({ ...s, brandName: e.target.value })} />
          </FormField>
          <FormField id="s-logo" label="Logo text" required error={m.err("logoText")}>
            <Input value={s.logoText} maxLength={40} onChange={(e) => setS({ ...s, logoText: e.target.value })} />
          </FormField>
          <FormField id="s-tag" label="Tagline" optional className="sm:col-span-2" error={m.err("tagline")}>
            <Input value={s.tagline} maxLength={140} onChange={(e) => setS({ ...s, tagline: e.target.value })} />
          </FormField>
        </div>
      </Panel>

      <Panel title="Contact & business" description="Shown on the Contact page and in structured data. Leave blank until you have real details — nothing is filled in automatically.">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="s-email" label="Contact email" optional error={m.err("contactEmail")}>
            <Input type="email" value={s.contactEmail ?? ""} maxLength={254} onChange={(e) => setS({ ...s, contactEmail: e.target.value || null })} />
          </FormField>
          <FormField id="s-addr" label="Business address" optional error={m.err("businessAddress")}>
            <Textarea rows={2} value={s.businessAddress ?? ""} maxLength={300} onChange={(e) => setS({ ...s, businessAddress: e.target.value || null })} />
          </FormField>
        </div>
        <fieldset className="mt-4 flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-fg">Social links</legend>
          {s.social.length === 0 ? <p className="text-sm text-muted">None.</p> : null}
          {s.social.map((l, i) => (
            <div key={i} className="grid grid-cols-[10rem_1fr_auto] items-start gap-2">
              <div>
                <label htmlFor={`soc-l-${i}`} className="sr-only">Label {i + 1}</label>
                <Input id={`soc-l-${i}`} placeholder="Label" value={l.label} maxLength={30} onChange={(e) => setS({ ...s, social: s.social.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} aria-invalid={m.err(`social.${i}.label`) ? true : undefined} />
                {m.err(`social.${i}.label`) ? <p className="mt-1 text-xs text-danger">{m.err(`social.${i}.label`)}</p> : null}
              </div>
              <div>
                <label htmlFor={`soc-h-${i}`} className="sr-only">URL {i + 1}</label>
                <Input id={`soc-h-${i}`} placeholder="https://…" value={l.href} maxLength={500} onChange={(e) => setS({ ...s, social: s.social.map((x, j) => (j === i ? { ...x, href: e.target.value } : x)) })} aria-invalid={m.err(`social.${i}.href`) ? true : undefined} />
                {m.err(`social.${i}.href`) ? <p className="mt-1 text-xs text-danger">{m.err(`social.${i}.href`)}</p> : null}
              </div>
              <IconButton icon="close" size="sm" label={`Remove social link ${i + 1}`} onClick={() => setS({ ...s, social: s.social.filter((_, j) => j !== i) })} />
            </div>
          ))}
          <Button size="sm" variant="ghost" className="self-start" disabled={s.social.length >= 12} onClick={() => setS({ ...s, social: [...s.social, { label: "", href: "" }] })}>
            <AdminIcon name="plus" size={15} /> Add link
          </Button>
        </fieldset>
      </Panel>

      <Panel title="Privacy & analytics">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="s-consent" label="Analytics consent mode" hint="Opt-in: nothing is recorded until the visitor accepts. Notice: recorded with a dismissible notice." error={m.err("analytics.consentMode")}>
            <Select value={s.analytics.consentMode} onChange={(e) => setS({ ...s, analytics: { ...s.analytics, consentMode: e.target.value === "notice" ? "notice" : "opt-in" } })}>
              <option value="opt-in">Opt-in (recommended in the EU/UK)</option>
              <option value="notice">Notice only</option>
            </Select>
          </FormField>
          <FormField id="s-hist" label="“Recently played” retention (days)" hint="How long the player's own history is kept in their browser." error={m.err("analytics.historyRetentionDays")}>
            <Input type="number" min={1} max={365} value={s.analytics.historyRetentionDays} onChange={(e) => setS({ ...s, analytics: { ...s.analytics, historyRetentionDays: Math.trunc(Number(e.target.value) || 1) } })} />
          </FormField>
        </div>
      </Panel>

      <Panel title="Embedded games" description="Hostnames allowed for embed/hosted games. One per line; *.example.com allows subdomains. https only.">
        <FormField id="s-allow" label="Embed allowlist" error={allowErr ? allowErr[1] : null}>
          <Textarea
            rows={4}
            value={allowText}
            spellCheck={false}
            className="font-mono text-sm"
            onChange={(e) => {
              setAllowText(e.target.value);
              setS({ ...s, embedAllowlist: e.target.value.split(/\s+/).map((x) => x.trim()).filter(Boolean) });
            }}
          />
        </FormField>
      </Panel>

      <Panel title="Features">
        <div className="flex flex-col gap-4">
          <Switch id="s-ads" label="Show advertisements" description="Master switch. Individual placements are configured under Advertisements." checked={s.ads.enabled} onChange={(e) => setS({ ...s, ads: { enabled: e.target.checked } })} />
          <Switch id="s-lb" label="Leaderboards" description="Accept score submissions and show leaderboards on game pages." checked={s.leaderboards.enabled} onChange={(e) => setS({ ...s, leaderboards: { enabled: e.target.checked } })} />
          <Switch id="s-rev" label="Hold all reviews for moderation" description="When off, only reviews with links or flagged words are held." checked={s.reviews.requireModeration} onChange={(e) => setS({ ...s, reviews: { requireModeration: e.target.checked } })} />
        </div>
      </Panel>

      <Panel
        title="Security"
        description="Admin access policy. Changing settings needs temporary elevated access (Site settings). Lockdown is controlled from the security center."
      >
        <div className="flex flex-col gap-4">
          <Switch
            id="s-mfa"
            label="Require two-step verification for every admin"
            description={productionMfa ? "Always on in production." : "Admins without an authenticator are sent to a mandatory setup page and can't use anything else."}
            checked={s.security.requireMfa || productionMfa}
            disabled={productionMfa}
            onChange={(e) => setS({ ...s, security: { ...s.security, requireMfa: e.target.checked } })}
          />
          <FormField id="s-jit-max" label="Maximum elevation (minutes)" hint="Longest time-boxed elevation an admin can request (5–240). Shorter is safer." error={m.err("security.jit.maxMinutes")}>
            <Input
              type="number"
              min={5}
              max={240}
              className="max-w-32"
              value={s.security.jit.maxMinutes}
              onChange={(e) => setS({ ...s, security: { ...s.security, jit: { ...s.security.jit, maxMinutes: Math.trunc(Number(e.target.value) || 5) } } })}
            />
          </FormField>
          <Switch
            id="s-jit-approval"
            label="Elevation needs a second admin's approval"
            description="Requests stay pending until another admin with “Manage admins” (elevated) approves them."
            checked={s.security.jit.requireApproval}
            onChange={(e) => setS({ ...s, security: { ...s.security, jit: { ...s.security.jit, requireApproval: e.target.checked } } })}
          />
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium text-fg">Automatic responses</legend>
            <Switch
              id="s-ar-ip"
              label="Block abusive IP addresses"
              description="Detection rules may block an IP temporarily (credential stuffing, scanning)."
              checked={s.security.autoResponse.blockIps}
              onChange={(e) => setS({ ...s, security: { ...s.security, autoResponse: { ...s.security.autoResponse, blockIps: e.target.checked } } })}
            />
            <Switch
              id="s-ar-hijack"
              label="Revoke sessions on suspected hijacking"
              description="A changed browser or a replayed old session token ends the session immediately."
              checked={s.security.autoResponse.revokeSessionsOnHijack}
              onChange={(e) => setS({ ...s, security: { ...s.security, autoResponse: { ...s.security.autoResponse, revokeSessionsOnHijack: e.target.checked } } })}
            />
            <Switch
              id="s-ar-lock"
              label="Lock down on critical alerts"
              description="Blocks admin changes (except security administrators) when a critical alert fires."
              checked={s.security.autoResponse.lockdownOnCritical}
              onChange={(e) => setS({ ...s, security: { ...s.security, autoResponse: { ...s.security.autoResponse, lockdownOnCritical: e.target.checked } } })}
            />
          </fieldset>
        </div>
      </Panel>

      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 rounded-md border border-line-strong bg-raised/95 px-4 py-3 backdrop-blur">
        <span className="text-sm text-muted" aria-live="polite">
          {dirty ? "Unsaved changes" : "All changes saved"}
          {!elevated ? " · Saving needs elevated access" : ""}
        </span>
        <div className="flex gap-2">
          {dirty ? <Button variant="ghost" onClick={() => { const prev = tryJsonParse(saved) as Editable; setS(prev); setAllowText(prev.embedAllowlist.join("\n")); m.setErrors({}); }}>Discard</Button> : null}
          <Button type="submit" variant="primary" loading={m.busy} disabled={!dirty}>Save settings</Button>
        </div>
      </div>
    </form>
  );
}
