import type { Metadata } from "next";
import { GameEditor } from "@/components/admin/games/game-editor";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { env } from "@/config/env";
import { requireAdminPage } from "@/server/security/admin-page";
import { categoryOptions } from "@/server/services/admin/categories";
import { tagOptions } from "@/server/services/admin/tags";
import { getSiteSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "New game" };

export default async function NewGamePage() {
  const ctx = await requireAdminPage("games.read");
  if (!ctx.allowed || !(ctx.permissions.has("games.write") || ctx.permissions.has("games.write_own"))) return <Forbidden need={["games.read", "games.write_own"]} />;
  const data = await safeLoad("game form options", async () => {
    const [categories, tags, settings] = await Promise.all([categoryOptions(ctx), tagOptions(ctx), getSiteSettings()]);
    return { categories, tags, allowlist: settings.embedAllowlist };
  });
  return (
    <>
      <PageHeader crumbs={[{ label: "Games", href: "/admin/games" }, { label: "New game" }]} title="New game" description="Fill in the basics and save a draft; packages, preview and publishing unlock after the first save." />
      {data ? (
        <GameEditor game={null} categories={data.categories} tags={data.tags} packages={[]} audit={null} maxZipBytes={env().MAX_GAME_ZIP_BYTES} embedAllowlist={data.allowlist} />
      ) : (
        <LoadError what="the game form" />
      )}
    </>
  );
}
