"use client";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/figtree";
import "./globals.css";

/** Last-resort boundary (replaces the root layout), so it renders its own document. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <html lang="en">
      <body>
        <title>Something went wrong</title>
        <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-5 px-6">
          <h1 className="font-display text-4xl font-bold tracking-[-0.035em] text-fg">Something went wrong</h1>
          <p className="text-base leading-relaxed text-muted">The site hit an unexpected error. Try again, or come back in a minute.</p>
          {digest ? <p className="text-xs text-faint">Reference: {digest}</p> : null}
          <div className="flex gap-2">
            <button type="button" onClick={() => retry()} className="h-10 rounded-sm bg-frost px-4 font-medium text-frost-ink hover:bg-frost-strong">
              Try again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload escapes the broken tree */}
            <a href="/" className="inline-flex h-10 items-center rounded-sm border border-line px-4 text-fg hover:bg-surface">
              Go to homepage
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
