import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/pilot",
  testMatch: "tasks-multiuser.spec.ts",
  reporter: "list",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: { baseURL: "http://127.0.0.1:3117", actionTimeout: 15_000, navigationTimeout: 25_000 },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3117",
    url: "http://127.0.0.1:3117/ingresar",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
