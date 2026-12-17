import type { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

export type Tx = Prisma.TransactionClient;

/** Runs `fn` in one database transaction; services use this without touching Prisma. */
export function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().$transaction(fn);
}
