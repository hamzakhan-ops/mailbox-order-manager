import Link from "next/link";
import { isAdmin, type Actor } from "@/server/domain/actor";
import { LogoutButton } from "./logout-button";
import { NavLink } from "./nav-link";

export function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className="group flex items-baseline gap-2.5">
      <span className="font-display text-[28px] leading-none tracking-tight text-ink italic">
        Dispatch
      </span>
      <span className="hidden text-[10.5px] font-semibold tracking-[0.18em] text-ink-faint uppercase sm:inline">
        Mailbox orders
      </span>
    </Link>
  );
}

export function AppHeader({ actor }: { actor: Actor }) {
  const admin = isAdmin(actor);
  return (
    <header className="sticky top-0 z-20 border-b border-rule bg-paper/90 backdrop-blur-sm">
      <div aria-hidden className="airmail h-1.5" />
      <div className="mx-auto flex max-w-6xl items-center gap-8 px-5 sm:px-8">
        <Brand href={admin ? "/admin/orders" : "/orders"} />
        <nav aria-label="Main" className="flex gap-6">
          {admin ? (
            <NavLink href="/admin/orders">All orders</NavLink>
          ) : (
            <>
              <NavLink href="/orders" exact>
                My orders
              </NavLink>
              <NavLink href="/orders/new">New order</NavLink>
            </>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <div className="hidden text-right sm:block">
            <p className="text-sm leading-tight font-medium text-ink">{actor.name}</p>
            <p className="font-mono text-[11px] leading-tight text-ink-faint">{actor.email}</p>
          </div>
          <span
            className={`rounded-sm px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.14em] uppercase ${
              admin
                ? "bg-ink text-paper-raised"
                : "bg-paper-sunken text-ink-soft ring-1 ring-rule-strong"
            }`}
          >
            {admin ? "Admin" : "Customer"}
          </span>
          <LogoutButton />
        </div>
      </div>
    </header>
  );
}
