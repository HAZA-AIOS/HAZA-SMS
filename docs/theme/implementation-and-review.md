# Dashboard appearance review

Implemented against live source v297, commit 834129530615dceaa9e9698ff0fe4f5b990f0218, on feature/dashboard-original-mint-v5-2. This branch has not been merged or deployed. No production database migration or school data change has been performed.

## User experience

The existing account menu now offers Dark, Original Mint Light, and Follow device. Dark remains the default. Explicit selection is stored against the authenticated user, loaded on server rendering, and rechecked when the tab becomes visible or focused. Follow device stores that choice, while resolving the actual colours independently on each device. Save feedback is announced; failed saves restore the prior theme. Cross-tab refreshes use a user-specific key and authoritative API read. Pending writes cannot be overwritten by a stale refresh.

Mint uses a pearl canvas, emerald sidebar, teal selection, dark text and white-on-emerald actions. Existing semantic error, warning, success and information colours remain distinct. Logos and chart category colours are preserved. Appearance changes are scoped to the authenticated dashboard and screen media. Existing public, authentication and print styles are untouched. No layout widths, grids, spacing, navigation structure or role permissions were changed. Minimum small text legibility is improved in Mint only.

## Implementation

- `lib/dashboard-theme.ts`: validated values, device resolution, per-user cache key and scoped pre-paint bootstrap.
- `app/DashboardAppearance.tsx`: preference lifecycle, account-menu control and failure rollback.
- `/api/account/appearance`: authenticated GET/PUT. Same-origin protection, rate limiting, strict enum, active-user lookup, private/no-store response. Only the authenticated user ID is used; caller-supplied IDs cannot target another user. Updates and the audit event share a batch.
- `drizzle/0094_user_dashboard_appearance.sql`: one non-null users column, constrained to the three choices and defaulting to Dark. No operational records change.
- `app/styles/dashboard-mint-*.css`: tokens, generated legacy colour adapter and narrow component refinements. Generator is repeatable and excludes layout properties, print rules, keyframes and URL assets. It retains necessary legacy specificity/important flags.
- Existing page loading reads the saved value for the active authenticated user. The shell receives it, without changing existing module props or authorization paths.

## Validation completed

- Production build passed.
- TypeScript check passed.
- Regression suite: 508 passed, zero failures (503 existing plus five new appearance tests).
- New tests exercise SQLite migrations, default Dark, authenticated user isolation, persisted reads after user/session changes, audit writes, invalid values, unauthenticated requests, origin rejection and rate limits.
- Theme tests check device resolution/pre-paint scope, generated CSS screen/dashboard scope and absence of layout declarations, plus normal-text contrast >=4.5:1 for primary, supporting and semantic pairs.
- Changed production/test files lint: zero errors; existing shell warnings remain. Full repository lint reports 110 errors and 2362 warnings in the existing project; it is not a passing release gate. No lint autofix was applied.
- Browser review uses the real DashboardShell, HomeDashboardPanel, AcademicsPanel, ConfigurationPanel and shared dialogs, with fictional fixtures and isolated mock API responses. Home/sidebar/header, Dark/Mint/Follow device switching, save feedback, reload persistence in the fixture, subject and term lists, subject edit form and confirmation presentation were inspected. Preview is a visual fixture, not a production authentication test. Actual persistence and isolation are verified by the API tests above.
- Source diff preserves original globals, public/authentication/print files and logo assets.

## Limits and release procedure

This is not a claim that every dashboard module, physical phone/tablet, assistive technology or production login has been exercised visually. The adapters cover the legacy dashboard cascade; a post-deploy smoke check should use actual authorized accounts and devices. No production load or financial transaction was performed.

Before release, review the branch and preview. The implementation brief requires separate approval before merge and production deployment. After approval, apply the additive migration with the normal Sites release process before serving code that selects the new column. Smoke check two accounts, a second browser/device, sign-out/sign-in, failed preference save, system colour change, representative tables/forms/modals, public pages and print output. Do not mark those future production checks as passed now.

Rollback: redeploy baseline v297/source commit above; keep the additive column and stored choices (the old application ignores them). No destructive down migration is necessary. To regenerate the adapter: `node scripts/theme/generate-mint-bridge.mjs`. To rebuild the fictional preview: `node scripts/theme/build-visual-preview.mjs`, then `sites-preview start` with its printed directory.
