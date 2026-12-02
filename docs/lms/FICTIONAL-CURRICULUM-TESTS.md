# Fictional curriculum examples and test entry

An organization-wide administrator can explicitly add the example package in Learning → Settings → Add / verify Grade 1–3 practice tests. Nothing is seeded automatically for a newly registered school. The action is tenant-scoped, rate limited and idempotent; existing edits, archived records, passwords and results are preserved.

The package contains nine original five-question banks: English nouns, Mathematics addition and Science plants for Grades 1–3. Each bank is shared, while a separate published practice assessment is created for Main and Hadi campuses (18 assessments, 45 distinct questions). The seeder verifies an existing unit and lesson for the exact grade, subject and campus before any writes. Instructions record those source titles. No imported unit or lesson is overwritten or auto-approved.

Six clearly labelled DEMO student records (one per grade/campus) provide enrollment scope; they have no credentials, contacts, fees or communications. Grade 1 Mathematics also contains linked fictional resource and teacher-draft cards, syllabus coverage, activity, returned submission/feedback, a rubric with four levels, published gradebook evidence, portfolio entry/skill and an intervention/update in each campus. The dedicated existing fictional trial supplies evidence-derived badges/certificate and an additional unrestricted DEMO practice test for its existing demo-lms-student login. Refresh that trial through Check trial setup; no password reset is required.

Academic AI retains its manually authored fictional editor example. It is labelled as an example, is not represented as provider-generated, and does not call a model until a user explicitly requests Generate draft. Sample drafts are saved in the library and require review/publication as usual.

## Student flow

My learning → Take a test (or My tests) → Choose a test → Take selected test → Start or resume attempt → Open question → select an answer → Save and submit answer. Each of the five questions has three distinct choices, one correct answer and one mark. These practice examples are untimed, allow repeated attempts, use a 60% pass mark and release the automatically scored result. Live availability, enrollment and mastery checks remain authoritative on the server.

Opening the runner no longer waits for an unrelated refresh of all assessment metadata. Learner identity takes precedence over broad campus membership when selecting assessment permissions. Student payloads and teacher preview projections contain no answer keys. Existing runner autosave, deadlines, optimistic concurrency and result release rules remain unchanged.

Staff have Preview selected test / Preview test controls showing the complete answer controls in a centered fixed-header dialog. Previews create no student attempt or grade. Parents view their child's released attempts; they cannot submit as the child. An actual attempt always requires the student's linked account.

All existing CSV sample, export and validated import facilities remain available; the example package uses the existing question-bank/assessment and content schemas.
