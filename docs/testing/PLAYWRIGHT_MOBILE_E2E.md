# Playwright 384px Mobile & Global 6 + RTL E2E Suite

To keep `package.json` and Vercel builds lean, `@playwright/test` is **not** installed as a mandatory dependency. Run the mobile regression suite on demand against a running local or preview server:

```bash
# Terminal 1: Start local server
npm run dev:ipv4

# Terminal 2: Run 384x854 (Samsung S23 Ultra) Global 6 + RTL checks
E2E_BASE_URL=http://127.0.0.1:3000 npx -p @playwright/test playwright test tests/e2e/mobile-384-global6.spec.ts
```

Checks covered across `en`, `tl`, `ar` (`RTL`), `es`, `id`, and `zh`:
- Correct `document.documentElement.dir` (`rtl` for Arabic, `ltr` for the remaining 5).
- Zero horizontal overflow at `384px` width on `/`, `/marketplace`, `/demo/test-lab`, `/privacy`, and `/terms`.
- All 6 `/demo/test-lab` module tabs (including **BQV PQC**) meet the `>= 40px` mobile tap-target height.
