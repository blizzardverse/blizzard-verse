"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { OneTimeCodeInput, PasswordInput } from "@/components/ui/sensitive";
import { ApiClientError, apiFetch } from "@/lib/client/api";
import { safeNavigate, safeRedirectPath } from "@/lib/security/safe-navigation";

function authError(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) {
    if (err.status === 429) {
      const s = err.retryAfterSeconds;
      return s ? `Too many attempts. Try again in ${s < 60 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`}.` : "Too many attempts. Please wait and try again.";
    }
    if (err.status === 0) return err.message;
    if (err.status >= 500) return "The server couldn't complete sign-in. Try again shortly.";
    if (err.code === "csrf_failed") return "Your request was blocked for security reasons. Reload the page and try again.";
  }
  return fallback;
}

function FormAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-sm border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-fg">
      {message}
    </p>
  );
}

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [email, setEmail] = useState("");
  // Secrets stay out of React state and the DOM value attribute (uncontrolled masked inputs).
  const password = useRef("");
  const code = useRef("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [recovery, setRecovery] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function done() {
    safeNavigate(safeRedirectPath(next, "/admin/dashboard"), { router, replace: true });
    router.refresh();
  }
  function resetSecrets() {
    password.current = "";
    code.current = "";
    setRecovery("");
    setFormKey((k) => k + 1);
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password.current) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ mfaRequired: boolean }>("/api/auth/login", { method: "POST", json: { email: email.trim(), password: password.current } });
      resetSecrets();
      if (res.mfaRequired) {
        setStep("mfa");
        setBusy(false);
      } else done();
    } catch (err) {
      // Never reveal whether the email exists or which part was wrong.
      setError(authError(err, "Invalid email or password."));
      resetSecrets();
      setBusy(false);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    const c = code.current.replace(/\s+/g, "");
    const rc = recovery.replace(/[\s-]+/g, "");
    if (useRecovery ? rc.length !== 10 : !/^\d{6}$/.test(c)) {
      setError(useRecovery ? "Enter one of your 10-character recovery codes." : "Enter the 6-digit code from your authenticator app.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/auth/mfa", { method: "POST", json: useRecovery ? { recoveryCode: rc } : { code: c } });
      resetSecrets();
      done();
    } catch (err) {
      resetSecrets();
      if (err instanceof ApiClientError && err.status === 401 && /sign in again/i.test(err.message)) {
        setStep("password");
        setError(err.message);
      } else if (err instanceof ApiClientError && err.status === 401) {
        setError(err.message || "That code didn't work.");
      } else setError(authError(err, "That code didn't work. Check the time on your device and try again."));
      setBusy(false);
    }
  }

  if (step === "mfa") {
    return (
      <form key={formKey} onSubmit={submitCode} className="flex flex-col gap-4" noValidate>
        <div>
          <h1 className="text-xl font-semibold text-fg">Two-step verification</h1>
          <p className="mt-1 text-sm text-muted">{useRecovery ? "Enter one of your single-use recovery codes." : "Enter the 6-digit code from your authenticator app."}</p>
        </div>
        <FormAlert message={error} />
        {useRecovery ? (
          <FormField id="mfa-recovery" label="Recovery code">
            <Input value={recovery} onChange={(e) => setRecovery(e.target.value.toUpperCase())} autoComplete="off" spellCheck={false} autoCapitalize="characters" maxLength={16} autoFocus className="font-mono tracking-widest" />
          </FormField>
        ) : (
          <FormField id="mfa-code" label="Authentication code">
            <OneTimeCodeInput onValueChange={(v) => (code.current = v)} autoFocus className="text-center text-lg" />
          </FormField>
        )}
        <button
          type="button"
          className="self-start text-sm text-muted underline-offset-4 hover:text-fg hover:underline"
          onClick={() => {
            setUseRecovery((v) => !v);
            resetSecrets();
            setError(null);
          }}
        >
          {useRecovery ? "Use your authenticator app instead" : "Lost your device? Use a recovery code"}
        </button>
        <Button type="submit" variant="primary" loading={busy}>
          Verify and sign in
        </Button>
        <button
          type="button"
          className="text-sm text-muted underline-offset-4 hover:text-fg hover:underline"
          onClick={() => {
            setStep("password");
            resetSecrets();
            setError(null);
          }}
        >
          Use a different account
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={submitPassword} className="flex flex-col gap-4" noValidate>
      <div>
        <h1 className="text-xl font-semibold text-fg">Sign in</h1>
        <p className="mt-1 text-sm text-muted">Admin access for BlizzardVerse staff.</p>
      </div>
      <FormAlert message={error} />
      <FormField id="login-email" label="Email">
        <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </FormField>
      <FormField id="login-password" label="Password">
        <PasswordInput key={formKey} autoComplete="current-password" onValueChange={(v) => (password.current = v)} required />
      </FormField>
      <Button type="submit" variant="primary" loading={busy}>
        Sign in
      </Button>
      <Link href="/admin/forgot-password" className="text-center text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
        Forgot your password?
      </Link>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/auth/password-reset/request", { method: "POST", json: { email: email.trim() } });
      setSent(true);
    } catch (err) {
      setError(authError(err, "We couldn't send the request. Try again shortly."));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-3" role="status">
        <h1 className="text-xl font-semibold text-fg">Check your email</h1>
        <p className="text-sm text-muted">If an admin account exists for that address, a reset link is on its way. The link expires soon and can be used once.</p>
        <Link href="/admin/login" className="text-sm text-frost underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div>
        <h1 className="text-xl font-semibold text-fg">Reset your password</h1>
        <p className="mt-1 text-sm text-muted">Enter your admin email and we&apos;ll send a reset link.</p>
      </div>
      <FormAlert message={error} />
      <FormField id="forgot-email" label="Email">
        <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
      </FormField>
      <Button type="submit" variant="primary" loading={busy}>
        Send reset link
      </Button>
      <Link href="/admin/login" className="text-center text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}

/** Reads the token from the URL fragment (#token=…) or query (?token=…), then clears it from the address bar. */
export function ResetPasswordForm({ queryToken }: { queryToken: string | null }) {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(queryToken);
  const [checked, setChecked] = useState(false);
  const pw = useRef("");
  const pw2 = useRef("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const fromHash = hash.get("token");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL fragment (client-only)
    if (fromHash) setToken(fromHash);
    setChecked(true);
    if (fromHash || queryToken) window.history.replaceState(null, "", "/admin/reset-password");
  }, [queryToken]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFieldError(null);
    setError(null);
    const password = pw.current;
    if (password.length < 12) return setFieldError("Use at least 12 characters.");
    if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) return setFieldError("Include upper and lower case letters and a number.");
    if (password !== pw2.current) return setFieldError("The passwords don't match.");
    setBusy(true);
    try {
      await apiFetch("/api/auth/password-reset/confirm", { method: "POST", json: { token, password } });
      setDone(true);
      pw.current = "";
      pw2.current = "";
      setTimeout(() => safeNavigate("/admin/login", { router, replace: true }), 2500);
    } catch (err) {
      if (err instanceof ApiClientError && err.fields.password) setFieldError(err.fields.password);
      else setError(authError(err, "This reset link is invalid or has expired. Request a new one."));
    } finally {
      setBusy(false);
    }
  }

  if (!checked) return <div className="skeleton h-48 rounded-md" aria-hidden />;
  if (!token) {
    return (
      <div className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold text-fg">Reset link missing</h1>
        <p className="text-sm text-muted">Open the link from your email again, or request a new one.</p>
        <Link href="/admin/forgot-password" className="text-sm text-frost underline-offset-4 hover:underline">
          Request a new link
        </Link>
      </div>
    );
  }
  if (done) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <h1 className="text-xl font-semibold text-fg">Password updated</h1>
        <p className="text-sm text-muted">All existing sessions were signed out. Redirecting you to sign in…</p>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <div>
        <h1 className="text-xl font-semibold text-fg">Choose a new password</h1>
        <p className="mt-1 text-sm text-muted">At least 12 characters with upper and lower case letters and a number. Common or breached passwords, your email, the site name and your recent passwords are refused.</p>
      </div>
      <FormAlert message={error} />
      <FormField id="reset-password" label="New password" error={fieldError}>
        <PasswordInput autoComplete="new-password" onValueChange={(v) => (pw.current = v)} required autoFocus />
      </FormField>
      <FormField id="reset-confirm" label="Confirm new password">
        <PasswordInput autoComplete="new-password" onValueChange={(v) => (pw2.current = v)} required />
      </FormField>
      <Button type="submit" variant="primary" loading={busy}>
        Update password
      </Button>
    </form>
  );
}
