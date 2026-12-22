import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GameEditor } from "@/components/admin/games/game-editor";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, LoadError, PageHeader } from "@/components/admin/ui";
import { env } from "@/config/env";
import { requireAdminPage } from "@/server/security/admin-page";
import { auditForTarget } from "@/server/services/admin/audit-logs";
import { categoryOptions } from "@/server/services/admin/categories";
import { getGameForEdit, listGamePackages } from "@/server/services/admin/games";
import { tagOptions } from "@/server/services/admin/tags";
import { isObjectIdHex } from "@/server/services/shared/ids";
import { getSiteSettings } from "@/server/services/settings";

export const metadata: Metadata = { title: "Edit game" };

export default async function EditGamePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAdminPage("games.read");
  if (!ctx.allowed) return <Forbidden need="games.read" />;
  const { id } = await params;
  if (!isObjectIdHex(id)) notFound();
  const data = await safeLoad("game", async () => {
    const game = await getGameForEdit(ctx, id);
    if (!game) return { game: null } as const;
    const [categories, tags, packages, settings, audit] = await Promise.all([
      categoryOptions(ctx),
      tagOptions(ctx),
      listGamePackages(ctx, id),
      getSiteSettings(),
      ctx.permissions.has("audit.read") ? auditForTarget(ctx, "game", id, 15) : Promise.resolve(null),
    ]);
    return { game, categories, tags, packages, allowlist: settings.embedAllowlist, audit };
  });
  if (data && !data.game) notFound();
  return (
    <>
      <PageHeader crumbs={[{ label: "Games", href: "/admin/games" }, { label: data?.game?.title ?? "Edit" }]} title={data?.game ? data.game.title : "Edit game"} />
      {data && data.game ? (
        <GameEditor
          key={data.game.updatedAt}
          game={data.game}
          categories={data.categories}
          tags={data.tags}
          packages={data.packages}
          audit={data.audit}
          maxZipBytes={env().MAX_GAME_ZIP_BYTES}
          embedAllowlist={data.allowlist}
        />
      ) : (
        <LoadError what="this game" />
      )}
    </>
  );
}
