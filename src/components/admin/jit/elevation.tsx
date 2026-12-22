"use client";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { Input, Textarea } from "@/components/ui/input";
import { OneTimeCodeInput, PasswordInput } from "@/components/ui/sensitive";
import { useToast } from "@/components/ui/toast";
import { PRIVILEGED_PERMISSIONS, type PrivilegedPermission } from "@/server/models/types";
import { PERMISSION_INFO } from "@/server/services/admin/constants";
import type { ElevationDTO, ElevationGrantDTO } from "@/server/services/admin/dto";
import { ELEVATION_REQUIRED_EVENT, errorMessage, fieldErrors, useAdminApi, useAdminSession, type ElevationRequiredDetail } from "../admin-session";

interface ElevationValue {
  elevation: ElevationDTO | null;
  /** Open the request dialog, optionally pre-selecting a permission. */
  request: (perm?: PrivilegedPermission | null) => void;
  drop: () => Promise<void>;
  openApprovals: () => void;
  pendingApprovals: number;
}

const Ctx = createContext<ElevationValue | null>(null);

export function useElevation(): ElevationValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useElevation must be used inside ElevationProvider");
  return v;
}

function isPrivilegedPermission(p: string | null | undefined): p is PrivilegedPermission {
  return !!p && (PRIVILEGED_PERMISSIONS as readonly string[]).includes(p);
}

interface SessionInfo {
  elevation: { grantId: string; permissions: string[]; until: string } | null;
}

const HEARTBEAT_MS = 4 * 60 * 1000;

/**
 * JIT elevation UI state: request dialog (auto-opened when an admin API answers
 * 403 {elevation:"required"}), active elevation with countdown, approvals
 * queue for admins whose role grants users.manage. A heartbeat (only after user
 * activity, so idle sessions still time out) refreshes elevation state and
 * picks up the rotated CSRF token.
 */
