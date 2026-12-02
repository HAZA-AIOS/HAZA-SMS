import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import {
  enforceRateLimit,
  requireSameOrigin,
  safeMetadata,
} from "../../../../lib/security";

export const dynamic = "force-dynamic";

const directTables = [
  "admission_assessments",
  "admission_documents",
  "application_fee_assignments",
  "admission_applications",
  "admission_enquiries",
  "admission_fee_packages",
  "assessment_marks",
  "result_publications",
  "assessments",
  "grade_boundaries",
  "grading_schemes",
  "examination_timetable_entries",
  "examination_types",
  "school_events",
  "assignment_attachments",
  "assignments",
  "learning_resources",
  "syllabus_items",
  "curriculum_mappings",
  "teacher_subject_assignments",
  "class_teacher_assignments",
  "student_attendance_correction_requests",
  "student_attendance_corrections",
  "attendance_alerts",
  "student_attendance_records",
  "student_attendance_sessions",
  "biometric_liveness_challenges",
  "biometric_device_security",
  "biometric_security_incidents",
  "biometric_student_scan_events",
  "biometric_student_templates",
  "biometric_scan_events",
  "biometric_face_templates",
  "biometric_staff_shifts",
  "biometric_security_settings",
  "biometric_campus_settings",
  "biometric_devices",
  "fee_payment_batch_items",
  "fee_invoice_concessions",
  "fee_installments",
  "fee_late_fee_applications",
  "fee_invoice_items",
  "fee_payments",
  "fee_payment_batches",
  "fee_correction_requests",
  "financial_reconciliation_closings",
  "bank_deposit_transfers",
  "financial_period_locks",
  "student_security_deposit_transactions",
  "student_fee_credit_transactions",
  "fee_concessions",
  "fee_installment_plans",
  "fee_invoices",
  "student_fee_assignments",
  "fee_structure_items",
  "fee_structures",
  "late_fee_rules",
  "fee_categories",
  "financial_approval_requests",
  "expenses",
  "income_entries",
  "income_categories",
  "expense_categories",
  "financial_accounts",
  "bank_accounts",
  "payroll_items",
  "payroll_payments",
  "staff_advance_recoveries",
  "staff_advances",
  "staff_deduction_payments",
  "staff_deduction_balances",
  "staff_salary_components",
  "staff_salary_assignments",
  "payroll_periods",
  "salary_components",
  "staff_leave_balances",
  "staff_leave_requests",
  "leave_types",
  "staff_attendance_corrections",
  "staff_attendance",
  "staff_documents",
  "staff_experience",
  "staff_qualifications",
  "staff_transfer_events",
  "public_team_members",
  "staff",
  "enrollment_events",
  "enrollments",
  "student_documents",
  "students",
  "guardians",
  "families",
  "public_downloads",
  "public_news_events",
  "parent_feedback",
  "communication_announcements",
  "direct_messages",
  "user_notifications",
  "notification_preferences",
  "operation_records",
  "promotion_decisions",
  "promotion_batches",
  "promotion_rules",
  "school_schedules",
  "timetable_substitutions",
  "timetable_entries",
  "timetable_periods",
  "compliance_evidence_items",
  "compliance_collection_runs",
  "compliance_controls",
  "compliance_settings",
  "executive_risk_snapshots",
  "executive_risks",
  "continuity_governance_reviews",
  "continuity_role_assignments",
  "slo_evaluations",
  "service_level_objectives",
  "slo_governance_settings",
  "resilience_drill_steps",
  "resilience_drills",
  "resilience_drill_policies",
  "monitoring_incidents",
  "performance_daily_aggregates",
  "api_performance_samples",
  "capacity_snapshots",
  "operational_check_runs",
  "operational_automation_policies",
  "operational_monitoring_settings",
  "setting_revisions",
  "rate_limits",
  "number_sequences",
  // Newer operational modules must be cleared before their parent records.
  "migration_batches",
  "student_historical_ledger_entries",
  "whatsapp_consents",
  "whatsapp_message_logs",
  "whatsapp_financial_queue",
  "whatsapp_academic_queue",
  "whatsapp_conversations",
  "whatsapp_conversation_entries",
  "email_recipient_preferences",
  "email_message_logs",
  "lms_activity_events",
  "lms_teacher_dashboard_preferences",
  "curriculum_frameworks",
  "curriculum_domains",
  "learning_objectives",
  "objective_curriculum_alignments",
  "lms_units",
  "lms_unit_objectives",
  "lms_lesson_plans",
  "lms_lesson_objectives",
  "learning_resource_collections",
  "learning_resource_tags",
  "learning_resource_tag_links",
  "learning_resource_versions",
  "learning_resource_favorites",
  "assignment_targets",
  "assignment_objectives",
  "assignment_submissions",
  "submission_attachments",
  "submission_comments",
  "lms_rubrics",
  "lms_rubric_criteria",
  "lms_rubric_levels",
  "assignment_rubrics",
  "submission_rubric_scores",
  "lms_gradebook_entries",
  "student_portfolios",
  "portfolio_entries",
  "portfolio_comments",
  "portfolio_skills",
  "lms_progress_snapshots",
  "lms_intervention_plans",
  "lms_intervention_updates",
  "lms_question_banks",
  "lms_questions",
  "lms_question_options",
  "lms_assessments",
  "lms_assessment_questions",
  "lms_assessment_attempts",
  "lms_assessment_responses",
  "lms_question_versions",
  "lms_assessment_assignments",
  "lms_assessment_versions",
  "lms_attempt_questions",
  "lms_timing_profiles",
  "lms_assessment_accommodations",
  "lms_attempt_adjustments",
  "lms_mastery_finalizations",
  "lms_mastery_voids",
  "lms_mastery_pathways",
  "lms_mastery_pathway_assessments",
  "whatsapp_enquiry_preferences",
  "whatsapp_enquiry_replies",
  "lms_badge_awards",
  "lms_badge_events",
  "lms_certificates",
  "lms_certificate_events",
  "lms_question_media",
  "biometric_device_invites",
] as const;

