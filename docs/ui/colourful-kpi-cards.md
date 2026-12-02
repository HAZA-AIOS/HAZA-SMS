# Colourful dashboard KPI cards

Reference: the supplied fleet analytics cards, adapted to the existing dashboard structure. Static decorative rings, coloured inset accents and six coordinated colour families: teal, blue, amber, violet, rose and cyan. Dark uses rich tinted surfaces and light text; Mint uses deeper medium-tint surfaces, darker accents and dark text for clearer separation from the light canvas. Existing icons, values, links, layout dimensions and responsive grids are retained. The decorative rings are not a data visualization. No animation or hover movement is applied to the targeted KPI cards.

A shared screen-only stylesheet (`app/styles/dashboard-kpi.css`) targets explicit KPI containers across home, personal summaries, admissions, students, staff, attendance, academics, exams, fees, LMS, communications, portals, reports, security, analytics and monitoring. Ordinary content panels, forms, tables, account-detail cards and public pages are excluded. No database, API or authorization changes.

Validation: production build, TypeScript and all 508 regression tests passed. Browser preview of actual home and academic components inspected in Mint and Dark using fictional fixtures. Existing live dashboard provides the final deployment smoke check. No real financial or operational records are created or modified by the release.

Light-theme depth refinement: all six normal and supporting text pairs pass WCAG 4.5:1 contrast; source comparison confirms every non-Mint rule is unchanged.
