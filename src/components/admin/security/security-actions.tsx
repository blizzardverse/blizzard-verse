"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import type { AlertStatus } from "@/server/services/security/dto";
import { errorMessage, fieldErrors, useAdminApi } from "../admin-session";
import { ConfirmDialog } from "../client-kit";

/**
 * Security center mutations. Every action calls /api/admin/security/** (which
 * requires an active elevation with security.manage) and refreshes the server
 * page on success so the shown state always comes from the database.
 */
function useAct() {
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function act(key: string, label: string, fn: (a: typeof api) => Promise<unknown>): Promise<{ ok: boolean; fields: Record<string, string> }> {
    setBusy(key);
    try {
      await fn(api);
      toast({ tone: "success", title: label });
      router.refresh();
      return { ok: true, fields: {} };
    } catch (err) {
      toast({ tone: "error", title: "Action failed", description: errorMessage(err) });
      return { ok: false, fields: fieldErrors(err) };
    } finally {
      setBusy(null);
    }
  }
  return { act, busy };
}

export function AlertActions({ id, status }: { id: string; status: AlertStatus }) {
  const { act, busy } = useAct();
  const [mode, setMode] = useState<"acknowledge" | "resolve" | "reopen" | null>(null);
  const [note, setNote] = useState("");
  const labels = { acknowledge: "Acknowledge", resolve: "Resolve", reopen: "Reopen" } as const;
  const openDialog = (m: "acknowledge" | "resolve" | "reopen") => {
    setNote("");
    setMode(m);
  };
  return (
    <div className="flex justify-end gap-1">
      {status === "open" ? (
        <Button size="sm" variant="quiet" disabled={busy !== null} onClick={() => openDialog("acknowledge")}>
          Acknowledge
        </Button>
      ) : null}
      {status !== "resolved" ? (
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => openDialog("resolve")}>
          Resolve
        </Button>
      ) : (
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => openDialog("reopen")}>
          Reopen
        </Button>
      )}
      <ConfirmDialog
        open={mode !== null}
        onClose={() => setMode(null)}
        tone="primary"
        title={mode ? `${labels[mode]} alert` : ""}
        description={
          mode === "acknowledge"
            ? "Marks the alert as being investigated. New matching events still merge into it."
            : mode === "resolve"
              ? "Closes the alert. If the activity continues, a new alert is opened."
              : "Opens the alert again."
        }
        confirmLabel={mode ? labels[mode] : "Save"}
        onConfirm={async () => {
          if (!mode) return;
          const r = await act(mode, `Alert ${mode === "acknowledge" ? "acknowledged" : mode === "resolve" ? "resolved" : "reopened"}`, (a) =>
            a.patch(`/api/admin/security/alerts/${id}`, { action: mode, note: note.trim() || null }),
          );
          return r.ok ? undefined : false;
        }}
      >
        <FormField id={`alert-note-${id}`} label="Investigation note" optional hint="Stored with the alert and in the audit log.">
          <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </div>
  );
}

const DURATIONS = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 60, label: "1 hour" },
  { minutes: 24 * 60, label: "24 hours" },
  { minutes: 7 * 24 * 60, label: "7 days" },
  { minutes: 30 * 24 * 60, label: "30 days" },
];

