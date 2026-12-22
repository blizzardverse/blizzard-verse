import Link from "next/link";

/** Last resort for addresses outside the public site (it has its own 404 page). */
export default function NotFound() {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeContent: "center", gap: 16, padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 34, margin: 0 }}>This page doesn’t exist</h1>
      <p style={{ margin: 0 }}><Link href="/" style={{ textDecoration: "underline" }}>Go to the home page</Link></p>
    </main>
  );
}
