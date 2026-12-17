import { getDb, type Db } from "@/server/db";

export const userRepo = {
  findByEmail(email: string, db: Db = getDb()) {
    return db.user.findUnique({ where: { email } });
  },
};
