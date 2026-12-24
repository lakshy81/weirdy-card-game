import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: browsers play through the game, on a computer-sized and a phone-sized screen.
// They use their own server on port 3100, with quick online games (WEIRDY_FAST), so they don't
// disturb a game running on the usual port.
export default defineConfig({
  testDir: "packages/web/e2e",
  timeout: 120_000,
  use: { baseURL: "http://localhost:3100" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "WEIRDY_FAST=1 tsx packages/server/src/main.ts --dev --port 3100 --no-limits",
    url: "http://localhost:3100",
    reuseExistingServer: false,
  },
});
