"use client";

import { useState } from "react";
import { ApiClientError } from "@/lib/client/api";
import { useAdminApi } from "@/components/admin/admin-session";

/**
 * Shows the short IP hash; "Reveal" decrypts the IP server-side. The reveal
 * requires an active elevation for audit.read and is itself written to the
 * audit log. The IP is kept only in component state (never cached or stored).
 */
export function RevealIp({ id, ipHash, revealable }: { id: string; ipHash: string | null; revealable: boolean }) {
  const api = useAdminApi();
  const [ip, setIp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!ipHash) return <span aria-label="No IP recorded">—</span>;
  if (ip) {
    return (
      <span className="flex flex-col">
        <code className="text-xs text-fg">{ip}</code>
        <button type="button" className="text-left text-[0.6875rem] text-muted underline hover:text-frost" onClick={() => setIp(null)}>
          Hide
        </button>
      </span>
    );
  }
  const reveal = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ ip: string }>(`/api/admin/audit-logs/${encodeURIComponent(id)}/reveal`);
      setIp(res.ip);
    } catch (err) {
      if (err instanceof ApiClientError && err.fields.elevation === "required") setError("Elevation for audit.read required.");
      else setError(err instanceof Error ? err.message : "Couldn't reveal the IP.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="flex flex-col gap-0.5">
      <code className="text-xs text-faint" title="Keyed hash of the client IP (for correlation)">#{ipHash}</code>
      {revealable ? (
        <button
          type="button"
          onClick={reveal}
          disabled={busy}
          className="text-left text-[0.6875rem] text-muted underline hover:text-frost disabled:opacity-50"
          aria-label={`Reveal the IP address for entry ${id} (this action is audited)`}
        >
          {busy ? "Revealing…" : "Reveal (audited)"}
        </button>
      ) : null}
      {error ? (
        <span role="alert" className="text-[0.6875rem] text-danger">
          {error}
        </span>
      ) : null}
    </span>
  );
}
