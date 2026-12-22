import { defineConfig, devices } from "@playwright/test";

const PORT = 3200;

// The pages are built from the tests' own copy of the sample, so editing architecture/ breaks no test.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: { command: `npm run build && npx next start -p ${PORT}`, port: PORT, env: { ARCHITECTURE_DIR: "tests/fixtures/architecture" }, timeout: 240_000, reuseExistingServer: !process.env.CI },
});
