"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { CollectionAdminDTO, GameRefDTO, SeoInputDTO } from "@/server/services/admin/dto";
import { errorMessage, useAdminApi } from "../admin-session";
import { ConfirmDialog, slugify, useMutation } from "../client-kit";
import { GamePicker } from "../game-picker";
import { ImageField } from "../image-field";
import { SeoFields } from "../seo-fields";
import { SlugField } from "../slug-field";
import { table } from "../ui";

interface Draft {
  id: string | null;
  name: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  artwork: string | null;
  visible: boolean;
  games: GameRefDTO[];
  seo: SeoInputDTO;
}

const emptySeo: SeoInputDTO = { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false };

export function CollectionsManager({ items }: { items: CollectionAdminDTO[] }) {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const m = useMutation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<CollectionAdminDTO | null>(null);
  const [moving, setMoving] = useState(false);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const payload = { name: draft.name, slug: draft.slug, description: draft.description, artwork: draft.artwork, visible: draft.visible, gameIds: draft.games.map((g) => g.id), seo: draft.seo };
    const ok = await m.run(() => (draft.id ? api.put(`/api/admin/collections/${draft.id}`, payload) : api.post("/api/admin/collections", payload)), {
      success: draft.id ? "Collection saved" : "Collection created",
    });
    if (ok) {
      setDraft(null);
      router.refresh();
    }
  }

  async function move(id: string, direction: "up" | "down") {
    setMoving(true);
    try {
      await api.post(`/api/admin/collections/${id}/move`, { direction });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't reorder", description: errorMessage(err) });
    } finally {
      setMoving(false);
    }
  }

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button
          variant="primary"
          icon="sparkle"
          onClick={() => {
            m.setErrors({});
            setDraft({ id: null, name: "", slug: "", slugTouched: false, description: "", artwork: null, visible: true, games: [], seo: emptySeo });
          }}
        >
          New collection
        </Button>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No collections yet" description="Collections are hand-ordered lists of games (e.g. “Cozy winter picks”) that can be featured on the homepage." />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <caption className={table.caption}>Collections in display order</caption>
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
                    <div className="flex gap-0.5">
                      <IconButton icon="chevron-up" size="sm" label={`Move ${c.name} up`} disabled={i === 0 || moving} onClick={() => move(c.id, "up")} />
                      <IconButton icon="chevron-down" size="sm" label={`Move ${c.name} down`} disabled={i === items.length - 1 || moving} onClick={() => move(c.id, "down")} />
                    </div>
                  </td>
                  <th scope="row" className={`${table.td} font-medium`}>{c.name}</th>
                  <td className={`${table.td} text-muted`}>/{c.slug}</td>
                  <td className={`${table.td} tabular-nums`}>{c.games.length}</td>
                  <td className={table.td}>{c.visible ? <Badge tone="success">Visible</Badge> : <Badge>Hidden</Badge>}</td>
                  <td className={`${table.td} text-right`}>
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="quiet"
                        onClick={() => {
                          m.setErrors({});
                          setDraft({ id: c.id, name: c.name, slug: c.slug, slugTouched: true, description: c.description, artwork: c.artwork, visible: c.visible, games: c.games, seo: c.seo });
                        }}
                      >
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDeleting(c)}>Delete</Button>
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
        title={draft?.id ? "Edit collection" : "New collection"}
        className="sm:w-[min(40rem,calc(100vw-2rem))]"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" type="submit" form="collection-form" loading={m.busy}>Save</Button>
          </>
        }
      >
        {draft ? (
          <form id="collection-form" onSubmit={save} className="flex flex-col gap-4" noValidate>
            <FormField id="col-name" label="Name" required error={m.err("name")}>
              <Input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value, slug: draft.slugTouched ? draft.slug : slugify(e.target.value) })} />
            </FormField>
            <SlugField id="col-slug" type="collection" excludeId={draft.id} value={draft.slug} prefix="/collections/" onChange={(v) => setDraft({ ...draft, slug: v, slugTouched: true })} error={m.err("slug")} />
            <FormField id="col-desc" label="Description" optional error={m.err("description")}>
              <Textarea rows={3} maxLength={1000} value={draft.description} onChange={(e) => set("description", e.target.value)} />
            </FormField>
            <ImageField label="Artwork" value={draft.artwork} onChange={(v) => set("artwork", v)} error={m.err("artwork")} />
            <GamePicker label="Games (in display order)" value={draft.games} onChange={(v) => set("games", v)} error={m.err("gameIds")} hint="Unpublished games are kept but hidden publicly until published." />
            <Switch id="col-visible" label="Visible on the site" checked={draft.visible} onChange={(e) => set("visible", e.target.checked)} />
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
        title={`Delete collection “${deleting?.name ?? ""}”?`}
        description="Games are not affected. Homepage sections that use this collection will be skipped until changed."
        confirmLabel="Delete collection"
        onConfirm={async () => {
          if (!deleting) return;
          const res = await m.run(() => api.del(`/api/admin/collections/${deleting.id}`), { success: "Collection deleted", failure: "Couldn't delete" });
          if (!res) return false;
          router.refresh();
        }}
      />
    </>
  );
}
