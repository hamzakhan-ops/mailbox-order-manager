import { execSync } from "node:child_process";
import { getTestDatabaseUrl } from "./test-db-url";

/** Runs once before the integration project: bring the test database schema up to date. */
export default function setup(): void {
  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: getTestDatabaseUrl() },
  });
}
