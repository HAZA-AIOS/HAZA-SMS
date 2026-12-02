# School-controlled student numbers

Configuration → School Profile includes a full-width Default student ID numbering form. Use exactly one `{seq}` token and optional `{school}`, `{campus}` and `{year}` tokens. Configure 1–10 sequence digits and the next positive number; the sequence cannot move backwards. A preview is shown before saving. Default: `TMS-{seq}`, six digits, starting at 1.

The school-wide sequence is reserved atomically. It does not reset by year or campus, and failed or rolled-back admissions may leave gaps. Existing IDs and manually entered IDs are preserved. Automatic numbers apply to complete admissions, core student creation, application-to-enrollment conversion, and blank-ID admission_v2 CSV rows. Bulk validation previews without consuming numbers; unchanged-file retries retain previously imported IDs. Legacy 12-column CSV rules are unchanged.

School Profile and Campuses stack across the entire workspace. Campus address inheritance can be toggled immediately; hiding an override no longer clears its saved value. Actual campuses are never part of demo LMS cleanup.
