# Learning layout refinement — 2026-10-24

Addressed the supplied screenshots showing a long teaching note in a narrow three-column resource card and LMS navigation items hidden behind horizontal scrolling.

- Desktop Learning navigation uses seven equal columns, displaying all 14 authorized navigation items in two rows. Labels wrap inside each card, with explicit active, hover and keyboard-focus states. Tablet/mobile layouts use four/two columns and additional visible rows rather than sideways scrolling.
- Resource Library entries occupy the complete available width in a single-column register. Filters shrink within the workspace; long text wraps; resource preview text is limited to four visible lines to keep the register compact. Full content is retained.
- Text resources now provide Read resource instead of a nonfunctional Open link action. The shared native dialog preserves line breaks, wraps long words and supports focus containment, Escape and Close. Review-queue entries can also be read fully before approval. File and external-link behavior is preserved.
- Existing resource content, CRUD, permissions and storage are unchanged. No schema migration is required.

Validation: browser fixture using the actual Learning and Resource Library components confirmed 14 desktop cards on exactly two rows, navigation scroll width equal to client width, no page horizontal overflow and both resource entries equal to the entire resource-grid width. A 4,117-character fictional note was accessible in the reader including its ending; native dialog focus and Escape dismissal were checked. A narrow iframe preview was blocked by preview framing policy, so mobile breakpoints were not browser-verified. Temporary fixture routes are excluded from publication. Production build and TypeScript passed; all 239 regression tests passed.

The user's supplied Resource Library screenshot also confirms that the AI-generated lesson was saved. Sprint 11 generation and saving are therefore verified from user-provided evidence. Advanced LMS Sprints 1–12 are delivered; no further numbered sprint has been selected.
