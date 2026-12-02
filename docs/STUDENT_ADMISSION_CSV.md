# Admission CSV import

Use Students → Bulk tools → Sample CSV or Blank CSV. Downloads use the selected import campus. Sample contains two clearly fictional siblings; replace/delete sample rows before real use. The sample includes configured academic year, class, section and fee package references. No student is created by downloading or validating.

The UTF-8 CSV uses template_version=admission_v2. Keep its headings; their order can change. The template includes all academic/personal admission text fields, two guardian groups and three discount groups. Images/camera capture are not CSV data: attach student photographs from their profile afterward.

- Required: first_name, gender (male/female/other), date_of_birth, admission_date, academic_year and at least one guardian. An enrolled student also needs class; use pre_admission=yes for an applicant.
- academic_year, class, section and fee_package accept configured IDs, codes or exact names. Ambiguous names are rejected; use IDs. The campus comes from the upload screen. Sections must belong to the selected class/year/campus.
- admission_number may be blank; bulk import assigns a stable unique number. Keep phone and CNIC cells as text to preserve leading zeroes. Dates accept YYYY-MM-DD or DD-MM-YYYY. Booleans accept yes/no, true/false or 1/0.
- guardian_1_* and guardian_2_* contain identity, relationship, contacts, address, occupation and consent. Blank unused groups completely. Existing guardians are linked by ID, CNIC or matching phone/name; existing guardian details are not overwritten. Add equivalent guardian_3_* through guardian_6_* headings if needed.
- fee_package assigns an existing school fee structure. payment_cycle is monthly, quarterly or annual as configured. Set defer_fees=yes to deliberately defer assignment; pre-admission does not activate enrollment or fees. CSV does not create new fee structures.
- discount_1_* through discount_3_* specify service (fee category ID/code/name in selected package), type (fixed/percentage), positive whole value, reason, starts_on and optional ends_on. Add equivalent groups through discount_10_* if needed. Blank an unused group completely. Set approve_discounts=yes only when authorized; otherwise discounts remain pending and do not reduce invoiced fees until approved.
- opening_balance_due accepts signed whole PKR; negative means advance/credit. Payment collection is separate: import never posts receipts or payments.

Maximum 400 students / 2 MB. The screen validates every batch before any import. Full admissions commit in atomic batches of 20. If a later batch fails, earlier completed batches remain saved; retry the unchanged CSV to skip successful rows safely. Editing a successfully imported row does not update that student: edit their profile instead. Exact duplicate rows should be removed before import.

Existing 12-column CSV/HTML-table legacy imports and legacy exports remain compatible. Legacy files do not assign admission fee packages/discounts; use admission_v2 for the complete form workflow. All imports retain permission checks, campus scope and audit entries.
