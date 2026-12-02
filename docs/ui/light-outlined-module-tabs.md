# Light-theme outlined module tabs

First pass requested for Original Mint Light only. Shared tab treatment uses rounded outlines, transparent inactive surfaces, a soft Mint selected state, 13px labels and subtle monochrome line icons without icon tiles. Counts, selected-state classes, keyboard focus, disabled attributes and click handlers are retained. Existing emoji tab icons are wrapped with a dedicated attribute and hidden only in Mint, where the small line icon is displayed. Existing SVG tab icons remain available without a background. Dark styling remains outside this change.

Coverage: dashboard-workspace tab container families (including nested tabs) and module navigation, across configuration, academics, fees, attendance, access control, student/staff directories, LMS, communications, reports, operations and security. Sidebar, homepage action cards, public landing pages and print media are excluded. No API, database, permission or form structure changes.

Validation: TypeScript and all 508 regression tests passed. Production build passed. Real academic and configuration components reviewed in the fictional browser preview, including selected tabs and counts. New visual CSS is screen-only and scoped to the Original Mint dashboard root. This does not claim a production browser test for every module or physical device.
