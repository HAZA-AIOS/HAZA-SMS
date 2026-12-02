# Advanced LMS Sprint 11 — Academic AI Assistance

Dashboard → Learning → Academic AI assistance is available to users with `lms.plan`. Student and guardian identities are rejected by the API, including direct requests.

Six teacher-controlled tasks: lesson plans, learning activities, practice questions with answers, differentiation, feedback drafts and intervention suggestions. Teachers provide grade, subject, topic, language (English/Urdu) and anonymized teaching context. No student records are loaded or transmitted automatically. Context goes to OpenAI; users must confirm that personal and sensitive information has been removed. This confirmation is a user control, not automatic personal-data detection.

Generation uses the server-side OpenAI Responses API, `store: false`, a 45-second timeout, bounded input/output and ten requests per user per hour under the existing organization-aware limiter. Provider errors return explicit errors without invented fallback drafts. Audit records contain task/model/character-count metadata, not prompts or generated content.

Output is editable, copyable and discardable. After teacher review, users with `resources.manage` may explicitly save up to 20,000 characters as an ordinary Resource Library **draft**, using existing tenant/campus checks, audit events and backup coverage. Longer output must be shortened or uploaded as a file; content is never silently cut off. Resource creation, editing and version metadata share the same 20,000-character limit. The Paste an existing draft action lets teachers restore copied work without another AI request. Unsaved drafts are lost on navigation. Publication remains a separate Resource Library action; no automatic grading, publishing, messaging or student decisions occur.

Runtime secret: `OPENAI_API_KEY`; optional `OPENAI_MODEL` follows the existing school-assistant model configuration. The shared key also enables the existing public assistant's live-AI path; its approved-school-knowledge prompt and fallback remain in place.

Validation: TypeScript passed; all 227 regression tests passed, including five behavioral AI tests; production build passed. Local browser preview displayed the existing workspace-load error, so authenticated teacher generation/save was not browser-verified. The initial provider smoke test returned HTTP 429 for exhausted credit. The user subsequently added credit and generated a 4,749-character draft, confirming signed-in generation. Signed-in saving awaits retesting after the long-draft correction.

## Sprint tracker

1–10: Previously delivered (foundation, curriculum/objectives, planning, resources, activities, submissions/feedback, rubrics/gradebook, portfolios, progress/interventions, question bank/assessments).
11: Academic AI Assistance implemented; publication/verification recorded in the delivery note.
Remaining: LMS reports is still a placeholder in the current interface. Further roadmap scope must be checked against the saved roadmap before assigning another sprint number.

## 2026-10-24 — Long-draft saving correction

A user generated a 4,749-character lesson, confirming signed-in live generation but exposing the old saving limit. Raised note content support to 20,000 characters in the AI editor, legacy resource creation, advanced library create/edit, file descriptions and version history. Oversize writes return an explicit validation error rather than silently truncating text. Review and draft-only behavior remain in place. Added migrated-database tests for save/reload/edit, boundaries, version preservation and upload validation. User confirmation of live saving remains pending.

Long-draft fix validation: all 239 regression tests passed after the production build; TypeScript passed. Four new migrated-SQLite tests verified full-content creation, library reload/edit, exact 20,000-character boundaries, file descriptions and version preservation. No model request or new key was needed for this correction.

## User verification closure — 2026-10-24

The user supplied a screenshot of the generated lesson in the Resource Library, confirming saving after the long-draft correction. Live generation and saving are now verified from user evidence. Subsequent layout improvements are documented in LEARNING_LAYOUT_REFINEMENT.md.
