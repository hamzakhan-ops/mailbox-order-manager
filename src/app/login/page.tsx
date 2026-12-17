import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { isAdmin } from "@/server/domain/actor";
import { getCurrentActor } from "@/server/http/current-actor";

export const metadata: Metadata = { title: "Sign in" };

// Seeded accounts, shown only outside production so reviewers can sign in quickly.
const DEMO_ACCOUNTS =
  process.env.NODE_ENV === "production"
    ? []
    : [
        { email: "alice@acme.test", role: "Customer" },
        { email: "bob@globex.test", role: "Customer" },
        { email: "admin@mailbox.test", role: "Admin" },
      ];

export default async function LoginPage() {
  // The session is validated here (not in the proxy), so a stale cookie can't cause a loop.
  const actor = await getCurrentActor();
  if (actor) redirect(isAdmin(actor) ? "/admin/orders" : "/orders");

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-ink text-paper lg:flex lg:flex-col">
        <div aria-hidden className="airmail h-2.5" />
        <div className="flex flex-1 flex-col justify-between p-14">
          <p className="font-display text-3xl italic">Dispatch</p>

          <div className="max-w-md">
            <p className="mb-6 text-[11px] font-semibold tracking-[0.22em] text-signal uppercase">
              Mailbox order manager
            </p>
            <h1 className="font-display text-[64px] leading-[0.95] tracking-tight">
              Every inbox, <em className="text-signal">warmed</em> and accounted for.
            </h1>
            <p className="mt-8 max-w-sm text-[15px] leading-relaxed text-paper/60">
              Order pre-warmed Google Workspace and Microsoft 365 mailboxes, watch each one
              provision, and keep a stamped record of every change.
            </p>
          </div>

          {/* decorative postmark */}
          <div aria-hidden className="flex items-center gap-5 text-paper/35">
            <div className="grid size-20 place-items-center rounded-full border-2 border-dashed border-current">
              <span className="font-mono text-[10px] leading-tight tracking-widest">
                PRE
                <br />
                WARM
              </span>
            </div>
            <div className="h-px flex-1 bg-[repeating-linear-gradient(90deg,currentColor_0_8px,transparent_8px_14px)]" />
          </div>
        </div>
      </aside>

      <main className="flex flex-col">
        <div aria-hidden className="airmail h-1.5 lg:hidden" />
        <div className="flex flex-1 items-center justify-center px-6 py-16">
          <div className="reveal w-full max-w-sm">
            <p className="font-display mb-10 text-3xl italic lg:hidden">Dispatch</p>
            <h2 className="font-display text-4xl tracking-tight">Sign in</h2>
            <p className="mt-2 mb-10 text-sm text-ink-faint">
              Use your company account to continue.
            </p>
            <LoginForm demoAccounts={DEMO_ACCOUNTS} />
          </div>
        </div>
      </main>
    </div>
  );
}
