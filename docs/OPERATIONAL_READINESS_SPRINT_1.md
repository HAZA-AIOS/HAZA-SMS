# Operational Readiness & Repair Sprint 1

## Outcome

The full application was build-verified and regression-tested, and a guarded organization cleanup control was added under **Security & Audit → Data cleanup**.

## Module audit

| Area                                  | Verification                                                            | Result |
| ------------------------------------- | ----------------------------------------------------------------------- | ------ |
| Authentication and authorization      | Server-side owner check; organization boundary retained                 | Pass   |
| Admissions, students and guardians    | CRUD and cleanup coverage                                               | Pass   |
| Staff and public profiles             | CRUD, landing-page data and cleanup coverage                            | Pass   |
| Attendance and biometrics             | Staff/student flows, security controls and cleanup coverage             | Pass   |
| Academics and examinations            | Existing regression suite; academic structure protected                 | Pass   |
| Fees, finance and payroll             | Existing reconciliation, correction and closing tests; cleanup coverage | Pass   |
| Communications and public content     | Existing regression suite; cleanup coverage                             | Pass   |
| Operations, monitoring and compliance | Existing regression suite; cleanup coverage                             | Pass   |
| Backup and recovery                   | Recent successful snapshot required before cleanup                      | Pass   |
| Production build                      | Next.js production build                                                | Pass   |

## Cleanup boundary

The cleanup removes operational, personal and transactional records, including students, guardians, staff, admissions, attendance, biometric templates/events, fees, finance, payroll, public content, communication, uploaded files, monitoring and non-owner memberships.

It preserves:

- organization and subscription state;
- the current Super Administrator's access;
- roles and permissions;
- campuses;
- academic years and terms;
- grade levels and subjects;
- classes and sections;
- completed recovery snapshots.

## Safety controls

- Super Administrator and organization-wide authorization is required.
- Requests must be same-origin.
- A successful recovery snapshot less than 24 hours old is mandatory.
- The exact school-specific confirmation phrase must be entered.
- Cleanup is rate-limited to once per day.
- Junction records are deleted before their parents.
- Uploaded objects are deleted from storage after database cleanup.
- The old audit trail is replaced by one cleanup audit entry recording counts, preserved data and the recovery snapshot ID.

The cleanup is deliberately not automatic during deployment. An authenticated owner must review the live counts and execute it from the dashboard.
