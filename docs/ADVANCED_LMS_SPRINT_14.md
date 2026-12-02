# Sprint 14 — Universal Question Bank and Question Types

Date: 25 October 2026. Extends Learning → Question bank & assessments. No separate authentication, academic hierarchy or testing application is introduced.

## Supported formats

| Type | Authoring and response | Marking |
|---|---|---|
| Single choice | 2–12 distinct options; one key | Exact selection |
| Multiple choice | 2–12 options; multiple keys | Exact match or explicit partial-credit formula |
| True/False | Exactly True and False; one key | Exact selection |
| Fill in the blank | One response with accepted aliases | Normalized text or case-sensitive comparison |
| Short answer | One response with accepted aliases | Normalized text or case-sensitive comparison |
| Numerical | Value, absolute tolerance, optional rounding and required unit | Deterministic numerical comparison; exact unit symbol |
| Matching | 2–12 distinct pairs; accessible selects | Exact match or correct-pair proportion |
| Ordering | 2–12 distinct items; accessible position selects | Exact sequence or correct-position proportion |
| Essay | Written response and optional teacher rubric | Teacher grading remains authoritative |

Multi-select partial credit = max(0, (correct selections − incorrect selections) / number of correct options) × available marks. Matching and ordering award the proportion of correct pairs/positions only when partial credit is enabled. No negative marks. Scores are rounded to six decimal places for storage and bounded by maximum marks. Wrong or missing units receive zero. Numeric rounding, if configured, applies to both key and response before tolerance comparison. Accepted text aliases use Unicode NFKC, trimmed/collapsed whitespace, and case folding unless case-sensitive marking is selected.

This sprint supports a single fill-in response, not multi-blank cloze. Advanced symbolic equivalence, media/drag interactions and file/audio responses remain disabled pending their own renderers and graders.

## Question bank workflow

New questions are always drafts. Review lifecycle:

Draft → Under review → Approved → Published → Archived.

Permitted returns to draft and restoration from archive are explicit. Approval requires existing lms.review permission; publication respects the existing teacher_can_publish setting. Authorized reviewers may review their own work under the existing role policy; this sprint does not introduce mandatory independent review.

Published questions are available to new assessment starts and builder selection. Editing any question creates a new draft version and clears its current approval. Existing active attempts continue from their frozen snapshots. A published assessment using a question returned to draft will need that question republished before new attempts can start. Old completed results are never regraded automatically.

Each content edit, review transition, publication and archival creates a complete immutable version with prompt, options, answer specification, marks, classification, mappings and review state. Stale concurrent edits return 409 and cannot partially replace options. Version history is staff-only and visible in the studio; learners cannot request it or export keys.

Existing active legacy questions retain published status. Migration 0080 captures a labeled baseline from currently available content/options; it does not reconstruct earlier edits or certify that historical content was reviewed.

## Metadata and UI

- Reuses bank subject/grade, existing units and learning objectives with tenant/subject/grade and unit teaching-scope validation.
- Adds topic, tags, language, Bloom level, optional default seconds and teacher rubric. Timing metadata does not activate per-question countdowns; that remains Sprint 16.
- Adds full-width question cards, bank selection, search, format/difficulty/review filters, edit, preview, versions, review controls, archive and restore.
- Preview uses the same student controls and grading functions. Teacher key/explanation panels stay within authorized authoring screens.
- Native modal dialogs provide keyboard focus containment, Escape and opener-focus restoration. Matching/ordering use keyboard-operable selects. Urdu/Arabic/Persian response content gets RTL direction.
- Runner loads the selected attempt's frozen content, so simultaneous tests can safely use different versions of a shared question.
- Teacher marking summaries show frozen choice labels, matching pairs, sequence and numeric answers instead of opaque IDs; frozen essay rubric guidance is displayed.

## Import/export

Authorized bank managers can export current question definitions as JSON or quoted CSV. Version history is retained internally; export is not a history backup. Imports always create new drafts and never restore published/approved state.

