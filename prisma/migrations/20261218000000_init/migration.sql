-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CUSTOMER', 'ADMIN');

-- CreateEnum
CREATE TYPE "Provider" AS ENUM ('GOOGLE', 'MICROSOFT');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED');

-- CreateEnum
CREATE TYPE "MailboxStatus" AS ENUM ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'WORKER', 'SYSTEM');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'CUSTOMER',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "user_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "domain" VARCHAR(253) NOT NULL,
    "provider" "Provider" NOT NULL,
    "mailbox_count" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "idempotency_key" VARCHAR(255) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "locked_by" VARCHAR(100),
    "lease_expires_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mailboxes" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "address" VARCHAR(320) NOT NULL,
    "status" "MailboxStatus" NOT NULL DEFAULT 'PENDING',
    "external_id" VARCHAR(255),
    "error" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mailboxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_audit_logs" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "from_status" "OrderStatus",
    "to_status" "OrderStatus" NOT NULL,
    "actor_type" "ActorType" NOT NULL,
    "actor_user_id" UUID,
    "worker_id" VARCHAR(100),
    "reason" VARCHAR(500) NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- CreateIndex
CREATE INDEX "orders_provider_created_at_idx" ON "orders"("provider", "created_at");

-- CreateIndex
CREATE INDEX "orders_user_id_created_at_idx" ON "orders"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_status_lease_expires_at_idx" ON "orders"("status", "lease_expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_user_id_idempotency_key_key" ON "orders"("user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "mailboxes_order_id_status_idx" ON "mailboxes"("order_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "mailboxes_order_id_address_key" ON "mailboxes"("order_id", "address");

-- CreateIndex
CREATE INDEX "order_audit_logs_order_id_created_at_idx" ON "order_audit_logs"("order_id", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_audit_logs" ADD CONSTRAINT "order_audit_logs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_audit_logs" ADD CONSTRAINT "order_audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written: invariants Prisma cannot express. The application validates
-- these too; the database is the last line of defence.
-- ---------------------------------------------------------------------------

-- An order holds 1..50 mailboxes.
ALTER TABLE "orders" ADD CONSTRAINT "orders_mailbox_count_range"
  CHECK ("mailbox_count" BETWEEN 1 AND 50);

-- Domains are stored normalised (lower case) so idempotency hashing and filters are stable.
ALTER TABLE "orders" ADD CONSTRAINT "orders_domain_lowercase"
  CHECK ("domain" = lower("domain"));

ALTER TABLE "orders" ADD CONSTRAINT "orders_attempt_non_negative"
  CHECK ("attempt" >= 0);

-- Lease invariant: an order holds a worker lease if and only if it is PROVISIONING.
-- Any code path that leaves PROVISIONING without clearing the lease (or claims
-- without setting one) fails loudly instead of leaving a half-claimed order.
ALTER TABLE "orders" ADD CONSTRAINT "orders_lease_matches_status"
  CHECK (("status" = 'PROVISIONING') = ("locked_by" IS NOT NULL AND "lease_expires_at" IS NOT NULL));

ALTER TABLE "mailboxes" ADD CONSTRAINT "mailboxes_attempts_non_negative"
  CHECK ("attempts" >= 0);

-- The audit log is append-only: rows can be inserted (and removed with their order),
-- never rewritten.
CREATE FUNCTION "order_audit_logs_block_update"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'order_audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "order_audit_logs_no_update"
  BEFORE UPDATE ON "order_audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "order_audit_logs_block_update"();