export function ElevationProvider({ children }: { children: ReactNode }) {
  const { viewer } = useAdminSession();
  const api = useAdminApi();
  const router = useRouter();
  const toast = useToast();
  const [elevState, setElevState] = useState<{ from: ElevationDTO | null; value: ElevationDTO | null }>({ from: viewer.elevation, value: viewer.elevation });
  let elevation = elevState.value;
  if (elevState.from !== viewer.elevation) {
    // New server render: its elevation state is authoritative.
    elevation = viewer.elevation;
    setElevState({ from: viewer.elevation, value: viewer.elevation });
  }
  const setElevation = useCallback((v: ElevationDTO | null) => setElevState((s) => ({ ...s, value: v })), []);
  const [dialog, setDialog] = useState<{ open: boolean; perm: PrivilegedPermission | null; n: number }>({ open: false, perm: null, n: 0 });
  const [waiting, setWaiting] = useState<ElevationGrantDTO | null>(null);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [pending, setPending] = useState<ElevationGrantDTO[]>([]);
  const canApprove = viewer.permissions.includes("users.manage");
  const active = useRef(false);

  useEffect(() => {
    const onRequired = (e: Event) => {
      const detail = (e as CustomEvent<ElevationRequiredDetail>).detail;
      setDialog((d) => ({ open: true, perm: isPrivilegedPermission(detail?.permission) ? detail.permission : null, n: d.n + 1 }));
    };
    window.addEventListener(ELEVATION_REQUIRED_EVENT, onRequired);
    return () => window.removeEventListener(ELEVATION_REQUIRED_EVENT, onRequired);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const s = await api.get<SessionInfo>("/api/auth/session");
      const e = s.elevation;
      setElevation(e ? { grantId: e.grantId, permissions: e.permissions.filter(isPrivilegedPermission), until: e.until } : null);
    } catch {
      /* 401 is handled by the fetch helper */
    }
  }, [api, setElevation]);

  // Activity-gated heartbeat.
  useEffect(() => {
    const mark = () => {
      active.current = true;
    };
    const events = ["pointerdown", "keydown"] as const;
    for (const ev of events) window.addEventListener(ev, mark, { passive: true });
    const t = setInterval(() => {
      if (!active.current || document.visibilityState !== "visible") return;
      active.current = false;
      void refreshSession();
    }, HEARTBEAT_MS);
    return () => {
      clearInterval(t);
      for (const ev of events) window.removeEventListener(ev, mark);
    };
  }, [refreshSession]);

  const loadPending = useCallback(async () => {
    if (!canApprove) return;
    try {
      const r = await api.get<{ items: ElevationGrantDTO[] }>("/api/admin/jit/grants?scope=pending");
      setPending(r.items);
    } catch {
      setPending([]);
    }
  }, [api, canApprove]);

  useEffect(() => {
    if (!canApprove) return;
    const first = setTimeout(() => void loadPending(), 0);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void loadPending();
    }, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [canApprove, loadPending]);

  // Expiry: when the countdown reaches zero, refresh so the UI matches the server.
  useEffect(() => {
    if (!elevation) return;
    const ms = new Date(elevation.until).getTime() - Date.now();
    const t = setTimeout(() => {
      setElevation(null);
      toast({ tone: "info", title: "Elevated access ended", description: "Privileged permissions were removed from this session." });
      router.refresh();
    }, Math.max(0, ms) + 500);
    return () => clearTimeout(t);
  }, [elevation, router, toast, setElevation]);

  const drop = useCallback(async () => {
    try {
      await api.del("/api/admin/jit/elevation");
      setElevation(null);
      toast({ tone: "success", title: "Privileges dropped" });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't drop privileges", description: errorMessage(err) });
    }
  }, [api, router, toast, setElevation]);

  const onActive = useCallback(
    (e: ElevationDTO) => {
      setElevation(e);
      router.refresh();
    },
    [router, setElevation],
  );

  // Waiting for a second admin's approval: poll own requests (continues even if the dialog is closed).
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(async () => {
      try {
        const r = await api.get<{ items: ElevationGrantDTO[] }>("/api/admin/jit/grants?scope=mine");
        const g = r.items.find((x) => x.id === waiting.id);
        if (!g || g.status === "pending") return;
        setWaiting(null);
        const e = grantToElevation(g);
        if (e) {
          toast({ tone: "success", title: "Elevation approved", description: `Approved by ${g.approvedBy ?? "an administrator"}.` });
          onActive(e);
          setDialog((d) => ({ ...d, open: false }));
        } else toast({ tone: "error", title: `Elevation request ${g.status}` });
      } catch {
        /* keep polling */
      }
    }, 10_000);
    return () => clearInterval(t);
  }, [waiting, api, toast, onActive]);

  const value = useMemo<ElevationValue>(
    () => ({ elevation, request: (perm) => setDialog((d) => ({ open: true, perm: perm ?? null, n: d.n + 1 })), drop, openApprovals: () => setApprovalsOpen(true), pendingApprovals: pending.length }),
    [elevation, drop, pending.length],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {dialog.open ? (
        <ElevationDialog key={dialog.n} preset={dialog.perm} waiting={waiting} onWaiting={setWaiting} onClose={() => setDialog((d) => ({ ...d, open: false }))} onActive={onActive} />
      ) : null}
      {canApprove ? <ApprovalsDialog open={approvalsOpen} onClose={() => setApprovalsOpen(false)} items={pending} reload={loadPending} /> : null}
    </Ctx.Provider>
  );
}

function grantToElevation(g: ElevationGrantDTO): ElevationDTO | null {
  return g.status === "active" && g.activeUntil ? { grantId: g.id, permissions: g.permissions, until: g.activeUntil } : null;
}

