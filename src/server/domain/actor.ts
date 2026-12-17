import type { Role } from "@/generated/prisma/enums";

/** The authenticated caller. Services take an Actor and decide what it may see or do. */
export interface Actor {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export const isAdmin = (actor: Actor): boolean => actor.role === "ADMIN";
