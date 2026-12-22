"use client";
import { useState } from "react";
import { apiFetch, ApiClientError, rateLimitMessage } from "@/lib/client/api";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { Honeypot } from "./honeypot";

export const REPORT_REASONS = [
  { value: "broken", label: "Doesn't load or is broken" },
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "copyright", label: "Copyright or ownership issue" },
  { value: "performance", label: "Runs slowly or lags" },
  { value: "other", label: "Something else" },
] as const;

export function ReportDialogButton({ slug, title }: { slug: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!reason) {
      setReasonError("Choose what's wrong.");
      return;
    }
    setReasonError(null);
    setBusy(true);
    try {
      await apiFetch(`/api/v1/games/${encodeURIComponent(slug)}/reports`, {
        method: "POST",
        json: { reason, ...(details.trim() ? { details: details.trim() } : {}), website },
      });
      setOpen(false);
      setReason("");
      setDetails("");
      toast({ tone: "success", title: "Report sent", description: "Thanks. Our team will review it." });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.isRateLimited ? rateLimitMessage(err) : err.message);
        if (err.fields.reason) setReasonError(err.fields.reason);
      } else setError("The report couldn't be sent. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="ghost" icon="flag" size="sm" onClick={() => setOpen(true)} aria-haspopup="dialog">
        Report a problem
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Report a problem" description={`Tell us what's wrong with ${title}.`}>
        <form id="report-form" onSubmit={submit} noValidate className="relative flex flex-col gap-4">
          <FormField id="report-reason" label="What's wrong?" required error={reasonError}>
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="" disabled>
                Choose a reason
              </option>
              {REPORT_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="report-details" label="Details" optional hint={`${details.length}/1000`}>
            <Textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={4} />
          </FormField>
          <Honeypot value={website} onChange={setWebsite} />
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              Send report
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
