import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { safeLoad } from "@/components/admin/load";
import { Forbidden, GameStatusBadge, LoadError, Notice, PageHeader } from "@/components/admin/ui";
import { buttonClasses } from "@/components/ui/button";
import { requireAdminPage } from "@/server/security/admin-page";
import { previewLaunch } from "@/server/services/admin/games";
import { isObjectIdHex } from "@/server/services/shared/ids";

export const metadata: Metadata = { title: "Preview game" };

/**
 * Admin-only preview for any status. Uses the same isolation as the public
 * player: cross-origin game URL in an iframe sandboxed with
 * allow-scripts + allow-pointer-lock (no allow-same-origin), no referrer.
 */
export default async function PreviewGamePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAdminPage("games.read");
  if (!ctx.allowed) return <Forbidden need="games.read" />;
  const { id } = await params;
  if (!isObjectIdHex(id)) notFound();
  const data = await safeLoad("preview", () => previewLaunch(ctx, id));
  if (data === null) return <LoadError what="the preview" />;
  if (!data) notFound();
  const { game, launch, problem } = data;
  const [w, h] = game.aspectRatio.split(":").map(Number);
  const ratio = w && h ? `${w} / ${h}` : "16 / 9";
  return (
    <>
      <PageHeader
        crumbs={[{ label: "Games", href: "/admin/games" }, { label: game.title, href: `/admin/games/${game.id}/edit` }, { label: "Preview" }]}
        title={`Preview: ${game.title}`}
        description="Only signed-in admins can open this preview. Scores and analytics from preview sessions are not recorded by the admin page."
        actions={
          <>
            <GameStatusBadge status={game.status} />
            <Link href={`/admin/games/${game.id}/edit`} className={buttonClasses("quiet", "sm")}>Back to editor</Link>
          </>
        }
      />
      {launch ? (
        <div className="mx-auto w-full max-w-5xl">
          <div className="overflow-hidden rounded-md border border-line bg-black" style={{ aspectRatio: ratio, maxHeight: "75dvh" }}>
            <iframe
              // eslint-disable-next-line bv-frontend/no-unsafe-href -- launch.url is built server-side by toGameDetail from GAME_ORIGIN or an allowlist-validated embed URL; the frame is sandboxed without allow-same-origin
              src={launch.url}
              title={`${game.title} (preview)`}
              sandbox="allow-scripts allow-pointer-lock"
              allow="fullscreen; gamepad; autoplay"
              referrerPolicy="no-referrer"
              loading="eager"
              className="h-full w-full border-0"
            />
          </div>
          <p className="mt-2 text-xs text-faint">Source: {launch.kind} · {launch.url}</p>
        </div>
      ) : (
        <Notice tone="warning">This game can&apos;t be launched yet: {problem ?? "no playable source."}</Notice>
      )}
    </>
  );
}