async function requireOwner() {
  const auth = await authorize("security.view");
  if (!auth || !auth.organizationWide) return null;
  const owner = await env.DB.prepare(
    "SELECT 1 ok FROM membership_roles mr JOIN roles r ON r.id=mr.role_id WHERE mr.membership_id=?1 AND r.organization_id=?2 AND r.key='super_administrator' LIMIT 1",
  )
    .bind(auth.membershipId, auth.organizationId)
    .first();
  return owner ? auth : null;
}

async function summary(organizationId: string) {
  const row = await env.DB.prepare(
    `SELECT
    (SELECT count(*) FROM students WHERE organization_id=?1) students,
    (SELECT count(*) FROM guardians WHERE organization_id=?1) guardians,
    (SELECT count(*) FROM staff WHERE organization_id=?1) staff,
    (SELECT count(*) FROM admission_applications WHERE organization_id=?1) admissions,
    (SELECT count(*) FROM fee_invoices WHERE organization_id=?1) invoices,
    (SELECT count(*) FROM fee_payments WHERE organization_id=?1) payments,
    (SELECT count(*) FROM student_attendance_records WHERE organization_id=?1) student_attendance,
    (SELECT count(*) FROM staff_attendance WHERE organization_id=?1) staff_attendance,
    (SELECT count(*) FROM assignments WHERE organization_id=?1) assignments,
    (SELECT count(*) FROM lms_assessments WHERE organization_id=?1) lms_assessments,
    (SELECT count(*) FROM assignment_submissions WHERE organization_id=?1) submissions,
    (SELECT count(*) FROM student_portfolios WHERE organization_id=?1) portfolios,
    (SELECT count(*) FROM lms_certificates WHERE organization_id=?1) certificates,
    (SELECT count(*) FROM biometric_device_invites WHERE organization_id=?1) device_invites,
    (SELECT count(*) FROM biometric_face_templates WHERE organization_id=?1) biometric_templates,
    (SELECT count(*) FROM storage_assets WHERE organization_id=?1) files,
    (SELECT count(*) FROM organization_memberships WHERE organization_id=?1) memberships,
    (SELECT count(*) FROM campuses WHERE organization_id=?1) campuses,
    (SELECT count(*) FROM classes WHERE organization_id=?1) classes,
    (SELECT count(*) FROM sections WHERE organization_id=?1) sections`,
  )
    .bind(organizationId)
    .first<Record<string, number>>();
  const backup = await env.DB.prepare(
    "SELECT id,created_at,status FROM backup_runs WHERE organization_id=?1 AND status='completed' ORDER BY completed_at DESC LIMIT 1",
  )
    .bind(organizationId)
    .first<{ id: string; created_at: number; status: string }>();
  return {
    counts: row ?? {},
    backup: backup ?? null,
    backupReady: Boolean(backup && backup.created_at >= Date.now() - 86400000),
  };
}

