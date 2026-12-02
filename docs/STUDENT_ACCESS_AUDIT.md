# Student account access audit

## Findings and changes

The demo student was presented with staff attendance registers, academic filters and correction reporting. Attendance writes required staff permissions, but the UI was inappropriate for a student. More seriously, examination performance analysis exposed school-wide results and other students' names in the signed-in student session. The general timetable and some LMS resource/planning endpoints also lacked sufficient student presentation or scope filtering.

The student role now receives an explicit effective-permission allowlist at authorization time, including a fail-closed missing student link. Staff attendance registers/reports, school-wide exam analysis, marks registers, result-card exports, administration and bulk messaging are outside that allowlist. Student navigation uses dedicated personal endpoints for attendance, timetable and examinations instead.

| Page | Student contract |
| --- | --- |
| Home | Own profile and personal shortcuts |
| My Attendance | Own daily status and monthly records; read-only; no marking, corrections or leave application |
| Timetable | Active enrolled campus/year/class/section only |
| Examinations | Own class schedule and own published results; no school comparisons/rankings or marks entry |
| Learning | Published scoped resources, assigned submissions, own published grades, eligible tests, own portfolio and achievements |
| Communication | Published student/all notices, own messages/notifications; no announcement, notification-policy or bulk-channel administration |
| My Portal | Own attendance, published results, invoices and shared work; no unrelated student picker |
| Downloads | Published resources for active enrollment or own submission/portfolio attachment; unrelated file IDs denied |

Staff curriculum, planning, activity administration, intervention plans, resource versions/drafts and school reports are not student pages. Existing learner assessment/submission APIs keep their own assignment, identity, answer-key and release checks. Private portfolio comments are filtered out of student responses.

Student leave application is not provided. The student page directs leave requests to the parent/guardian; parent workflow verification remains a separate acceptance item. No new parent leave workflow was created as part of this audit.

## Layout rule
Forms use the full available workspace width. Desktop dialogs should use approximately 70% of the viewport width and adapt to the available mobile width. Original school branding and logo are retained.

## Verification boundary
Regression tests use isolated fictional SQLite records for same-tenant peers, other campuses/sections/years, draft/published results, missing links and forged identifiers. Live verification uses the signed-in demo student; it does not alter attendance, submit assessments, messages, fees or leave. This is role-boundary validation, not a claim of a full penetration test or final school acceptance.

Live verification also found the standard student role lacked assignments.view, blocking its own submissions/tests/grades/badges despite the intended learner scoping in those APIs. The standard student grant now includes that view permission; management/review grants remain absent. Staff Homework/Assignments navigation stays hidden for students, whose learner actions are inside My Learning.

Student Learning presentation also removes rubric/moderation tabs, staff question-bank counts, student directory search and the disabled learner selector. Approved portfolio evidence no longer offers student review controls.
