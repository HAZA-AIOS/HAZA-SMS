# Learning confirmations and archives

Persistent UI rule: new or modified modules must use `useAppDialogs` for confirmation and note prompts. Never use browser `confirm`, `prompt` or `alert`. Destructive actions must await an explicit answer before the request; Cancel, Escape, close and unmount must not execute the action. Capture form data before awaiting. Use the shared, centered, theme-aware in-screen dialog without changing dashboard dimensions.

Active Learning workspaces filter retained archived/deleted content through `activeLearningData`. The full-width Archived items tab reads the existing authorized API responses and groups retained records by learning section. Syllabus and portfolio skills provide an explicit archived query while retaining existing tenant, campus and staff scope. Learner and guardian archive queries are denied where those endpoints are staff-only.

Do not permanently delete retained records to clean a list. Existing history, results and links remain stored. A truly removed record (such as an alignment) has no restorable archive row; its audit history remains. The archive register is read-only in this increment. CSV imports and normal selectors continue to work with active records.