export async function GET() {
  const auth = await requireOwner();
  if (!auth)
    return Response.json(
      { error: "Super Administrator access is required." },
      { status: 403 },
    );
  return Response.json(await summary(auth.organizationId), {
    headers: { "cache-control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await requireOwner();
  if (!auth)
    return Response.json(
      { error: "Super Administrator access is required." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "organization.data_cleanup", 10, 300)))
    return Response.json(
      { error: "Too many cleanup attempts. Try again in five minutes." },
      { status: 429 },
    );
  const body = (await request.json().catch(() => null)) as {
    confirmation?: string;
  } | null;
  if (body?.confirmation !== `CLEAN ${auth.schoolName}`)
    return Response.json(
      { error: `Type CLEAN ${auth.schoolName} exactly to continue.` },
      { status: 400 },
    );
  const lastSuccess = await env.DB.prepare("SELECT id FROM audit_logs WHERE organization_id=?1 AND action='organization.data_cleanup' AND outcome='success' AND created_at>?2 LIMIT 1").bind(auth.organizationId,Date.now()-86400000).first();
  if (lastSuccess) return Response.json({error:"A successful production cleanup can run only once per day."},{status:429});
  const before = await summary(auth.organizationId);
  if (!before.backupReady)
    return Response.json(
      {
        error:
          "Create a successful recovery snapshot within the last 24 hours before cleanup.",
      },
      { status: 409 },
    );

  const assetRows = await env.DB.prepare(
    "SELECT r2_key FROM storage_assets WHERE organization_id=?1 AND asset_type NOT IN ('logo_primary','logo_secondary','report_header','principal_signature','paid_stamp','student_handbook','report_background','vice_principal_signature','section_head_signature','accounts_signature','exam_controller_signature') AND id NOT IN (SELECT avatar_asset_id FROM users WHERE avatar_asset_id IS NOT NULL)",
  )
    .bind(auth.organizationId)
    .all<{ r2_key: string }>();
  const statements = [
    // D1 batches are atomic. Defer FK checks until all dependent modules are cleared.
    env.DB.prepare("PRAGMA defer_foreign_keys = ON"),
    env.DB.prepare("INSERT INTO operational_cleanup_authorizations (organization_id,actor_membership_id,backup_id,expires_at) VALUES (?1,?2,?3,?4)").bind(auth.organizationId,auth.membershipId,before.backup!.id,Date.now()+60000),
    env.DB.prepare("DELETE FROM migration_staging_rows WHERE batch_id IN (SELECT id FROM migration_batches WHERE organization_id=?1)").bind(auth.organizationId),
    env.DB.prepare(
      "DELETE FROM assignment_resources WHERE assignment_id IN (SELECT id FROM assignments WHERE organization_id=?1) OR resource_id IN (SELECT id FROM learning_resources WHERE organization_id=?1)",
    ).bind(auth.organizationId),
    env.DB.prepare(
      "DELETE FROM student_guardians WHERE student_id IN (SELECT id FROM students WHERE organization_id=?1) OR guardian_id IN (SELECT id FROM guardians WHERE organization_id=?1)",
    ).bind(auth.organizationId),
    ...directTables.map((table) =>
      env.DB.prepare(`DELETE FROM ${table} WHERE organization_id=?1`).bind(
        auth.organizationId,
      ),
    ),
    env.DB.prepare(
      "DELETE FROM managed_account_sessions WHERE account_id IN (SELECT id FROM managed_accounts WHERE organization_id=?1)",
    ).bind(auth.organizationId),
    env.DB.prepare(
      "DELETE FROM managed_accounts WHERE organization_id=?1",
    ).bind(auth.organizationId),
    env.DB.prepare(
      "DELETE FROM campus_memberships WHERE membership_id IN (SELECT id FROM organization_memberships WHERE organization_id=?1 AND id<>?2)",
    ).bind(auth.organizationId, auth.membershipId),
    env.DB.prepare(
      "DELETE FROM membership_roles WHERE membership_id IN (SELECT id FROM organization_memberships WHERE organization_id=?1 AND id<>?2)",
    ).bind(auth.organizationId, auth.membershipId),
    env.DB.prepare(
      "DELETE FROM organization_memberships WHERE organization_id=?1 AND id<>?2",
    ).bind(auth.organizationId, auth.membershipId),
    env.DB.prepare(
      "DELETE FROM storage_assets WHERE organization_id=?1 AND asset_type NOT IN ('logo_primary','logo_secondary','report_header','principal_signature','paid_stamp','student_handbook','report_background','vice_principal_signature','section_head_signature','accounts_signature','exam_controller_signature') AND id NOT IN (SELECT avatar_asset_id FROM users WHERE avatar_asset_id IS NOT NULL)",
    ).bind(auth.organizationId),
    env.DB.prepare("DELETE FROM audit_logs WHERE organization_id=?1").bind(
      auth.organizationId,
    ),
    env.DB.prepare(
      "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'organization.data_cleanup','organization',?2,'success',?4)",
    ).bind(
      crypto.randomUUID(),
      auth.organizationId,
      auth.userId,
      safeMetadata({
        preserved: [
          "organization",
          "owner_access",
          "roles_permissions",
          "subscription",
          "campuses",
          "academic_years_terms",
          "grade_levels",
          "subjects",
          "classes",
          "sections",
        ],
        before: before.counts,
        backupId: before.backup?.id,
      }),
    ),
    env.DB.prepare("DELETE FROM operational_cleanup_authorizations WHERE organization_id=?1").bind(auth.organizationId),
  ];
  try {
    await env.DB.batch(statements);
  } catch (error) {
    console.error("Operational cleanup transaction failed", error instanceof Error ? error.message : "Unknown database error");
    return Response.json({error:"Cleanup failed. The database transaction was rolled back; no operational records were removed. Please contact the administrator."},{status:500});
  }
  const remaining = await env.DB.prepare(`SELECT ${directTables.map(table=>`(SELECT count(*) FROM ${table} WHERE organization_id=?1)`).join("+")} remaining`).bind(auth.organizationId).first<{remaining:number}>();
  if (remaining?.remaining) return Response.json({error:"Cleanup verification found remaining operational records. Contact the administrator before re-entering data."},{status:500});
  const fileResults = await Promise.allSettled(assetRows.results.map((asset) => env.BUCKET.delete(asset.r2_key)));
  const fileFailures = fileResults.filter(result => result.status === "rejected").length;
  return Response.json({
    ok: true,
    message: fileFailures ? `Database records were removed, but ${fileFailures} uploaded files could not be deleted. Contact the administrator to complete file cleanup.` : "Operational records were removed and verified. Essential access and academic configuration were preserved. Reload the dashboard to clear previously loaded views.",
    fileFailures,
    before: before.counts,
    after: (await summary(auth.organizationId)).counts,
  });
}
