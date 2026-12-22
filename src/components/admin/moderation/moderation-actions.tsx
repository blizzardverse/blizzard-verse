"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { errorMessage, useAdminApi } from "../admin-session";
import { ConfirmDialog } from "../client-kit";

function useAct() {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(key: string, label: string, fn: (a: typeof api) => Promise<unknown>): Promise<boolean> {
    setBusy(key);
    try {
      await fn(api);
      toast({ tone: "success", title: label });
      router.refresh();
      return true;
    } catch (err) {
      toast({ tone: "error", title: "Action failed", description: errorMessage(err) });
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { act, busy };
}

export function ReviewActions({ id, status, label }: { id: string; status: "visible" | "hidden" | "pending"; label: string }) {
  const { act, busy } = useAct();
  const [del, setDel] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      {status !== "visible" ? (
        <Button size="sm" variant="quiet" loading={busy === "show"} disabled={busy !== null} onClick={() => act("show", "Review shown", (a) => a.patch(`/api/admin/reviews/${id}`, { status: "visible" }))}>
          {status === "pending" ? "Approve" : "Show"}
        </Button>
      ) : null}
      {status !== "hidden" ? (
        <Button size="sm" variant="ghost" loading={busy === "hide"} disabled={busy !== null} onClick={() => act("hide", "Review hidden", (a) => a.patch(`/api/admin/reviews/${id}`, { status: "hidden" }))}>
          Hide
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setDel(true)}>Delete</Button>
      <ConfirmDialog
        open={del}
        onClose={() => setDel(false)}
        title="Delete this review?"
        description={`${label}. The game's rating is recalculated. This can't be undone.`}
        confirmLabel="Delete review"
        onConfirm={async () => {
          const ok = await act("delete", "Review deleted", (a) => a.del(`/api/admin/reviews/${id}`));
          return ok ? undefined : false;
        }}
      />
    </div>
  );
}

export function ReportActions({ id, status }: { id: string; status: "open" | "resolved" | "dismissed" }) {
  const { act } = useAct();
  const [mode, setMode] = useState<"resolved" | "dismissed" | null>(null);
  const [note, setNote] = useState("");
  if (status !== "open") {
    return (
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={() => act("reopen", "Report reopened", (a) => a.patch(`/api/admin/reports/${id}`, { status: "open" }))}>Reopen</Button>
      </div>
    );
  }
  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="quiet" onClick={() => { setNote(""); setMode("resolved"); }}>Resolve</Button>
      <Button size="sm" variant="ghost" onClick={() => { setNote(""); setMode("dismissed"); }}>Dismiss</Button>
      <ConfirmDialog
        open={mode !== null}
        onClose={() => setMode(null)}
        tone="primary"
        title={mode === "resolved" ? "Resolve report" : "Dismiss report"}
        description={mode === "resolved" ? "Mark the issue as handled." : "Close the report without action."}
        confirmLabel={mode === "resolved" ? "Resolve" : "Dismiss"}
        onConfirm={async () => {
          if (!mode) return;
          const ok = await act(mode, mode === "resolved" ? "Report resolved" : "Report dismissed", (a) => a.patch(`/api/admin/reports/${id}`, { status: mode, note: note.trim() || null }));
          return ok ? undefined : false;
        }}
      >
        <FormField id={`note-${id}`} label="Internal note" optional hint="Saved in the audit log; never shown publicly.">
          <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}

export function ScoreActions({ id, status }: { id: string; status: "accepted" | "flagged" | "rejected" }) {
  const { act, busy } = useAct();
  return (
    <div className="flex justify-end gap-1">
      {status !== "accepted" ? (
        <Button size="sm" variant="quiet" loading={busy === "approve"} disabled={busy !== null} onClick={() => act("approve", "Score approved", (a) => a.patch(`/api/admin/leaderboard/${id}`, { action: "approve" }))}>
          Approve
        </Button>
      ) : null}
      {status !== "rejected" ? (
        <Button size="sm" variant="ghost" loading={busy === "reject"} disabled={busy !== null} onClick={() => act("reject", "Score rejected", (a) => a.patch(`/api/admin/leaderboard/${id}`, { action: "reject" }))}>
          Reject
        </Button>
      ) : null}
    </div>
  );
}
