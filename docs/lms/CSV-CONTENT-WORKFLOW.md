# Learning content CSV policy and workflow

User requirement: every learning module introduced or expanded must provide a
blank CSV, sample CSV, export, validation preview and bulk upload appropriate to
its content. Preserve existing page dimensions and use full-width forms. Extend
`LMS_CSV_TYPES` and the import/export engine with the module, plus tests. Do not
silently claim coverage for unsupported content types.

## Available course content

The shared toolbar is available to organization-wide school administrators in
Learning, on every tab. Its type selector covers frameworks, domains/strands,
learning objectives, academic curriculum mappings, objective alignments, teaching
units, lesson plans, resource link metadata and syllabus topics. These are course
content records. Student submissions, grades, attendance, finance, uploaded file
bytes and certificates are not bulk-authored through these templates.

Downloads include a blank CSV, an illustrative sample, the school's current
content, reference names/codes and a guide with a prompt for another chat. Samples
are examples, not official curriculum requirements or automatically seeded data.

Use exact school reference names/codes. Records refer to each other by codes and
academic scope rather than foreign tenant IDs. Existing export `record_id` values
allow safe renaming in the same school; clear them for a different school. Import
matching and every SQL write remain tenant-scoped. No records are copied to a
newly registered school. Student/parent/campus-only accounts cannot use these
administrator tools, and each content type also requires its existing management
permission.

## Import sequence

1. Frameworks, then domains (parent rows before child rows).
2. Objectives; review and approve through the normal LMS.
3. Academic curriculum mappings, then alignments of approved objectives.
4. Units, then dated lesson plans with optional approved objective-code links.
5. Resource links and syllabus topics.

UTF-8/BOM and multiline quoted cells support Urdu and long lesson descriptions.
Strict parsing rejects malformed quotes, wrong headings, invalid references,
ambiguous scope, cycles, duplicates, invalid dates, excessive lengths and invalid
URLs. Files are limited to 200 data rows / 2 MB; exports to 2,000 records per type.
Resource files are uploaded in Resource library, not embedded in CSV.

Validate first. The preview reports creates, changes, unchanged rows, errors,
warnings and before/after values. A checkbox records review. Import revalidates
all rows and compares the file/record snapshot digest; stale previews require
validation again. A transactional D1 batch applies all content, links, resource
version history and the audit entry, or none. Large linked-objective imports must
be split to stay within the bounded write budget. Rows omitted from a file are
never deleted. Blank optional fields explicitly clear their stored values.

New/changed objectives, units, lessons and resource links are Draft, even when a
CSV says approved/published. Unchanged rows retain their status. Changes to
reviewed content warn that review/publication will be required again. Syllabus
completion history is preserved. No CSV operation grants roles or publishes
content to students.

## Main and Hadi

Frameworks, strands and objectives belong to the school organization. Mappings
and resource links may use a blank campus for the whole school. Units, lessons
and syllabus topics accept an explicit campus or `All Campuses`. The latter
expands to separate records for every active campus of the signed-in school,
with a maximum of 400 expanded records per import. Exported record IDs must
use explicit campuses. Grade names in the class column resolve only when
exactly one eligible class exists for that grade; ambiguity is rejected. Schedules and student evidence
remain separate. This is the default content-preparation policy for this project;
it does not seed these records into unrelated schools.

## Verification

The SQLite-backed CSV route tests run with all schema migrations and check full
import/export round trips for all nine types, draft-only creation, links, resource
versions, invalid references, tenant isolation, stale previews, permissions,
origin/rate limits and rollback. Pure CSV checks cover Urdu, multiline quotes,
spreadsheet formula protection and file limits. No production course records need
to be imported to test this feature.

Lesson dates may be blank while content is Draft. Such lessons display as Unscheduled; set a date before submission, approval or completion. The CSV toolbar also accepts pasted CSV text for content prepared in another chat. The same validation, review and size limits apply.

## Reusable course content (all academic years)

Units and lessons accept `All Academic Years`. They are undated, editable course
originals, with recurring term labels rather than one year's term ID. They appear
in future years without copying or annual re-import. Campus expansion remains
limited to active campuses in the signed-in school. A class must itself be shared
across years. Existing year-specific Reception content is not converted.

For compatibility with existing foreign keys, a reusable unit retains its original
provenance academic-year ID internally. The reusable flag, not that ID, controls
applicability. Re-import matching ignores that year for reusable content, preserving
identity even after rollover. Exports emit `All Academic Years`, never the provenance
as a delivery-year restriction. A configured active academic year is required for
the initial import; no synthetic academic years are created.

School administrators can edit individual reusable units/lessons. Use the unit's
**Create session copy** icon to instantiate the unit, its lessons and objective
links for an active year. Copies start as undated Draft plans; assign their dates
normally. The source remains unchanged, and later source edits never rewrite an
existing delivery copy or student history. Only one copy per source/year is allowed.
Date fields on reusable originals are rejected to prevent annual schedules from
leaking into future years. CSV import never publishes content to learners.

Migration 0095 is additive: columns and scope indexes only, no table rebuild,
record deletion, or rewrite of existing plans or evidence.
