import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**"]),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  // Layering: the database client is only reachable from repositories (and db.ts itself).
  // Enum/type imports from the generated client are allowed everywhere.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/server/repositories/**", "src/server/db.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/server/db", message: "Only repositories may use the database client." },
            { name: "@prisma/adapter-pg", message: "Only src/server/db.ts creates the client." },
          ],
          patterns: [
            {
              regex: "^@/generated/prisma/client$",
              allowTypeImports: true,
              message:
                "Import enums from @/generated/prisma/enums; only repositories use the client.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
