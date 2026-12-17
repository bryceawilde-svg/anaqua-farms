// Smoke test: serve the production build, open the public pages in a headless
// browser and fail on crashes, blank screens or uncaught errors.
// Every request off localhost is blocked, so this never reaches Supabase or any
// live service. Run after `npm run build`: `npm run smoke`.
import { spawn } from "node:child_process";
import { chromium, devices } from "playwright";

const PORT = 4179;
const BASE = `http://127.0.0.1:${PORT}`;

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
const stop = () => { try { server.kill(); } catch { /* already gone */ } };

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error("vite preview did not start");
}

const checks = [
  {
    name: "Landing page renders",
    path: "/",
    run: async (page) => { await page.locator("h1").first().waitFor({ timeout: 15000 }); },
  },
  {
    name: "Sign-in form opens",
    path: "/",
    run: async (page) => {
      await page.getByRole("button", { name: "I have an account" }).first().click({ timeout: 15000 });
      await page.locator('input[type="password"]').first().waitFor({ timeout: 10000 });
    },
  },
  {
    name: "Gate REI posting renders without a network",
    path: "/r/smoketesttoken0000000",
    run: async (page) => {
      await page.waitForFunction(() => (document.getElementById("root")?.innerText || "").trim().length > 0, null, { timeout: 15000 });
    },
  },
];

const viewports = [
  { label: "desktop", options: { viewport: { width: 1366, height: 900 } } },
  { label: "phone", options: devices["iPhone 13"] },
];

let failed = 0;
try {
  await waitForServer();
  const browser = await chromium.launch();
  for (const vp of viewports) {
    for (const c of checks) {
      const ctx = await browser.newContext({ ...vp.options, serviceWorkers: "block" });
      await ctx.route("**/*", (route) => {
        const host = new URL(route.request().url()).hostname;
        return host === "localhost" || host === "127.0.0.1" ? route.continue() : route.abort();
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      try {
        await page.goto(BASE + c.path, { waitUntil: "load" });
        await c.run(page);
        await page.waitForTimeout(500);
        if (errors.length) throw new Error(`uncaught error: ${errors.join(" | ")}`);
        console.log(`ok   ${vp.label}  ${c.name}`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${vp.label}  ${c.name}: ${e.message.split("\n")[0]}`);
      }
      await ctx.close();
    }
  }
  await browser.close();
} finally {
  stop();
}
if (failed) { console.log(`${failed} smoke check(s) failed`); process.exit(1); }
console.log("All smoke checks passed");
process.exit(0);
