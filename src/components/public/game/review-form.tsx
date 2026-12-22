"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiClientError, rateLimitMessage } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { useNickname } from "@/lib/client/hooks";
import { normalizeNickname } from "@/lib/client/storage";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { cx } from "@/components/ui/cx";
import { Honeypot } from "./honeypot";

type Errors = Partial<Record<"rating" | "comment" | "nickname" | "form", string>>;
const LABELS = ["Poor", "Fair", "Good", "Great", "Excellent"];

export function validateReview(v: { rating: number; comment: string; nickname: string }): Errors {
  const e: Errors = {};
  if (!Number.isInteger(v.rating) || v.rating < 1 || v.rating > 5) e.rating = "Choose a rating from 1 to 5 stars.";
  if (v.comment.trim().length > 500) e.comment = "Keep your review under 500 characters.";
  if (v.nickname.trim() && !normalizeNickname(v.nickname)) e.nickname = "Use up to 24 letters, numbers, spaces, dots, dashes or underscores.";
  return e;
}

/** Rating + optional comment. One review per browser; resubmitting updates it. */
export function ReviewForm({ slug }: { slug: string }) {
  const router = useRouter();
  const savedNickname = useNickname();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState("");
  const [nickname, setNickname] = useState<string | null>(null);
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const nick = nickname ?? savedNickname;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const v = validateReview({ rating, comment, nickname: nick });
    setErrors(v);
    if (Object.keys(v).length) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ status?: string; message?: string } | null>(`/api/v1/games/${encodeURIComponent(slug)}/reviews`, {
        method: "POST",
        json: {
          rating,
          ...(comment.trim() ? { comment: comment.trim() } : {}),
          ...(nick.trim() ? { nickname: normalizeNickname(nick) ?? undefined } : {}),
          website,
        },
      });
      track("game_rating_submitted", { gameSlug: slug, props: { rating, hasComment: !!comment.trim() } });
      setDone(res?.status === "pending" ? "Thanks! Your review will appear after a quick check." : "Thanks! Your rating has been saved.");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.isRateLimited) setErrors({ form: rateLimitMessage(err) });
        else
          setErrors({
            form: err.message,
            ...(err.fields.rating ? { rating: err.fields.rating } : {}),
            ...(err.fields.comment ? { comment: err.fields.comment } : {}),
            ...(err.fields.nickname ? { nickname: err.fields.nickname } : {}),
          });
      } else setErrors({ form: "Your review couldn't be sent. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" className="flex items-start gap-3 rounded-md border border-success/30 bg-success-soft p-4 text-sm">
        <Icon name="check" className="mt-0.5 text-success" />
        <div>
          <p className="text-fg">{done}</p>
          <button type="button" className="mt-1 text-muted underline underline-offset-4 hover:text-fg" onClick={() => setDone(null)}>
            Edit your review
          </button>
        </div>
      </div>
    );
  }

  const shown = hover || rating;
  return (
    <form onSubmit={onSubmit} noValidate className="relative flex flex-col gap-4 rounded-md border border-line bg-surface p-5">
      <h3 className="text-base font-semibold text-fg">Rate this game</h3>
      <fieldset aria-describedby={errors.rating ? "rating-error" : undefined}>
        <legend className="sr-only">Your rating</legend>
        <div className="flex items-center gap-3">
          <div className="flex" onMouseLeave={() => setHover(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className="cursor-pointer p-0.5" onMouseEnter={() => setHover(n)}>
                <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="peer sr-only" />
                <span className="block rounded-[4px] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-frost">
                  <Icon name={n <= shown ? "star-filled" : "star"} size={28} className={cx(n <= shown ? "text-ember" : "text-faint")} />
                </span>
                <span className="sr-only">
                  {n} {n === 1 ? "star" : "stars"}, {LABELS[n - 1]}
                </span>
              </label>
            ))}
          </div>
          <span className="text-sm text-muted" aria-hidden>
            {shown ? LABELS[shown - 1] : "Select a rating"}
          </span>
        </div>
        {errors.rating ? (
          <p id="rating-error" className="mt-1.5 text-xs font-medium text-danger">
            {errors.rating}
          </p>
        ) : null}
      </fieldset>
      <FormField id="review-comment" label="Review" optional error={errors.comment} hint={`${comment.length}/500`}>
        <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={3} placeholder="What did you like? What could be better?" />
      </FormField>
      <FormField id="review-nickname" label="Display name" optional error={errors.nickname}>
        <Input value={nick} onChange={(e) => setNickname(e.target.value)} maxLength={24} autoComplete="nickname" />
      </FormField>
      <Honeypot value={website} onChange={setWebsite} />
      {errors.form ? (
        <p role="alert" className="text-sm text-danger">
          {errors.form}
        </p>
      ) : null}
      <div>
        <Button type="submit" variant="primary" loading={busy}>
          Submit review
        </Button>
      </div>
    </form>
  );
}
