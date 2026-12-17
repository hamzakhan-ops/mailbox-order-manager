"use client";

import { Button } from "@/components/ui/button";

/** Last-resort boundary. Details stay in the server logs; only the digest is shown. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
      <p className="font-mono text-sm tracking-[0.3em] text-signal">UNDELIVERABLE</p>
      <h1 className="mt-4 font-display text-5xl tracking-tight">Something went wrong</h1>
      <p className="mt-4 max-w-md text-ink-soft">
        The request couldn’t be completed. Try again in a moment.
      </p>
      {error.digest ? (
        <p className="mt-2 font-mono text-[12px] text-ink-faint">ref {error.digest}</p>
      ) : null}
      <Button className="mt-10" onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
