import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // src/core is plain TypeScript: the model, validation, graphs and layout. It must not depend on
    // React, Next.js or the UI, so the CLI, tests and future tools (an MCP server, CI bots) can use it.
    files: ["src/core/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          { group: ["react", "react-dom", "react/*", "next", "next/*", "@xyflow/*", "zustand", "zustand/*"], message: "src/core is framework-free: no React, Next.js or UI libraries." },
          { group: ["**/ui/**", "**/app/**", "**/server/**"], message: "src/core must not import the UI, app or server layers." },
        ],
      }],
    },
  },
  {
    files: ["src/ui/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          { group: ["**/server/**"], message: "The UI gets server data as props; import types from @/core instead." },
          { group: ["**/app/**"], message: "The app renders the UI, not the other way round: take a server action as an `…Action` prop." },
        ],
      }],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**", "tests/fixtures/polyglot/**"]),
]);

export default eslintConfig;
