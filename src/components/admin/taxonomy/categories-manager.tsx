"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { CATEGORY_ICON_KEYS } from "@/server/services/admin/constants";
import type { CategoryAdminDTO, SeoInputDTO } from "@/server/services/admin/dto";
import { errorMessage, fieldErrors, useAdminApi } from "../admin-session";
import { ConfirmDialog, slugify, useMutation } from "../client-kit";
import { ImageField } from "../image-field";
import { SeoFields } from "../seo-fields";
import { SlugField } from "../slug-field";
import { table } from "../ui";

const emptySeo: SeoInputDTO = { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false };

interface Draft {
  id: string | null;
  name: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  icon: string | null;
  artwork: string | null;
  visible: boolean;
  seo: SeoInputDTO;
}

function toDraft(c?: CategoryAdminDTO): Draft {
  return c
    ? { id: c.id, name: c.name, slug: c.slug, slugTouched: true, description: c.description, icon: c.icon, artwork: c.artwork, visible: c.visible, seo: c.seo }
    : { id: null, name: "", slug: "", slugTouched: false, description: "", icon: null, artwork: null, visible: true, seo: emptySeo };
}

export function CategoriesManager({ items }: { items: CategoryAdminDTO[] }) {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const m = useMutation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<CategoryAdminDTO | null>(null);
  const [reassignTo, setReassignTo] = useState("");
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const payload = { name: draft.name, slug: draft.slug, description: draft.description, icon: draft.icon, artwork: draft.artwork, visible: draft.visible, seo: draft.seo };
    const ok = await m.run(() => (draft.id ? api.put(`/api/admin/categories/${draft.id}`, payload) : api.post("/api/admin/categories", payload)), {
      success: draft.id ? "Category saved" : "Category created",
    });
    if (ok) {
      setDraft(null);
      router.refresh();
    }
  }

  async function move(id: string, direction: "up" | "down") {
    setMoving(id);
    try {
      await api.post(`/api/admin/categories/${id}/move`, { direction });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't reorder", description: errorMessage(err) });
    } finally {
      setMoving(null);
    }
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button variant="primary" icon="sparkle" onClick={() => { m.setErrors({}); setDraft(toDraft()); }}>
          New category
        </Button>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No categories yet" description="Categories group games on the public site (Puzzle, Racing…). Create the first one to start organizing the catalog." />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <caption className={table.caption}>Categories in display order</caption>
            <thead>
              <tr>
                <th scope="col" className={table.th}>Order</th>
                <th scope="col" className={table.th}>Name</th>
                <th scope="col" className={table.th}>Slug</th>
                <th scope="col" className={table.th}>Games</th>
                <th scope="col" className={table.th}>Visibility</th>
                <th scope="col" className={`${table.th} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c, i) => (
                <tr key={c.id} className={table.tr}>
                  <td className={table.td}>
                    <div className="flex items-center gap-0.5">
                      <IconButton icon="chevron-up" size="sm" label={`Move ${c.name} up`} disabled={i === 0 || moving !== null} onClick={() => move(c.id, "up")} />
                      <IconButton icon="chevron-down" size="sm" label={`Move ${c.name} down`} disabled={i === items.length - 1 || moving !== null} onClick={() => move(c.id, "down")} />
                    </div>
                  </td>
                  <th scope="row" className={`${table.td} font-medium`}>{c.name}</th>
                  <td className={`${table.td} text-muted`}>/{c.slug}</td>
                  <td className={`${table.td} tabular-nums`}>{c.gameCount}</td>
                  <td className={table.td}>{c.visible ? <Badge tone="success">Visible</Badge> : <Badge>Hidden</Badge>}</td>
                  <td className={`${table.td} text-right`}>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="quiet" onClick={() => { m.setErrors({}); setDraft(toDraft(c)); }}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => { setReassignTo(""); setReassignError(null); setDeleting(c); }}>Delete</Button>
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
        title={draft?.id ? "Edit category" : "New category"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="category-form" loading={m.busy}>Save</Button>
          </>
        }
      >
        {draft ? (
          <form id="category-form" onSubmit={save} className="flex flex-col gap-4" noValidate>
            {m.formError && !Object.keys(m.errors).length ? <p role="alert" className="text-sm text-danger">{m.formError}</p> : null}
            <FormField id="cat-name" label="Name" required error={m.err("name")}>
              <Input
                value={draft.name}
                maxLength={60}
                onChange={(e) => setDraft({ ...draft, name: e.target.value, slug: draft.slugTouched ? draft.slug : slugify(e.target.value) })}
              />
            </FormField>
            <SlugField id="cat-slug" type="category" excludeId={draft.id} value={draft.slug} prefix="/categories/" onChange={(v) => setDraft({ ...draft, slug: v, slugTouched: true })} error={m.err("slug")} />
            <FormField id="cat-desc" label="Description" optional error={m.err("description")}>
              <Textarea rows={3} maxLength={1000} value={draft.description} onChange={(e) => set("description", e.target.value)} />
            </FormField>
            <FormField id="cat-icon" label="Icon" optional error={m.err("icon")}>
              <Select value={draft.icon ?? ""} onChange={(e) => set("icon", e.target.value || null)}>
                <option value="">Default</option>
                {CATEGORY_ICON_KEYS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </Select>
            </FormField>
            <ImageField label="Artwork" value={draft.artwork} onChange={(v) => set("artwork", v)} error={m.err("artwork")} />
            <Switch id="cat-visible" label="Visible on the site" checked={draft.visible} onChange={(e) => set("visible", e.target.checked)} />
            <details className="rounded-sm border border-line px-3 py-2">
              <summary className="cursor-pointer text-sm font-medium text-fg">Search engine settings</summary>
              <div className="pt-3">
                <SeoFields value={draft.seo} onChange={(v) => set("seo", v)} err={m.err} fallbackTitle={draft.name} />
              </div>
            </details>
          </form>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.name ?? ""}”?`}
        description={deleting && deleting.gameCount > 0 ? `${deleting.gameCount} game(s) use this category. Choose where to move them.` : "This can't be undone."}
        confirmLabel="Delete category"
        disabled={Boolean(deleting && deleting.gameCount > 0 && !reassignTo)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            const res = await api.del<{ reassigned: number }>(`/api/admin/categories/${deleting.id}`, deleting.gameCount > 0 ? { reassignTo } : {});
            toast({ tone: "success", title: "Category deleted", description: res.reassigned ? `${res.reassigned} game(s) moved.` : undefined });
          } catch (err) {
            setReassignError(fieldErrors(err).reassignTo ?? errorMessage(err));
            return false;
          }
          router.refresh();
        }}
      >
        {deleting && deleting.gameCount > 0 ? (
          <FormField id="cat-reassign" label="Move games to" required error={reassignError}>
            <Select value={reassignTo} onChange={(e) => setReassignTo(e.target.value)}>
              <option value="">Choose a category…</option>
              {items.filter((c) => c.id !== deleting.id).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </FormField>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
