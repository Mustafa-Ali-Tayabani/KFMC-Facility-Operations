/**
 * UI checks (Round 3 §5.2). Runs against the production build (vite preview) with the browser
 * clock frozen on the fixed demo day, so data and screenshots are repeatable.
 *
 *   npm run test:ui          quick: seeded data, 1440 (web) / 390 (mobile), English + Arabic
 *   npm run test:ui:full     every viewport × language × data state (seeded, empty, stress)
 *   npm run test:ui:visual   screenshots compared with the approved baseline (0.5 %)
 */
import { defineConfig } from "@playwright/test"

const PORT = 4317
export default defineConfig({
  testDir: "tests/ui",
  timeout: 60_000,
  fullyParallel: true,
  workers: process.env.UI_WORKERS ? Number(process.env.UI_WORKERS) : "50%",
  reporter: [["dot"], ["html", { open: "never", outputFolder: "tests/ui/report" }], ["json", { outputFile: "tests/ui/results.json" }]],
  snapshotPathTemplate: "tests/ui/baseline/{arg}{ext}",
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.005, animations: "disabled", caret: "hide" } },
  use: {
    baseURL: `http://localhost:${PORT}/`,
    channel: process.env.UI_CHANNEL || "chrome",
    timezoneId: "Asia/Riyadh",
    locale: "en-GB",
    trace: "off",
  },
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
})
