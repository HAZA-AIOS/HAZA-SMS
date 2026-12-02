# Advanced LMS Sprint 12 — LMS Analytics and Reports

## Delivered

Dashboard → Learning → LMS reports now provides seven reports:

1. Engagement and student support: assigned student/activity pairs, unique submissions, overdue missing work, completion, published grade average and descriptive support signals.
2. Published grade trends: month, campus, class and subject; published grade counts, learner counts and percentages.
3. Lesson coverage: planned/completed lessons, approval queue and past-date incomplete lessons.
4. Syllabus coverage: active items, completed/in-progress counts and items behind plan.
5. Learning objective evidence: linked activities and published grade evidence; explicitly an evidence proxy, not direct objective mastery.
6. Portfolio evidence: portfolio status, evidence counts, publication/review counts and latest evidence date.
7. Intervention follow-up: goals, review deadlines, follow-up counts and recorded outcomes.

Filters: campus, academic year, term, grade, class, section and subject. Summary figures cover every matching row, independently of the 50-row paginated register. CSV and separate A4-landscape print/PDF views include all matching rows up to 10,000; larger exports return an explicit request to narrow filters. Printed Mentor School reports use the original school logo and دی منٹور سکول.

## Authorization and audit

Server requires `learning.view` plus `lms.analytics.view`, or a linked staff identity with `lms.plan`. Student and guardian identities are rejected even if a report URL is called directly. Non-organization-wide staff are restricted to active teacher subject assignments when linked as staff. Other campus-limited reporting users are restricted to their allowed campus IDs. Empty allowed-campus sets return no records. No permissions or public audience were expanded.

The same scope applies to JSON, CSV, print views and filter options. Student reporting is restricted to assigned class/year/campus/section/subject combinations, including class-wide assignments delivered to one teacher's section. Assignment targets and individual student targets are respected. General portfolio evidence and intervention plans are visible to teachers only when created/owned by that teacher. Prompt generation or OpenAI credits are not required.

View/export audits record report type, filter IDs and row counts, not names, grades, goals or exported content. Responses use private/no-store caching. Queries bind all filter values. CSV formula cells are neutralized, including leading whitespace; printed text is HTML-escaped.

## Metric definitions and limits

- Cohort: current **active enrolments**, matched to the enrollment academic year/class/campus. Reports do not reconstruct historical enrollment at the date an activity was issued. Learners without any eligible activities do not appear in engagement rows.
- Assignment cohort: published/closed, non-template, currently available activities with assigned date no later than today. Term filtering uses assigned date. Scheduled/draft/future activities are excluded.
- Completion: one submitted student/activity pair counts once, regardless of submission attempts. Draft submissions do not count. A returned submission still counts as received. Overdue means no submitted attempt and a past due timestamp.
- Grades: only published gradebook percentages, using the recorded override percentage when present. Missing evidence is blank, never a zero grade. Grade-trend month uses grade publication date for the selected activity cohort.
- Support: overdue work or a published average below 50% raises a descriptive review signal; it is not a diagnosis, prediction, grade change or automated decision.
- Objective evidence: whole-activity grade evidence linked to each objective, which may overlap across objectives; never sum objective learner counts to obtain unique whole-school learners.
- Term dates: lesson date for lesson coverage; planned start/end for syllabus; evidence date/creation date for portfolios; plan start/creation date and update date for interventions. Portfolio totals remain annual while evidence counts respect the term.
- General intervention plans without an academic year are associated once with the latest authorized active enrolment year, preventing duplicate counts across years.
- Read-only reporting; existing source records, backups and approval workflows are preserved. No schema migration is required.

## Validation

Behavioral SQL fixtures execute against every real migration using SQLite and cover section/subject/campus/tenant isolation, empty scopes, term filters, duplicate submission attempts, draft grades and evidence counts. API tests cover restricted identities, export scope, summary/page separation, audit metadata and export limits; CSV/print tests cover content escaping. TypeScript and the production build passed; all 235 regression tests passed (including eight Sprint 12 behavioral tests). A browser preview of the printable report using fictional records verified the original logo, Urdu school name, columns and layout. The signed-in dashboard flow was not browser-verified; no live student data was modified. Publication details are recorded in the delivery note.

## Sprint tracker

Completed: 1 Foundation; 2 Curriculum/objectives; 3 Units/planning; 4 Resources; 5 Activities; 6 Submissions/feedback; 7 Rubrics/gradebook; 8 Portfolios; 9 Progress/interventions; 10 Questions/assessments.

11 Academic AI: implemented and published; activation awaits API credit and live verification.

12 LMS Analytics and Reports: implemented; release verification and deployment recorded in the delivery note.

No additional numbered sprint has been agreed in this sequence. Reassess the market-leadership roadmap after closing live verification.
