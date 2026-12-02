# HAZA-SMS interface requirements

- Use the shared `useAppDialogs` in-screen confirmation and note dialogs for new or modified application actions. Do not introduce native browser `confirm`, `prompt` or `alert`. Await explicit confirmation; cancellation must not perform the action. Keep dialogs centered and theme-aware.
- Keep archived/deleted learning content out of active lists and selectors. Retained records belong in Learning's separate Archived items tab; preserve authorized scope, history and existing results.
- Preserve existing dashboard structure and dimensions. Forms use the available page width.
- Every new or expanded Learning content module must include blank/sample CSV download, content export and validated bulk import as described in `docs/lms/CSV-CONTENT-WORKFLOW.md`.

- Record lists throughout dashboard modules must start hidden until the user performs a search. In Learning, clicking or focusing the search box counts as browsing: show a bounded list immediately and filter live as the user types; clearing returns to the bounded browse list. Use SearchFirstList with bounded result pages; keep forms, lookup options and KPI summaries available. For large datasets, use metadata-only initial requests and server-side search.
- Search interaction default (all modules): when a user focuses or clicks a list search box, show a bounded set of matching records immediately; filter that set as each character is typed without requiring a separate Search click. Clearing the query restores the bounded browse list. Keep large datasets paginated or otherwise bounded.
- List actions: every actionable record list should expose the appropriate view/edit/delete or other CRUD actions as icon-only buttons (no visible action text), with accessible names and tooltips. Do not invent CRUD for read-only reports or records the user's permissions do not allow them to change.
- Popup panels should occupy about 70% of desktop viewport width, with a fixed title/header and a separately scrolling body. On phones use the available width with safe margins. Do not scroll the heading out of view.

- Learning record lists open on search focus and filter live from the first typed character. Planning and curriculum lists have no listing filter dropdowns. Keep academic selectors inside create/edit forms and preserve authorization scope.
