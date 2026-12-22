"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { OneTimeCodeInput, PasswordInput } from "@/components/ui/sensitive";
import { useToast } from "@/components/ui/toast";
import { errorMessage, fieldErrors, useAdminApi, useAdminSession } from "../admin-session";
import { MfaEnroll, RecoveryCodesView } from "../auth/mfa-enroll";
import { ConfirmDialog } from "../client-kit";
import { Notice, Panel } from "../ui";

/** Values of uncontrolled masked inputs live in refs (never in the DOM value attribute or React state). */
function useSecretFields<K extends string>(keys: readonly K[]) {
  const vals = useRef<Record<string, string>>({});
  const [formKey, setFormKey] = useState(0);
  return {
    get: (k: K) => vals.current[k] ?? "",
    set: (k: K) => (v: string) => {
      vals.current[k] = v;
    },
    clear: () => {
      for (const k of keys) vals.current[k] = "";
      setFormKey((n) => n + 1);
    },
    formKey,
  };
}

function ChangePassword() {
  const api = useAdminApi();
  const { setCsrfToken } = useAdminSession();
  const toast = useToast();
  const router = useRouter();
  const f = useSecretFields(["current", "next", "confirm"] as const);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const current = f.get("current");
    const next = f.get("next");
    const errs: Record<string, string> = {};
    if (!current) errs.current = "Enter your current password.";
    if (next.length < 12 || !/[a-z]/.test(next) || !/[A-Z]/.test(next) || !/\d/.test(next)) errs.next = "Use at least 12 characters with upper and lower case letters and a number.";
    if (next !== f.get("confirm")) errs.confirm = "The passwords don't match.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await api.post<{ ok: boolean; csrfToken?: string }>("/api/auth/password/change", { current, next });
      // The session was rotated: use the new CSRF token for every later request.
      if (r.csrfToken) setCsrfToken(r.csrfToken);
      toast({ tone: "success", title: "Password changed", description: "Other sessions were signed out." });
      f.clear();
      router.refresh();
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors({ current: fe.current ?? "", next: fe.next ?? "", ...(Object.keys(fe).length ? {} : { form: errorMessage(err) }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Change password">
      <form key={f.formKey} onSubmit={submit} noValidate className="flex max-w-md flex-col gap-4">
        {errors.form ? <p role="alert" className="text-sm text-danger">{errors.form}</p> : null}
        <FormField id="pw-current" label="Current password" error={errors.current || null}>
          <PasswordInput autoComplete="current-password" onValueChange={f.set("current")} />
        </FormField>
        <FormField
          id="pw-next"
          label="New password"
          hint="At least 12 characters with upper and lower case letters and a number. Common or breached passwords, your name/email, the site name and your last 5 passwords are refused."
          error={errors.next || null}
        >
          <PasswordInput autoComplete="new-password" onValueChange={f.set("next")} />
        </FormField>
        <FormField id="pw-confirm" label="Confirm new password" error={errors.confirm || null}>
          <PasswordInput autoComplete="new-password" onValueChange={f.set("confirm")} />
        </FormField>
        <Button type="submit" variant="primary" className="self-start" loading={busy}>Change password</Button>
      </form>
    </Panel>
  );
}

function StepUpFields({ f, errors, idPrefix }: { f: ReturnType<typeof useSecretFields<"password" | "code">>; errors: Record<string, string>; idPrefix: string }) {
  return (
    <div key={f.formKey} className="flex flex-col gap-4">
      <FormField id={`${idPrefix}-pw`} label="Current password" error={errors.password ?? null}>
        <PasswordInput autoComplete="current-password" onValueChange={f.set("password")} />
      </FormField>
      <FormField id={`${idPrefix}-code`} label="Authenticator code" error={errors.code ?? null}>
        <OneTimeCodeInput onValueChange={f.set("code")} className="max-w-40" />
      </FormField>
    </div>
  );
}

function Mfa({ recoveryRemaining, mfaRequired }: { recoveryRemaining: number | null; mfaRequired: boolean }) {
  const api = useAdminApi();
  const toast = useToast();
  const router = useRouter();
  const { viewer } = useAdminSession();
  const [enrolling, setEnrolling] = useState(false);
  const [dialog, setDialog] = useState<"disable" | "regenerate" | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const f = useSecretFields(["password", "code"] as const);

  function open(which: "disable" | "regenerate") {
    f.clear();
    setErrors({});
    setDialog(which);
  }

  async function stepUp(path: string): Promise<{ recoveryCodes?: string[] } | null> {
    try {
      return await api.post<{ recoveryCodes?: string[] }>(path, { password: f.get("password"), code: f.get("code") });
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(Object.keys(fe).length ? fe : { password: errorMessage(err) });
      f.clear();
      return null;
    }
  }

  return (
    <Panel title="Two-step verification (TOTP)" actions={viewer.mfaEnabled ? <Badge tone="success">On</Badge> : <Badge tone="warning">Off</Badge>}>
      {codes ? (
        <RecoveryCodesView codes={codes} doneLabel="Done" onDone={() => { setCodes(null); router.refresh(); }} />
      ) : viewer.mfaEnabled ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">Sign-in and elevated access require a code from your authenticator app.</p>
          <p className="text-sm text-muted">
            Recovery codes left: <strong className="text-fg">{recoveryRemaining ?? "—"}</strong>
            {recoveryRemaining !== null && recoveryRemaining <= 3 ? " — generate new ones soon." : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => open("regenerate")}>Generate new recovery codes</Button>
            {!mfaRequired ? <Button variant="danger" size="sm" onClick={() => open("disable")}>Turn off</Button> : null}
          </div>
          {mfaRequired ? <p className="text-xs text-faint">Two-step verification is required for every admin and can&apos;t be turned off.</p> : null}
          <ConfirmDialog
            open={dialog !== null}
            onClose={() => setDialog(null)}
            tone={dialog === "disable" ? "danger" : "primary"}
            title={dialog === "disable" ? "Turn off two-step verification?" : "Generate new recovery codes?"}
            description={dialog === "disable" ? "Your account will be protected by your password only." : "Your current recovery codes stop working immediately."}
            confirmLabel={dialog === "disable" ? "Turn off" : "Generate"}
            onConfirm={async () => {
              const which = dialog;
              const r = await stepUp(which === "disable" ? "/api/auth/mfa/disable" : "/api/auth/mfa/recovery-codes");
              if (!r) return false;
              f.clear();
              if (which === "disable") {
                toast({ tone: "success", title: "Two-step verification turned off" });
                router.refresh();
              } else if (r.recoveryCodes) setCodes(r.recoveryCodes);
            }}
          >
            <StepUpFields f={f} errors={errors} idPrefix={`mfa-${dialog ?? "x"}`} />
          </ConfirmDialog>
        </div>
      ) : enrolling ? (
        <MfaEnroll onEnabled={() => { setEnrolling(false); toast({ tone: "success", title: "Two-step verification is on" }); router.refresh(); }} onCancel={() => setEnrolling(false)} />
      ) : (
        <div className="flex flex-col gap-3">
          <Notice tone="warning">Strongly recommended for every admin: a stolen password alone won&apos;t be enough to sign in.</Notice>
          <Button variant="primary" size="sm" className="self-start" onClick={() => setEnrolling(true)}>Set up two-step verification</Button>
        </div>
      )}
    </Panel>
  );
}

function Sessions({ sessionCount }: { sessionCount: number | null }) {
  const api = useAdminApi();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Panel title="Sessions">
      <p className="text-sm text-muted">
        {sessionCount === null ? "Active session count unavailable." : `You're signed in on ${sessionCount} device${sessionCount === 1 ? "" : "s"} (including this one).`}
      </p>
      <p className="mt-1 text-xs text-faint">Sessions end after 30 minutes of inactivity or 8 hours in total, and are bound to this browser.</p>
      <Button size="sm" variant="secondary" className="mt-3" disabled={sessionCount !== null && sessionCount <= 1} onClick={() => setOpen(true)}>Sign out other sessions</Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        tone="primary"
        title="Sign out everywhere else?"
        description="Every other browser signed in to your account will be signed out. This session stays active."
        confirmLabel="Sign out others"
        onConfirm={async () => {
          try {
            const r = await api.del<{ revoked: number }>("/api/admin/account/sessions");
            toast({ tone: "success", title: `Signed out ${r.revoked} other session${r.revoked === 1 ? "" : "s"}` });
            router.refresh();
          } catch (err) {
            toast({ tone: "error", title: "Couldn't sign out other sessions", description: errorMessage(err) });
            return false;
          }
        }}
      />
    </Panel>
  );
}

export function AccountSecurity({ sessionCount, recoveryRemaining = null, mfaRequired = false }: { sessionCount: number | null; recoveryRemaining?: number | null; mfaRequired?: boolean }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <ChangePassword />
      <div className="flex flex-col gap-5">
        <Mfa recoveryRemaining={recoveryRemaining} mfaRequired={mfaRequired} />
        <Sessions sessionCount={sessionCount} />
      </div>
    </div>
  );
}
