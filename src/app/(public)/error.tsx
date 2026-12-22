"use client";
import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonClasses } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Container } from "@/components/public/container";

export default function PublicError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  return (
    <Container className="py-16">
      <ErrorState
        as="h1"
        title="This page didn't load"
        description={
          <>
            Something went wrong while loading it. Try again, or head back to the homepage.
            {digest ? <span className="mt-2 block text-xs text-muted">Reference: {digest}</span> : null}
          </>
        }
        action={
          <>
            <Button variant="primary" icon="restart" onClick={() => retry()}>
              Try again
            </Button>
            <Link href="/" className={buttonClasses("quiet")}>
              Go to homepage
            </Link>
          </>
        }
      />
    </Container>
  );
}
