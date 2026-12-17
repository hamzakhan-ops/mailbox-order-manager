import "dotenv/config";

/**
 * Integration tests truncate tables, so they must never point at a real database.
 * Refuse any URL whose database name does not contain "test".
 */
export function getTestDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    throw new Error("DATABASE_URL_TEST is not set. Copy .env.example to .env (see README).");
  }
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.includes("test")) {
    throw new Error(
      `Refusing to run integration tests against "${dbName}": name must contain "test".`,
    );
  }
  return url;
}
