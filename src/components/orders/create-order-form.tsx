"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { Button, Spinner } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { apiPost, fieldErrors } from "@/lib/api-client";

type ProviderValue = "google" | "microsoft";

const PROVIDERS: { value: ProviderValue; name: string; letter: string; note: string }[] = [
  { value: "google", name: "Google Workspace", letter: "G", note: "Gmail inboxes on your domain" },
  {
    value: "microsoft",
    name: "Microsoft 365",
    letter: "M",
    note: "Outlook / Exchange Online inboxes",
  },
];

/**
 * Idempotency: one key per *payload*. Re-submitting the same payload (double click, network
 * retry after a timeout) reuses the key, so the server returns the original order instead
 * of creating a second one. Changing any field after a submit starts a new key.
 */
export function CreateOrderForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [domain, setDomain] = useState("");
  const [provider, setProvider] = useState<ProviderValue>("google");
  const [count, setCount] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const lastAttempt = useRef<{ key: string; payload: string } | null>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setErrors({});

    const body = { domain, provider, mailboxCount: count };
    const payload = JSON.stringify(body);
    if (!lastAttempt.current || lastAttempt.current.payload !== payload) {
      lastAttempt.current = { key: crypto.randomUUID(), payload };
    }
    const key = lastAttempt.current.key;

    startTransition(async () => {
      const result = await apiPost<{ order: { id: string } }>("/api/orders", body, {
        "Idempotency-Key": key,
      });
      if (result.ok) {
        router.push(`/orders/${result.data.order.id}`);
        router.refresh();
        return;
      }
      const fields = fieldErrors(result.error);
      if (Object.keys(fields).length > 0) setErrors(fields);
      else setError(result.error.message);
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-10 lg:grid-cols-[1fr_300px]">
      <div className="flex flex-col gap-8">
        <Field
          label="Domain"
          htmlFor="domain"
          error={errors.domain}
          hint="The domain the mailboxes will be created on. You must own it."
        >
          <Input
            id="domain"
            name="domain"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="acme.com"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            aria-invalid={Boolean(errors.domain)}
            aria-describedby={errors.domain ? "domain-error" : undefined}
            className="font-mono"
            required
          />
        </Field>

        <fieldset>
          <legend className="mb-2 text-[12px] font-semibold tracking-[0.08em] text-ink-soft uppercase">
            Provider
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {PROVIDERS.map((p) => {
              const checked = provider === p.value;
              return (
                <label
                  key={p.value}
                  className={`relative flex cursor-pointer items-center gap-4 px-4 py-4 ring-1 transition-all ring-inset has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-airmail ${
                    checked
                      ? "bg-paper-raised shadow-[4px_4px_0_0_var(--ink)] ring-2 ring-ink"
                      : "bg-paper-raised/50 ring-rule-strong hover:bg-paper-raised"
                  }`}
                >
                  <input
                    type="radio"
                    name="provider"
                    value={p.value}
                    checked={checked}
                    onChange={() => setProvider(p.value)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={`grid size-10 place-items-center font-display text-2xl ${
                      checked ? "bg-ink text-paper-raised" : "bg-paper-sunken text-ink-soft"
                    }`}
                  >
                    {p.letter}
                  </span>
                  <span>
                    <span className="block text-[15px] font-medium">{p.name}</span>
                    <span className="block text-[12.5px] text-ink-faint">{p.note}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {errors.provider ? (
            <p className="mt-1.5 text-[13px] text-st-failed">{errors.provider}</p>
          ) : null}
        </fieldset>

        <Field
          label="Mailboxes"
          htmlFor="count"
          error={errors.mailboxCount}
          hint="Between 1 and 50 per order."
        >
          <div className="flex items-center gap-5">
            <input
              id="count"
              type="range"
              min={1}
              max={50}
              value={Number.isNaN(count) ? 1 : count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="h-1 flex-1 cursor-pointer accent-[var(--signal)]"
              aria-valuetext={`${count} mailboxes`}
            />
            <Input
              type="number"
              min={1}
              max={50}
              aria-label="Mailbox count"
              value={Number.isNaN(count) ? "" : count}
              onChange={(e) => setCount(e.target.valueAsNumber)}
              aria-invalid={Boolean(errors.mailboxCount)}
              className="w-20 text-center font-mono"
            />
          </div>
        </Field>
      </div>

      {/* Summary docket */}
      <aside className="h-fit border border-rule-strong bg-paper-raised">
        <div aria-hidden className="airmail h-1.5" />
        <div className="p-5">
          <p className="text-[10.5px] font-semibold tracking-[0.18em] text-ink-faint uppercase">
            Order docket
          </p>
          <dl className="mt-4 flex flex-col gap-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-faint">Domain</dt>
              <dd className="truncate font-mono text-ink">{domain.trim().toLowerCase() || "—"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-faint">Provider</dt>
              <dd className="text-ink">{PROVIDERS.find((p) => p.value === provider)?.name}</dd>
            </div>
            <div className="flex items-end justify-between gap-4 border-t border-dashed border-rule-strong pt-3">
              <dt className="text-ink-faint">Mailboxes</dt>
              <dd className="font-display text-3xl leading-none text-ink">
                {Number.isNaN(count) ? "—" : count}
              </dd>
            </div>
          </dl>

          <div aria-live="polite" className="mt-4 min-h-5">
            {error ? (
              <p role="alert" className="border-l-2 border-signal pl-3 text-[13px] text-st-failed">
                {error}
              </p>
            ) : null}
          </div>

          <Button type="submit" disabled={pending} className="mt-2 w-full">
            {pending ? <Spinner /> : null}
            {pending ? "Placing order…" : "Place order"}
          </Button>
          <p className="mt-3 text-[11.5px] leading-relaxed text-ink-faint">
            Safe to retry: submitting the same order twice never creates a duplicate.
          </p>
        </div>
      </aside>
    </form>
  );
}
