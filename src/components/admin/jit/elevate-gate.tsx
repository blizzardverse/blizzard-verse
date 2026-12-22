"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { safeNavigate, safeRedirectPath } from "@/lib/security/safe-navigation";
import type { PrivilegedPermission } from "@/server/models/types";
import { PERMISSION_INFO } from "@/server/services/admin/constants";
import { useElevation } from "./elevation";

/** Shown when a page needs a privileged permission: opens the elevation dialog and returns to the page once elevated. */
export function ElevateGate({ permission, next }: { permission: PrivilegedPermission; next: string }) {
  const { elevation, request } = useElevation();
  const router = useRouter();
  const target = safeRedirectPath(next, "/admin/dashboard");
  const ok = Boolean(elevation?.permissions.includes(permission));
  const asked = useRef(false);

  useEffect(() => {
    if (ok && elevation && new Date(elevation.until).getTime() > Date.now()) safeNavigate(target, { router, replace: true });
    else if (!asked.current) {
      asked.current = true;
      request(permission);
    }
  }, [ok, elevation, target, router, request, permission]);

  return (
    <div className="mx-auto mt-10 max-w-lg rounded-md border border-line bg-surface p-8">
      <h1 className="text-xl font-semibold text-fg">Elevated access required</h1>
      <p className="mt-2 text-sm text-muted">
        This page needs “{PERMISSION_INFO[permission].label}”. Your role allows it, but privileged permissions are only active for a short, audited elevation that you request with a reason and
        re-authentication.
      </p>
      <Button variant="primary" className="mt-5" onClick={() => request(permission)}>Request elevation</Button>
    </div>
  );
}
