import { afterAll } from "vitest";
import { getTestDatabaseUrl } from "./test-db-url";

// Must run before anything imports src/server/db (getEnv reads DATABASE_URL lazily).
process.env.DATABASE_URL = getTestDatabaseUrl();

afterAll(async () => {
  const { disconnectDb } = await import("@/server/db");
  await disconnectDb();
});
