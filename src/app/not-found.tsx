import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
      <div aria-hidden className="airmail mb-12 h-1.5 w-40" />
      <p className="font-mono text-sm tracking-[0.3em] text-signal">404 · RETURN TO SENDER</p>
      <h1 className="mt-4 font-display text-6xl tracking-tight">Nothing at this address</h1>
      <p className="mt-4 max-w-md text-ink-soft">
        The page or order you’re looking for doesn’t exist, or isn’t yours to see.
      </p>
      <Link href="/" className={buttonClasses("primary", "md", "mt-10")}>
        Back to my orders
      </Link>
    </main>
  );
}
