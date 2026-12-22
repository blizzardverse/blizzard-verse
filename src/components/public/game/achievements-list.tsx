"use client";
import { useAchievements } from "@/lib/client/hooks";
import { Icon } from "@/components/ui/icons";
import { cx } from "@/components/ui/cx";
import { formatDate } from "@/lib/format";

/** Game achievements with this browser's unlock state. */
export function AchievementsList({ gameId, achievements }: { gameId: string; achievements: { id: string; name: string; description: string }[] }) {
  const unlocked = useAchievements();
  const byId = new Map(unlocked.filter((a) => a.gameId === gameId).map((a) => [a.id, a.at]));
  const count = achievements.filter((a) => byId.has(a.id)).length;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">
        {count} of {achievements.length} unlocked in this browser.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {achievements.map((a) => {
          const at = byId.get(a.id);
          return (
            <li key={a.id} className={cx("flex items-start gap-3 rounded-md border p-3.5", at ? "border-ember/30 bg-ember-soft" : "border-line bg-surface")}>
              <Icon name="trophy" size={20} className={cx("mt-0.5 shrink-0", at ? "text-ember" : "text-faint")} />
              <div className="min-w-0 text-sm">
                <p className="font-medium text-fg">{a.name}</p>
                <p className="mt-0.5 text-muted">{a.description}</p>
                {at ? <p className="mt-1 text-xs text-ember">Unlocked {formatDate(new Date(at).toISOString())}</p> : <p className="mt-1 text-xs text-faint">Locked</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
