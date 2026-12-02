# Consolidated workspace component registration
Before composition: register app/ui/LearningWorkspaceView.tsx as the role-aware, presentational overview. It contains summary cards, scoped next-action lists, activity instructions, class summaries and selected-learner mastery/achievements. It takes serialized safe data and callbacks; it does not fetch private question responses.
app/ConsolidatedLearningWorkspace.tsx owns filters, loading/error/empty/retry state and fetching /api/learning/workspace. Filters affect this overview and never imply that legacy modules share the same filter state.
Use existing LMS surfaces, responsive grids, semantic sections, labelled controls and status text. No new logo or changes to school branding.
