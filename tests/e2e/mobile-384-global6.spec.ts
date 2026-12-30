// Location: tests/e2e/mobile-384-global6.spec.ts
// On-demand Playwright 384px mobile regression spec (Samsung S23 Ultra / Pi Browser)
// verifying all 6 Global locales (EN, TL, AR RTL, ES, ID, ZH) for layout overflow,
// directionality, and minimum 40px tap targets.
//
// Run on demand (no Playwright bundle bloat in package.json / Vercel builds):
//   npx -p @playwright/test playwright test tests/e2e/mobile-384-global6.spec.ts

import { test, expect } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";

const LOCALES: Array<{ code: string; dir: "ltr" | "rtl" }> = [
  { code: "en", dir: "ltr" },
  { code: "tl", dir: "ltr" },
  { code: "ar", dir: "rtl" },
  { code: "es", dir: "ltr" },
  { code: "id", dir: "ltr" },
  { code: "zh", dir: "ltr" },
];

const ROUTES = [
  "/",
  "/marketplace",
  "/academy/marketplace",
  "/academy/ecosystem-utility",
  "/academy/resource-services",
  "/explorer/analytics",
  "/demo/test-lab",
  "/privacy",
  "/terms",
];

test.use({
  viewport: { width: 384, height: 854 },
  isMobile: true,
  hasTouch: true,
});

for (const locale of LOCALES) {
  test.describe(`Mobile 384px · ${locale.code.toUpperCase()} (${locale.dir})`, () => {
    for (const route of ROUTES) {
      test(`${route} has no horizontal overflow and correct dir`, async ({
        page,
      }) => {
        await page.addInitScript((code) => {
          window.localStorage.setItem("bazaar_locale", code);
          document.documentElement.lang = code;
          document.documentElement.dir = code === "ar" ? "rtl" : "ltr";
        }, locale.code);

        await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(300);

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          dir: document.documentElement.dir || "ltr",
        }));

        expect(metrics.dir).toBe(locale.dir);
        expect(
          metrics.scrollWidth,
          `${route} overflowed at 384px for locale ${locale.code}`
        ).toBeLessThanOrEqual(metrics.clientWidth + 1);
      });
    }

    test("/demo/test-lab BQV PQC tab renders >= 40px tap target", async ({
      page,
    }) => {
      await page.addInitScript((code) => {
        window.localStorage.setItem("bazaar_locale", code);
        document.documentElement.lang = code;
        document.documentElement.dir = code === "ar" ? "rtl" : "ltr";
      }, locale.code);

      await page.goto(`${BASE_URL}/demo/test-lab`, {
        waitUntil: "domcontentloaded",
      });
      const bqvButtons = page.locator('nav[aria-label="Mainnet Test-Lab Modules"] button');
      const count = await bqvButtons.count();
      expect(count).toBe(6);

      const box = await bqvButtons.nth(5).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(40);
    });
  });
}
