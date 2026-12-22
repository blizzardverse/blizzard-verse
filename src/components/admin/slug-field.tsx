"use client";
import { useEffect, useState } from "react";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useAdminApi } from "./admin-session";

type SlugType = "game" | "category" | "tag" | "collection" | "page";

/** Slug input with a debounced, server-side duplicate check. */
export function SlugField({
  id,
  value,
  onChange,
  type,
  excludeId,
  error,
  prefix,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  type: SlugType;
  excludeId?: string | null;
  error?: string | null;
  prefix?: string;
  disabled?: boolean;
}) {
  const api = useAdminApi();
  const [status, setStatus] = useState<{ slug: string; state: "available" | "taken" | "invalid" | "error" } | null>(null);
  useEffect(() => {
    if (!value || disabled) return;
    let cancel = false;
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ slug: value, type });
      if (excludeId) qs.set("excludeId", excludeId);
      api
        .get<{ available: boolean; valid: boolean }>(`/api/admin/slug-check?${qs}`)
        .then((r) => {
          if (!cancel) setStatus({ slug: value, state: !r.valid ? "invalid" : r.available ? "available" : "taken" });
        })
        .catch(() => {
          if (!cancel) setStatus({ slug: value, state: "error" });
        });
    }, 350);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [api, value, type, excludeId, disabled]);
  const current = status && status.slug === value ? status.state : null;
  const liveError = current === "taken" ? "That slug is already in use." : current === "invalid" ? "Use lowercase letters, numbers and single hyphens." : null;
  const hint = (
    <span aria-live="polite">
      {prefix ? <span className="text-faint">{prefix}</span> : null}
      {prefix ? <span className="text-fg">{value || "…"}</span> : null}
      {current === "available" ? <span className="ml-2 text-success">Available</span> : null}
      {current === "error" ? <span className="ml-2 text-faint">Couldn&apos;t check availability</span> : null}
    </span>
  );
  return (
    <FormField id={id} label="Slug" hint={hint} error={error ?? liveError}>
      <Input value={value} onChange={(e) => onChange(e.target.value.toLowerCase())} maxLength={80} spellCheck={false} autoComplete="off" disabled={disabled} />
    </FormField>
  );
}
