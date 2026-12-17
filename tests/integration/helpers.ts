import bcrypt from "bcryptjs";
import { getDb } from "@/server/db";
import type { Role } from "@/generated/prisma/enums";

export async function resetDb(): Promise<void> {
  // TRUNCATE does not fire row-level triggers, so the append-only audit trigger is not involved.
  await getDb().$executeRawUnsafe(
    'TRUNCATE TABLE "order_audit_logs", "mailboxes", "orders", "sessions", "users" CASCADE',
  );
}

// Low bcrypt cost keeps tests fast; production hashes use cost 12.
const testPasswordHash = bcrypt.hashSync("Password123!", 4);

export async function createUser(email: string, role: Role = "CUSTOMER") {
  return getDb().user.create({
    data: { email, name: email.split("@")[0] ?? email, role, passwordHash: testPasswordHash },
  });
}
