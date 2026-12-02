# Advanced LMS Sprint 23 — Advanced question formats and secure teaching media
Implemented 1 November 2026. Baseline v250. Existing Site and school branding preserved; WhatsApp billing/testing remains paused.

## Delivered
The question bank now offers 12 formats: the existing nine plus classification, image hotspot and diagram labelling.
- Classification: 2–8 categories, 2–12 items, explicit optional partial credit. Keyboard-select and pointer drag/drop controls produce the same item/category mapping.
- Hotspot: one image point, using pointer selection or horizontal/vertical percentage entry. Private answer rectangles accept any point inside a configured region, including its boundary. 1–12 regions; rectangle width/height at least 1%, all coordinates within 0–100. Full credit or zero, no unannounced partial marks.
- Diagram labels: numbered visible image regions and shuffled label choices. Correct label mappings stay private; each label can be used once. Optional per-region partial credit.
- Optional school-hosted image/audio stimulus on existing formats, including short-answer/listening tasks. Supported common signatures: PNG/JPEG/WebP and MP3/WAV/Ogg, maximum 10 MB per upload. No external media URLs, SVG or executable attachments.
- Structured authoring, teacher preview, review/publication, immutable question/assessment snapshots, internal JSON/CSV round trips, blueprint reuse, timed save/restore/scoring and teacher-readable frozen response summaries.
- Built-in easy/medium/hard times for the new formats, still overridden by existing timing profiles, question metadata, assessment settings and accommodations.
- Media failure messages tell learners to contact staff; timers continue. Playback never autoplays or pauses/resets deadlines.

## Access, persistence and recovery
Additive migration 0087 creates immutable bank-scoped media metadata. Uploads require authorized staff bank access, same origin, a bounded request, rate limits and MIME/signature checks. Upload audit stores bank ID, kind and byte count only.
Image/audio bytes reside in R2 at immutable generated keys. No replacement or delete endpoint exists. Uploaded files remain retained even if detached from a draft, because immutable question versions may reference them. Metadata is included in database backups; the database snapshot does not embed R2 file bytes, which must be retained under the existing object-storage recovery policy.
Question saves, imports and review/publication validate the media reference against the same organization/bank and media kind. Copying media-bearing exports to another bank/school requires re-uploading/rebinding the file. Answer/category/label identifiers are regenerated on author/import while preserving mappings.
Staff may preview bank media within their bank access. Students can download only media present in their own frozen in-progress attempt, with enrollment/assignment checks; timed attempts additionally require the referenced question to be active and unexpired. Before open, after completion, after expiry/suspension, other learners and guardians cannot fetch it. Responses are private/no-store, nosniff and support bounded single byte ranges for native audio playback.
Image answer areas, correct category IDs, diagram label keys, partial-credit policy and all existing private explanations remain absent from learner projections. No public file links or new permissions are introduced.
If reverting source, retain the additive media schema and files. Do not erase media or historical snapshots as a rollback.

## Validation
398 regression tests pass. New behavioral tests cover:
- All new answer shapes, boundaries, partial credit, malformed identifiers/coordinates and private projections.
- Full create/review/publish/start/open/autosave/restore/frozen-score journeys for all three types.
- Expired hotspot edits discarded in favor of the acknowledged answer.
- Internal import/export regeneration, audio stimulus projection and form parsing.
- Upload bank/tenant/type/signature checks, immutable metadata, byte ranges and before-open/after-complete/cross-user download denial.
Local interactive QA used temporary clearly labelled fictional pages/media. Classification selects and drag/drop, pointer/keyboard hotspot entry, diagram selections and captured response JSON were verified. A generated one-second WAV loaded in native controls with autoplay=false. All temporary QA routes were removed before packaging. No production learner data, grades, badges or certificates were created.
Signature checks are not a full image/audio codec validator; teachers must preview uploaded files. Provide an equivalent alternative assessment or existing accommodation for learners unable to access an image/audio task. Touch-specific interaction, full accessibility review, live school-role acceptance, device codecs and production load remain Sprint 24 checks.

## Interoperability boundary and sprint status
Existing internal JSON/CSV formats support these new definitions; this release does not claim QTI, SCORM, LTI or externally portable credential conformance. Those optional standards require a separately defined scope.
1–22: prior implementations.
23: selected advanced formats and secure teaching media (this release).
24: end-to-end school acceptance and release readiness, including real teacher/student/parent journeys and recovery checks.
Deferred: WhatsApp payment method resolution and controlled voucher/receipt delivery.
