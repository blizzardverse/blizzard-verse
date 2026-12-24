import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";
import { AccountDesk } from "@/components/site/account";
import { PageHead } from "@/components/site/page-head";
import { pageMetadata } from "@/components/site/seo";
import { getGames, getSite } from "@/server/content";

export const metadata: Metadata = pageMetadata({ title: "Your account", description: "Sign in and your saved games follow you to every device.", path: "/account", noindex: true });

/** Accounts need the database. Without it there is nothing to sign in to, and no page either. */
export default async function AccountPage() {
  const [games, site] = await Promise.all([getGames(), getSite()]);
  if (!site.services) notFound();
  return (
    <ViewTransition default="page">
      <div className="wrap page">
        <PageHead title="Your account" intro="Stop on one device and carry on with another. All it takes is a name and a password; we never ask for an email address." />
        <AccountDesk games={games.map(({ slug, title }) => ({ slug, title }))} />
      </div>
    </ViewTransition>
  );
}
