"use client";
import { useRef, useState } from "react";
import { apiFetch, ApiClientError, rateLimitMessage } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { Ico } from "./icons";
import { useNotice } from "./notice";

const WORDS = ["Poor", "Fair", "Good", "Great", "Brilliant"];
const REASONS = [
  { value: "broken", label: "It doesn’t load or crashes" },
  { value: "inappropriate", label: "Something is inappropriate" },
  { value: "copyright", label: "It copies someone’s work" },
  { value: "other", label: "Something else" },
] as const;
const trouble = (err: unknown) => (err instanceof ApiClientError ? (err.isRateLimited ? rateLimitMessage(err) : err.message) : "Please try again in a moment.");

/** One to five stars, one rating per browser, plus a quiet way to report a problem. */
export function Feedback({ slug, title }: { slug: string; title: string }) {
  const say = useNotice();
  const box = useRef<HTMLDialogElement>(null);
  const [stars, setStars] = useState(0);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]["value"]>("broken");
  const [text, setText] = useState("");

  async function rate(n: number) {
    if (busy) return;
    setStars(n);
    setBusy(true);
    try {
      await apiFetch(`/api/v1/games/${encodeURIComponent(slug)}/reviews`, { method: "POST", json: { rating: n, website: "" } });
      track("game_rating_submitted", { gameSlug: slug, props: { rating: n, hasComment: false } });
      say({ icon: "check", title: "Thanks for rating", text: `${title}: ${WORDS[n - 1]}` });
    } catch (err) {
      say({ tone: "bad", title: "Your rating wasn’t saved", text: trouble(err) });
    } finally { setBusy(false); }
  }
  async function report(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/games/${encodeURIComponent(slug)}/reports`, { method: "POST", json: { reason, ...(text.trim() ? { details: text.trim() } : {}), website: "" } });
      box.current?.close();
      setText("");
      say({ icon: "check", title: "Report sent", text: "Thank you. We will look into it." });
    } catch (err) {
      say({ tone: "bad", title: "The report wasn’t sent", text: trouble(err) });
    } finally { setBusy(false); }
  }
  return (
    <section className="feedback" aria-labelledby="rate-h">
      <h2 id="rate-h">How was it?</h2>
      <div className="stars" role="radiogroup" aria-label={`Rate ${title}`}>
        {WORDS.map((w, i) => (
          <button key={w} type="button" role="radio" aria-checked={stars === i + 1} aria-label={`${i + 1} out of 5, ${w}`} data-on={i < stars} onClick={() => rate(i + 1)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.800l2.800 5.900 6.400.800-4.700 4.500 1.200 6.400L12 17.300l-5.700 3.100 1.200-6.400L2.800 9.500l6.400-.800z" /></svg>
          </button>
        ))}
      </div>
      <button type="button" className="link plain" onClick={() => box.current?.showModal()}>Report a problem</button>
      <dialog ref={box} className="sheet" aria-labelledby="report-h" onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
        <form onSubmit={report}>
          <h2 id="report-h">What is wrong with {title}?</h2>
          {REASONS.map((r) => <label key={r.value} className="pick"><input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} /><span>{r.label}</span></label>)}
          <label className="field-in">Tell us more, if you like<textarea rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <div className="ask-row"><button type="button" className="btn small snow" onClick={() => box.current?.close()}>Cancel</button><button type="submit" className="btn small" disabled={busy}><Ico name="flag" /> Send report</button></div>
        </form>
      </dialog>
    </section>
  );
}
