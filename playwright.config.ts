import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir:"./tests", workers:1, timeout:90000,
  use:{ ...devices["Desktop Chrome"], baseURL:process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3215",
    launchOptions:{ executablePath:process.env.CHROMIUM_PATH || undefined }, trace:"retain-on-failure" },
});
