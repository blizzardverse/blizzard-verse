"use client";
import { useState } from "react";
import { Button, IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MENU_INFO } from "@/server/services/admin/constants";
import type { MenuAdminDTO } from "@/server/services/admin/dto";
import { AdminIcon } from "../admin-icons";
import { useAdminApi } from "../admin-session";
import { useMutation } from "../client-kit";
import { DateTime } from "../ui";

/** Client-side mirror of isSafeHref (server re-validates). */
function hrefProblem(href: string): string | null {
  if (!href.trim()) return "Link is required";
  if (/^\/(?!\/)/.test(href) && !href.includes("\\")) return null;
  try {
    const u = new URL(href);
    return u.protocol === "https:" && !u.username && !u.password ? null : "Use an internal path (/games) or an https:// URL";
  } catch {
    return "Use an internal path (/games) or an https:// URL";
  }
}

function MenuCard({ menu }: { menu: MenuAdminDTO }) {
  const api = useAdminApi();
  const m = useMutation();
  const [items, setItems] = useState(menu.items);
  const [saved, setSaved] = useState(JSON.stringify(menu.items));
  const [updatedAt, setUpdatedAt] = useState(menu.updatedAt);
  const [touched, setTouched] = useState(false);
  const dirty = JSON.stringify(items) !== saved;
  const info = MENU_INFO[menu.key];
  const id = `menu-${menu.key}`;

  const update = (i: number, k: "label" | "href", v: string) => setItems((all) => all.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const move = (i: number, d: -1 | 1) =>
    setItems((all) => {
      const next = [...all];
      const a = next[i];
      const b = next[i + d];
      if (!a || !b) return all;
      next[i] = b;
      next[i + d] = a;
      return next;
    });

  async function save() {
    setTouched(true);
    if (items.some((x) => !x.label.trim() || hrefProblem(x.href))) return;
    const r = await m.run(() => api.put<{ menu: MenuAdminDTO }>(`/api/admin/menus/${menu.key}`, { items }), { success: `${info.label} menu saved` });
    if (r) {
      setSaved(JSON.stringify(r.menu.items));
      setItems(r.menu.items);
      setUpdatedAt(r.menu.updatedAt);
      setTouched(false);
    }
  }

  return (
    <section aria-labelledby={`${id}-h`} className="rounded-md border border-line bg-surface">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <h2 id={`${id}-h`} className="text-[0.9375rem] font-semibold text-fg">{info.label}</h2>
          <p className="text-xs text-muted">{info.hint} {updatedAt ? <>Saved <DateTime iso={updatedAt} />.</> : "Not saved yet."}</p>
        </div>
        <Button size="sm" variant="primary" loading={m.busy} disabled={!dirty} onClick={save}>Save</Button>
      </header>
      <div className="flex flex-col gap-2 px-4 py-3">
        {items.length === 0 ? <p className="text-sm text-muted">No links.</p> : null}
        {items.map((x, i) => {
          const labelErr = (touched && !x.label.trim() ? "Label is required" : null) ?? m.err(`items.${i}.label`);
          const hrefErr = (touched ? hrefProblem(x.href) : null) ?? m.err(`items.${i}.href`);
          return (
            <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] items-start gap-2">
              <div>
                <label htmlFor={`${id}-l-${i}`} className="sr-only">Label {i + 1}</label>
                <Input id={`${id}-l-${i}`} placeholder="Label" value={x.label} maxLength={40} onChange={(e) => update(i, "label", e.target.value)} aria-invalid={labelErr ? true : undefined} aria-describedby={labelErr ? `${id}-le-${i}` : undefined} />
                {labelErr ? <p id={`${id}-le-${i}`} className="mt-1 text-xs text-danger">{labelErr}</p> : null}
              </div>
              <div>
                <label htmlFor={`${id}-h-${i}`} className="sr-only">Link {i + 1}</label>
                <Input id={`${id}-h-${i}`} placeholder="/games or https://…" value={x.href} maxLength={500} onChange={(e) => update(i, "href", e.target.value)} aria-invalid={hrefErr ? true : undefined} aria-describedby={hrefErr ? `${id}-he-${i}` : undefined} />
                {hrefErr ? <p id={`${id}-he-${i}`} className="mt-1 text-xs text-danger">{hrefErr}</p> : null}
              </div>
              <div className="flex">
                <IconButton icon="chevron-up" size="sm" label={`Move link ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton icon="chevron-down" size="sm" label={`Move link ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)} />
                <IconButton icon="close" size="sm" label={`Remove link ${i + 1}`} onClick={() => setItems((all) => all.filter((_, j) => j !== i))} />
              </div>
            </div>
          );
        })}
        <Button size="sm" variant="ghost" className="self-start" disabled={items.length >= 20} onClick={() => setItems((all) => [...all, { label: "", href: "" }])}>
          <AdminIcon name="plus" size={15} /> Add link
        </Button>
      </div>
    </section>
  );
}

export function MenusEditor({ menus }: { menus: MenuAdminDTO[] }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {menus.map((menu) => (
        <MenuCard key={menu.key} menu={menu} />
      ))}
    </div>
  );
}
