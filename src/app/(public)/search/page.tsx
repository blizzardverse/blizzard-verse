import { redirect } from "next/navigation";

/** Search moved into the catalogue. Old links and bookmarks keep working. */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const term = (Array.isArray(q) ? q[0] : q)?.slice(0, 60);
  redirect(term ? `/games?q=${encodeURIComponent(term)}` : "/games");
}
