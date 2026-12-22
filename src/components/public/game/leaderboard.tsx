import type { LeaderboardRowDTO } from "@/types/dto";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icons";
import { formatDate, formatNumber } from "@/lib/format";

export function LeaderboardTable({ rows, caption }: { rows: LeaderboardRowDTO[]; caption: string }) {
  if (!rows.length) return <p className="py-6 text-sm text-muted">No scores yet. Finish a run to post the first one.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong text-xs text-muted">
            <th scope="col" className="w-14 py-2 pr-3 font-medium">Rank</th>
            <th scope="col" className="py-2 pr-3 font-medium">Player</th>
            <th scope="col" className="py-2 pr-3 text-right font-medium">Score</th>
            <th scope="col" className="py-2 pr-3 font-medium">Status</th>
            <th scope="col" className="hidden py-2 font-medium sm:table-cell">Date</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.rank}-${r.nickname}-${r.createdAt}`} className="border-b border-line">
              <td className="py-2.5 pr-3 font-display font-semibold tabular-nums text-fg">{r.rank}</td>
              <td className="max-w-[12rem] truncate py-2.5 pr-3 text-fg">{r.nickname}</td>
              <td className="py-2.5 pr-3 text-right font-semibold tabular-nums text-fg">{formatNumber(r.score)}</td>
              <td className="py-2.5 pr-3">
                {r.verified ? (
                  <Badge tone="success">
                    <Icon name="shield-check" size={13} /> Verified
                  </Badge>
                ) : (
                  <Badge>Unverified</Badge>
                )}
              </td>
              <td className="hidden py-2.5 text-muted sm:table-cell">{formatDate(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LeaderboardNote() {
  return (
    <p className="mt-4 flex gap-2 text-xs leading-relaxed text-muted">
      <Icon name="info" size={16} className="shrink-0" />
      <span>
        Browser games run on your device, so no score can be made fully cheat-proof. Scores marked verified were re-checked on our server by replaying the
        moves; unverified scores passed plausibility checks only. Suspicious scores are reviewed and removed.
      </span>
    </p>
  );
}
