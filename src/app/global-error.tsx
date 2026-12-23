"use client";

/** Last-resort boundary (replaces the root layout), so it brings its own document and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  const button = { display: "inline-block", padding: "14px 24px", border: 0, borderRadius: 18, background: "#ffc531", color: "#141b45", font: "700 17px/1.2 system-ui, sans-serif", cursor: "pointer", textDecoration: "none" };
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeContent: "center", gap: 18, padding: 24, textAlign: "center", background: "#f4f8ff", color: "#141b45", font: "500 18px/1.55 system-ui, sans-serif" }}>
        <title>Something went wrong</title>
        <h1 style={{ margin: 0, fontSize: 40, lineHeight: 1.05, letterSpacing: "-0.03em" }}>Something went wrong</h1>
        <p style={{ margin: 0, maxWidth: "34ch" }}>The page could not be shown. Try again, or come back in a minute.</p>
        <p style={{ margin: "6px 0 0", display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          <button type="button" onClick={() => retry()} style={button}>Try again</button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload escapes the broken tree */}
          <a href="/" style={{ ...button, background: "#e2ebfb" }}>Home page</a>
        </p>
        {digest ? <p style={{ margin: 0, fontSize: 14, color: "#48548a" }}>Reference: {digest}</p> : null}
      </body>
    </html>
  );
}