export function BlockIpForm({ presetIpHash }: { presetIpHash?: string | null }) {
  const { act, busy } = useAct();
  const [mode, setMode] = useState<"ip" | "hash">(presetIpHash ? "hash" : "ip");
  const [value, setValue] = useState(presetIpHash ?? "");
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <form
      className="grid gap-3 sm:grid-cols-[9rem_1fr_10rem] lg:grid-cols-[9rem_1fr_10rem_1fr_auto]"
      onSubmit={async (e) => {
        e.preventDefault();
        const payload = mode === "ip" ? { ip: value.trim() } : { ipHash: value.trim() };
        const r = await act("block", "IP blocked", (a) => a.post("/api/admin/security/blocks", { ...payload, minutes, reason: reason.trim() }));
        setErrors(r.fields);
        if (r.ok) {
          setValue("");
          setReason("");
        }
      }}
    >
      <FormField id="block-mode" label="Identify by">
        <Select value={mode} onChange={(e) => setMode(e.target.value === "hash" ? "hash" : "ip")}>
          <option value="ip">IP address</option>
          <option value="hash">IP hash</option>
        </Select>
      </FormField>
      <FormField
        id="block-value"
        label={mode === "ip" ? "IP address" : "IP hash"}
        hint={mode === "ip" ? "Hashed on the server with the same key as request logs; the address itself is not stored." : "As shown in events and alerts."}
        error={errors.ip ?? errors.ipHash ?? null}
        required
      >
        <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={64} autoComplete="off" spellCheck={false} required />
      </FormField>
      <FormField id="block-duration" label="Duration">
        <Select value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))}>
          {DURATIONS.map((d) => (
            <option key={d.minutes} value={d.minutes}>
              {d.label}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField id="block-reason" label="Reason" error={errors.reason ?? null} required>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required minLength={3} />
      </FormField>
      <div className="flex items-end">
        <Button type="submit" variant="danger" loading={busy === "block"} disabled={busy !== null}>
          Block
        </Button>
      </div>
    </form>
  );
}

export function UnblockButton({ id, ipHash }: { id: string; ipHash: string }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setOpen(true)}>
        Unblock
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        tone="primary"
        title="Unblock this IP?"
        description={`Requests from IP hash ${ipHash.slice(0, 12)}… are allowed again within a few seconds.`}
        confirmLabel="Unblock"
        onConfirm={async () => {
          const r = await act("unblock", "IP unblocked", (a) => a.del(`/api/admin/security/blocks/${id}`));
          return r.ok ? undefined : false;
        }}
      />
    </>
  );
}

export function LockdownControl({ enabled }: { enabled: boolean }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button variant={enabled ? "secondary" : "danger"} disabled={busy !== null} onClick={() => { setReason(""); setOpen(true); }}>
        {enabled ? "Lift lockdown" : "Enable lockdown"}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        tone={enabled ? "primary" : "danger"}
        title={enabled ? "Lift the lockdown?" : "Enable emergency lockdown?"}
        description={
          enabled
            ? "Admins can make changes again. The change raises a security alert and is audited."
            : "All admin changes are refused except for admins with an active security.manage elevation. Reading and the public site keep working."
        }
        confirmLabel={enabled ? "Lift lockdown" : "Enable lockdown"}
        typedConfirmation={enabled ? undefined : "LOCKDOWN"}
        disabled={!enabled && reason.trim().length < 5}
        onConfirm={async () => {
          const body = enabled ? { enabled: false, ...(reason.trim() ? { reason: reason.trim() } : {}) } : { enabled: true, reason: reason.trim() };
          const r = await act("lockdown", enabled ? "Lockdown lifted" : "Lockdown enabled", (a) => a.put("/api/admin/security/lockdown", body));
          return r.ok ? undefined : false;
        }}
      >
        <FormField id="lockdown-reason" label="Reason" optional={enabled} hint="Shown to admins while the lockdown is active and kept in the audit log.">
          <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </>
  );
}

export const KILL_SWITCH_PHRASE = "REVOKE ALL SESSIONS";

export function KillSwitch() {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button variant="danger" disabled={busy !== null} onClick={() => { setReason(""); setOpen(true); }}>
        Sign out all other admins
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Revoke every other admin session?"
        description="Every admin except you is signed out immediately and loses any active elevation. Use this when an admin account or session may be compromised."
        confirmLabel="Revoke sessions"
        typedConfirmation={KILL_SWITCH_PHRASE}
        disabled={reason.trim().length < 5}
        onConfirm={async () => {
          const r = await act("kill", "All other admin sessions revoked", (a) => a.post("/api/admin/security/kill-switch", { reason: reason.trim(), confirm: KILL_SWITCH_PHRASE }));
          return r.ok ? undefined : false;
        }}
      >
        <FormField id="kill-reason" label="Reason" hint="At least 5 characters; kept in the audit log.">
          <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </>
  );
}
