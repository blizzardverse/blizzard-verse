import "server-only";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";
import { getPage } from "@/server/content";
import { PageHead } from "./page-head";
import { Prose } from "./prose";
import { pageMetadata } from "./seo";

export async function textMetadata(slug: string): Promise<Metadata> {
  const p = await getPage(slug);
  return p ? pageMetadata({ title: p.title, description: p.description, path: `/${slug}`, seo: p.seo, type: "article" }) : { title: "Page not found", robots: { index: false } };
}

export async function TextPage({ slug, dated }: { slug: string; dated?: boolean }) {
  const p = await getPage(slug);
  if (!p) notFound();
  return (
    <ViewTransition default="page">
      <article className="wrap page text-page">
        <PageHead title={p.title} intro={dated ? <>Last changed <time dateTime={p.updated}>{new Date(`${p.updated}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></> : p.description} />
        <Prose>{p.body}</Prose>
      </article>
    </ViewTransition>
  );
}
