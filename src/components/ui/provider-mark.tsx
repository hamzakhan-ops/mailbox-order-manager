import type { Provider } from "@/generated/prisma/enums";

/** Neutral letter marks: no third-party logos or brand colours. */
const PROVIDERS: Record<Provider, { name: string; short: string; letter: string }> = {
  GOOGLE: { name: "Google Workspace", short: "Google", letter: "G" },
  MICROSOFT: { name: "Microsoft 365", short: "Microsoft", letter: "M" },
};

export function providerName(provider: Provider): string {
  return PROVIDERS[provider].name;
}

export function ProviderMark({ provider, full = false }: { provider: Provider; full?: boolean }) {
  const p = PROVIDERS[provider];
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
      <span
        aria-hidden
        className="grid size-6 place-items-center rounded-[5px] border border-rule-strong bg-paper-raised font-display text-[15px] leading-none text-ink"
      >
        {p.letter}
      </span>
      {full ? p.name : p.short}
    </span>
  );
}
