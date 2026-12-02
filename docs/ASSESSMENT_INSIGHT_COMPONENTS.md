# Assessment insight component registration
Register app/ui/AssessmentInsightResults.tsx before composition. It uses existing ReportMetric and ReportTable to present report definitions, aggregate metrics, paginated records and explicit evidence limits.
app/AssessmentInsightsPanel.tsx owns staff filters, abortable loading, pagination, export links and aggregate-only AI-editor handoff. Existing delivery reports remain available alongside this workspace.
The existing AcademicAiPanel receives an optional TeachingSeed for an editable draft request. This does not generate, send, grade or publish on navigation. Its established privacy checkbox, explicit Generate button, teacher review and Resource-library draft saving remain required. Original school branding stays intact.
