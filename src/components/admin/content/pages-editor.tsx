"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { cx } from "@/components/ui/cx";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { SeoInputDTO, StaticPageAdminDTO } from "@/server/services/admin/dto";
import { useAdminApi } from "../admin-session";
import { ConfirmDialog, slugify, useMutation } from "../client-kit";
import { MarkdownEditor } from "../markdown-editor";
import { SeoFields } from "../seo-fields";
import { SlugField } from "../slug-field";
import { DateTime } from "../ui";

const PROTECTED = ["about", "contact", "privacy-policy", "terms", "dmca"];
const emptySeo: SeoInputDTO = { title: null, description: null, canonicalUrl: null, ogImage: null, noindex: false };

interface Draft {
  id: string | null;
  title: string;
  slug: string;
  slugTouched: boolean;
  body: string;
  published: boolean;
  seo: SeoInputDTO;
}

const toDraft = (p?: StaticPageAdminDTO): Draft =>
  p ? { id: p.id, title: p.title, slug: p.slug, slugTouched: true, body: p.body, published: p.published, seo: p.seo } : { id: null, title: "", slug: "", slugTouched: false, body: "", published: false, seo: emptySeo };

export function PagesEditor({ items }: { items: StaticPageAdminDTO[] }) {
  const api = useAdminApi();
  const router = useRouter();
  const m = useMutation();
  const [draft, setDraft] = useState<Draft>(() => toDraft(items[0]));
  const [deleting, setDeleting] = useState(false);
  const current = items.find((p) => p.id === draft.id);
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(current));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const locked = Boolean(current && PROTECTED.includes(current.slug));

  function open(p?: StaticPageAdminDTO) {
    if (dirty && !window.confirm("Discard unsaved changes to this page?")) return;
    m.setErrors({});
    setDraft(toDraft(p));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { title: draft.title, slug: draft.slug, body: draft.body, published: draft.published, seo: draft.seo };
    const r = await m.run(() => (draft.id ? api.put<{ page: StaticPageAdminDTO }>(`/api/admin/pages/${draft.id}`, body) : api.post<{ page: StaticPageAdminDTO }>("/api/admin/pages", body)), {
      success: draft.published ? "Page saved and published" : "Page saved (unpublished)",
    });
    if (r) {
      setDraft(toDraft(r.page));
      router.refresh();
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[15rem_1fr]">
      <nav aria-label="Pages" className="flex flex-col gap-1">
        <Button variant="secondary" size="sm" icon="sparkle" className="mb-2" onClick={() => open()}>New page</Button>
        {items.length === 0 ? <p className="text-sm text-muted">No pages yet.</p> : null}
        <ul className="flex flex-col gap-0.5">
          {items.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => open(p)}
                aria-current={p.id === draft.id ? "true" : undefined}
                className={cx("flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2 text-left text-sm", p.id === draft.id ? "bg-raised text-fg" : "text-muted hover:bg-raised/60 hover:text-fg")}
              >
                <span className="truncate">{p.title}</span>
                {p.published ? <span className="size-2 shrink-0 rounded-full bg-success" title="Published" /> : <span className="size-2 shrink-0 rounded-full bg-faint" title="Unpublished" />}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <form onSubmit={save} noValidate className="flex min-w-0 flex-col gap-4 rounded-md border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-fg">{draft.id ? draft.title || "Untitled" : "New page"}</h2>
          {current ? <Badge tone={current.published ? "success" : "neutral"}>{current.published ? "Published" : "Unpublished"}</Badge> : null}
          {current ? <span className="text-xs text-faint">Updated <DateTime iso={current.updatedAt} /></span> : null}
          {current?.published ? (
            <a href={`/${current.slug}`} target="_blank" rel="noopener noreferrer" className="ml-auto text-sm text-frost underline-offset-4 hover:underline">View live</a>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="pg-title" label="Title" required error={m.err("title")}>
            <Input value={draft.title} maxLength={120} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value, slug: d.slugTouched ? d.slug : slugify(e.target.value) }))} />
          </FormField>
          <SlugField id="pg-slug" type="page" excludeId={draft.id} value={draft.slug} prefix="/" disabled={locked} onChange={(v) => setDraft((d) => ({ ...d, slug: v, slugTouched: true }))} error={m.err("slug")} />
        </div>
        <MarkdownEditor id="pg-body" label="Content" rows={18} value={draft.body} onChange={(v) => set("body", v)} maxLength={100_000} error={m.err("body")} hint="Markdown. Raw HTML is not rendered." />
        <Switch id="pg-pub" label="Published" description="Unpublished pages return 404 publicly." checked={draft.published} onChange={(e) => set("published", e.target.checked)} />
        <details className="rounded-sm border border-line px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium text-fg">Search engine settings</summary>
          <div className="pt-3">
            <SeoFields value={draft.seo} onChange={(v) => set("seo", v)} err={m.err} fallbackTitle={draft.title} />
          </div>
        </details>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {draft.id && !locked ? (
            <Button variant="ghost" onClick={() => setDeleting(true)}>Delete page</Button>
          ) : (
            <span className="text-xs text-faint">{locked ? "Core page: can be unpublished but not deleted or renamed." : ""}</span>
          )}
          <div className="flex gap-2">
            {dirty && draft.id ? <Button variant="ghost" onClick={() => setDraft(toDraft(current))}>Discard</Button> : null}
            <Button type="submit" variant="primary" loading={m.busy} disabled={!dirty}>Save page</Button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete “${draft.title}”?`}
        description="Menus that link to this page will lead to a 404. This can't be undone."
        confirmLabel="Delete page"
        onConfirm={async () => {
          if (!draft.id) return;
          const r = await m.run(() => api.del(`/api/admin/pages/${draft.id}`), { success: "Page deleted", failure: "Couldn't delete" });
          if (!r) return false;
          setDraft(toDraft(items.find((p) => p.id !== draft.id)));
          router.refresh();
        }}
      />
    </div>
  );
}
