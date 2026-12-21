import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "profile-live.check.ts",
  workers: 1,
  retries: 0,
  timeout: 65000,
  reporter: "list",
  use: { trace: "off" },
});
