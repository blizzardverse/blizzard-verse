"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { OneTimeCodeInput, SecretReveal } from "@/components/ui/sensitive";
import { errorMessage, fieldErrors, useAdminApi } from "../admin-session";

/** Recovery codes, shown once: each masked until revealed (E's SecretReveal), copy/print without storing. */
export function RecoveryCodesView({ codes, onDone, doneLabel = "I've saved my recovery codes" }: { codes: string[]; onDone: () => void; doneLabel?: string }) {
  const [ack, setAck] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-fg">
        <strong>Save these recovery codes now.</strong> Each works once if you lose your authenticator. They won&apos;t be shown again.
      </p>
      <ol className="grid gap-1 sm:grid-cols-2" aria-label="Recovery codes">
        {codes.map((c, i) => (
          <li key={c}>
            <SecretReveal secret={c} label={`Recovery code ${i + 1}`} />
          </li>
        ))}
      </ol>
      <label className="flex items-center gap-2 text-sm text-fg">
        <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="size-4 accent-[var(--color-frost)]" />
        I stored them somewhere safe (password manager or printed).
      </label>
      <Button variant="primary" className="self-start" disabled={!ack} onClick={onDone}>
        {doneLabel}
      </Button>
    </div>
  );
}

/** TOTP enrollment: start → add the key to the app → confirm a code → recovery codes. */
export function MfaEnroll({ onEnabled, onCancel }: { onEnabled: () => void; onCancel?: () => void }) {
  const api = useAdminApi();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const code = useRef("");
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setSetup(await api.post<{ secret: string; otpauthUrl: string }>("/api/auth/mfa/setup"));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function enable(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.current)) return setError("Enter the 6-digit code from your app.");
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ recoveryCodes: string[] }>("/api/auth/mfa/enable", { code: code.current });
      setSetup(null);
      setCodes(r.recoveryCodes);
    } catch (err) {
      setError(fieldErrors(err).code ?? errorMessage(err));
      code.current = "";
      setFormKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  }

  if (codes) return <RecoveryCodesView codes={codes} onDone={onEnabled} />;

  if (!setup) {
    return (
      <div className="flex flex-col gap-3">
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <Button variant="primary" size="sm" className="self-start" loading={busy} onClick={start}>Set up two-step verification</Button>
      </div>
    );
  }

  return (
    <form key={formKey} onSubmit={enable} noValidate className="flex max-w-lg flex-col gap-4">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
        <li>Open your authenticator app (1Password, Google Authenticator, Authy…) and add an account.</li>
        <li>
          Enter this secret key manually:
          <SecretReveal secret={setup.secret.replace(/(.{4})/g, "$1 ").trim()} label="Authenticator secret key" className="mt-1" />
        </li>
        <li>
          Or paste this setup URI into an authenticator that accepts otpauth links (it contains the secret too):
          <SecretReveal secret={setup.otpauthUrl} label="otpauth setup URI" className="mt-1" />
        </li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <FormField id="mfa-code-enable" label="Verification code">
        <OneTimeCodeInput onValueChange={(v) => (code.current = v)} className="max-w-40" />
      </FormField>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={busy}>Turn on</Button>
        {onCancel ? <Button variant="ghost" onClick={() => { setSetup(null); onCancel(); }}>Cancel</Button> : null}
      </div>
    </form>
  );
}
