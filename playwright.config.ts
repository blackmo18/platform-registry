import { defineConfig, devices } from "@playwright/test";

const PORT = 3200;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  // The frozen sample the unit tests read too, and no saved layouts, so edits to architecture/ or layouts/ can't break tests.
  webServer: { command: `npm run build && npx next start -p ${PORT}`, port: PORT, timeout: 240_000, reuseExistingServer: !process.env.CI, env: { ARCHITECTURE_DIR: "tests/fixtures/architecture", LAYOUTS_DIR: "tests/fixtures/layouts" } },
});
