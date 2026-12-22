"use client";
import { useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { MediaAdminDTO, PageResult } from "@/server/services/admin/dto";
import { AdminIcon } from "./admin-icons";
import { errorMessage, useAdminApi } from "./admin-session";
import { ProgressBar } from "./client-kit";

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/avif,image/gif";

/** Upload form (file + required alt text) with real progress. Used by ImageField and the media library. */
export function ImageUploadForm({ onUploaded, submitLabel = "Upload" }: { onUploaded: (m: MediaAdminDTO) => void; submitLabel?: string }) {
  const api = useAdminApi();
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [altError, setAltError] = useState<string | null>(null);
  const fileId = useId();
  const altId = useId();
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!file) {
      setError("Choose an image file.");
      return;
    }
    if (!alt.trim()) {
      setAltError("Alt text is required: describe the image for people using screen readers.");
      return;
    }
    setAltError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("alt", alt.trim());
    setProgress(0);
    try {
      const res = await api.upload<{ media: MediaAdminDTO }>("/api/admin/media", form, setProgress);
      toast({ tone: "success", title: "Image uploaded" });
      setFile(null);
      setAlt("");
      onUploaded(res.media);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fileId} className="text-sm font-medium text-fg">
          Image file
        </label>
        <input
          id={fileId}
          type="file"
          accept={IMAGE_ACCEPT}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="text-sm text-muted file:mr-3 file:h-9 file:rounded-sm file:border file:border-line-strong file:bg-raised file:px-3 file:text-fg hover:file:bg-line"
        />
        <p className="text-xs text-muted">PNG, JPEG, WebP, AVIF or GIF. SVG isn&apos;t accepted. Metadata (EXIF/GPS) is stripped.</p>
      </div>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- local blob preview
        <img src={preview} alt="" className="max-h-40 w-auto self-start rounded-sm border border-line object-contain" />
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={altId} className="text-sm font-medium text-fg">
          Alt text
        </label>
        <Input
          id={altId}
          value={alt}
          maxLength={200}
          onChange={(e) => setAlt(e.target.value)}
          aria-invalid={altError ? true : undefined}
          aria-describedby={altError ? `${altId}-err` : undefined}
          placeholder="e.g. Snowy pixel-art landscape with a sled"
        />
        {altError ? (
          <p id={`${altId}-err`} className="text-xs font-medium text-danger">
            {altError}
          </p>
        ) : null}
      </div>
      {progress !== null ? <ProgressBar value={progress} label={progress >= 1 ? "Processing…" : "Uploading"} /> : null}
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="submit" variant="primary" loading={progress !== null} icon="check">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function MediaLibraryPicker({ onPick }: { onPick: (m: MediaAdminDTO) => void }) {
  const api = useAdminApi();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PageResult<MediaAdminDTO> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancel = false;
    api
      .get<PageResult<MediaAdminDTO>>(`/api/admin/media?page=${page}&pageSize=24`)
      .then((r) => {
        if (!cancel) {
          setData(r);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancel) setError(errorMessage(e));
      });
    return () => {
      cancel = true;
    };
  }, [api, page]);

  if (error) return <p role="alert" className="text-sm text-danger">{error}</p>;
  if (!data)
    return (
      <div className="grid grid-cols-3 gap-2" aria-busy>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton aspect-video rounded-sm" />
        ))}
      </div>
    );
  if (data.items.length === 0) return <p className="text-sm text-muted">The library is empty. Upload an image instead.</p>;
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {data.items.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onPick(m)} className="group block w-full overflow-hidden rounded-sm border border-line text-left hover:border-frost">
              {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnails from the media origin */}
              <img src={m.url} alt={m.alt} className="aspect-video w-full bg-sunken object-cover" loading="lazy" />
              <span className="block truncate px-2 py-1 text-xs text-muted group-hover:text-fg">{m.alt}</span>
            </button>
          </li>
        ))}
      </ul>
      {data.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="text-muted">
            Page {data.page} of {data.totalPages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Image URL field: preview + upload (with progress) or pick from the library. */
export function ImageField({
  label,
  value,
  onChange,
  hint,
  error,
  aspect = "aspect-video",
}: {
  label: string;
  value: string | null;
  onChange: (url: string | null) => void;
  hint?: string;
  error?: string | null;
  aspect?: string;
}) {
  const [open, setOpen] = useState<"upload" | "library" | null>(null);
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-1.5">
      <span id={labelId} className="text-sm font-medium text-fg">
        {label}
      </span>
      <div className="flex items-start gap-3">
        <div className={`${aspect} w-36 shrink-0 overflow-hidden rounded-sm border border-line bg-sunken`}>
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element -- admin preview of a media URL
            <img src={value} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="grid h-full place-items-center text-faint">
              <AdminIcon name="image" />
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="quiet" onClick={() => setOpen("upload")}>
              <AdminIcon name="upload" size={15} /> Upload
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setOpen("library")}>
              <AdminIcon name="image" size={15} /> Library
            </Button>
            {value ? (
              <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                Remove
              </Button>
            ) : null}
          </div>
          {value ? <p className="max-w-64 truncate text-xs text-faint" title={value}>{value}</p> : null}
          {hint ? <p className="text-xs text-muted">{hint}</p> : null}
          {error ? <p className="text-xs font-medium text-danger">{error}</p> : null}
        </div>
      </div>
      <Dialog open={open === "upload"} onClose={() => setOpen(null)} title={`Upload ${label.toLowerCase()}`}>
        <ImageUploadForm
          submitLabel="Upload and use"
          onUploaded={(m) => {
            onChange(m.url);
            setOpen(null);
          }}
        />
      </Dialog>
      <Dialog open={open === "library"} onClose={() => setOpen(null)} title="Choose from library">
        <MediaLibraryPicker
          onPick={(m) => {
            onChange(m.url);
            setOpen(null);
          }}
        />
      </Dialog>
    </div>
  );
}
