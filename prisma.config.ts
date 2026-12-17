import "dotenv/config";
import { defineConfig } from "prisma/config";

// `process.env` rather than prisma's `env()` helper: `env()` throws when the variable is
// missing, which would break `prisma generate` (postinstall) on a clean clone without .env.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
