import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/admin/auth-forms";
import { readSession } from "@/server/security/session";
import { safeRedirectPath } from "@/server/security/url-safety";

export const metadata: Metadata = { title: "Sign in" };

export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const rawNext = typeof sp.next === "string" ? sp.next : null;
  const next = safeRedirectPath(rawNext && rawNext.startsWith("/admin") ? rawNext : null);
  let signedIn = false;
  try {
    signedIn = Boolean(await readSession());
  } catch {
    signedIn = false; // DB unavailable: still show the form; login will report the error.
  }
  if (signedIn) redirect(next);
  return <LoginForm next={next} />;
}
