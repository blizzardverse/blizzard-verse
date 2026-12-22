"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { BannerAdminDTO } from "@/server/services/admin/dto";
import { useAdminApi } from "../admin-session";
import { ConfirmDialog, isoToLocalInput, localInputToIso, useMutation } from "../client-kit";
import { ImageField } from "../image-field";
import { DateTime, table } from "../ui";

interface Draft {
  id: string | null;
  name: string;
  kind: "announcement" | "promotion";
  message: string;
  linkLabel: string;
  linkHref: string;
  image: string | null;
  active: boolean;
  startsAt: string;
  endsAt: string;
  dismissible: boolean;
}

function toDraft(b?: BannerAdminDTO): Draft {
  return b
    ? { id: b.id, name: b.name, kind: b.kind, message: b.message, linkLabel: b.linkLabel ?? "", linkHref: b.linkHref ?? "", image: b.image, active: b.active, startsAt: isoToLocalInput(b.startsAt), endsAt: isoToLocalInput(b.endsAt), dismissible: b.dismissible }
    : { id: null, name: "", kind: "announcement", message: "", linkLabel: "", linkHref: "", image: null, active: false, startsAt: "", endsAt: "", dismissible: true };
}

function windowState(b: BannerAdminDTO): { label: string; tone: "success" | "neutral" | "warning" | "frost" } {
  if (!b.active) return { label: "Off", tone: "neutral" };
  const now = Date.now();
  if (b.startsAt && new Date(b.startsAt).getTime() > now) return { label: "Scheduled", tone: "frost" };
  if (b.endsAt && new Date(b.endsAt).getTime() <= now) return { label: "Ended", tone: "warning" };
  return { label: "Live", tone: "success" };
}

export function BannersManager({ items }: { items: BannerAdminDTO[] }) {
  const api = useAdminApi();
  const router = useRouter();
  const m = useMutation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<BannerAdminDTO | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const body = {
      name: draft.name,
      kind: draft.kind,
      message: draft.message,
      linkLabel: draft.linkLabel || null,
      linkHref: draft.linkHref || null,
      image: draft.image,
      active: draft.active,
      startsAt: localInputToIso(draft.startsAt),
      endsAt: localInputToIso(draft.endsAt),
      dismissible: draft.dismissible,
    };
    const ok = await m.run(() => (draft.id ? api.put(`/api/admin/banners/${draft.id}`, body) : api.post("/api/admin/banners", body)), { success: "Banner saved" });
    if (ok) {
      setDraft(null);
      router.refresh();
    }
  }

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button variant="primary" icon="sparkle" onClick={() => { m.setErrors({}); setDraft(toDraft()); }}>New banner</Button>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No banners yet" description="Announcements show as a site-wide strip; promotions can be placed on the homepage as a section." />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <caption className={table.caption}>Banners</caption>
            <thead>
              <tr>
                <th scope="col" className={table.th}>Name</th>
                <th scope="col" className={table.th}>Kind</th>
                <th scope="col" className={table.th}>State</th>
                <th scope="col" className={table.th}>Window</th>
                <th scope="col" className={`${table.th} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((b) => {
                const st = windowState(b);
                return (
                  <tr key={b.id} className={table.tr}>
                    <th scope="row" className={`${table.td} font-normal`}>
                      <span className="font-medium">{b.name}</span>
                      <span className="block max-w-md truncate text-xs text-muted">{b.message}</span>
                    </th>
                    <td className={`${table.td} capitalize text-muted`}>{b.kind}</td>
                    <td className={table.td}><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td className={`${table.td} text-xs text-muted`}>
                      {b.startsAt || b.endsAt ? (
                        <>
                          <DateTime iso={b.startsAt} /> → <DateTime iso={b.endsAt} />
                        </>
                      ) : (
                        "Always"
                      )}
                    </td>
                    <td className={`${table.td} text-right`}>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="quiet" onClick={() => { m.setErrors({}); setDraft(toDraft(b)); }}>Edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(b)}>Delete</Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Edit banner" : "New banner"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="banner-form" loading={m.busy}>Save</Button>
          </>
        }
      >
        {draft ? (
          <form id="banner-form" onSubmit={save} className="flex flex-col gap-4" noValidate>
            <FormField id="b-name" label="Internal name" required error={m.err("name")}>
              <Input value={draft.name} maxLength={80} onChange={(e) => set("name", e.target.value)} />
            </FormField>
            <FormField id="b-kind" label="Kind" error={m.err("kind")}>
              <Select value={draft.kind} onChange={(e) => set("kind", e.target.value === "promotion" ? "promotion" : "announcement")}>
                <option value="announcement">Announcement (site-wide strip)</option>
                <option value="promotion">Promotion (homepage section)</option>
              </Select>
            </FormField>
            <FormField id="b-msg" label="Message" required hint={`${draft.message.length}/240`} error={m.err("message")}>
              <Textarea rows={2} maxLength={240} value={draft.message} onChange={(e) => set("message", e.target.value)} />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="b-ll" label="Link label" optional error={m.err("linkLabel")}>
                <Input value={draft.linkLabel} maxLength={40} onChange={(e) => set("linkLabel", e.target.value)} />
              </FormField>
              <FormField id="b-lh" label="Link" optional hint="/path or https:// URL" error={m.err("linkHref")}>
                <Input value={draft.linkHref} maxLength={500} onChange={(e) => set("linkHref", e.target.value)} />
              </FormField>
            </div>
            <ImageField label="Image" value={draft.image} onChange={(v) => set("image", v)} error={m.err("image")} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="b-start" label="Starts" optional hint="Local time; empty = immediately" error={m.err("startsAt")}>
                <Input type="datetime-local" value={draft.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
              </FormField>
              <FormField id="b-end" label="Ends" optional hint="Empty = no end" error={m.err("endsAt")}>
                <Input type="datetime-local" value={draft.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
              </FormField>
            </div>
            <Switch id="b-active" label="Active" description="Only active banners inside their window are shown." checked={draft.active} onChange={(e) => set("active", e.target.checked)} />
            <Switch id="b-dismiss" label="Visitors can dismiss" checked={draft.dismissible} onChange={(e) => set("dismissible", e.target.checked)} />
          </form>
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete banner “${deleting?.name ?? ""}”?`}
        description="Homepage sections using it will be skipped. This can't be undone."
        confirmLabel="Delete banner"
        onConfirm={async () => {
          if (!deleting) return;
          const r = await m.run(() => api.del(`/api/admin/banners/${deleting.id}`), { success: "Banner deleted", failure: "Couldn't delete" });
          if (!r) return false;
          router.refresh();
        }}
      />
    </>
  );
}
