import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a browser plays through the game, on a computer-sized and a phone-sized screen.
export default defineConfig({
  testDir: "packages/web/e2e",
  timeout: 120_000,
  use: { baseURL: "http://localhost:5173" },
  projects: [
    { name: "computer", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5173",
    reuseExistingServer: true,
  },
});
