"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { TagAdminDTO } from "@/server/services/admin/dto";
import { useAdminApi } from "../admin-session";
import { ConfirmDialog, slugify, useMutation } from "../client-kit";
import { SlugField } from "../slug-field";
import { table } from "../ui";

interface Draft {
  id: string | null;
  name: string;
  slug: string;
  slugTouched: boolean;
  visible: boolean;
}

export function TagsManager({ items }: { items: TagAdminDTO[] }) {
  const api = useAdminApi();
  const router = useRouter();
  const m = useMutation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<TagAdminDTO | null>(null);
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => items.filter((t) => !filter || t.name.toLowerCase().includes(filter.toLowerCase()) || t.slug.includes(filter.toLowerCase())), [items, filter]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const payload = { name: draft.name, slug: draft.slug, visible: draft.visible };
    const ok = await m.run(() => (draft.id ? api.put(`/api/admin/tags/${draft.id}`, payload) : api.post("/api/admin/tags", payload)), { success: draft.id ? "Tag saved" : "Tag created" });
    if (ok) {
      setDraft(null);
      router.refresh();
    }
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="w-full max-w-xs">
          <label htmlFor="tag-filter" className="sr-only">Filter tags</label>
          <Input id="tag-filter" placeholder="Filter tags…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <Button variant="primary" icon="sparkle" onClick={() => { m.setErrors({}); setDraft({ id: null, name: "", slug: "", slugTouched: false, visible: true }); }}>
          New tag
        </Button>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No tags yet" description="Tags describe games across categories (multiplayer, pixel-art, relaxing…) and power filters and related games." />
      ) : shown.length === 0 ? (
        <p className="rounded-md border border-dashed border-line px-4 py-6 text-sm text-muted">No tags match “{filter}”.</p>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <caption className={table.caption}>Tags</caption>
            <thead>
              <tr>
                <th scope="col" className={table.th}>Name</th>
                <th scope="col" className={table.th}>Slug</th>
                <th scope="col" className={table.th}>Games</th>
                <th scope="col" className={table.th}>Visibility</th>
                <th scope="col" className={`${table.th} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.id} className={table.tr}>
                  <th scope="row" className={`${table.td} font-medium`}>{t.name}</th>
                  <td className={`${table.td} text-muted`}>/{t.slug}</td>
                  <td className={`${table.td} tabular-nums`}>{t.gameCount}</td>
                  <td className={table.td}>{t.visible ? <Badge tone="success">Visible</Badge> : <Badge>Hidden</Badge>}</td>
                  <td className={`${table.td} text-right`}>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="quiet" onClick={() => { m.setErrors({}); setDraft({ id: t.id, name: t.name, slug: t.slug, slugTouched: true, visible: t.visible }); }}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleting(t)}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? "Edit tag" : "New tag"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="tag-form" loading={m.busy}>Save</Button>
          </>
        }
      >
        {draft ? (
          <form id="tag-form" onSubmit={save} className="flex flex-col gap-4" noValidate>
            <FormField id="tag-name" label="Name" required error={m.err("name")}>
              <Input value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value, slug: draft.slugTouched ? draft.slug : slugify(e.target.value) })} />
            </FormField>
            <SlugField id="tag-slug" type="tag" excludeId={draft.id} value={draft.slug} prefix="/tags/" onChange={(v) => setDraft({ ...draft, slug: v, slugTouched: true })} error={m.err("slug")} />
            <Switch id="tag-visible" label="Visible on the site" checked={draft.visible} onChange={(e) => setDraft({ ...draft, visible: e.target.checked })} />
          </form>
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete tag “${deleting?.name ?? ""}”?`}
        description={deleting && deleting.gameCount > 0 ? `It will be removed from ${deleting.gameCount} game(s). This can't be undone.` : "This can't be undone."}
        confirmLabel="Delete tag"
        onConfirm={async () => {
          if (!deleting) return;
          const res = await m.run(() => api.del<{ removedFrom: number }>(`/api/admin/tags/${deleting.id}`), { success: "Tag deleted", failure: "Couldn't delete" });
          if (!res) return false;
          router.refresh();
        }}
      />
    </>
  );
}
