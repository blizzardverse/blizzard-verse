import { ToastProvider } from "@/components/ui/toast";

/** Signed-out admin screens: centered card, no navigation. */
export default function AdminAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <main className="grid min-h-dvh place-items-center bg-ink px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2">
            <span aria-hidden className="grid size-8 place-items-center rounded-[8px] bg-frost font-display text-sm font-bold text-frost-ink">B</span>
            <span className="font-display text-base font-semibold tracking-tight text-fg">BlizzardVerse</span>
            <span className="rounded-[4px] border border-line-strong px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wider text-muted">Admin</span>
          </div>
          <div className="rounded-lg border border-line bg-surface p-6 shadow-[var(--shadow-card)]">{children}</div>
          <p className="mt-6 text-center text-xs text-faint">Restricted area. Sign-in attempts are rate limited and logged.</p>
        </div>
      </main>
    </ToastProvider>
  );
}
