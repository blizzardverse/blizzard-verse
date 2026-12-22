"use client";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";

/** Admin error boundary: no stack traces, offer a retry. */
export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("admin_render_error", error.digest ?? "");
  }, [error]);
  return (
    <ErrorState
      title="This admin page failed to load"
      description={<>Something went wrong on the server. Try again; if it keeps happening, check the server logs{error.digest ? ` (reference ${error.digest})` : ""}.</>}
      action={<Button variant="secondary" onClick={reset}>Try again</Button>}
    />
  );
}