- At most 20 questions and 200,000 content characters per batch. File picker also limits selected files to 200,000 bytes.
- JSON accepts an array or a questions array in an object. The studio provides a sample.
- CSV requires the supplied nine headers and uses optionsJson, responseSpecJson and metadataJson for structured definitions; quoted commas, newlines and quotes are supported.
- Validate first, then confirm. Server revalidates on confirmation. A bad row rejects the whole batch and returns row errors. Atomic batches prevent partially saved imports.
- Duplicate detection compares normalized prompt and type within the target bank and batch. This detects ordinary repeated imports; it is not a global semantic plagiarism detector or a uniqueness guarantee across independently concurrent imports.
- Exported CSV prefixes spreadsheet-formula-like plain text cells with an apostrophe for safety. JSON is the canonical lossless transfer option; CSV consumers may retain the protective prefix in prompt/explanation cells.
- Excel and QTI import/export are not claimed or enabled. No Open Badges compliance is implied.

## Architecture and migration

`lib/question-types.ts`: enabled registry, author validation/normalization, public response schema, deterministic marking and teacher response descriptions.

`lib/question-bank.ts`: metadata scoping, lifecycle, optimistic version writes, immutable snapshot creation, import preview/commit and safe export.

`app/api/learning/assessments/route.ts`: existing endpoint extended with question actions and protected history/export queries. Student projections use a whitelist so private response specifications, keys, rubric and review metadata never leak. Objective question grading uses the frozen specification. Grade release and Sprint 13 scope/deadline protections remain in force.

`app/QuestionBankStudio.tsx`, `app/QuestionControls.tsx`, existing assessment panel and scoped CSS: author studio, shared response controls, preview/history/import dialogs, runner and marking integration.

`drizzle/0080_lms_question_versions.sql`: additive question columns and immutable lms_question_versions table/backfill. db/schema.ts mirrors these structures. Version snapshots are protected from update/delete by database triggers; archive questions instead. The new table is included in existing backup coverage. Any future permanent tenant deletion must deliberately handle protected historical evidence; disabling FK checks alone will not bypass version triggers.

## Traceability and validation

| Requirement | Evidence |
|---|---|
| All nine author/runner/grader paths | Per-type tests plus database-backed combined assessment journey |
| Aliases, partial credit, tolerance, rounding, units | Deterministic grader and edge-case tests |
| Approval/publication controls | Permission, transition and school-setting API tests |
| Immutable content and stale edits | Version trigger, draft reset and concurrent edit tests |
| Student key/history/export privacy | Public projection and unauthorized history/export tests |
| Safe imports/export | Atomic invalid-batch, preview-no-write, duplicate, CSV multiline and JSON tests |
| Legacy compatibility | Migration baseline and existing Sprint 13 regression tests |
| Multiple active versions | Attempt-specific frozen-content API test |

20 new tests in tests/lms-question-types.test.mjs. Existing assessment fixtures were extracted into tests/support/assessment-fixture.mjs and are reused by Sprint 13 tests. SQLite tests execute handlers with all migrations; fictional unrelated setup fields omit FK parents as documented in Sprint 13. They do not claim a production D1 load test.

Desktop browser QA used the real studio/response components on a temporary fictional fixture page: numerical authoring and 12.59 accepted for key 12.5 with tolerance 0.1, nested preview Escape preserving the editor, filter changes, matching select interaction, import confirmation disabled before validation, and full-width cards with page width equal to viewport (1363px). The fixture page was removed before build/publication. Mobile breakpoint CSS is included; a separate mobile browser run and real-school signed-in acceptance are not claimed.

The React checklist was applied to hooks, native dialog lifecycle, scoped component structure, labels, stable IDs, keyboard controls, side effects and response serialization. Existing visual language is retained.

Production build, TypeScript validation, git diff --check and all 273 regression tests passed, including 20 new Sprint 14 tests. Final delivery reports the saved source/deployment version.

## Release and next sprint

Use existing Sites source/version/deploy process. No new paid services or AI calls. Preserve previous compatible source version; migration is additive, and historical version data must not be deleted during rollback. Reverting to pre-Sprint-14 source would remove the lifecycle gates and new graders, so prefer disabling new authoring and forward repair over reverting to a source that could start unsupported new-format tests.

Completed baseline: LMS Sprints 1–13. Sprint 14 delivers this essential question-bank expansion. Sprint 15 next: assessment modes, blueprint/pool selection, richer assignment and publication workflow. Sprints 16–24 retain their planned scope. WhatsApp remains independently paused.
