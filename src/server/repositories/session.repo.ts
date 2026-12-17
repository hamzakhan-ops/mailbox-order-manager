import { getDb, type Db } from "@/server/db";

export const sessionRepo = {
  create(data: { tokenHash: string; userId: string; expiresAt: Date }, db: Db = getDb()) {
    return db.session.create({ data });
  },

  /** The session's user, only if the session exists and has not expired. */
  async findActiveUser(tokenHash: string, now: Date, db: Db = getDb()) {
    const session = await db.session.findFirst({
      where: { tokenHash, expiresAt: { gt: now } },
      select: { user: { select: { id: true, email: true, name: true, role: true } } },
    });
    return session?.user ?? null;
  },

  async deleteByTokenHash(tokenHash: string, db: Db = getDb()): Promise<void> {
    await db.session.deleteMany({ where: { tokenHash } });
  },

  async deleteExpired(now: Date, db: Db = getDb()): Promise<void> {
    await db.session.deleteMany({ where: { expiresAt: { lte: now } } });
  },
};
