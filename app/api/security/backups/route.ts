import { createHash } from "node:crypto";
import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin } from "../../../../lib/security";

export const dynamic = "force-dynamic";
const tenantTables = [
  "organizations",
  "bank_accounts",
  "number_sequences",
  "promotion_rules",
  "promotion_batches",
  "promotion_decisions",
  "public_downloads",
  "public_news_events",
  "public_team_members",
  "parent_feedback",
  "organization_settings",
  "organization_subscriptions",
  "subscription_payments",
  "campuses",
  "campus_settings",
  "academic_years",
  "academic_terms",
  "grade_levels",
  "classes",
  "sections",
  "subjects",
  "curriculum_mappings",
  "school_schedules",
  "timetable_periods",
  "timetable_entries",
  "timetable_substitutions",
  "examination_timetable_entries",
  "school_events",
  "examination_types",
  "grading_schemes",
  "grade_boundaries",
  "assessments",
  "assessment_marks",
  "result_publications",
  "learning_resources",
  "learning_resource_collections",
  "learning_resource_tags",
  "learning_resource_tag_links",
  "learning_resource_versions",
  "learning_resource_favorites",
  "syllabus_items",
  "lms_settings",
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
  "assignments",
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
  "lms_question_media",
  "lms_questions",
  "lms_question_options",
  "lms_question_versions",
  "lms_assessments",
  "lms_assessment_assignments",
  "lms_assessment_versions",
  "lms_assessment_questions",
  "lms_assessment_attempts",
  "lms_attempt_questions",
  "lms_timing_profiles",
  "lms_assessment_accommodations",
  "lms_attempt_adjustments",
  "lms_mastery_finalizations",
  "lms_mastery_voids",
  "lms_mastery_pathways",
  "lms_badge_awards",
  "lms_badge_events",
  "lms_certificates",
  "lms_certificate_events",
  "lms_mastery_pathway_assessments",
  "lms_assessment_responses",
  "assignment_attachments",
  "study_worksheets",
  "study_tasks",
  "fee_categories",
  "fee_structures",
  "fee_structure_items",
  "student_fee_assignments",
  "fee_invoices",
  "fee_invoice_items",
  "fee_concessions",
  "fee_invoice_concessions",
  "fee_installment_plans",
  "fee_installments",
  "student_fee_credit_transactions",
  "fee_correction_requests",
  "financial_reconciliation_closings",
  "bank_deposit_transfers",
  "financial_period_locks",
  "student_security_deposit_transactions",
  "fee_payments",
  "fee_payment_batches",
  "fee_payment_batch_items",
  "late_fee_rules",
  "fee_late_fee_applications",
  "expense_categories",
  "income_categories",
  "expenses",
  "income_entries",
  "financial_accounts",
  "financial_approval_requests",
  "admission_enquiries",
  "admission_applications",
  "admission_documents",
  "admission_assessments",
  "admission_fee_packages",
  "application_fee_assignments",
  "students",
  "staff",
  "staff_qualifications",
  "staff_experience",
  "staff_documents",
  "staff_transfer_events",
  "teacher_subject_assignments",
  "class_teacher_assignments",
  "staff_attendance",
  "staff_attendance_corrections",
  "biometric_devices",
  "biometric_device_invites",
  "biometric_face_templates",
  "biometric_scan_events",
  "biometric_campus_settings",
  "biometric_staff_shifts",
  "biometric_student_templates",
  "biometric_student_scan_events",
  "biometric_security_settings",
  "biometric_device_security",
  "biometric_security_incidents",
  "biometric_liveness_challenges",
  "student_attendance_sessions",
  "student_attendance_records",
  "student_attendance_corrections",
  "student_attendance_correction_requests",
  "attendance_alerts",
  "leave_types",
  "staff_leave_balances",
  "staff_leave_requests",
  "salary_components",
  "staff_salary_assignments",
  "staff_salary_components",
  "payroll_periods",
  "payroll_items",
  "payroll_payments",
  "staff_advances",
  "staff_advance_recoveries",
  "staff_deduction_balances",
  "staff_deduction_payments",
  "enrollments",
  "enrollment_events",
  "families",
  "guardians",
  "student_documents",
  "organization_memberships",
  "managed_accounts",
  "roles",
  "storage_assets",
  "communication_announcements",
  "direct_messages",
  "user_notifications",
  "notification_preferences",
  "migration_batches",
  "student_historical_ledger_entries",
  "person_historical_records",
  "finance_partners",
  "finance_partner_entries",
  "student_personal_profiles",
  "student_family_contacts",
  "staff_personal_profiles",
  "live_sessions",
  "live_session_access",
  "live_class_settings",
  "live_session_revisions",
  "whatsapp_connections",
  "whatsapp_templates",
  "whatsapp_consents",
  "whatsapp_message_logs",
  "whatsapp_financial_rules",
  "whatsapp_financial_queue",
  "whatsapp_academic_queue",
  "whatsapp_conversations",
  "whatsapp_conversation_entries",
  "whatsapp_delivery_policies",
  "whatsapp_schedules",
  "whatsapp_enquiry_settings",
  "whatsapp_enquiry_preferences",
  "whatsapp_enquiry_replies",
  "email_automation_rules",
  "email_automation_events",
  "email_outbox",
  "email_dispatch_locks",
  "email_webhook_events",
  "email_provider_credentials",
  "email_connections",
  "email_templates",
  "email_recipient_preferences",
  "email_message_logs",
  "operation_records",
  "operational_check_runs",
  "operational_automation_policies",
  "operational_monitoring_settings",
  "capacity_snapshots",
  "api_performance_samples",
  "performance_daily_aggregates",
  "monitoring_incidents",
  "resilience_drill_policies",
  "resilience_drills",
  "resilience_drill_steps",
  "slo_governance_settings",
  "service_level_objectives",
  "slo_evaluations",
  "continuity_role_assignments",
  "continuity_governance_reviews",
  "compliance_settings",
  "compliance_controls",
  "compliance_collection_runs",
  "compliance_evidence_items",
  "executive_risks",
  "executive_risk_snapshots",
  "setting_revisions",
  "audit_logs",
] as const;
const optionalTenantTables = [
  "document_templates","document_template_versions","issued_documents",
  "finance_opening_income", "finance_cash_cutoff", "finance_report_budgets", "report_print_layouts", "financial_document_defaults",
  "campus_whatsapp_connections", "campus_whatsapp_consents", "campus_whatsapp_delivery",
  "email_campus_connections", "email_campus_templates", "email_campus_preferences",
  "email_campus_rules", "email_campus_events",
] as const;
export async function POST(request: Request) {
  const sameOrigin = requireSameOrigin(request);
  if (sameOrigin) return sameOrigin;
  const auth = await authorize("backups.create");
  if (!auth?.organizationWide)
    return Response.json(
      { error: "You do not have permission to create backups." },
      { status: 403 },
    );
  if (!(await enforceRateLimit(auth, "backup.create", 3, 3600)))
    return Response.json(
      { error: "Backup limit reached. Try again later." },
      { status: 429 },
    );
  const id = crypto.randomUUID(),
    createdAt = Date.now(),
    key = `organizations/${auth.organizationId}/backups/${new Date(createdAt).toISOString().replace(/[:.]/g, "-")}-${id}.json`;
  await env.DB.prepare(
    "INSERT INTO backup_runs (id,organization_id,requested_by,status) VALUES (?1,?2,?3,'running')",
  )
    .bind(id, auth.organizationId, auth.userId)
    .run();
  try {
    const linkedTables:Record<string,string> = {
      student_guardians: "SELECT sg.* FROM student_guardians sg JOIN students s ON s.id=sg.student_id WHERE s.organization_id=?1",
      assignment_resources: "SELECT ar.* FROM assignment_resources ar JOIN assignments a ON a.id=ar.assignment_id WHERE a.organization_id=?1",
      study_recipients: "SELECT r.* FROM study_recipients r JOIN study_tasks t ON t.assignment_id=r.assignment_id WHERE t.organization_id=?1",
      study_work_events: "SELECT e.* FROM study_work_events e JOIN study_tasks t ON t.assignment_id=e.assignment_id WHERE t.organization_id=?1",
      campus_memberships:
        "SELECT cm.* FROM campus_memberships cm JOIN organization_memberships m ON m.id=cm.membership_id JOIN campuses c ON c.id=cm.campus_id WHERE m.organization_id=?1 AND c.organization_id=?1",
      membership_roles:
        "SELECT mr.* FROM membership_roles mr JOIN organization_memberships m ON m.id=mr.membership_id JOIN roles r ON r.id=mr.role_id LEFT JOIN campuses c ON c.id=mr.campus_id WHERE m.organization_id=?1 AND (r.organization_id=?1 OR r.organization_id IS NULL) AND (mr.campus_id IS NULL OR c.organization_id=?1)",
      live_session_invitees:
        "SELECT i.* FROM live_session_invitees i JOIN live_sessions s ON s.id=i.session_id JOIN staff st ON st.id=i.staff_id WHERE s.organization_id=?1 AND st.organization_id=?1",
      role_permissions:
        "SELECT rp.* FROM role_permissions rp JOIN roles r ON r.id=rp.role_id WHERE r.organization_id=?1",
    };
    const campusTables=await env.DB.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name IN (${optionalTenantTables.map((_,i)=>`?${i+1}`).join(",")})`).bind(...optionalTenantTables).all<{name:string}>();
    const queries:Record<string,string>={};
    for(const table of tenantTables){
      queries[table]=table==="campus_settings"
        ? "SELECT cs.* FROM campus_settings cs JOIN campuses c ON c.id=cs.campus_id WHERE c.organization_id=?1"
        : `SELECT * FROM ${table} WHERE ${table==="organizations"?"id":"organization_id"}=?1`;
    }
    Object.assign(queries,linkedTables);
    for(const table of optionalTenantTables)if(campusTables.results.some(r=>r.name===table))
      queries[table]=`SELECT * FROM ${table} WHERE organization_id=?1`;
    const manifest={version:2,scope:"organization-database-records",fileBytesIncluded:false,sharedIdentityRecordsIncluded:false,liveProviderCredentialsIncluded:false,organizationId:auth.organizationId,createdAt:new Date(createdAt).toISOString(),tables:Object.keys(queries),rowCounts:{} as Record<string,number>,sha256:""};
    const digest=createHash("sha256"),encoder=new TextEncoder();
    const capacity=5*1024*1024,chunk=new Uint8Array(capacity),stagingKey=key+".partial";
    let used=0,bytes=0;
    let upload:Awaited<ReturnType<typeof env.BUCKET.createMultipartUpload>>|undefined;
    const parts:{partNumber:number;etag:string}[]=[];
    async function append(value:string){
      const data=encoder.encode(value);digest.update(data);bytes+=data.length;
      let offset=0;
      while(offset<data.length){
        const n=Math.min(capacity-used,data.length-offset);
        chunk.set(data.subarray(offset,offset+n),used);used+=n;offset+=n;
        if(used===capacity){
          upload??=await env.BUCKET.createMultipartUpload(stagingKey);
          parts.push(await upload.uploadPart(parts.length+1,chunk));used=0;
        }
      }
    }
    let checksum="";
    try{
      await append('{"tables":{');
      let first=true;
      for(const [table,query] of Object.entries(queries)){
        await append((first?"":",")+JSON.stringify(table)+":[");first=false;
        const pageSize=["api_performance_samples","audit_logs"].includes(table)?400:64;
        let n=0;
        for(;;){
          const page=await env.DB.prepare(query+` ORDER BY 1 LIMIT ${pageSize} OFFSET ${n}`).bind(auth.organizationId).all();
          for(const row of page.results){await append((n?",":"")+JSON.stringify(row));n++;}
          if(page.results.length<pageSize)break;
        }
        manifest.rowCounts[table]=n;await append("]");
      }
      await append('},"manifest":'+JSON.stringify(manifest)+'}');
      checksum=digest.digest("hex");
      const options={httpMetadata:{contentType:"application/json"},customMetadata:{organizationId:auth.organizationId,backupId:id,sha256:checksum},sha256:checksum};
      // Large snapshots reach R2 in fixed-size parts before the verified final write.
      if(upload){
        if(used)parts.push(await upload.uploadPart(parts.length+1,chunk.subarray(0,used)));
        await upload.complete(parts);
        const staged=await env.BUCKET.get(stagingKey);
        if(!staged||staged.size!==bytes)throw Error("Backup staging verification failed");
        await env.BUCKET.put(key,staged.body,options);
      }else await env.BUCKET.put(key,new TextDecoder().decode(chunk.subarray(0,used)),options);
    }finally{
      if(upload){await upload.abort().catch(()=>{});await env.BUCKET.delete(stagingKey);}
    }
    const stored=await env.BUCKET.head(key);
    if(!stored||stored.size!==bytes||stored.customMetadata?.sha256!==checksum)throw Error("Stored snapshot verification failed");
    manifest.sha256=checksum;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE backup_runs SET status='completed',r2_key=?1,manifest_json=?2,size_bytes=?3,checksum_sha256=?4,integrity_status='verified',verified_at=unixepoch()*1000,completed_at=unixepoch()*1000 WHERE id=?5 AND organization_id=?6",
      ).bind(
        key,
        JSON.stringify(manifest),
        bytes,
        checksum,
        id,
        auth.organizationId,
      ),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome,metadata_json) VALUES (?1,?2,?3,'backup.create','backup_run',?4,'success',?5)",
      ).bind(
        crypto.randomUUID(),
        auth.organizationId,
        auth.userId,
        id,
        JSON.stringify({ sizeBytes: bytes }),
      ),
    ]);
    return Response.json({ ok: true, id });
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 300) : "Backup failed";
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE backup_runs SET status='failed',integrity_status='failed',error_message=?1,completed_at=unixepoch()*1000 WHERE id=?2 AND organization_id=?3",
      ).bind(message, id, auth.organizationId),
      env.DB.prepare(
        "INSERT INTO audit_logs (id,organization_id,actor_user_id,action,entity_type,entity_id,outcome) VALUES (?1,?2,?3,'backup.create','backup_run',?4,'failed')",
      ).bind(crypto.randomUUID(), auth.organizationId, auth.userId, id),
    ]);
    return Response.json(
      { error: "Backup could not be created." },
      { status: 500 },
    );
  }
}
