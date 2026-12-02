# Staff profile and CSV reference

The supplied employee screenshot defines the field grouping and desktop alignment. The existing HAZA-SMS shell, school logo and purple theme remain. New employee, Employee list, Withdrawn/archived employees and selected Staff profile are in-page tabs; adding/editing no longer uses an overlay. All five field groups span the workspace and stack responsively on phones/tablets. Separate Save & Close and Save & New actions are available for new staff. Records appear only after searching the directory.

| Reference group | Stored fields |
| --- | --- |
| Official | Campus, joining/confirmation dates, employee number, department, designation, job type, education, experience, bank, account number. Existing category, employment schedule and probation fields remain. |
| Basic | First/last name, father/mother names, gender, religion, nationality and preferred name. |
| Personal | Birth date/place, blood group, marital status, CNIC/expiry, social security number, NTN, EOBI, disability details, photo. |
| Contact | Building/flat/floor, street address, city/province, email, postal code, personal mobile, landline and SMS mobile. |
| Emergency | Person name/relation, mobile/landline, building/street, city/province. |

Job type (permanent/temporary/contract/visiting/intern) is distinct from employment schedule (full_time/part_time/etc). Department, designation and bank remain text fields with suggested department/designation values, rather than fabricated master-data management. Employee IDs are read-only after creation. Campus changes require the audited transfer tool. Archiving is recoverable and uses the existing archive permission. Bank, NTN, salary and payroll notes require staff.financial in both UI and API/CSV. No automatic login account or biometric enrollment is created.

## Bulk files

Students are unrelated to this change. Staff → Bulk tools provides dynamic Sample CSV and Blank CSV matching the full staff profile. Downloads use the staff_v2 schema, with financial columns omitted for users lacking staff.financial. The sample is entirely fictional and uses a configured campus code. Export current staff uses this same full-profile schema, allowing existing records to be edited and reuploaded.

- CSV supports UTF-8, quotes/commas, BOM and friendly legacy column aliases. Dates accept YYYY-MM-DD or DD-MM-YYYY / DD/MM/YYYY. Preserve leading zeroes by treating CNIC, phones and account numbers as text. Use whole PKR salaries and whole experience years 0–99.
- Maximum 300 rows, 2 MB. Validate before import, then confirm in the app. A commit revalidates and writes its rows atomically. Failure does not leave a partially imported file.
- Create new employees only rejects existing or repeated numbers. Complete staff_v2 rows require name, father name, gender, birth date, CNIC, department, designation, joining date, SMS phone and campus. Legacy files retain their previous required-field compatibility.
- Update existing employee numbers only requires staff.edit and an existing employee number in the same organization/campus. Present optional columns with blank cells clear their stored values; omit a column to preserve it. Do not delete the required headings. Never use import to transfer campuses. Active/archived changes require staff.archive.
- Photos, qualification documents and detailed career history remain secure individual uploads/records; CSV contains the education summary and years of experience. No arbitrary photo URL is fetched.
- `lib/staff-profile.ts` is the shared field register used by create, edit, import and export. Migration 0091 adds missing reference fields without changing existing records.
