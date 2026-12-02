# Teacher access boundary review

Ordinary teacher accounts use a teaching workspace. The school-wide student administrative directory, staff directory/finance, Operations and bulk Email/WhatsApp administration are not part of that role. Teachers retain Learning, assigned teaching work, own staff attendance/leave, assigned student attendance, timetable and relevant messages. Explicit separate administrative roles remain separately permissioned.

The live DEMO teacher attendance endpoint already returned only its own row. Its old labels said “across every campus” and displayed default Present/09:00/13:00 on an unmarked day. The personal view now labels its scope and does not fabricate attendance values. Both initial server data and API refresh must retain the same scope.

Email and WhatsApp tabs and endpoints require organization-wide channel permissions. Personal communication contains published, unexpired announcements for the viewer’s audience, own message threads and notifications, and an authorized recipient list. Contact IDs are validated again on send. No outbound messages are used for verification.

Examination navigation hides creation, configuration and scheduling tasks unless the matching management permission is present. Ordinary teachers keep assigned-subject marks/results and their relevant timetable. The LMS organization settings tab is hidden from teachers. Personal home shortcuts lead to teaching work and “My Attendance”; the administrative directory search is not shown without directory access.

## Verification scope

Eleven executable regression scenarios cover effective role permissions, real authorization with a missing staff link, own-only attendance/leave/corrections, notice audience/expiry, message recipient checks, every bulk channel GET denial, assigned learner/subject/section/year boundaries, gradebook CSV and unauthorized scoring, portfolio comments and guessed skill IDs, intervention mutation denial, formal result registers/rosters, own timetable/workload and class-incharge attendance options/recent summaries. The ordinary teacher profile, an explicitly delegated role and school-wide administrator are treated distinctly. Existing server-side origin/rate-limit tests remain separate from the scope fixtures. No live messages, marks or attendance records are changed during validation.

The audit does not replace the remaining Sprint 24 physical-device, representative-load and production D1/R2 recovery drills. WhatsApp webhook replies and payment pause are unchanged.

## Personal leave and office corrections update
Teachers use a full-width leave application with their profile displayed automatically; only dates and reason are entered. The server resolves the linked employee, current year and active casual/general leave policy; no active policy/current year blocks submission with office guidance. Requests remain pending for office approval. Teachers cannot submit attendance corrections, including through direct API requests. Existing attendance remains read-only; corrections are handled by the office.

Personal daily attendance now renders status/times/office notes as readable text rather than disabled editing controls. Daily/monthly campus is resolved from the employee profile by the API, ignoring caller campus overrides; the UI displays the registered campus as text. Date/month controls remain available for browsing records.

## Self attendance clarification
Teachers may record their own same-day check-in and subsequently check-out. Campus and date are resolved on the server from their active profile and Pakistan date. Saved check-in/check-out cannot be overwritten; other staff, past dates and office-marked absence/leave are rejected. Attendance corrections stay office-only. The page offers time inputs and an explicit save action; monthly history stays read-only.

Check-in and check-out now have separate forms and save buttons. Check-out is enabled only after check-in is saved, and the API refuses a combined initial check-in/check-out submission.
