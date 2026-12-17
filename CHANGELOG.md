# Changelog

All notable changes to ReviewDesk are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- RFC 4180 CSV import (`src/lib/csv-import.ts`) with quoted commas, escaped
  quotes, multiline fields, BOM handling, strict 1-5 star validation, and
  500 KB / 500 row limits. Imported reviews carry the caller's
  `organizationId`, and exported reviews round-trip exactly.
- Brand voice: greeting, sign-off, and a "never say" list (up to 20 phrases)
  on the business profile. Drafts show a non-blocking warning when they use a
  banned phrase, and copying can prepend the greeting.
- Desk UX: quick-filter pills (Hold, Check Facts, 1-2★ Unreplied, Roman
  Urdu), `>24h` unreplied age badges, a pinned side-by-side translation panel
  when translations exist, and one-click "Copy & Mark Recorded" with an
  inline Undo toast.
- Ledger weekly summary with RFC 4180 CSV export and a print view.
- Unit tests for CSV parsing/round-trip, brand-voice helpers, and credential
  crypto, plus a Playwright E2E smoke suite (`npm run test:e2e`) covering the
  demo path and CSV export/import round-trip.

### Changed

- The inbox queue and full triage table default to urgency order (holds
  first, then priority, with unreplied reviews before replied ones).
- `GET /api/health` returns only `{ ok, service, timestamp }` publicly;
  detailed checks require `x-health-token` matching `HEALTH_CHECK_TOKEN` or
  a signed-in session.
- Login validates email/password before bcrypt and rate-limits failed
  attempts per IP and per email (in-memory; use Redis/Upstash for
  multi-instance deployments).
- Session signing and credential encryption share one strict
  `getAppSecretBytes()` derivation; existing sessions require one fresh
  sign-in after upgrade.
- Mock triage tags Urdu, Arabic, and Roman Urdu reviews in `reviewLanguage`.

### Security

- Production no longer logs full verification/reset emails or returns
  `devLink` when SMTP is unconfigured; SMTP transport now sets connection,
  greeting, and socket timeouts.
- `decrypt()` rejects malformed ciphertext payloads before slicing the GCM
  tag.

### Changed

- The default branch is now \main\, renamed from \master\. GitHub has used
  \main\ since 2020 and most tooling assumes it. Every \main\-based URL for
  this repository now resolves, including the license file, which is what a
  license check reads.

### Added

- A professional repository structure: MIT license, code of conduct, security
  policy, support guide, issue and pull request templates, CODEOWNERS,
  dependabot, and a release workflow that publishes these notes for a tag.
- `docs/API.md` with every endpoint, the error conventions, the role matrix,
  and the limits.
- `docs/DESIGN.md` with the design system and the rules about what is
  deliberately absent from it.
- `docs/decisions/` with seven architecture decision records, including one
  that records a superseded decision and the one that replaced it.
- `src/lib/server/env.ts`: one place environment variables are read, with
  validation at the boundary.
- `scripts/check-env.mjs`: reports what is configured and what is missing,
  without printing a secret value.
- A three-minute demo video and a 15-image gallery in `demo-assets/`.

### Changed

- The repository was restructured. `STRUCTURE.md` was folded into
  `docs/ARCHITECTURE.md` so there is one source of truth.
- `LEARNINGS.md` was rewritten for the current stack.
- Prettier was applied across the tree, and the GitHub About section now
  points at the live deployment.

## [0.3.0] - 2026-10-20

### Added

- Multi-tenancy: organizations with owner, manager, responder, and viewer
  roles, a members panel, and role-scoped permissions on every read and write.
- Automation rules: owner-configured rules that can force the triage action
  or raise the queue priority. A rule never posts to Google, and a rule that
  forces an action always routes the review to the approval queue.
- Queue priority scoring: urgent for holds and risk flags, normal for
  owner-check and negative sentiment, low for a clean positive.
- Reply template library: save reusable phrases, insert them into a draft,
  copy, and delete.
- Review source filtering across Google, Yelp, Facebook, TripAdvisor, and
  imported CSV, with the source chosen at import time.
- Analytics breakdown by action, priority, and source.
- `GET /api/health` reporting database reachability, the active model
  provider, and which optional integrations are configured.
- Per-review tone switching with re-analysis, bulk record/dismiss/copy, draft
  version history with revert, and keyboard shortcuts.
- A unit test suite covering the frozen policy, the prompt parser, the
  priority scoring, and the automation rules.
- Checked-in Prisma migrations so a fresh database is one command away.
- A route-level error boundary and a global error boundary, so one failing
  panel cannot blank the desk.
- A three-minute demo video in `demo-assets/`.

### Fixed

- The datasource provider now matches the deployed database: PostgreSQL, not
  SQLite.
- The build removes the cached generated Prisma client before regenerating
  it, so a stale client cannot ship with new schema fields.
- The rules endpoint returns `keywords` as an array, matching what the UI
  expects.

### Changed

- Rewrote `docs/ARCHITECTURE.md` and `AGENTS.md` for the Next.js stack.
- Deleted 46 unused shadcn/ui components and the legacy `db/`, `website/`,
  and `devpost/` folders.
- Moved priority scoring into the pure engine so it is unit-testable.

## [0.2.0] - 2026-10-19

### Added

- The Next.js full-stack rebuild: Prisma, PostgreSQL, sessions, email
  verification, password reset, encrypted credential storage, and the Google
  Business Profile connection.

### Changed

- The app moved from a Streamlit prototype to a deployable web app.

## [0.1.0] - 2026-10-18

### Added

- The original Streamlit prototype: triage lanes, autopilot with a veto
  window, and the audit ledger.

[Unreleased]: https://github.com/Wasif478484/ReviewDesk/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/Wasif478484/ReviewDesk/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Wasif478484/ReviewDesk/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Wasif478484/ReviewDesk/releases/tag/v0.1.0
