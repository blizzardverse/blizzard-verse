"use client";
import { useEffect } from "react";
import { Lost } from "@/components/site/lost";

export default function PublicError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <Lost title="The snow hasn’t settled" text={`This page didn’t load properly. Try it again.${error.digest ? ` If it keeps happening, mention code ${error.digest}.` : ""}`}><button type="button" className="btn" onClick={() => reset()}>Try again</button></Lost>;
}
