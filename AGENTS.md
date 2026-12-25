# Bazaar Republic — Agent Operating Rules

## Non-Negotiable Safety Boundaries
- Never modify `.env*`, secrets, `prisma/schema.prisma`, deployed Soroban contract IDs in `lib/soroban-config.ts`, or `lib/mainnetListingGuard.ts` without explicit user approval.
- Never request, import, derive from, log, or store a Pioneer's 24-word Pi Wallet passphrase. Always redact API keys, tokens, secrets, and `validation_key` / `pi_network_verification`.
- Never push to GitHub or open PRs unless explicitly asked. Batch related work into clean feature branches and PRs to minimize Vercel/CI burn.

## Architecture & Localization
- Single codebase for Mainnet (`NEXT_PUBLIC_PI_SANDBOX="false"`) and Academy Testnet — isolate behavior via env vars, never code forks.
- Keep `Global 6` i18n parity across `EN / TL / AR (RTL) / ES / ID / ZH`. Use logical Tailwind spacing (`ps-*`, `pe-*`, `border-s-*`, `text-start`) and `rtl:rotate-180` on directional arrows.
- Mobile-first UI for `384px` width (Samsung S23 Ultra / Pi Browser) with `min-h-10` / `min-h-11` tap targets.
- Keep primary database on MongoDB (`mongo:6.0 rs0` in SoloHost, Atlas M0 in cloud). Prefer Prisma for new core models; avoid adding new Postgres/EVM dependencies.
- All new `admin`, `mesh-admin`, `seed`, `debug`, `diag`, and `cron` API routes must be explicitly guarded (`authorizeMutatingRoute`, `rejectIfUnauthenticatedDevSeedRoute`, or constant-time `safeEqualSecret`) or retired (`410`).

## Windows Shell & Verification Commands
- On Windows, run git commands with `git -c core.hooksPath=NUL ...`.
- Before committing code changes, run:
  - `npm run audit:security`
  - `npm run test:invariants`
