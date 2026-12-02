# Fictional learning trial — Sprint 24 continuation

All sample records are marked DEMO and belong to a dedicated DEMO academic year/class within the selected school campus. No current-year selection, existing LMS settings, real learner marks, WhatsApp configuration, fees or payroll are modified. Sample rows will appear in school lists and aggregates when their scope is included; filter to the DEMO year and class to inspect this trial independently.

Learning → Settings → DEMO · Fictional learning trial creates the sample dataset. A separate explicit action creates the teacher, student and linked-parent logins using the school's existing roles, with random temporary passwords and mandatory first-login password change. GET never returns passwords; re-running setup never resets credentials or sample edits. Use Access Control for later account reset/deactivation. No messages are sent to the fictional contact placeholders.

| Learning section | Example |
| --- | --- |
| Overview | Fictional active learner, submitted activity queue and completed mastery |
| Curriculum & objectives | Numeracy framework, number-sense domain, approved addition objective |
| Units & lesson plans | Number confidence unit and counters lesson |
| Resource library | Reading card and manually authored teaching-draft example |
| Syllabus coverage | Addition models, in progress |
| Learning activities | Two published activities |
| Submissions & feedback | One returned/scored response and one awaiting review |
| Rubrics & gradebook | Model-accuracy rubric and published 80% example |
| Student portfolios | Guardian-visible portfolio, approved reflection and developing skill |
| Progress & interventions | Active fictional confidence check-in with an update |
| Question bank & assessments | Short answer, essay and five published question-timed challenges |
| Badges & achievements | Six badges and a certificate based on explicitly seeded fictional evidence |
| Academic AI assistance | Load fictional editor example; no AI service call until Generate is explicitly chosen |
| LMS reports | Derived activity, assessment, mastery and certificate evidence |
| Settings | Trial setup/status; real organization settings preserved |

The certificate is labelled DEMONSTRATION ONLY. Seeded attempts/finalizations are illustrative records, audited as fictional setup, not evidence that a real learner or browser user completed the tests. The API test separately starts and finishes a new attempt through the actual runner.

Verification includes foreign-key-enabled creation, idempotence, tenant separation, permission/origin/rate-limit rejection, actual runner use and JSON snapshot restoration into an isolated database. The restore test includes all populated fictional tables and preserves every row. It does not exercise production D1 APIs, live R2 byte restoration, recovery timing or representative school concurrency. Those remain in Sprint 24 acceptance.

Live dataset checks revealed a gradebook summary defect: an unscored draft lowered an 80% scored result to 40%. The summary now excludes draft/unscored entries and still includes actual scored zeroes. The individual result was already correct. A regression case covers this distinction.