function ElevationDialog({
  preset,
  waiting,
  onWaiting,
  onClose,
  onActive,
}: {
  preset: PrivilegedPermission | null;
  waiting: ElevationGrantDTO | null;
  onWaiting: (g: ElevationGrantDTO | null) => void;
  onClose: () => void;
  onActive: (e: ElevationDTO) => void;
}) {
  const { viewer } = useAdminSession();
  const api = useAdminApi();
  const toast = useToast();
  const max = viewer.jit.maxMinutes;
  const [perms, setPerms] = useState<PrivilegedPermission[]>(() => (preset && viewer.elevatable.includes(preset) ? [preset] : []));
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(Math.min(15, max));
  const password = useRef("");
  const code = useRef("");
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!perms.length) errs.permissions = "Choose at least one permission.";
    if (reason.trim().length < 5) errs.reason = "Explain briefly why you need access.";
    if (!password.current) errs.password = "Enter your password.";
    if (viewer.mfaEnabled && !/^\d{6}$/.test(code.current)) errs.code = "Enter the 6-digit code.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await api.post<{ grant: ElevationGrantDTO }>("/api/admin/jit/grants", {
        permissions: perms,
        reason: reason.trim(),
        minutes,
        password: password.current,
        ...(viewer.mfaEnabled ? { code: code.current } : {}),
      });
      password.current = "";
      code.current = "";
      setFormKey((k) => k + 1);
      const active = grantToElevation(r.grant);
      if (active) {
        toast({ tone: "success", title: "Elevated access active", description: `Until ${new Date(active.until).toLocaleTimeString()}. Retry your action.` });
        setReason("");
        onActive(active);
        onClose();
      } else {
        onWaiting(r.grant);
      }
    } catch (err) {
      const f = fieldErrors(err);
      setErrors(Object.keys(f).length ? f : { form: errorMessage(err) });
      password.current = "";
      code.current = "";
      setFormKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  const footer = waiting ? (
    <Button variant="ghost" onClick={onClose}>Close</Button>
  ) : (
    <>
      <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
      <Button variant="primary" type="submit" form="elevation-form" loading={busy} disabled={!viewer.elevatable.length}>
        {viewer.jit.requireApproval ? "Request approval" : "Elevate"}
      </Button>
    </>
  );

  return (
    <Dialog
      open
      onClose={() => !busy && onClose()}
      title="Request elevated access"
      description="Privileged permissions are never standing. Request only what you need, for as short as possible. Everything you do while elevated is audited."
      footer={footer}
    >
      {waiting ? (
        <div role="status" className="flex flex-col gap-2 text-sm">
          <p className="text-fg">Waiting for another administrator to approve your request.</p>
          <p className="text-muted">Requested: {waiting.permissions.map((p) => PERMISSION_INFO[p].label).join(", ")} for {waiting.durationMinutes} minutes. This dialog updates automatically; requests expire after 15 minutes.</p>
        </div>
      ) : viewer.elevatable.length === 0 ? (
        <p className="text-sm text-muted">Your role doesn&apos;t include any privileged permissions. Ask an owner if you need one.</p>
      ) : (
        <form id="elevation-form" key={formKey} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {errors.form ? <p role="alert" className="text-sm text-danger">{errors.form}</p> : null}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-fg">Permissions</legend>
            {viewer.elevatable.map((p) => (
              <Checkbox
                key={p}
                id={`elev-${p}`}
                label={PERMISSION_INFO[p].label}
                description={PERMISSION_INFO[p].description}
                checked={perms.includes(p)}
                onChange={(e) => setPerms(e.target.checked ? [...perms, p] : perms.filter((x) => x !== p))}
              />
            ))}
            {errors.permissions ? <p className="text-xs font-medium text-danger">{errors.permissions}</p> : null}
          </fieldset>
          <FormField id="elev-reason" label="Reason" hint={`${reason.length}/300 — recorded in the audit log.`} error={errors.reason ?? null}>
            <Textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          <FormField id="elev-minutes" label="Duration (minutes)" hint={`5 to ${max} minutes.`} error={errors.minutes ?? null}>
            <Input type="number" min={5} max={max} value={minutes} onChange={(e) => setMinutes(Math.min(max, Math.max(5, Math.trunc(Number(e.target.value) || 5))))} className="max-w-32" />
          </FormField>
          <FormField id="elev-password" label="Current password" error={errors.password ?? null}>
            <PasswordInput autoComplete="current-password" onValueChange={(v) => (password.current = v)} />
          </FormField>
          {viewer.mfaEnabled ? (
            <FormField id="elev-code" label="Authenticator code" error={errors.code ?? null}>
              <OneTimeCodeInput onValueChange={(v) => (code.current = v)} className="max-w-40" />
            </FormField>
          ) : null}
        </form>
      )}
    </Dialog>
  );
}

