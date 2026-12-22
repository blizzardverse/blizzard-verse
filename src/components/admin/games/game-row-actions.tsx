"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useToast } from "@/components/ui/toast";
import type { GameRowDTO } from "@/server/services/admin/dto";
import { AdminIcon } from "../admin-icons";
import { errorMessage, useAdminApi, useCan } from "../admin-session";

/** Per-row actions (one game at a time; no bulk destructive actions from the list). */
export function GameRowActions({ game }: { game: GameRowDTO }) {
  const api = useAdminApi();
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  async function act(label: string, fn: () => Promise<unknown>, after?: (r: unknown) => void) {
    setBusy(true);
    setOpen(false);
    try {
      const r = await fn();
      toast({ tone: "success", title: label });
      if (after) after(r);
      else router.refresh();
    } catch (err) {
      toast({ tone: "error", title: `Couldn't update “${game.title}”`, description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const item = "flex h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-sm text-fg hover:bg-raised disabled:opacity-50";
  return (
    <div ref={ref} className="relative flex justify-end gap-1">
      <Link href={`/admin/games/${game.id}/edit`} className="inline-flex h-8 items-center rounded-sm border border-line px-3 text-sm text-fg hover:border-line-strong hover:bg-surface">
        {game.canEdit ? "Edit" : "View"}
      </Link>
      <button
        type="button"
        aria-label={`More actions for ${game.title}`}
        aria-expanded={open}
        aria-controls={menuId}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        className="grid size-8 place-items-center rounded-sm text-muted hover:bg-raised hover:text-fg disabled:opacity-50"
      >
        <AdminIcon name="chevron-down" size={16} />
      </button>
      {open ? (
        <div id={menuId} className="absolute right-0 top-9 z-20 w-48 rounded-md border border-line-strong bg-surface p-1 text-left shadow-[var(--shadow-card)]">
          <Link href={`/admin/games/${game.id}/preview`} className={item}>
            <AdminIcon name="eye" size={15} className="text-muted" /> Preview
          </Link>
          {game.canEdit ? (
            <button
              type="button"
              className={item}
              onClick={() =>
                act("Game duplicated as a draft", () => api.post<{ game: { id: string } }>(`/api/admin/games/${game.id}/duplicate`), (r) => {
                  const id = (r as { game: { id: string } }).game.id;
                  router.push(`/admin/games/${id}/edit`);
                })
              }
            >
              <AdminIcon name="copy" size={15} className="text-muted" /> Duplicate
            </button>
          ) : null}
          {can("games.publish") && game.status !== "published" ? (
            <button type="button" className={item} onClick={() => act("Game published", () => api.post(`/api/admin/games/${game.id}/status`, { action: "publish" }))}>
              <AdminIcon name="check" size={15} className="text-muted" /> Publish now
            </button>
          ) : null}
          {can("games.publish") && game.status === "published" ? (
            <button type="button" className={item} onClick={() => act("Game unpublished", () => api.post(`/api/admin/games/${game.id}/status`, { action: "unpublish" }))}>
              <AdminIcon name="eye-off" size={15} className="text-muted" /> Unpublish
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
