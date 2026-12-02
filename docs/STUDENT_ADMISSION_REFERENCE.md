# Full-width student admission

The existing school theme is retained. Students has Add student / admission, Enrolled students and Left / archived students tabs. Add student is a normal full-width page form. Profile/edit dialogs remain available for existing records. Direct admission writes canonical records in one D1 batch; no payment is recorded and no voucher is silently generated.

## Reference field register

| Section | Fields and destination |
| --- | --- |
| Academic | Academic year, admission date/number, campus, class and section → students/enrollments. Student category/source → existing student columns. Admitted course, current course, referral, payment cycle, note and description → student admission_details_json. Pre-admission → applicant status, no active enrollment or fee assignment. |
| Personal | First/last name, gender, DOB, B-Form/CNIC, blood group, religion, nationality, birth place, mother tongue, personal email, SMS mobile, previous institution/class → existing student columns. Urdu name, education email, other phone and Extra field 1 → admission_details_json. Photo upload/capture → R2, storage_assets, student_documents and student.photo_asset_id. |
| Family | Existing guardian lookup by CNIC, phone or name. Name, CNIC, relation, occupation, SMS/alternate mobile, email, street/building address and city → canonical guardians/student_guardians/families. Nationality, landline, WhatsApp mobile, province, marital status and institution studied → guardian.details_json. Emergency selection also updates the student's canonical emergency contact. Multiple guardians supported; first is primary. Existing guardians are linked, not overwritten. |
| Fees | Select an existing campus/year/class fee structure and show its actual services/amounts. Per-service fixed/percentage discounts, reason, start date and optional expiry → fee_concessions. Explicit approval during save requires finance.approve; otherwise pending. Existing fees.assign and fees.manage permissions are required for assignment/concessions respectively. Price options require fees.financial. Billing uses configured service frequencies. |
| Transport / hostel | Show services when they exist in the selected structure; do not invent transport or accommodation management modules or unsaved extra charges. |
| Completion | Save & close, Save & new, optional print. In-app confirmation. Atomic save, duplicate admission/guardian validation, request replay protection. |

The profile displays supplemental admission/guardian information. Student supplemental admission fields are editable with the existing profile save. Monthly fee is calculated from active canonical fee assignments and approved effective concessions, and cannot be independently overwritten through the profile while an assignment is active. Future vouchers use these same concessions; expired/pending concessions do not apply. Discount category amounts are capped at the eligible service subtotal.

Identity checks, record access and campus permissions remain server enforced. No Meta setup or WhatsApp billing changes. Production testing must not leave fictional admissions in the freshly cleared school database; transaction, photo, discount and invoice tests use isolated SQLite and mocked object storage.
