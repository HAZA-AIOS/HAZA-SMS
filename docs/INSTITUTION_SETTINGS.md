# School and campus configuration

School Profile and Campuses retain the existing full-width workspace layout. Each school owns its settings, uploads and numbering. Screenshot values, including bank accounts, are reference material and are not copied into any tenant.

## School defaults

- General information remains canonical for school name, contact details, timezone, currency and date preferences.
- Registration & banking adds country, registration/affiliation number, tax number/NTN, bank name, account title, account number and optional IBAN.
- These bank fields are payment instructions printed on fee vouchers. They do not create or alter financial ledger/deposit accounts.
- Currency is a denomination label; changing it does not convert stored transactions. Configure it before entering financial records.
- New registrations use `{school}-{seq}` so another school does not receive a TMS prefix. Existing formats and existing student IDs are preserved.

## Campus overrides

- Each campus has full-width registration, contact, banking and official-files sections.
- School contact/bank defaults can be inherited, or replaced with campus-specific information. Checking inheritance retains the saved local values for reuse later.
- Address and branding inheritance continue to be controlled in the existing campus information form.
- Optional student-number format overrides support `{school}`, `{campus}`, `{year}` and exactly one `{seq}`. Clearing the override restores the school format. Digits and the atomic sequence remain school-wide; numbers do not restart at each campus.
- Manual student IDs and historical numbers remain unchanged. Normal uniqueness constraints still apply.

## Official files

Primary/secondary logo, report header, report background, principal/vice-principal/section-head/accounts/examination-controller signatures, paid stamp and PDF student handbook are available at school and campus level. Each asset type uses the latest uploaded file. Image assets require PNG/JPEG; the handbook requires PDF; size limit is 10 MB.

Configuration downloads retain normal role/tenant/campus checks. The print artwork endpoint serves only logos and report headers, never signatures or other private documents. TMS retains its original logo when no replacement is configured. Other schools use their own uploaded logo, or a neutral initials placeholder.

Fee vouchers, individual receipts, consolidated receipts and admission printouts use campus branding and inherited address/contact information. Fee vouchers include the resolved payment instructions. Printed fee amounts use the configured school currency without changing stored totals.

## Boundaries

No outbound SMS/WhatsApp delivery is enabled by this release. No speculative toggles are offered for unsupported template layouts or workflows. Existing attendance/geofence, finance approval and document access policies remain in their dedicated modules. Bank instructions are not payment-card credentials. Changes are permission checked and audited.

Migration: 0093 (additive profile columns and optional campus student format). Regression coverage includes tenant isolation, validation, saved-override retention, numbering, artwork access and actual voucher/receipt rendering using an isolated fictional SQLite database.
