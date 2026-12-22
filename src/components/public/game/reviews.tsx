import type { ReviewDTO } from "@/types/dto";
import { Icon } from "@/components/ui/icons";
import { formatDate, formatRating, pluralize } from "@/lib/format";

export function Stars({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex text-ember" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name={n <= Math.round(value) ? "star-filled" : "star"} size={size} className={n <= Math.round(value) ? undefined : "text-faint"} />
      ))}
    </span>
  );
}

export function RatingSummary({ rating }: { rating: { average: number; count: number } | null }) {
  if (!rating) return <p className="text-sm text-muted">No ratings yet. Be the first to rate this game.</p>;
  return (
    <div className="flex items-center gap-4">
      <span className="font-display text-5xl font-bold tracking-[-0.04em] text-fg">{formatRating(rating.average)}</span>
      <div className="flex flex-col gap-1">
        <Stars value={rating.average} size={18} />
        <span className="text-sm text-muted">
          <span className="sr-only">Average {formatRating(rating.average)} out of 5, </span>
          {pluralize(rating.count, "rating")}
        </span>
      </div>
    </div>
  );
}

export function ReviewList({ reviews }: { reviews: ReviewDTO[] }) {
  const withText = reviews.filter((r) => r.comment);
  if (!withText.length) return <p className="text-sm text-muted">No written reviews yet.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line">
      {withText.map((r) => (
        <li key={r.id} className="py-4 first:pt-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-sm font-medium text-fg">{r.nickname || "Anonymous player"}</span>
            <span className="flex items-center gap-1.5" aria-label={`${r.rating} out of 5`}>
              <Stars value={r.rating} size={13} />
            </span>
            <time dateTime={r.createdAt} className="text-xs text-muted">
              {formatDate(r.createdAt)}
            </time>
          </div>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-fg/85">{r.comment}</p>
        </li>
      ))}
    </ul>
  );
}
