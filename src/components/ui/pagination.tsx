import Link from "next/link";

/** Server-rendered pagination; keeps the current filters in the URL. */
export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  basePath,
  params,
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  const href = (p: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
    if (p > 1) qs.set("page", String(p));
    const s = qs.toString();
    return s ? `${basePath}?${s}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  const link = (p: number, label: string, disabled: boolean, rel?: string) =>
    disabled ? (
      <span className="px-3 py-1.5 text-ink-faint/50" aria-disabled>
        {label}
      </span>
    ) : (
      <Link
        href={href(p)}
        rel={rel}
        className="px-3 py-1.5 text-ink-soft transition-colors hover:bg-paper-sunken hover:text-ink"
      >
        {label}
      </Link>
    );

  return (
    <nav aria-label="Pagination" className="mt-5 flex items-center justify-between text-[13px]">
      <p className="text-ink-faint">
        <span className="font-mono text-ink">{from}</span>–
        <span className="font-mono text-ink">{to}</span> of{" "}
        <span className="font-mono text-ink">{total}</span>
      </p>
      <div className="flex items-center gap-1">
        {link(page - 1, "← Prev", page <= 1, "prev")}
        <span className="px-2 font-mono text-ink-soft">
          {page} / {totalPages}
        </span>
        {link(page + 1, "Next →", page >= totalPages, "next")}
      </div>
    </nav>
  );
}
