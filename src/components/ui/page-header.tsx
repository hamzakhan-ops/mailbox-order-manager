import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="reveal mb-10 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
      <div>
        <p className="mb-2 text-[11px] font-semibold tracking-[0.2em] text-signal uppercase">
          {eyebrow}
        </p>
        <h1 className="font-display text-5xl leading-none tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-3 max-w-xl text-[15px] text-ink-soft">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-3">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center border border-dashed border-rule-strong bg-paper-raised/60 px-6 py-16 text-center">
      <div
        aria-hidden
        className="mb-5 grid size-14 place-items-center rounded-full border-2 border-dashed border-rule-strong font-display text-2xl text-ink-faint italic"
      >
        @
      </div>
      <p className="font-display text-2xl">{title}</p>
      {children ? <div className="mt-2 text-sm text-ink-soft">{children}</div> : null}
    </div>
  );
}
