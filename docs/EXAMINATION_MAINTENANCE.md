# Examination maintenance and full-width forms

The Examination workspace keeps its existing tabs, dashboards and workflows. All create/edit forms now use the full available width, including exam types, grading schemes/bands, assessment setup, timetable and events. Performance filters, marks entry and result-review workspaces also retain full available width. Inline edit panels replace narrow edit popups; confirmations and reasons use the shared centered application dialog.

## Maintenance controls

| Area | Controls and boundaries |
| --- | --- |
| Exam assessments | Edit unused draft assessment details; rename draft/marks-entered assessments without altering marks; delete only untouched drafts with no marks or publication history. Submitted/approved/published assessments must follow the existing return/unpublish workflow. |
| Exam types | Edit descriptions and codes; activate/deactivate; delete unused types. Linked assessment modes, approval policy and weight defaults cannot be altered. |
| Grade configuration | Edit scheme name/code and default designation; activate/deactivate; delete unused schemes and their grade bands. Grade ranges/points can be edited/deleted only before the scheme is referenced by assessments. Overlaps and duplicate codes/labels are rejected. |
| Examination timetable | Edit name, placement, date, time, room, invigilator and instructions; cancel while preserving history; delete mistaken entries. Room/invigilator conflicts exclude the edited record itself. |
| Events | Edit details, dates and audience; cancel while preserving history; delete mistaken entries. Only organization-wide administrators can maintain school-wide events. |
| Marks / approval / cards / analysis | Existing permissioned marks entry, submission, approval, publication, return/unpublish and printing/export controls remain. Computed result rows do not get arbitrary CRUD controls that could bypass the result workflow. |

Dark CRUD surfaces use centered white SVG icons with explicit labels and tooltips. Linked/protected deletes are disabled in the UI and independently rejected on the server. Management lists include inactive exam types and grading schemes so they can be reactivated. Creation selectors use active configuration only.

## Validation and integrity

`/api/examination-schedule/records` exposes PATCH/DELETE only for a fixed allowlist of entities and field columns. It enforces same-origin requests, permissions, tenant/campus boundaries, school-wide configuration scope, rate limits, valid foreign references, dates/times, marks, grade boundaries and duplicate codes. Optimistic updated-at checks and atomic dependency guards prevent destructive races with marks/publication and linked assessment creation. Every successful mutation is audited. No existing school records are changed by deploying this feature.

The grade-band create query now writes the canonical `grade_label` column, fixing a pre-existing invalid-column error. Adding bands to an already referenced scheme is blocked to preserve calculated result history. Assessment creation also rejects non-finite numeric values.
