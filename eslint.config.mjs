import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
  {
    // Only the Groq adapter may import the Groq SDK (see docs/rules.md section 8).
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/ai/groq.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [{ name: "groq-sdk", message: "Import the LLM through src/lib/ai instead." }] },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "supabase/functions/**",
    "worker/src/shared/**",
    "node_modules/**",
  ]),
]);