function ApprovalsDialog({ open, onClose, items, reload }: { open: boolean; onClose: () => void; items: ElevationGrantDTO[]; reload: () => Promise<void> }) {
  const api = useAdminApi();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (open) void reload();
  }, [open, reload]);

  async function decide(g: ElevationGrantDTO, action: "approve" | "deny") {
    setBusy(g.id);
    try {
      await api.post(`/api/admin/jit/grants/${encodeURIComponent(g.id)}`, { action });
      toast({ tone: "success", title: action === "approve" ? `Approved access for ${g.user.name}` : `Denied ${g.user.name}'s request` });
      await reload();
    } catch (err) {
      toast({ tone: "error", title: "Couldn't record the decision", description: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Elevation requests" description="Approving needs your own users.manage elevation. You can't approve your own requests." footer={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      {items.length === 0 ? (
        <p className="text-sm text-muted">No requests are waiting.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((g) => (
            <li key={g.id} className="rounded-md border border-line p-3">
              <p className="text-sm font-medium text-fg">
                {g.user.name} <span className="font-normal text-muted">· {g.durationMinutes} min · {new Date(g.requestedAt).toLocaleTimeString()}</span>
              </p>
              <p className="mt-1 flex flex-wrap gap-1.5">
                {g.permissions.map((p) => (
                  <Badge key={p} tone="warning">{PERMISSION_INFO[p].label}</Badge>
                ))}
              </p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">{g.reason}</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="primary" loading={busy === g.id} onClick={() => decide(g, "approve")}>Approve</Button>
                <Button size="sm" variant="ghost" disabled={busy === g.id} onClick={() => decide(g, "deny")}>Deny</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function formatRemaining(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Banners under the admin header: active elevation (countdown + drop) and lockdown. */
export function SecurityBanners() {
  const { viewer } = useAdminSession();
  const { elevation, drop } = useElevation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!elevation) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [elevation]);
  const remaining = elevation ? new Date(elevation.until).getTime() - now : 0;
  return (
    <>
      {viewer.lockdown.enabled ? (
        <div role="alert" className="border-b border-danger/40 bg-danger-soft px-4 py-2 text-sm text-fg sm:px-6">
          <strong className="font-semibold">Lockdown is active.</strong> Admin changes are blocked except for security administrators with elevated access.
          {viewer.lockdown.reason ? <span className="text-muted"> Reason: {viewer.lockdown.reason}</span> : null}
        </div>
      ) : null}
      {elevation && remaining > 0 ? (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-warning/40 bg-warning/10 px-4 py-2 text-sm text-fg sm:px-6">
          <span>
            <strong className="font-semibold">Elevated access</strong>: {elevation.permissions.map((p) => PERMISSION_INFO[p].label).join(", ")}
          </span>
          <span className="tabular-nums text-muted" aria-label="Time remaining">{formatRemaining(remaining)} left</span>
          <Button size="sm" variant="secondary" className="ml-auto" onClick={() => void drop()}>Drop privileges</Button>
        </div>
      ) : null}
    </>
  );
}

/** Header controls: "Elevate" and the approvals queue. */
export function ElevationControls() {
  const { viewer } = useAdminSession();
  const { elevation, request, openApprovals, pendingApprovals } = useElevation();
  return (
    <div className="flex items-center gap-1">
      {viewer.permissions.includes("users.manage") ? (
        <button type="button" onClick={openApprovals} className="relative hidden h-9 items-center gap-1.5 rounded-sm px-2.5 text-sm text-muted hover:bg-raised hover:text-fg sm:flex">
          Approvals
          {pendingApprovals > 0 ? <Badge tone="warning">{pendingApprovals}</Badge> : null}
        </button>
      ) : null}
      {viewer.elevatable.length && !elevation ? (
        <button type="button" onClick={() => request(null)} className="h-9 rounded-sm px-2.5 text-sm text-muted hover:bg-raised hover:text-fg">
          Elevate
        </button>
      ) : null}
    </div>
  );
}
