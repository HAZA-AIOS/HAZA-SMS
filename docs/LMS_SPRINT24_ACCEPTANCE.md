# Sprint 24 — Final acceptance evidence

Review date: 3 November 2026. Baseline deployment: v262.

School owner Mussawar Hussain approved proceeding with final acceptance on 3 November 2026. Approval is recorded separately from the evidence required to pass each technical gate.
Status: **owner approval received; technical acceptance checks pending**. The 29 September core v1.0.0 certification is historical; it is not a sign-off for later LMS increments.

## Verified scope

- All 88 migrations apply to isolated SQLite fixtures in regression testing. The release inventory now validates 0000–0087 continuously instead of incorrectly requiring 47 migrations.
- `tests/lms-final-acceptance.test.mjs` creates five real challenges and a versioned pathway through the assessment API. A fictional learner cannot skip levels; authoritative state survives a reconnect; only staff finalize evidence. Repeated finalization and certificate issuance are idempotent.
- The integrated journey records six badges, issues a certificate, and compares its validity with the learner overview and staff report. Cross-learner and cross-tenant certificate requests are denied; an academically linked guardian can view it, and removal of academic permission denies access.
- A score correction invalidates prior finalization, blocks later-level starts and certificate printing, and changes the staff report. Existing dedicated tests cover permanent revocation, advanced question formats, media authorization, grading, timer races, and stale/concurrent edits.
- Live signed-in leadership browser: overview and evidence reports loaded without errors, including clearing report filters. No qualifying LMS enrollment/evidence was visible in the inspected scope. This is an empty-state check, not proof of a completed school learner journey. No live grades, badges or certificates were created. The overview also remained within a 390-pixel emulated viewport without page-level horizontal overflow; this does not replace physical-device acceptance.
- Filter plurals corrected to “campuses” and “classes”; monitoring and health distinguish LMS acceptance from the historical core release.

The fixture omits unrelated setup records and disables foreign keys; it is not a full relational-integrity or disaster-recovery drill. Security helpers for origin/rate-limit are stubbed in the isolated journey; their dedicated regression tests provide separate coverage.

## Required to close Sprint 24

| Check | Completion evidence |
| --- | --- |
| School role acceptance | Named school tester signs off teacher publication/review, student resume/submit, and linked-parent result/certificate access with approved test records. |
| Device and accessibility acceptance | Representative phone/tablet/desktop, keyboard and assistive-technology checks, including timed questions, images, and printable certificates. |
| Recovery | Restore a production-equivalent D1 snapshot into an isolated target, verify referential integrity and all referenced R2 file bytes, record recovery time and recovery point. Database JSON backup and R2 key references alone do not prove file recovery. Never restore over production for this check. |
| Load and operations | Representative concurrent learners, timed submission/reconnect behavior, observed latency/error rate, and school operational approval. |

Record tester, date, environment, expected/actual outcome and evidence for each check. Set the acceptance manifest and runtime status to accepted only when all outstanding checks have passed; the source gate rejects an accepted manifest with pending checks.

WhatsApp billing, template/payment activation and live financial-message tests remain paused by the school. They do not become approved through LMS acceptance. No Meta configuration was changed.

Automated verification: 427 regression cases, strict TypeScript checking, source release inventory and production build. These gates validate the source; they do not substitute for the outstanding school checks.

## Fictional trial continuation

The persisted section-by-section DEMO dataset and separate account preparation controls are documented in [LMS_FICTIONAL_TRIAL.md](LMS_FICTIONAL_TRIAL.md). Five additional regression cases validate relational integrity, idempotence, authorization, real runner attempts, isolated JSON database restore, and dataset creation without login access. There are now 405 regression cases. These fictional checks do not close the school sign-off or production recovery requirements.

## 3 November 2026 acceptance run

- Reopened the configured remote source and matched deployed v262 commit `818f2b557c81e91a714e4b234e4c6c3774366ffb`. An older scratch checkout was not used as acceptance evidence.
- Strict TypeScript passed; all 427 regression tests passed; release inventory passed for 88 continuous migrations.
- Teacher and student role audits and personal-workspace corrections were deployed in v255–v262. Student attendance is view-only; teacher self attendance has separate check-in/check-out actions; saved corrections remain office-only.
- Prior live demo checks covered the personal student pages, assigned submissions, five completed mastery levels, six badges and the demonstration certificate. These read-only checks do not replace a signed-off publish/submit/review journey.
- Current school browser is at `/login`. Final role journey and administrator backup access require a school sign-in; credentials were not changed or guessed.
- No production snapshot restore, R2 byte recovery, representative production load, physical-device or assistive-technology result is claimed. The existing pending checks remain open.
- WhatsApp billing remains paused. No Meta settings, payment methods, live messages, grades or attendance were changed in this acceptance run.

Next handoff: sign in to the existing school Site as the school administrator, then complete the linked-parent review using the existing fictional accounts. Physical-device and assistive-technology outcomes must be recorded by the school tester. Restore must target an isolated environment and include file bytes; production must never be overwritten by the drill.

Parent role audit (3 November): dedicated linked-child pages, guardian academic/financial separation, read-only portfolios and parent-to-office child leave applications are implemented and covered in `docs/PARENT_ACCESS_AUDIT.md`. This does not by itself close the remaining school journey/device/recovery/load gates.

## Continued acceptance: parent sign-off and isolated checks

Mussawar Hussain confirmed on 3 November 2026 that the parent dashboard was tested and is working in good condition. This closes the parent-dashboard practical review, not the remaining teacher/student learning journey or infrastructure gates.

