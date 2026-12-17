"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button, Spinner } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { apiPost, fieldErrors } from "@/lib/api-client";

export function LoginForm({ demoAccounts }: { demoAccounts: { email: string; role: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setErrors({});
    startTransition(async () => {
      const result = await apiPost<{ user: { role: string } }>("/api/auth/login", {
        email,
        password,
      });
      if (result.ok) {
        router.replace(result.data.user.role === "ADMIN" ? "/admin/orders" : "/orders");
        router.refresh();
        return;
      }
      const fields = fieldErrors(result.error);
      if (Object.keys(fields).length > 0) setErrors(fields);
      else setError(result.error.message);
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <Field label="Email" htmlFor="email" error={errors.email}>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "email-error" : undefined}
          placeholder="you@company.com"
        />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password}>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? "password-error" : undefined}
        />
      </Field>

      <div aria-live="polite" className="min-h-5">
        {error ? (
          <p role="alert" className="border-l-2 border-signal pl-3 text-sm text-st-failed">
            {error}
          </p>
        ) : null}
      </div>

      <Button type="submit" disabled={pending} className="w-full">
        {pending ? <Spinner /> : null}
        {pending ? "Signing in…" : "Sign in"}
      </Button>

      {demoAccounts.length > 0 ? (
        <div className="mt-4 border-t border-dashed border-rule-strong pt-5">
          <p className="mb-3 text-[11px] font-semibold tracking-[0.16em] text-ink-faint uppercase">
            Demo accounts · password <span className="font-mono normal-case">Password123!</span>
          </p>
          <ul className="flex flex-col gap-1.5">
            {demoAccounts.map((a) => (
              <li key={a.email}>
                <button
                  type="button"
                  onClick={() => {
                    setEmail(a.email);
                    setPassword("Password123!");
                  }}
                  className="group flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-paper-sunken"
                >
                  <span className="font-mono text-[13px] text-ink-soft group-hover:text-ink">
                    {a.email}
                  </span>
                  <span className="text-[11px] tracking-wider text-ink-faint uppercase">
                    {a.role}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}
