# Professional home dashboard accents

Home-only refinement following the supplied screenshot: neutral content surfaces, softly tinted section headers, restrained teal/blue/violet accents, and six coordinated action-button palettes. Primary home controls use deep emerald. Personal staff home shares the same panel treatment. Existing KPI colours, layouts, dimensions, navigation handlers, records and permissions are unchanged. No new animation is introduced. Public pages and other dashboard modules are excluded.

Implementation: semantic CSS hooks in HomeDashboardPanel and a scoped screen-only dashboard-home-colours.css imported after existing theme/KPI styling. Decorative panel shadows are softened; coloured headers are clipped to the existing rounded corners.

Validation: TypeScript and production build passed; seven focused dashboard consistency/performance/module-persistence checks passed. All 13 declared action colour pairs meet normal-text contrast 4.5:1. Actual components visually reviewed in Mint and Dark with fictional fixtures. No production data mutation is needed.
