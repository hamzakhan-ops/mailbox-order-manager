import type { Metadata } from "next";
import Link from "next/link";
import { CreateOrderForm } from "@/components/orders/create-order-form";
import { PageHeader } from "@/components/ui/page-header";
import { requirePageCustomer } from "@/server/http/current-actor";

export const metadata: Metadata = { title: "New order" };

export default async function NewOrderPage() {
  await requirePageCustomer();
  return (
    <>
      <Link href="/orders" className="text-[13px] text-ink-faint transition-colors hover:text-ink">
        ← Back to orders
      </Link>
      <div className="mt-6">
        <PageHeader
          eyebrow="New order"
          title="Order mailboxes"
          description="Pick a domain and a provider. Each mailbox is provisioned in the background; you can follow every one of them live."
        />
      </div>
      <CreateOrderForm />
    </>
  );
}
