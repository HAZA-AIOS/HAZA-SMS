# Search-first dashboard lists and fixed-header dialogs

Use SearchFirstList for dashboard record collections. It shows search controls without mounting record markup initially. A search needs at least two characters. Results match every search token and render 25 records per page. Clearing the search hides records again. Header actions remain accessible, so adding a record never requires finding an existing record first. Existing directory-specific search flows remain in place. Form controls, lookup options, KPI cards, CSV validation previews and assessment question runners are not record registers and are not gated.

The component is applied to 112 record containers across academic, fee, payroll, access, attendance, learning, operations and related dashboard workspaces. Large lesson planning data additionally uses metadata-only bootstrap and server search capped at 100 matching units/lessons. Unit lookup options and summary counts remain available before searching. Other modules retain their existing data-fetch contracts; their record markup is gated and paginated, but this increment does not claim to migrate every endpoint to server-side pagination.

Learning modal headers sit outside a separately scrolling lms-dialog-body. Desktop dialog panels target 70% of the viewport, with the existing dashboard zoom compensated. Mobile panels use safe viewport margins. This includes resource, framework, objective, plan, activity, submission, rubric, portfolio, intervention and question dialogs. Syllabus retains its existing header/form split. Other existing dialog headers receive sticky positioning.

Resource class choices include school-wide null-campus classes. Lookup choices respond to selected campus/year/class and clear incompatible class/section values when their parent changes. Resource save validation accepts school-wide and year-independent classes while retaining organization and campus checks.

## Live planning and curriculum search
Units, lessons, calendar, review queue, objectives, frameworks, domains and alignments search as users type (250 ms debounce, first character). Their list filter dropdowns are removed; blank search still hides records. Planning cancels obsolete requests and ignores late responses. Other modules retain explicit search submission. Create/edit academic selectors and server authorization remain unchanged.