`npm run acceptance:local` now provides a reproducible isolated fictional rehearsal. The recorded run in `release/sprint24-local-evidence.json` restored 238 tables and 155 rows using all 88 migrations, passed SQLite integrity and foreign-key checks, and recovered/checksummed one referenced file (137,350 bytes). Recovery took 1,304 ms. A local HTTP exercise of the actual personal student handler passed 100 reads from 25 concurrent clients and denied all 25 cross-student requests. These local timings are not production performance measurements.

Phone viewport (390 × 844) review found no horizontal page overflow; the parent leave form fills the available content width and its controls have accessible labels. Keyboard navigation reaches the submit control without sending a request. This is browser emulation, not physical-device or screen-reader certification.

Account dialogs now trap keyboard focus, close with Escape and restore focus. Authentication artwork uses the original direct image assets to avoid observed worker image-optimizer errors. No identity, attendance, grade, live message or leave request was changed during these checks.

Still required: school teacher/student publish-submit-review sign-off; physical devices and assistive technology; a production-equivalent D1 snapshot plus every referenced R2 object's bytes restored into an isolated target; and representative production timed-submission/reconnect load. Current parent access cannot obtain the administrator-only backup, and the application's JSON backup excludes file bytes. Acceptance remains pending until this evidence exists. WhatsApp billing remains paused.

## Physical-device report and camera correction — 3 November 2026

Mussawar Hussain reports phone and tablet navigation, other functions and form placement work correctly. Staff camera activation failed on mobile; this exception remains subject to physical retest.

The Worker explicitly sent `Permissions-Policy: camera=()`, preventing camera acquisition even when browser/device settings allow it. Changed to `camera=(self)` so only the current origin can request permission; user permission remains required. Both staff and student biometric screens now request camera access directly from Start camera before model loading, retain muted inline playback, prefer the front camera without requiring it, retry only unsupported constraints, and stop acquired tracks on startup failure. Permission, unavailable-device and camera-in-use errors provide actionable guidance. Camera access does not authorize enrollment or attendance: existing consent, device, role and campus checks remain unchanged.

Regression coverage exercises successful acquisition, constraint fallback, denied permission without repeated prompts, insecure/unsupported environments and the deployed policy/panel wiring. This does not claim physical camera capture has been retested by the school or that screen-reader, full recovery and production-load gates have passed.

Camera follow-up: the school reported a failed hashed dynamic `face-api` module download. Replaced both capture screens' dynamic module imports with the upstream 1.7.15 self-contained browser build served from `/vendor/face-api-1.7.15.js`, preserving its license. The shared loader deduplicates concurrent requests, reuses a loaded library, times out failed downloads and permits retry instead of retaining a rejected import. Unit checks cover sharing, failure/retry and byte equality with the installed upstream distribution. No biometric identity or attendance data is changed by loading the library.

## Personal attendance device QR enrollment

Permanent administrator-generated QR enrollment links are now available under Biometrics → Devices & privacy. Invitations target one active staff member and their registered campus, expire after ten minutes and can be claimed once. Only a signed-in staff account linked to that staff record may redeem the invitation. Tokens use two random UUIDs, are stored hashed in the database, and travel in the URL fragment; the registration screen removes the fragment and retains it in browser session storage through sign-in. QR images are generated locally without sending enrollment URLs to external services.

Redemption binds the browser device identifier to the staff and user. Personal staff APIs allow only challenge/scan operations for their own registered device, and recognition compares only their own enrolled template. Personal screens contain no student enrollment or school management controls. Shared campus devices cannot be claimed by a personal invite. Device revocation remains available to administrators. Browser storage clearing requires a new invite; this registers a browser installation, not a hardware-attested device. Camera permission, face enrollment/consent and liveness remain separate requirements. This is attendance identity verification, not location or on-campus presence proof.

Migration 0088 adds invitation records and personal ownership fields. Regression coverage verifies successful ownership binding, token hashing, single use, wrong staff, expiry, generator authorization and shared-device takeover rejection. No actual staff device or attendance was enrolled by automated testing.

## Campus geofence for personal face attendance

Administrators configure each campus under Biometrics → Campus rules (Off / Test / Enforce). No campus coordinate is inferred or fabricated and enforcement is not enabled until an administrator confirms the real pin and on-site radius test. The default 100 m radius is an editable starting value, not a certified boundary. Use the non-attendance location test at the gate, classrooms and boundary before switching to Enforce. Editing coordinates, radius or maximum uncertainty clears the verification checkbox.

Personal face scans request fresh high-accuracy browser location only at attendance time. The server checks coordinate validity, a maximum 30-second age (5-second future tolerance), configured accuracy limit and `distance + uncertainty <= radius`. Denied permission, stale/poor readings and outside-boundary attempts cannot mark attendance in Enforce mode. Test mode audits would-be denials while continuing existing face matching. The server logs mode, distance, accuracy and decision, not a trail of staff coordinates. Browser camera/location permissions remain required; the Worker allows geolocation only for its own origin.

The ordinary personal time-entry endpoint rejects writes when campus enforcement is active, preventing a face/geofence bypass. Shared school-controlled biometric devices remain separate. Office manual attendance requires an exception reason of at least ten characters for enforced campuses; actor, staff, date and reason are audited. Existing correction approval remains office-controlled. Server attendance time, identity/device binding, liveness, deduplication and lockout rules remain in force. Browser-reported GPS can be spoofed; this is a layered check, not hardware-attested presence proof.

Location settings use the existing campus settings record and remain in existing backups; no new migration is needed. Automated checks cover stale/invalid/outside/uncertain locations, the personal manual-entry bypass, school-role boundaries and audited office exceptions. Actual campus pin/radius validation still needs an administrator physically on the grounds.
