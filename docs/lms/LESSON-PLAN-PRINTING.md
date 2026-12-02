# Weekly, monthly and full-unit printing

Open **Learning → Print lesson plans**, the **Print lesson plans** action in
Units & lesson plans, or the printer icon in the dashboard header on any module.
Student and parent Learning pages also include **Lesson plans / Print**.

Choose a class, campus, subject and optional section/year. Weekly prints cover
Monday–Sunday containing the selected date; monthly prints cover the whole calendar
month. Select Complete unit to print reusable, undated course content. Choose a
full teaching plan or an overview, preview, then open the print view. Its Print /
Save as PDF button uses the browser print dialog. A4 styling repeats table headers
and preserves multiline instructions without clipping. The original TMS logo and
Urdu school name are used for TMS; other organizations keep their own school name.

Detailed output includes unit descriptions, essential questions, approved aligned
objectives, lesson intentions, success criteria, starter/direct/guided/independent
activities, differentiation, assessment strategy, homework and resources. Private
review/reflection notes and question-bank answers are never included.

Access follows the signed-in school and allowed campuses. Teachers are limited to
assigned class/subject scopes; drafts are limited to their own/assigned lessons.
Staff with planning/review permission and administrators with that permission may
print drafts, which are labelled. Other accounts receive only approved/completed
units and lessons. Students use their active enrollment. Parents must have an
academic-access link to the selected child; financial-only links are denied.
Family class/campus/year/section cannot be overridden by URL parameters.

Weekly/monthly views require dated session copies; reusable originals remain
undated and can be printed directly in Complete unit mode. Printing does not
schedule or publish content. Empty selections explain what is missing. More than
200 lessons are rejected rather than silently truncated. Existing units/lessons
CSV downloads and imports remain the content-management workflow; no new CSV
schema or database migration is introduced for this read-only print feature.

The authenticated endpoint is `/api/learning/lesson-plan-print`. Print requests are
rate limited and audited by period, layout and row counts. Responses are private,
no-store, use escaped text, and have a restrictive content security policy.
