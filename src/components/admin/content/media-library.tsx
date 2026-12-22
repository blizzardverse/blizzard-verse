"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { MediaAdminDTO, MediaUsageDTO } from "@/server/services/admin/dto";
import { errorMessage, useAdminApi } from "../admin-session";
import { ConfirmDialog, useMutation } from "../client-kit";
import { ImageUploadForm } from "../image-field";
import { DateTime, fmtBytes } from "../ui";

export function MediaLibrary({ items, canManage }: { items: MediaAdminDTO[]; canManage: boolean }) {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const m = useMutation();
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<MediaAdminDTO | null>(null);
  const [alt, setAlt] = useState("");
  const [usage, setUsage] = useState<MediaUsageDTO[] | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function openItem(x: MediaAdminDTO) {
    setSelected(x);
    setAlt(x.alt);
    setUsage(null);
    setUsageError(null);
    m.setErrors({});
    try {
      const r = await api.get<{ usage: MediaUsageDTO[] }>(`/api/admin/media/${x.id}`);
      setUsage(r.usage);
    } catch (err) {
      setUsageError(errorMessage(err));
    }
  }

  async function saveAlt(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const r = await m.run(() => api.patch<{ media: MediaAdminDTO }>(`/api/admin/media/${selected.id}`, { alt }), { success: "Alt text saved" });
    if (r) {
      setSelected(r.media);
      router.refresh();
    }
  }

  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button variant="primary" onClick={() => setUploading(true)}>Upload image</Button>
      </div>
      {items.length === 0 ? (
        <EmptyState title="The library is empty" description="Uploaded images (thumbnails, banners, artwork) appear here. Alt text is required for every image." />
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {items.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => openItem(x)} className="group block w-full overflow-hidden rounded-md border border-line bg-surface text-left hover:border-frost">
                {/* eslint-disable-next-line @next/next/no-img-element -- admin media grid */}
                <img src={x.url} alt={x.alt} loading="lazy" className="aspect-video w-full bg-sunken object-cover" />
                <span className="block px-2.5 py-2">
                  <span className="block truncate text-sm text-fg">{x.alt}</span>
                  <span className="block text-xs text-faint">{x.width && x.height ? `${x.width}×${x.height} · ` : ""}{fmtBytes(x.bytes)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={uploading} onClose={() => setUploading(false)} title="Upload image">
        <ImageUploadForm
          onUploaded={() => {
            setUploading(false);
            router.refresh();
          }}
        />
      </Dialog>

      <Dialog open={selected !== null} onClose={() => setSelected(null)} title="Image details">
        {selected ? (
          <div className="flex flex-col gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- admin preview */}
            <img src={selected.url} alt={selected.alt} className="max-h-64 w-full rounded-sm border border-line bg-sunken object-contain" />
            <p className="text-xs text-muted">
              {selected.contentType} · {selected.width && selected.height ? `${selected.width}×${selected.height} · ` : ""}{fmtBytes(selected.bytes)} · uploaded <DateTime iso={selected.createdAt} />
            </p>
            <div className="flex gap-2">
              <Input readOnly value={selected.url} aria-label="Image URL" onFocus={(e) => e.currentTarget.select()} />
              <Button
                variant="quiet"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(selected.url);
                    toast({ tone: "success", title: "URL copied" });
                  } catch {
                    toast({ tone: "error", title: "Couldn't copy", description: "Select the URL and copy it manually." });
                  }
                }}
              >
                Copy
              </Button>
            </div>
            {canManage ? (
              <form onSubmit={saveAlt} className="flex flex-col gap-2" noValidate>
                <FormField id="media-alt" label="Alt text" required error={m.err("alt")}>
                  <Input value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} />
                </FormField>
                <Button type="submit" size="sm" variant="secondary" className="self-start" loading={m.busy} disabled={alt === selected.alt}>Save alt text</Button>
              </form>
            ) : null}
            <div>
              <h3 className="text-sm font-medium text-fg">Used in</h3>
              {usageError ? <p className="text-sm text-danger">{usageError}</p> : usage === null ? <p className="text-sm text-muted">Checking…</p> : usage.length === 0 ? (
                <p className="text-sm text-muted">Not used anywhere.</p>
              ) : (
                <ul className="mt-1 list-disc pl-5 text-sm text-muted">
                  {usage.map((u) => (
                    <li key={`${u.type}-${u.id}-${u.field}`}>
                      {u.type} “{u.label}” ({u.field})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canManage ? (
              <Button variant="danger" size="sm" className="self-start" disabled={usage === null || usage.length > 0} onClick={() => setConfirmDelete(true)} title={usage && usage.length ? "Replace it where it's used first" : undefined}>
                Delete image
              </Button>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this image?"
        description="The file is removed from storage. This can't be undone."
        confirmLabel="Delete image"
        onConfirm={async () => {
          if (!selected) return;
          try {
            await api.del(`/api/admin/media/${selected.id}`);
            toast({ tone: "success", title: "Image deleted" });
            setSelected(null);
            router.refresh();
          } catch (err) {
            toast({ tone: "error", title: "Couldn't delete", description: errorMessage(err) });
            return false;
          }
        }}
      />
    </>
  );
}
