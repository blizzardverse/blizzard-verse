"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { SeoOverviewDTO } from "@/server/services/admin/dto";
import { errorMessage, useAdminApi } from "../admin-session";
import { useMutation } from "../client-kit";
import { ImageField } from "../image-field";
import { Panel, table } from "../ui";

const EDIT_HREF: Record<SeoOverviewDTO["noindex"][number]["type"], (id: string) => string> = {
  game: (id) => `/admin/games/${id}/edit#seo`,
  category: () => "/admin/categories",
  collection: () => "/admin/collections",
  page: () => "/admin/pages",
};

export function SeoManager({ data }: { data: SeoOverviewDTO }) {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const m = useMutation();
  const [d, setD] = useState(data.defaults);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const r = await m.run(() => api.put("/api/admin/seo", d), { success: "SEO defaults saved" });
    if (r) router.refresh();
  }

  async function reindex(type: SeoOverviewDTO["noindex"][number]["type"], id: string) {
    setBusyId(id);
    try {
      await api.post("/api/admin/seo/noindex", { type, id, noindex: false });
      toast({ tone: "success", title: "Allowed in search engines" });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't update", description: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  const previewTitle = d.titleTemplate.replace("%s", "Frost 2048");

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Site defaults" description="Used when a page has no SEO override.">
        <form onSubmit={save} className="flex flex-col gap-4" noValidate>
          <FormField id="seo-tpl" label="Title template" required hint={<>Use %s for the page title. Preview: <span className="text-fg">{previewTitle}</span></>} error={m.err("titleTemplate")}>
            <Input value={d.titleTemplate} maxLength={80} onChange={(e) => setD({ ...d, titleTemplate: e.target.value })} />
          </FormField>
          <FormField id="seo-desc" label="Default description" required hint={`${d.description.length}/170`} error={m.err("description")}>
            <Textarea rows={3} maxLength={170} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
          </FormField>
          <ImageField label="Default social share image" value={d.ogImage} onChange={(v) => setD({ ...d, ogImage: v })} hint="1200×630 recommended." error={m.err("ogImage")} />
          <FormField id="seo-gsv" label="Google site verification" optional hint="Paste only the content value of the google-site-verification meta tag." error={m.err("googleSiteVerification")}>
            <Input value={d.googleSiteVerification ?? ""} maxLength={100} spellCheck={false} onChange={(e) => setD({ ...d, googleSiteVerification: e.target.value || null })} />
          </FormField>
          <div>
            <Button type="submit" variant="primary" loading={m.busy}>Save defaults</Button>
          </div>
        </form>
      </Panel>
      <div className="flex flex-col gap-5">
        <Panel title="Hidden from search engines" description="Items with noindex set. They are excluded from the sitemap.">
          {data.noindex.length === 0 ? (
            <p className="text-sm text-muted">Nothing is hidden. Everything public can be indexed.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className={table.table}>
                <caption className={table.caption}>Entities with noindex</caption>
                <thead>
                  <tr>
                    <th scope="col" className={table.th}>Item</th>
                    <th scope="col" className={table.th}>Type</th>
                    <th scope="col" className={`${table.th} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.noindex.map((x) => (
                    <tr key={`${x.type}-${x.id}`} className={table.tr}>
                      <th scope="row" className={`${table.td} font-normal`}>
                        <Link href={EDIT_HREF[x.type](x.id)} className="hover:text-frost">{x.label}</Link>
                        <span className="block text-xs text-faint">/{x.slug}</span>
                      </th>
                      <td className={`${table.td} capitalize text-muted`}>{x.type}</td>
                      <td className={`${table.td} text-right`}>
                        <Button size="sm" variant="quiet" loading={busyId === x.id} onClick={() => reindex(x.type, x.id)}>Allow indexing</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="Published games without a meta description" description="They fall back to the short description; a tailored one usually performs better.">
          {data.missingDescriptions.length === 0 ? (
            <p className="text-sm text-muted">Every published game has a meta description.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {data.missingDescriptions.map((x) => (
                <li key={x.id}>
                  <Link href={EDIT_HREF[x.type](x.id)} className="text-fg hover:text-frost">{x.label}</Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
