"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Dialog } from "@/components/ui/dialog";
import { cx } from "@/components/ui/cx";
import { useToast } from "@/components/ui/toast";
import { AdminIcon } from "./admin-icons";
import { errorMessage, useAdminApi, useAdminSession } from "./admin-session";
import type { AdminNavGroup } from "./nav";
import { ElevationControls, SecurityBanners } from "./jit/elevation";
import { logoutCleanup } from "@/lib/security/logout";
import { safeNavigate } from "@/lib/security/safe-navigation";

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavList({ groups, pathname, onNavigate }: { groups: AdminNavGroup[]; pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Admin" className="flex flex-col gap-5">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-3 pb-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-faint">{g.label}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cx(
                      "relative flex h-9 items-center gap-2.5 rounded-sm px-3 text-sm transition-colors",
                      active ? "bg-raised font-medium text-fg" : "text-muted hover:bg-raised/60 hover:text-fg",
                    )}
                  >
                    {active ? <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-frost" /> : null}
                    <AdminIcon name={item.icon} size={17} className={active ? "text-frost" : "text-faint"} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <Link href="/admin/dashboard" className="flex items-center gap-2 rounded-sm px-3 py-1">
      <span aria-hidden className="grid size-7 place-items-center rounded-[7px] bg-frost font-display text-sm font-bold text-frost-ink">B</span>
      <span className="font-display text-[0.95rem] font-semibold tracking-tight text-fg">BlizzardVerse</span>
      <span className="max-[439px]:hidden rounded-[4px] border border-line-strong px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wider text-muted">Admin</span>
    </Link>
  );
}

function UserMenu() {
  const { viewer } = useAdminSession();
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function logout() {
    setBusy(true);
    try {
      await api.post("/api/auth/logout");
      // Wipe in-memory credentials/admin caches and tell other tabs (server sends Clear-Site-Data: "cache").
      logoutCleanup();
      safeNavigate("/admin/login", { router, replace: true });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't sign out", description: errorMessage(err) });
      setBusy(false);
    }
  }

  const initials = viewer.name
    .split(/\s+/)
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div ref={wrap} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${viewer.name}`}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-2 rounded-sm pl-1 pr-2 text-sm text-fg hover:bg-raised"
      >
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-raised text-xs font-semibold text-frost ring-1 ring-line-strong">
          {initials || "?"}
        </span>
        <span className="hidden max-w-40 truncate sm:inline">{viewer.name}</span>
        <AdminIcon name="chevron-down" size={14} className="text-muted" />
      </button>
      {open ? (
        <div id={menuId} className="absolute right-0 top-11 z-40 w-64 rounded-md border border-line-strong bg-surface p-1.5 shadow-[var(--shadow-card)]">
          <div className="border-b border-line px-2.5 pb-2.5 pt-1.5">
            <p className="truncate text-sm font-medium text-fg">{viewer.name}</p>
            <p className="truncate text-xs text-muted">{viewer.email}</p>
            <p className="mt-1.5 flex flex-wrap gap-1.5 text-[0.6875rem] text-muted">
              {viewer.isOwner ? <span className="rounded-[3px] bg-frost-soft px-1.5 py-0.5 text-frost">Owner</span> : null}
              {viewer.elevation ? <span className="rounded-[3px] bg-warning/10 px-1.5 py-0.5 text-warning">Elevated</span> : null}
              <span className={cx("rounded-[3px] px-1.5 py-0.5", viewer.mfaEnabled ? "bg-success-soft text-success" : "bg-warning/10 text-warning")}>
                {viewer.mfaEnabled ? "MFA on" : "MFA off"}
              </span>
            </p>
          </div>
          <ul className="pt-1">
            <li>
              <Link href="/admin/settings#account" onClick={() => setOpen(false)} className="flex h-9 items-center gap-2 rounded-sm px-2.5 text-sm text-fg hover:bg-raised">
                <AdminIcon name="shield" size={16} className="text-muted" /> Account security
              </Link>
            </li>
            <li>
              <a href="/" target="_blank" rel="noopener" className="flex h-9 items-center gap-2 rounded-sm px-2.5 text-sm text-fg hover:bg-raised">
                <AdminIcon name="external" size={16} className="text-muted" /> View site
              </a>
            </li>
            <li>
              <button type="button" onClick={logout} disabled={busy} className="flex h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-sm text-fg hover:bg-raised disabled:opacity-60">
                <AdminIcon name="logout" size={16} className="text-muted" /> {busy ? "Signing out…" : "Sign out"}
              </button>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function AdminShell({ nav, children }: { nav: AdminNavGroup[]; children: ReactNode }) {
  const pathname = usePathname() ?? "";
  const [drawer, setDrawer] = useState(false);

  return (
    <div className="min-h-dvh bg-ink lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-frost focus:px-3 focus:py-2 focus:text-frost-ink">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface lg:flex">
        <div className="flex h-14 items-center border-b border-line px-2">
          <Brand />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-4">
          <NavList groups={nav} pathname={pathname} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-ink/90 px-3 backdrop-blur sm:px-5">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Open navigation"
            className="grid size-9 place-items-center rounded-sm text-muted hover:bg-raised hover:text-fg lg:hidden"
          >
            <AdminIcon name="menu" />
          </button>
          <div className="lg:hidden">
            <Brand />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <ElevationControls />
            <a href="/" target="_blank" rel="noopener" className="hidden h-9 items-center gap-1.5 rounded-sm px-2.5 text-sm text-muted hover:bg-raised hover:text-fg sm:flex">
              <AdminIcon name="external" size={15} /> View site
            </a>
            <UserMenu />
          </div>
        </header>
        <SecurityBanners />
        <main id="admin-main" tabIndex={-1} className="mx-auto w-full max-w-[90rem] flex-1 px-4 pb-16 pt-5 outline-none sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      <Dialog open={drawer} onClose={() => setDrawer(false)} title="Navigation" variant="drawer-left">
        <NavList groups={nav} pathname={pathname} onNavigate={() => setDrawer(false)} />
      </Dialog>
    </div>
  );
}
