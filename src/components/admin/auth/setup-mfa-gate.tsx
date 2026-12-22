"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { logoutCleanup } from "@/lib/security/logout";
import { safeNavigate } from "@/lib/security/safe-navigation";
import { errorMessage, useAdminApi } from "../admin-session";
import { MfaEnroll } from "./mfa-enroll";

/** Mandatory MFA enrollment for restricted sessions (every other admin page/API is blocked until done). */
export function SetupMfaGate({ name }: { name: string }) {
  const api = useAdminApi();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    try {
      await api.post("/api/auth/logout");
    } catch (err) {
      setError(errorMessage(err));
      return;
    }
    logoutCleanup();
    safeNavigate("/admin/login", { router, replace: true });
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-fg">Set up two-step verification</h1>
        <p className="mt-1 text-sm text-muted">Hi {name}. Every admin account must use an authenticator app before using the admin panel.</p>
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <MfaEnroll
        onEnabled={() => {
          safeNavigate("/admin/dashboard", { router, replace: true });
          router.refresh();
        }}
      />
      <button type="button" onClick={signOut} className="self-start text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
        Sign out
      </button>
    </div>
  );
}
