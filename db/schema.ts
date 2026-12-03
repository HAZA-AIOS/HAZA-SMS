import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  check,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const ts = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
};

export const organizations = sqliteTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    abbreviation: text("abbreviation"),
    institutionType: text("institution_type").notNull().default("school"),
    status: text("status").notNull().default("active"),
    ownerUserId: text("owner_user_id"),
    ...ts,
  },
  (t) => [
    uniqueIndex("organizations_slug_uq").on(t.slug),
    index("organizations_status_idx").on(t.status),
  ],
);

export const organizationSubscriptions = sqliteTable(
  "organization_subscriptions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    plan: text("plan").notNull(),
    status: text("status").notNull(),
    amountPkr: integer("amount_pkr").notNull().default(0),
    trialStartsAt: integer("trial_starts_at", { mode: "timestamp_ms" }),
    trialEndsAt: integer("trial_ends_at", { mode: "timestamp_ms" }),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    approvedBy: text("approved_by").references(() => users.id, {
      onDelete: "set null",
    }),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("organization_subscriptions_org_uq").on(t.organizationId),
    index("organization_subscriptions_status_idx").on(t.status, t.endsAt),
  ],
);

export const subscriptionPayments = sqliteTable(
  "subscription_payments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => organizationSubscriptions.id, { onDelete: "cascade" }),
    plan: text("plan").notNull(),
    amountPkr: integer("amount_pkr").notNull(),
    paymentMethod: text("payment_method").notNull(),
    paymentReference: text("payment_reference").notNull(),
    payerName: text("payer_name").notNull(),
    receiptR2Key: text("receipt_r2_key").notNull(),
    receiptName: text("receipt_name").notNull(),
    receiptContentType: text("receipt_content_type").notNull(),
    receiptSizeBytes: integer("receipt_size_bytes").notNull(),
    status: text("status").notNull().default("pending"),
    reviewNote: text("review_note"),
    submittedBy: text("submitted_by")
      .notNull()
      .references(() => users.id),
    reviewedBy: text("reviewed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    submittedAt: integer("submitted_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("subscription_payments_org_status_idx").on(
      t.organizationId,
      t.status,
      t.submittedAt,
    ),
    index("subscription_payments_status_idx").on(t.status, t.submittedAt),
  ],
);

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    dashboardTheme: text("dashboard_theme").notNull().default("dark"),
    phone: text("phone"),
    // The database migration carries the storage_assets foreign key. Keeping
    // this column unbound here avoids a circular users/storageAssets initializer.
    avatarAssetId: text("avatar_asset_id"),
    status: text("status").notNull().default("invited"),
    emailVerifiedAt: integer("email_verified_at", { mode: "timestamp_ms" }),
    lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("users_email_uq").on(t.email),
    index("users_status_idx").on(t.status),
  ],
);

export const userIdentities = sqliteTable(
  "user_identities",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerSubject: text("provider_subject").notNull(),
    passwordHash: text("password_hash"),
    ...ts,
  },
  (t) => [
    uniqueIndex("identities_provider_subject_uq").on(
      t.provider,
      t.providerSubject,
    ),
    index("identities_user_idx").on(t.userId),
  ],
);

export const campuses = sqliteTable(
  "campuses",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    abbreviation: text("abbreviation"),
    isMain: integer("is_main", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("campuses_org_code_uq").on(t.organizationId, t.code),
    index("campuses_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const organizationMemberships = sqliteTable(
  "organization_memberships",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("invited"),
    joinedAt: integer("joined_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("memberships_org_user_uq").on(t.organizationId, t.userId),
    index("memberships_user_status_idx").on(t.userId, t.status),
  ],
);

export const campusMemberships = sqliteTable(
  "campus_memberships",
  {
    membershipId: text("membership_id")
      .notNull()
      .references(() => organizationMemberships.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    ...ts,
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.campusId] }),
    index("campus_memberships_campus_idx").on(t.campusId),
  ],
);

export const roles = sqliteTable(
  "roles",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    scope: text("scope").notNull().default("organization"),
    isSystem: integer("is_system", { mode: "boolean" })
      .notNull()
      .default(false),
    ...ts,
  },
  (t) => [
    uniqueIndex("roles_org_key_uq").on(t.organizationId, t.key),
    index("roles_org_idx").on(t.organizationId),
  ],
);

export const permissions = sqliteTable(
  "permissions",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(),
    module: text("module").notNull(),
    action: text("action").notNull(),
    description: text("description"),
    sensitive: integer("sensitive", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (t) => [
    uniqueIndex("permissions_code_uq").on(t.code),
    index("permissions_module_idx").on(t.module),
  ],
);

export const rolePermissions = sqliteTable(
  "role_permissions",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: text("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionId] }),
    index("role_permissions_permission_idx").on(t.permissionId),
  ],
);

export const membershipRoles = sqliteTable(
  "membership_roles",
  {
    membershipId: text("membership_id")
      .notNull()
      .references(() => organizationMemberships.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    assignedBy: text("assigned_by").references(() => users.id),
    assignedAt: integer("assigned_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    primaryKey({ columns: [t.membershipId, t.roleId] }),
    index("membership_roles_campus_idx").on(t.campusId),
  ],
);

export const academicYears = sqliteTable(
  "academic_years",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    isCurrent: integer("is_current", { mode: "boolean" })
      .notNull()
      .default(false),
    status: text("status").notNull().default("draft"),
    ...ts,
  },
  (t) => [
    uniqueIndex("academic_years_org_name_uq").on(t.organizationId, t.name),
    index("academic_years_org_current_idx").on(t.organizationId, t.isCurrent),
  ],
);

// Mirrors the existing 0014 migration; no database migration is required.
export const academicTerms = sqliteTable(
  "academic_terms",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("academic_terms_year_code_uq").on(
      t.organizationId,
      t.academicYearId,
      t.code,
    ),
    index("academic_terms_year_dates_idx").on(
      t.organizationId,
      t.academicYearId,
      t.startsOn,
      t.endsOn,
    ),
  ],
);

export const classes = sqliteTable(
  "classes",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("classes_org_campus_code_uq").on(
      t.organizationId,
      t.campusId,
      t.code,
    ),
    index("classes_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const sections = sqliteTable(
  "sections",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    capacity: integer("capacity"),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("sections_campus_class_code_uq").on(
      t.campusId,
      t.classId,
      t.code,
    ),
    index("sections_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const subjects = sqliteTable(
  "subjects",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    subjectType: text("subject_type").notNull().default("academic"),
    color: text("color").notNull().default("#7456de"),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("subjects_org_code_uq").on(t.organizationId, t.code),
    index("subjects_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const teacherSubjectAssignments = sqliteTable(
  "teacher_subject_assignments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    subjectId: text("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "restrict" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "cascade",
    }),
    weeklyPeriods: integer("weekly_periods").notNull().default(1),
    isPrimary: integer("is_primary", { mode: "boolean" })
      .notNull()
      .default(false),
    status: text("status").notNull().default("active"),
    assignedBy: text("assigned_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("teacher_subject_assignment_uq").on(
      t.academicYearId,
      t.staffId,
      t.subjectId,
      t.classId,
      t.sectionId,
    ),
    index("teacher_subject_teacher_idx").on(
      t.organizationId,
      t.staffId,
      t.academicYearId,
    ),
    index("teacher_subject_class_idx").on(
      t.organizationId,
      t.classId,
      t.sectionId,
      t.academicYearId,
    ),
  ],
);

export const classTeacherAssignments = sqliteTable(
  "class_teacher_assignments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "cascade",
    }),
    scopeKey: text("scope_key").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("active"),
    assignedBy: text("assigned_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("class_teacher_scope_uq").on(
      t.organizationId,
      t.academicYearId,
      t.scopeKey,
    ),
    index("class_teacher_staff_idx").on(
      t.organizationId,
      t.staffId,
      t.academicYearId,
    ),
  ],
);

export const admissionEnquiries = sqliteTable(
  "admission_enquiries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    enquiryNumber: text("enquiry_number").notNull(),
    childFirstName: text("child_first_name").notNull(),
    childLastName: text("child_last_name"),
    dateOfBirth: text("date_of_birth"),
    gender: text("gender"),
    applyingClassId: text("applying_class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    desiredAcademicYearId: text("desired_academic_year_id").references(
      () => academicYears.id,
      { onDelete: "set null" },
    ),
    guardianName: text("guardian_name").notNull(),
    relationship: text("relationship"),
    primaryPhone: text("primary_phone").notNull(),
    email: text("email"),
    source: text("source"),
    status: text("status").notNull().default("new"),
    priority: text("priority").notNull().default("normal"),
    nextFollowUpOn: text("next_follow_up_on"),
    notes: text("notes"),
    assignedTo: text("assigned_to").references(() => users.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("admission_enquiries_org_number_uq").on(
      t.organizationId,
      t.enquiryNumber,
    ),
    index("admission_enquiries_org_status_idx").on(
      t.organizationId,
      t.status,
      t.createdAt,
    ),
    index("admission_enquiries_campus_followup_idx").on(
      t.campusId,
      t.nextFollowUpOn,
    ),
  ],
);

export const admissionApplications = sqliteTable(
  "admission_applications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    enquiryId: text("enquiry_id").references(() => admissionEnquiries.id, {
      onDelete: "set null",
    }),
    applicationNumber: text("application_number").notNull(),
    childFirstName: text("child_first_name").notNull(),
    childLastName: text("child_last_name"),
    dateOfBirth: text("date_of_birth"),
    gender: text("gender"),
    applyingClassId: text("applying_class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    academicYearId: text("academic_year_id").references(
      () => academicYears.id,
      { onDelete: "set null" },
    ),
    guardianName: text("guardian_name").notNull(),
    guardianRelationship: text("guardian_relationship"),
    guardianNationalId: text("guardian_national_id"),
    guardianOccupation: text("guardian_occupation"),
    primaryPhone: text("primary_phone").notNull(),
    alternatePhone: text("alternate_phone"),
    email: text("email"),
    address: text("address"),
    city: text("city"),
    previousSchool: text("previous_school"),
    previousClass: text("previous_class"),
    medicalNotes: text("medical_notes"),
    specialNeeds: text("special_needs"),
    status: text("status").notNull().default("draft"),
    submittedOn: text("submitted_on"),
    declarationAccepted: integer("declaration_accepted", { mode: "boolean" })
      .notNull()
      .default(false),
    decisionNotes: text("decision_notes"),
    decidedBy: text("decided_by").references(() => users.id, {
      onDelete: "set null",
    }),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
    notes: text("notes"),
    studentId: text("student_id"),
    convertedBy: text("converted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    convertedAt: integer("converted_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("admission_applications_org_number_uq").on(
      t.organizationId,
      t.applicationNumber,
    ),
    uniqueIndex("admission_applications_enquiry_uq").on(t.enquiryId),
    index("admission_applications_org_status_idx").on(
      t.organizationId,
      t.status,
      t.createdAt,
    ),
    index("admission_applications_campus_class_idx").on(
      t.campusId,
      t.applyingClassId,
    ),
  ],
);

export const admissionFeePackages = sqliteTable(
  "admission_fee_packages",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    classId: text("class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    admissionFee: integer("admission_fee").notNull().default(0),
    registrationFee: integer("registration_fee").notNull().default(0),
    securityDeposit: integer("security_deposit").notNull().default(0),
    monthlyTuition: integer("monthly_tuition").notNull().default(0),
    annualCharges: integer("annual_charges").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("admission_fee_packages_org_code_uq").on(
      t.organizationId,
      t.code,
    ),
    index("admission_fee_packages_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.classId,
      t.status,
    ),
  ],
);

export const applicationFeeAssignments = sqliteTable(
  "application_fee_assignments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: text("application_id")
      .notNull()
      .references(() => admissionApplications.id, { onDelete: "cascade" }),
    feePackageId: text("fee_package_id")
      .notNull()
      .references(() => admissionFeePackages.id, { onDelete: "restrict" }),
    discountAmount: integer("discount_amount").notNull().default(0),
    discountReason: text("discount_reason"),
    notes: text("notes"),
    assignedBy: text("assigned_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("application_fee_assignments_app_uq").on(t.applicationId),
    index("application_fee_assignments_org_package_idx").on(
      t.organizationId,
      t.feePackageId,
    ),
  ],
);

export const admissionAssessments = sqliteTable(
  "admission_assessments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: text("application_id")
      .notNull()
      .references(() => admissionApplications.id, { onDelete: "cascade" }),
    assessmentType: text("assessment_type").notNull(),
    scheduledAt: text("scheduled_at").notNull(),
    venue: text("venue"),
    maxScore: integer("max_score"),
    score: integer("score"),
    result: text("result").notNull().default("scheduled"),
    remarks: text("remarks"),
    conductedBy: text("conducted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("admission_assessments_app_idx").on(
      t.organizationId,
      t.applicationId,
      t.scheduledAt,
    ),
    index("admission_assessments_result_idx").on(
      t.organizationId,
      t.result,
      t.scheduledAt,
    ),
  ],
);

export const students = sqliteTable(
  "students",
  {
    admissionDetailsJson: text("admission_details_json").notNull().default("{}"),
    admissionRequestId: text("admission_request_id"),
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    homeCampusId: text("home_campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    admissionNumber: text("admission_number").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    preferredName: text("preferred_name"),
    gender: text("gender"),
    dateOfBirth: text("date_of_birth"),
    bloodGroup: text("blood_group"),
    nationality: text("nationality"),
    religion: text("religion"),
    nationalId: text("national_id"),
    placeOfBirth: text("place_of_birth"),
    motherTongue: text("mother_tongue"),
    motherOccupation: text("mother_occupation"),
    domicileDistrict: text("domicile_district"),
    identityMark: text("identity_mark"),
    admissionCategory: text("admission_category"),
    admissionSource: text("admission_source"),
    previousAdmissionNumber: text("previous_admission_number"),
    phone: text("phone"),
    email: text("email"),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    province: text("province"),
    postalCode: text("postal_code"),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),
    emergencyContactRelation: text("emergency_contact_relation"),
    medicalNotes: text("medical_notes"),
    allergies: text("allergies"),
    dietaryRequirements: text("dietary_requirements"),
    specialNeeds: text("special_needs"),
    accessibilityNotes: text("accessibility_notes"),
    doctorName: text("doctor_name"),
    doctorPhone: text("doctor_phone"),
    vaccinationNotes: text("vaccination_notes"),
    previousSchool: text("previous_school"),
    previousClass: text("previous_class"),
    profileNotes: text("profile_notes"),
    monthlyFee: integer("monthly_fee"),
    openingBalanceDue: integer("opening_balance_due").notNull().default(0),
    enrollmentStatus: text("enrollment_status").notNull().default("active"),
    photoAssetId: text("photo_asset_id").references(() => storageAssets.id, {
      onDelete: "set null",
    }),
    admittedOn: text("admitted_on"),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    archivedBy: text("archived_by").references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("students_org_admission_request_uq").on(t.organizationId,t.admissionRequestId),
    uniqueIndex("students_org_admission_uq").on(
      t.organizationId,
      t.admissionNumber,
    ),
    index("students_org_status_name_idx").on(
      t.organizationId,
      t.enrollmentStatus,
      t.firstName,
      t.lastName,
    ),
    index("students_campus_status_idx").on(t.homeCampusId, t.enrollmentStatus),
  ],
);

export const staff = sqliteTable(
  "staff",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    employeeNumber: text("employee_number").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    fatherName: text("father_name"),
    motherName: text("mother_name"),
    placeOfBirth: text("place_of_birth"),
    cnicExpiresOn: text("cnic_expires_on"),
    socialSecurityNumber: text("social_security_number"),
    eobiNumber: text("eobi_number"),
    disabilityDetails: text("disability_details"),
    building: text("building"),
    postalCode: text("postal_code"),
    landline: text("landline"),
    emergencyLandline: text("emergency_landline"),
    emergencyBuilding: text("emergency_building"),
    emergencyAddress: text("emergency_address"),
    emergencyCity: text("emergency_city"),
    emergencyProvince: text("emergency_province"),
    jobType: text("job_type"),
    preferredName: text("preferred_name"),
    gender: text("gender"),
    dateOfBirth: text("date_of_birth"),
    nationalId: text("national_id"),
    nationality: text("nationality"),
    religion: text("religion"),
    bloodGroup: text("blood_group"),
    maritalStatus: text("marital_status"),
    phone: text("phone").notNull(),
    alternatePhone: text("alternate_phone"),
    email: text("email"),
    address: text("address"),
    city: text("city"),
    province: text("province"),
    emergencyContactName: text("emergency_contact_name"),
    emergencyContactPhone: text("emergency_contact_phone"),
    emergencyContactRelation: text("emergency_contact_relation"),
    department: text("department"),
    designation: text("designation").notNull(),
    employmentType: text("employment_type").notNull().default("full_time"),
    staffCategory: text("staff_category").notNull().default("teaching"),
    qualificationSummary: text("qualification_summary"),
    experienceYears: integer("experience_years").notNull().default(0),
    joinedOn: text("joined_on").notNull(),
    confirmedOn: text("confirmed_on"),
    probationEndsOn: text("probation_ends_on"),
    leftOn: text("left_on"),
    leavingReason: text("leaving_reason"),
    status: text("status").notNull().default("active"),
    bankName: text("bank_name"),
    bankAccountTitle: text("bank_account_title"),
    bankAccountNumber: text("bank_account_number"),
    taxNumber: text("tax_number"),
    baseSalary: integer("base_salary"),
    payrollNotes: text("payroll_notes"),
    profileNotes: text("profile_notes"),
    photoAssetId: text("photo_asset_id").references(() => storageAssets.id, {
      onDelete: "set null",
    }),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    archivedBy: text("archived_by").references(() => users.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("staff_org_employee_uq").on(t.organizationId, t.employeeNumber),
    index("staff_org_status_name_idx").on(
      t.organizationId,
      t.status,
      t.firstName,
      t.lastName,
    ),
    index("staff_campus_status_idx").on(t.campusId, t.status),
    index("staff_org_designation_idx").on(t.organizationId, t.designation),
  ],
);

export const publicTeamMembers = sqliteTable(
  "public_team_members",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    groupName: text("group_name").notNull().default("Teaching Team"),
    publicRole: text("public_role").notNull(),
    biography: text("biography").notNull(),
    imagePath: text("image_path"),
    displayOrder: integer("display_order").notNull().default(0),
    status: text("status").notNull().default("published"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("public_team_member_staff_uq").on(t.organizationId, t.staffId),
    index("public_team_member_order_idx").on(
      t.organizationId,
      t.status,
      t.groupName,
      t.displayOrder,
    ),
  ],
);

export const staffTransferEvents = sqliteTable(
  "staff_transfer_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    fromCampusId: text("from_campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    toCampusId: text("to_campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    effectiveOn: text("effective_on").notNull(),
    reason: text("reason").notNull(),
    notes: text("notes"),
    performedBy: text("performed_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("staff_transfer_events_staff_idx").on(
      t.organizationId,
      t.staffId,
      t.createdAt,
    ),
    index("staff_transfer_events_campus_idx").on(
      t.organizationId,
      t.fromCampusId,
      t.toCampusId,
      t.effectiveOn,
    ),
  ],
);

export const staffQualifications = sqliteTable(
  "staff_qualifications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    degree: text("degree").notNull(),
    institution: text("institution"),
    fieldOfStudy: text("field_of_study"),
    completedOn: text("completed_on"),
    grade: text("grade"),
    notes: text("notes"),
    ...ts,
  },
  (t) => [
    index("staff_qualifications_staff_idx").on(t.organizationId, t.staffId),
  ],
);

export const staffExperience = sqliteTable(
  "staff_experience",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    employer: text("employer").notNull(),
    jobTitle: text("job_title").notNull(),
    startedOn: text("started_on"),
    endedOn: text("ended_on"),
    responsibilities: text("responsibilities"),
    ...ts,
  },
  (t) => [index("staff_experience_staff_idx").on(t.organizationId, t.staffId)],
);

export const staffDocuments = sqliteTable(
  "staff_documents",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    assetId: text("asset_id")
      .notNull()
      .references(() => storageAssets.id, { onDelete: "restrict" }),
    documentType: text("document_type").notNull(),
    title: text("title").notNull(),
    issuedOn: text("issued_on"),
    expiresOn: text("expires_on"),
    verificationStatus: text("verification_status")
      .notNull()
      .default("pending"),
    notes: text("notes"),
    ...ts,
  },
  (t) => [
    index("staff_documents_staff_idx").on(
      t.organizationId,
      t.staffId,
      t.createdAt,
    ),
  ],
);

export const enrollments = sqliteTable(
  "enrollments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    classId: text("class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "set null",
    }),
    rollNumber: text("roll_number"),
    status: text("status").notNull().default("active"),
    enrolledOn: text("enrolled_on"),
    endedOn: text("ended_on"),
    ...ts,
  },
  (t) => [
    uniqueIndex("enrollments_student_year_uq").on(
      t.studentId,
      t.academicYearId,
    ),
    index("enrollments_org_year_class_idx").on(
      t.organizationId,
      t.academicYearId,
      t.classId,
    ),
    index("enrollments_campus_section_idx").on(t.campusId, t.sectionId),
  ],
);

export const enrollmentEvents = sqliteTable(
  "enrollment_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    enrollmentId: text("enrollment_id").references(() => enrollments.id, {
      onDelete: "set null",
    }),
    eventType: text("event_type").notNull(),
    fromCampusId: text("from_campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    toCampusId: text("to_campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    fromClassId: text("from_class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    toClassId: text("to_class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    effectiveOn: text("effective_on").notNull(),
    reason: text("reason"),
    notes: text("notes"),
    performedBy: text("performed_by")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("enrollment_events_student_idx").on(
      t.organizationId,
      t.studentId,
      t.createdAt,
    ),
    index("enrollment_events_type_idx").on(
      t.organizationId,
      t.eventType,
      t.effectiveOn,
    ),
  ],
);

export const promotionRules = sqliteTable(
  "promotion_rules",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    sourceClassId: text("source_class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    targetClassId: text("target_class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    targetSectionId: text("target_section_id").references(() => sections.id, {
      onDelete: "set null",
    }),
    defaultOutcome: text("default_outcome").notNull().default("promote"),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("promotion_rules_scope_uq").on(
      t.organizationId,
      t.campusId,
      t.sourceClassId,
    ),
    index("promotion_rules_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const promotionBatches = sqliteTable(
  "promotion_batches",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    sourceAcademicYearId: text("source_academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    targetAcademicYearId: text("target_academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    sourceClassId: text("source_class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "restrict" }),
    effectiveOn: text("effective_on").notNull(),
    status: text("status").notNull().default("draft"),
    studentCount: integer("student_count").notNull().default(0),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    appliedBy: text("applied_by").references(() => users.id),
    appliedAt: integer("applied_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("promotion_batches_org_status_idx").on(
      t.organizationId,
      t.status,
      t.createdAt,
    ),
    index("promotion_batches_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.sourceAcademicYearId,
      t.sourceClassId,
    ),
  ],
);

export const promotionDecisions = sqliteTable(
  "promotion_decisions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    batchId: text("batch_id")
      .notNull()
      .references(() => promotionBatches.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    currentEnrollmentId: text("current_enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "restrict" }),
    outcome: text("outcome").notNull().default("promote"),
    targetCampusId: text("target_campus_id").references(() => campuses.id, {
      onDelete: "restrict",
    }),
    targetClassId: text("target_class_id").references(() => classes.id, {
      onDelete: "restrict",
    }),
    targetSectionId: text("target_section_id").references(() => sections.id, {
      onDelete: "set null",
    }),
    reason: text("reason"),
    status: text("status").notNull().default("draft"),
    ...ts,
  },
  (t) => [
    uniqueIndex("promotion_decisions_batch_student_uq").on(
      t.batchId,
      t.studentId,
    ),
    index("promotion_decisions_org_batch_idx").on(
      t.organizationId,
      t.batchId,
      t.status,
    ),
  ],
);

export const studentAttendanceSessions = sqliteTable(
  "student_attendance_sessions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "restrict" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "restrict",
    }),
    scopeKey: text("scope_key").notNull(),
    attendanceDate: text("attendance_date").notNull(),
    status: text("status").notNull().default("draft"),
    studentCount: integer("student_count").notNull().default(0),
    presentCount: integer("present_count").notNull().default(0),
    absentCount: integer("absent_count").notNull().default(0),
    lateCount: integer("late_count").notNull().default(0),
    leaveCount: integer("leave_count").notNull().default(0),
    halfDayCount: integer("half_day_count").notNull().default(0),
    markedBy: text("marked_by")
      .notNull()
      .references(() => users.id),
    submittedAt: integer("submitted_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("student_attendance_session_scope_uq").on(
      t.organizationId,
      t.academicYearId,
      t.campusId,
      t.scopeKey,
      t.attendanceDate,
    ),
    index("student_attendance_session_date_idx").on(
      t.organizationId,
      t.campusId,
      t.attendanceDate,
    ),
  ],
);

export const studentAttendanceRecords = sqliteTable(
  "student_attendance_records",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => studentAttendanceSessions.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    enrollmentId: text("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "restrict" }),
    attendanceDate: text("attendance_date").notNull(),
    status: text("status").notNull().default("present"),
    remarks: text("remarks"),
    markedBy: text("marked_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("student_attendance_session_student_uq").on(
      t.sessionId,
      t.studentId,
    ),
    uniqueIndex("student_attendance_student_date_uq").on(
      t.organizationId,
      t.studentId,
      t.attendanceDate,
    ),
    index("student_attendance_student_history_idx").on(
      t.organizationId,
      t.studentId,
      t.attendanceDate,
    ),
  ],
);

export const schoolSchedules = sqliteTable(
  "school_schedules",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    season: text("season").notNull(),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    schoolStartsAt: text("school_starts_at").notNull(),
    schoolEndsAt: text("school_ends_at").notNull(),
    breakStartsAt: text("break_starts_at").notNull(),
    breakEndsAt: text("break_ends_at").notNull(),
    workingDays: text("working_days").notNull().default("1,2,3,4,5,6"),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("school_schedules_campus_season_uq").on(
      t.organizationId,
      t.campusId,
      t.season,
    ),
    index("school_schedules_org_campus_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
    ),
  ],
);

export const timetablePeriods = sqliteTable(
  "timetable_periods",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schoolSchedules.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    periodNumber: integer("period_number").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    isBreak: integer("is_break", { mode: "boolean" }).notNull().default(false),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("timetable_period_schedule_number_uq").on(
      t.scheduleId,
      t.periodNumber,
    ),
    index("timetable_period_org_campus_idx").on(
      t.organizationId,
      t.campusId,
      t.scheduleId,
    ),
  ],
);

export const timetableEntries = sqliteTable(
  "timetable_entries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "cascade",
    }),
    scheduleId: text("schedule_id")
      .notNull()
      .references(() => schoolSchedules.id, { onDelete: "cascade" }),
    periodId: text("period_id")
      .notNull()
      .references(() => timetablePeriods.id, { onDelete: "cascade" }),
    weekday: integer("weekday").notNull(),
    subjectId: text("subject_id").references(() => subjects.id, {
      onDelete: "set null",
    }),
    staffId: text("staff_id").references(() => staff.id, {
      onDelete: "set null",
    }),
    roomName: text("room_name"),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("timetable_entry_class_slot_uq").on(
      t.academicYearId,
      t.campusId,
      t.classId,
      t.sectionId,
      t.scheduleId,
      t.weekday,
      t.periodId,
    ),
    index("timetable_entry_teacher_slot_idx").on(
      t.organizationId,
      t.staffId,
      t.scheduleId,
      t.weekday,
      t.periodId,
    ),
    index("timetable_entry_class_idx").on(
      t.organizationId,
      t.campusId,
      t.academicYearId,
      t.classId,
      t.sectionId,
    ),
  ],
);

export const timetableSubstitutions = sqliteTable(
  "timetable_substitutions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    timetableEntryId: text("timetable_entry_id")
      .notNull()
      .references(() => timetableEntries.id, { onDelete: "cascade" }),
    substitutionDate: text("substitution_date").notNull(),
    originalStaffId: text("original_staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "restrict" }),
    substituteStaffId: text("substitute_staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "restrict" }),
    reason: text("reason").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("scheduled"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("timetable_substitution_entry_date_uq").on(
      t.timetableEntryId,
      t.substitutionDate,
    ),
    index("timetable_substitution_teacher_date_idx").on(
      t.organizationId,
      t.substituteStaffId,
      t.substitutionDate,
      t.status,
    ),
    index("timetable_substitution_campus_date_idx").on(
      t.organizationId,
      t.campusId,
      t.substitutionDate,
      t.status,
    ),
  ],
);

export const examinationTimetableEntries = sqliteTable(
  "examination_timetable_entries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    termId: text("term_id").references(() => academicTerms.id, {
      onDelete: "set null",
    }),
    examName: text("exam_name").notNull(),
    examType: text("exam_type").notNull().default("term"),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "cascade",
    }),
    subjectId: text("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "restrict" }),
    examDate: text("exam_date").notNull(),
    startsAt: text("starts_at").notNull(),
    endsAt: text("ends_at").notNull(),
    roomName: text("room_name"),
    invigilatorStaffId: text("invigilator_staff_id").references(
      () => staff.id,
      { onDelete: "set null" },
    ),
    maximumMarks: integer("maximum_marks").notNull().default(100),
    status: text("status").notNull().default("scheduled"),
    notes: text("notes"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("exam_timetable_class_subject_date_uq").on(
      t.academicYearId,
      t.campusId,
      t.classId,
      t.sectionId,
      t.subjectId,
      t.examDate,
      t.startsAt,
    ),
    index("exam_timetable_campus_date_idx").on(
      t.organizationId,
      t.campusId,
      t.examDate,
      t.status,
    ),
    index("exam_timetable_invigilator_idx").on(
      t.organizationId,
      t.invigilatorStaffId,
      t.examDate,
      t.startsAt,
      t.endsAt,
    ),
  ],
);

export const examinationTypes = sqliteTable(
  "examination_types",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    assessmentMode: text("assessment_mode").notNull().default("written"),
    defaultWeightage: integer("default_weightage").notNull().default(100),
    requiresApproval: integer("requires_approval", { mode: "boolean" })
      .notNull()
      .default(true),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("examination_types_org_code_uq").on(t.organizationId, t.code),
  ],
);

export const gradingSchemes = sqliteTable(
  "grading_schemes",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id").references(
      () => academicYears.id,
      { onDelete: "restrict" },
    ),
    name: text("name").notNull(),
    code: text("code").notNull(),
    isDefault: integer("is_default", { mode: "boolean" })
      .notNull()
      .default(false),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("grading_schemes_org_code_uq").on(t.organizationId, t.code),
    index("grading_schemes_year_idx").on(
      t.organizationId,
      t.academicYearId,
      t.status,
    ),
  ],
);

export const gradeBoundaries = sqliteTable(
  "grade_boundaries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    gradingSchemeId: text("grading_scheme_id")
      .notNull()
      .references(() => gradingSchemes.id, { onDelete: "cascade" }),
    gradeLabel: text("grade_label").notNull(),
    minimumPercentage: integer("minimum_percentage").notNull(),
    maximumPercentage: integer("maximum_percentage").notNull(),
    gradePoint: real("grade_point"),
    remarks: text("remarks"),
    isPassing: integer("is_passing", { mode: "boolean" })
      .notNull()
      .default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...ts,
  },
  (t) => [
    uniqueIndex("grade_boundaries_scheme_label_uq").on(
      t.gradingSchemeId,
      t.gradeLabel,
    ),
    index("grade_boundaries_range_idx").on(
      t.organizationId,
      t.gradingSchemeId,
      t.minimumPercentage,
      t.maximumPercentage,
    ),
  ],
);

export const assessments = sqliteTable(
  "assessments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    termId: text("term_id").references(() => academicTerms.id, {
      onDelete: "set null",
    }),
    examinationTypeId: text("examination_type_id")
      .notNull()
      .references(() => examinationTypes.id, { onDelete: "restrict" }),
    gradingSchemeId: text("grading_scheme_id").references(
      () => gradingSchemes.id,
      { onDelete: "restrict" },
    ),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "cascade",
    }),
    subjectId: text("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    assessmentDate: text("assessment_date").notNull(),
    maximumMarks: integer("maximum_marks").notNull().default(100),
    passingMarks: integer("passing_marks").notNull().default(40),
    weightage: integer("weightage").notNull().default(100),
    status: text("status").notNull().default("draft"),
    submittedBy: text("submitted_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    submittedAt: integer("submitted_at"),
    approvedBy: text("approved_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    approvedAt: integer("approved_at"),
    publishedBy: text("published_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    publishedAt: integer("published_at"),
    approvalRemarks: text("approval_remarks"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("assessments_scope_title_uq").on(
      t.academicYearId,
      t.campusId,
      t.classId,
      t.sectionId,
      t.subjectId,
      t.title,
    ),
    index("assessments_campus_date_idx").on(
      t.organizationId,
      t.campusId,
      t.assessmentDate,
      t.status,
    ),
    index("assessments_class_subject_idx").on(
      t.organizationId,
      t.academicYearId,
      t.classId,
      t.sectionId,
      t.subjectId,
    ),
    index("assessments_publication_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.publishedAt,
    ),
  ],
);

export const resultPublications = sqliteTable(
  "result_publications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    remarks: text("remarks"),
    actedBy: text("acted_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    actedAt: integer("acted_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("result_publications_assessment_idx").on(
      t.organizationId,
      t.campusId,
      t.assessmentId,
      t.actedAt,
    ),
  ],
);

export const assessmentMarks = sqliteTable(
  "assessment_marks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    assessmentId: text("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    enrollmentId: text("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "restrict" }),
    obtainedMarks: real("obtained_marks"),
    percentage: real("percentage"),
    gradeLabel: text("grade_label"),
    gradePoint: real("grade_point"),
    isPassing: integer("is_passing", { mode: "boolean" }),
    isAbsent: integer("is_absent", { mode: "boolean" })
      .notNull()
      .default(false),
    teacherRemarks: text("teacher_remarks"),
    enteredBy: text("entered_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("assessment_marks_student_uq").on(t.assessmentId, t.studentId),
    index("assessment_marks_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.assessmentId,
    ),
    index("assessment_marks_student_idx").on(
      t.organizationId,
      t.studentId,
      t.assessmentId,
    ),
  ],
);

export const schoolEvents = sqliteTable(
  "school_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    academicYearId: text("academic_year_id").references(
      () => academicYears.id,
      { onDelete: "set null" },
    ),
    title: text("title").notNull(),
    eventType: text("event_type").notNull().default("school"),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on").notNull(),
    startsAt: text("starts_at"),
    endsAt: text("ends_at"),
    location: text("location"),
    description: text("description"),
    audience: text("audience").notNull().default("all"),
    status: text("status").notNull().default("scheduled"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("school_events_scope_date_idx").on(
      t.organizationId,
      t.campusId,
      t.startsOn,
      t.status,
    ),
  ],
);

export const feeCategories = sqliteTable(
  "fee_categories",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    frequency: text("frequency").notNull().default("monthly"),
    refundable: integer("refundable", { mode: "boolean" })
      .notNull()
      .default(false),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("fee_categories_org_code_uq").on(t.organizationId, t.code),
  ],
);

export const feeStructures = sqliteTable(
  "fee_structures",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    classId: text("class_id").references(() => classes.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    dueDay: integer("due_day").notNull().default(10),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("fee_structures_org_code_uq").on(t.organizationId, t.code),
    index("fee_structures_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.academicYearId,
      t.classId,
      t.status,
    ),
  ],
);

export const feeStructureItems = sqliteTable(
  "fee_structure_items",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    feeStructureId: text("fee_structure_id")
      .notNull()
      .references(() => feeStructures.id, { onDelete: "cascade" }),
    feeCategoryId: text("fee_category_id")
      .notNull()
      .references(() => feeCategories.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull().default(0),
    mandatory: integer("mandatory", { mode: "boolean" })
      .notNull()
      .default(true),
    ...ts,
  },
  (t) => [
    uniqueIndex("fee_structure_item_category_uq").on(
      t.feeStructureId,
      t.feeCategoryId,
    ),
  ],
);

export const studentFeeAssignments = sqliteTable(
  "student_fee_assignments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    feeStructureId: text("fee_structure_id")
      .notNull()
      .references(() => feeStructures.id, { onDelete: "restrict" }),
    discountType: text("discount_type").notNull().default("none"),
    discountValue: integer("discount_value").notNull().default(0),
    discountReason: text("discount_reason"),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on"),
    status: text("status").notNull().default("active"),
    assignedBy: text("assigned_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("student_fee_assignment_year_uq").on(
      t.academicYearId,
      t.studentId,
    ),
    index("student_fee_assignment_campus_idx").on(
      t.organizationId,
      t.campusId,
      t.academicYearId,
      t.status,
    ),
  ],
);

export const feeInvoices = sqliteTable(
  "fee_invoices",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    feeAssignmentId: text("fee_assignment_id")
      .notNull()
      .references(() => studentFeeAssignments.id, { onDelete: "restrict" }),
    invoiceNumber: text("invoice_number").notNull(),
    billingMonth: text("billing_month").notNull(),
    issuedOn: text("issued_on").notNull(),
    dueOn: text("due_on").notNull(),
    subtotal: integer("subtotal").notNull().default(0),
    discountAmount: integer("discount_amount").notNull().default(0),
    lateFee: integer("late_fee").notNull().default(0),
    totalAmount: integer("total_amount").notNull().default(0),
    paidAmount: integer("paid_amount").notNull().default(0),
    balanceAmount: integer("balance_amount").notNull().default(0),
    status: text("status").notNull().default("unpaid"),
    notes: text("notes"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("fee_invoice_student_month_uq").on(
      t.academicYearId,
      t.studentId,
      t.billingMonth,
    ),
    uniqueIndex("fee_invoice_org_number_uq").on(
      t.organizationId,
      t.invoiceNumber,
    ),
    index("fee_invoice_campus_status_idx").on(
      t.organizationId,
      t.campusId,
      t.billingMonth,
      t.status,
    ),
  ],
);

export const feeInvoiceItems = sqliteTable(
  "fee_invoice_items",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => feeInvoices.id, { onDelete: "cascade" }),
    feeCategoryId: text("fee_category_id")
      .notNull()
      .references(() => feeCategories.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    amount: integer("amount").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("fee_invoice_items_invoice_idx").on(t.organizationId, t.invoiceId),
  ],
);

export const feePayments = sqliteTable(
  "fee_payments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => feeInvoices.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    receiptNumber: text("receipt_number").notNull(),
    amount: integer("amount").notNull(),
    paymentDate: text("payment_date").notNull(),
    paymentMethod: text("payment_method").notNull().default("cash"),
    referenceNumber: text("reference_number"),
    financialAccountId: text("financial_account_id"),
    notes: text("notes"),
    receivedBy: text("received_by")
      .notNull()
      .references(() => users.id),
    status: text("status").notNull().default("posted"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("fee_payment_org_receipt_uq").on(
      t.organizationId,
      t.receiptNumber,
    ),
    index("fee_payment_invoice_idx").on(
      t.organizationId,
      t.invoiceId,
      t.paymentDate,
    ),
  ],
);

export const feePaymentBatches = sqliteTable(
  "fee_payment_batches",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    familyId: text("family_id").references(() => families.id, {
      onDelete: "restrict",
    }),
    receiptNumber: text("receipt_number").notNull(),
    totalAmount: integer("total_amount").notNull(),
    paymentDate: text("payment_date").notNull(),
    paymentMethod: text("payment_method").notNull(),
    financialAccountId: text("financial_account_id")
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    referenceNumber: text("reference_number"),
    notes: text("notes"),
    status: text("status").notNull().default("posted"),
    receivedBy: text("received_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("fee_payment_batch_receipt_uq").on(
      t.organizationId,
      t.receiptNumber,
    ),
    index("fee_payment_batch_family_idx").on(
      t.organizationId,
      t.campusId,
      t.familyId,
      t.paymentDate,
    ),
  ],
);

export const feePaymentBatchItems = sqliteTable(
  "fee_payment_batch_items",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    batchId: text("batch_id")
      .notNull()
      .references(() => feePaymentBatches.id, { onDelete: "restrict" }),
    paymentId: text("payment_id")
      .notNull()
      .references(() => feePayments.id, { onDelete: "restrict" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => feeInvoices.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    allocatedAmount: integer("allocated_amount").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("fee_payment_batch_invoice_uq").on(t.batchId, t.invoiceId),
    uniqueIndex("fee_payment_batch_payment_uq").on(t.paymentId),
  ],
);

export const feeConcessions = sqliteTable(
  "fee_concessions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    feeCategoryId: text("fee_category_id").references(() => feeCategories.id, {
      onDelete: "restrict",
    }),
    name: text("name").notNull(),
    concessionType: text("concession_type").notNull(),
    value: integer("value").notNull(),
    startsOn: text("starts_on").notNull(),
    endsOn: text("ends_on"),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    decidedBy: text("decided_by").references(() => users.id),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
    decisionNotes: text("decision_notes"),
    ...ts,
  },
  (t) => [
    index("fee_concessions_student_idx").on(
      t.organizationId,
      t.campusId,
      t.studentId,
      t.status,
    ),
  ],
);

export const feeInvoiceConcessions = sqliteTable(
  "fee_invoice_concessions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => feeInvoices.id, { onDelete: "cascade" }),
    concessionId: text("concession_id")
      .notNull()
      .references(() => feeConcessions.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    appliedAmount: integer("applied_amount").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("fee_invoice_concession_uq").on(t.invoiceId, t.concessionId),
  ],
);

export const feeInstallmentPlans = sqliteTable(
  "fee_installment_plans",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => feeInvoices.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    planNumber: text("plan_number").notNull(),
    originalAmount: integer("original_amount").notNull(),
    installmentCount: integer("installment_count").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("fee_installment_plan_invoice_uq").on(t.invoiceId),
    uniqueIndex("fee_installment_plan_number_uq").on(
      t.organizationId,
      t.planNumber,
    ),
  ],
);

export const feeInstallments = sqliteTable(
  "fee_installments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    planId: text("plan_id")
      .notNull()
      .references(() => feeInstallmentPlans.id, { onDelete: "cascade" }),
    sequenceNumber: integer("sequence_number").notNull(),
    dueOn: text("due_on").notNull(),
    amount: integer("amount").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("fee_installment_sequence_uq").on(t.planId, t.sequenceNumber),
  ],
);

export const studentFeeCreditTransactions = sqliteTable(
  "student_fee_credit_transactions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    invoiceId: text("invoice_id").references(() => feeInvoices.id, {
      onDelete: "restrict",
    }),
    financialAccountId: text("financial_account_id"),
    transactionType: text("transaction_type").notNull(),
    amount: integer("amount").notNull(),
    transactionDate: text("transaction_date").notNull(),
    paymentMethod: text("payment_method"),
    referenceNumber: text("reference_number"),
    notes: text("notes"),
    reversalOfId: text("reversal_of_id"),
    status: text("status").notNull().default("posted"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("student_fee_credit_student_idx").on(
      t.organizationId,
      t.campusId,
      t.studentId,
      t.status,
    ),
    index("student_fee_credit_account_idx").on(
      t.organizationId,
      t.financialAccountId,
      t.transactionDate,
    ),
  ],
);

export const feeCorrectionRequests = sqliteTable(
  "fee_correction_requests",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    invoiceId: text("invoice_id").references(() => feeInvoices.id, {
      onDelete: "restrict",
    }),
    paymentId: text("payment_id").references(() => feePayments.id, {
      onDelete: "restrict",
    }),
    correctionType: text("correction_type").notNull(),
    amount: integer("amount").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    decidedBy: text("decided_by").references(() => users.id),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
    decisionNotes: text("decision_notes"),
    ...ts,
  },
  (t) => [
    index("fee_correction_request_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.correctionType,
    ),
  ],
);

export const studentSecurityDepositTransactions = sqliteTable(
  "student_security_deposit_transactions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    financialAccountId: text("financial_account_id").references(
      () => financialAccounts.id,
      { onDelete: "restrict" },
    ),
    transactionType: text("transaction_type").notNull(),
    amount: integer("amount").notNull(),
    transactionDate: text("transaction_date").notNull(),
    referenceNumber: text("reference_number"),
    notes: text("notes"),
    status: text("status").notNull().default("posted"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("student_security_deposit_idx").on(
      t.organizationId,
      t.campusId,
      t.studentId,
      t.status,
    ),
  ],
);

export const financialReconciliationClosings = sqliteTable(
  "financial_reconciliation_closings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    financialAccountId: text("financial_account_id")
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    closingDate: text("closing_date").notNull(),
    systemAmount: integer("system_amount").notNull(),
    countedAmount: integer("counted_amount").notNull(),
    differenceAmount: integer("difference_amount").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    approvedBy: text("approved_by").references(() => users.id),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    decisionNotes: text("decision_notes"),
    ...ts,
  },
  (t) => [
    uniqueIndex("financial_closing_account_date_uq").on(
      t.organizationId,
      t.campusId,
      t.financialAccountId,
      t.closingDate,
    ),
    index("financial_closing_queue_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.closingDate,
    ),
  ],
);

export const bankDepositTransfers = sqliteTable(
  "bank_deposit_transfers",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    sourceAccountId: text("source_account_id")
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    targetAccountId: text("target_account_id")
      .notNull()
      .references(() => financialAccounts.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    depositDate: text("deposit_date").notNull(),
    referenceNumber: text("reference_number").notNull(),
    notes: text("notes"),
    status: text("status").notNull().default("posted"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("bank_deposit_transfer_idx").on(
      t.organizationId,
      t.campusId,
      t.depositDate,
      t.status,
    ),
  ],
);

export const financialPeriodLocks = sqliteTable(
  "financial_period_locks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    periodStart: text("period_start").notNull(),
    periodEnd: text("period_end").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    approvedBy: text("approved_by").references(() => users.id),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    reopenedBy: text("reopened_by").references(() => users.id),
    reopenedAt: integer("reopened_at", { mode: "timestamp_ms" }),
    decisionNotes: text("decision_notes"),
    ...ts,
  },
  (t) => [
    index("financial_period_lock_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.periodStart,
      t.periodEnd,
    ),
  ],
);

export const lateFeeRules = sqliteTable(
  "late_fee_rules",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    academicYearId: text("academic_year_id").references(
      () => academicYears.id,
      { onDelete: "restrict" },
    ),
    name: text("name").notNull(),
    calculationType: text("calculation_type").notNull().default("fixed"),
    value: integer("value").notNull().default(0),
    graceDays: integer("grace_days").notNull().default(0),
    maximumAmount: integer("maximum_amount"),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("late_fee_rules_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.academicYearId,
      t.status,
    ),
  ],
);

export const feeLateFeeApplications = sqliteTable(
  "fee_late_fee_applications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => feeInvoices.id, { onDelete: "cascade" }),
    ruleId: text("rule_id")
      .notNull()
      .references(() => lateFeeRules.id, { onDelete: "restrict" }),
    amount: integer("amount").notNull(),
    appliedOn: text("applied_on").notNull(),
    appliedBy: text("applied_by")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("fee_late_fee_invoice_rule_uq").on(t.invoiceId, t.ruleId),
    index("fee_late_fee_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.appliedOn,
    ),
  ],
);

export const expenseCategories = sqliteTable(
  "expense_categories",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("expense_categories_org_code_uq").on(t.organizationId, t.code),
  ],
);

export const expenses = sqliteTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => expenseCategories.id, { onDelete: "restrict" }),
    expenseDate: text("expense_date").notNull(),
    amount: integer("amount").notNull(),
    payee: text("payee").notNull(),
    description: text("description").notNull(),
    paymentMethod: text("payment_method").notNull().default("cash"),
    referenceNumber: text("reference_number"),
    financialAccountId: text("financial_account_id"),
    status: text("status").notNull().default("posted"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("expenses_scope_date_idx").on(
      t.organizationId,
      t.campusId,
      t.expenseDate,
      t.status,
    ),
    index("expenses_category_date_idx").on(
      t.organizationId,
      t.categoryId,
      t.expenseDate,
    ),
  ],
);

export const financialAccounts = sqliteTable(
  "financial_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    accountType: text("account_type").notNull(),
    bankName: text("bank_name"),
    accountNumberMasked: text("account_number_masked"),
    openingBalance: integer("opening_balance").notNull().default(0),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("financial_accounts_org_code_uq").on(t.organizationId, t.code),
    index("financial_accounts_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.accountType,
      t.status,
    ),
  ],
);

export const financeReportBudgets = sqliteTable("finance_report_budgets", {
  organizationId: text("organization_id").notNull().references(() => organizations.id, {onDelete:"cascade"}),
  campusId: text("campus_id").notNull().references(() => campuses.id, {onDelete:"cascade"}),
  budgetMonth: text("budget_month").notNull(),
  headKey: text("head_key").notNull(),
  amount: real("amount").notNull(),
  updatedBy: text("updated_by").notNull().references(() => users.id, {onDelete:"restrict"}),
  updatedAt: ts.updatedAt,
}, t => [
  primaryKey({columns:[t.organizationId,t.campusId,t.budgetMonth,t.headKey]}),
  check("valid_budget_month",sql`length(${t.budgetMonth})=7 AND ${t.budgetMonth} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(${t.budgetMonth},6,2) BETWEEN '01' AND '12'`),
  check("valid_budget_head",sql`length(${t.headKey})>0`),
  check("valid_budget_amount",sql`typeof(${t.amount}) IN ('integer','real') AND ${t.amount}>=0`),
]);

export const financePartners = sqliteTable("finance_partners", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  campusId: text("campus_id").notNull().references(() => campuses.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sharePercent: real("share_percent").notNull().default(0),
  openingCapital: integer("opening_capital").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdBy: text("created_by").notNull().references(() => users.id),
  ...ts,
}, (t) => [
  uniqueIndex("finance_partners_campus_name_uq").on(t.organizationId,t.campusId,t.name),
  index("finance_partners_scope_status_idx").on(t.organizationId,t.campusId,t.status,t.name),
]);

export const financePartnerEntries = sqliteTable("finance_partner_entries", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  campusId: text("campus_id").notNull().references(() => campuses.id, { onDelete: "cascade" }),
  partnerId: text("partner_id").notNull().references(() => financePartners.id, { onDelete: "restrict" }),
  entryType: text("entry_type").notNull(),
  entryDate: text("entry_date").notNull(),
  amount: integer("amount").notNull(),
  reference: text("reference"),
  description: text("description").notNull(),
  status: text("status").notNull().default("posted"),
  createdBy: text("created_by").notNull().references(() => users.id),
  ...ts,
}, (t) => [
  index("finance_partner_entries_ledger_idx").on(t.organizationId,t.campusId,t.partnerId,t.entryDate,t.createdAt),
  index("finance_partner_entries_status_idx").on(t.organizationId,t.campusId,t.status,t.entryType),
]);

export const financialApprovalRequests = sqliteTable(
  "financial_approval_requests",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    amount: integer("amount").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    decidedBy: text("decided_by").references(() => users.id),
    decisionNotes: text("decision_notes"),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("financial_approval_entity_uq").on(
      t.organizationId,
      t.entityType,
      t.entityId,
    ),
    index("financial_approval_scope_status_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.createdAt,
    ),
  ],
);

export const studentAttendanceCorrections = sqliteTable(
  "student_attendance_corrections",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    attendanceRecordId: text("attendance_record_id")
      .notNull()
      .references(() => studentAttendanceRecords.id, { onDelete: "cascade" }),
    previousStatus: text("previous_status").notNull(),
    newStatus: text("new_status").notNull(),
    previousRemarks: text("previous_remarks"),
    newRemarks: text("new_remarks"),
    reason: text("reason").notNull(),
    correctedBy: text("corrected_by")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("student_attendance_correction_record_idx").on(
      t.organizationId,
      t.attendanceRecordId,
      t.createdAt,
    ),
  ],
);

export const studentAttendanceCorrectionRequests = sqliteTable(
  "student_attendance_correction_requests",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    attendanceRecordId: text("attendance_record_id")
      .notNull()
      .references(() => studentAttendanceRecords.id, { onDelete: "cascade" }),
    requestedStatus: text("requested_status").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("pending"),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    reviewedBy: text("reviewed_by").references(() => users.id),
    reviewNotes: text("review_notes"),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("student_attendance_requests_status_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.createdAt,
    ),
    uniqueIndex("student_attendance_request_pending_uq").on(
      t.attendanceRecordId,
      t.status,
    ),
  ],
);

export const attendanceAlerts = sqliteTable(
  "attendance_alerts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "restrict" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    attendanceRecordId: text("attendance_record_id")
      .notNull()
      .references(() => studentAttendanceRecords.id, { onDelete: "cascade" }),
    alertType: text("alert_type").notNull(),
    status: text("status").notNull().default("queued"),
    recipientCount: integer("recipient_count").notNull().default(0),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("attendance_alert_record_type_uq").on(
      t.attendanceRecordId,
      t.alertType,
    ),
    index("attendance_alert_org_status_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.createdAt,
    ),
  ],
);

export const families = sqliteTable(
  "families",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    familyCode: text("family_code").notNull(),
    familyName: text("family_name").notNull(),
    address: text("address"),
    city: text("city"),
    notes: text("notes"),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("families_org_code_uq").on(t.organizationId, t.familyCode),
    index("families_org_name_idx").on(t.organizationId, t.familyName),
  ],
);

export const guardians = sqliteTable(
  "guardians",
  {
    detailsJson: text("details_json").notNull().default("{}"),
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    familyId: text("family_id").references(() => families.id, {
      onDelete: "set null",
    }),
    firstName: text("first_name").notNull(),
    lastName: text("last_name"),
    nationalId: text("national_id"),
    occupation: text("occupation"),
    employer: text("employer"),
    primaryPhone: text("primary_phone").notNull(),
    alternatePhone: text("alternate_phone"),
    email: text("email"),
    address: text("address"),
    city: text("city"),
    preferredLanguage: text("preferred_language").notNull().default("English"),
    communicationOptIn: integer("communication_opt_in", { mode: "boolean" })
      .notNull()
      .default(true),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    index("guardians_org_national_id_idx").on(t.organizationId,t.nationalId),
    index("guardians_org_phone_idx").on(t.organizationId, t.primaryPhone),
    index("guardians_family_idx").on(t.familyId),
    index("guardians_org_email_idx").on(t.organizationId, t.email),
  ],
);

export const studentGuardians = sqliteTable(
  "student_guardians",
  {
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    guardianId: text("guardian_id")
      .notNull()
      .references(() => guardians.id, { onDelete: "cascade" }),
    relationship: text("relationship").notNull(),
    isPrimary: integer("is_primary", { mode: "boolean" })
      .notNull()
      .default(false),
    livesWithStudent: integer("lives_with_student", { mode: "boolean" })
      .notNull()
      .default(false),
    legalGuardian: integer("legal_guardian", { mode: "boolean" })
      .notNull()
      .default(false),
    pickupAuthorized: integer("pickup_authorized", { mode: "boolean" })
      .notNull()
      .default(false),
    receivesAcademic: integer("receives_academic", { mode: "boolean" })
      .notNull()
      .default(true),
    receivesFinancial: integer("receives_financial", { mode: "boolean" })
      .notNull()
      .default(false),
    ...ts,
  },
  (t) => [
    primaryKey({ columns: [t.studentId, t.guardianId] }),
    index("student_guardians_guardian_idx").on(t.guardianId),
    index("student_guardians_primary_idx").on(t.studentId, t.isPrimary),
  ],
);

export const managedAccounts = sqliteTable(
  "managed_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    username: text("username").notNull(),
    accountType: text("account_type").notNull(),
    studentId: text("student_id").references(() => students.id, {
      onDelete: "set null",
    }),
    guardianId: text("guardian_id").references(() => guardians.id, {
      onDelete: "set null",
    }),
    staffId: text("staff_id").references(() => staff.id, {
      onDelete: "set null",
    }),
    passwordHash: text("password_hash").notNull(),
    passwordSalt: text("password_salt").notNull(),
    passwordIterations: integer("password_iterations")
      .notNull()
      .default(100000),
    mustChangePassword: integer("must_change_password", { mode: "boolean" })
      .notNull()
      .default(true),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
    credentialsChangedAt: integer("credentials_changed_at", {
      mode: "timestamp_ms",
    })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("managed_accounts_org_username_uq").on(
      t.organizationId,
      t.username,
    ),
    uniqueIndex("managed_accounts_user_uq").on(t.userId),
    uniqueIndex("managed_accounts_student_uq").on(
      t.organizationId,
      t.studentId,
    ),
    uniqueIndex("managed_accounts_guardian_uq").on(
      t.organizationId,
      t.guardianId,
    ),
    uniqueIndex("managed_accounts_staff_uq").on(t.organizationId, t.staffId),
  ],
);

export const studentPersonalProfiles = sqliteTable("student_personal_profiles", {
  accountId: text("account_id").primaryKey().notNull().references(() => managedAccounts.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  studentId: text("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  appLanguage: text("app_language").notNull().default("en"),
  personalEmail: text("personal_email"),
  personalPhone: text("personal_phone"),
  updatedAt: integer("updated_at", {mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`),
}, t => [check("student_personal_profiles_language", sql`${t.appLanguage} IN ('en','ur')`)]);

export const studentFamilyContacts = sqliteTable("student_family_contacts", {
  studentId: text("student_id").primaryKey().notNull().references(() => students.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  phone: text("phone"),
  email: text("email"),
  homeAddress: text("home_address"),
  revision: text("revision").notNull(),
  updatedAt: integer("updated_at", {mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`),
});

export const staffPersonalProfiles = sqliteTable("staff_personal_profiles", {
  accountId: text("account_id").primaryKey().notNull().references(() => managedAccounts.id, { onDelete: "cascade" }),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  staffId: text("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  email: text("email").notNull().default(""),
  phone: text("phone").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  bio: text("bio").notNull().default(""),
  interests: text("interests").notNull().default(""),
  qualificationsJson: text("qualifications_json").notNull().default("[]"),
  revision: text("revision").notNull(),
  updatedAt: integer("updated_at", {mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`),
}, t=>[index("staff_personal_profiles_org_staff_idx").on(t.organizationId,t.staffId)]);

export const managedAccountSessions = sqliteTable(
  "managed_account_sessions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => managedAccounts.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("managed_sessions_token_uq").on(t.tokenHash),
    index("managed_sessions_account_expiry_idx").on(t.accountId, t.expiresAt),
    index("managed_sessions_org_expiry_idx").on(t.organizationId, t.expiresAt),
  ],
);

export const organizationSettings = sqliteTable("organization_settings", {
  institutionDetailsJson: text("institution_details_json").notNull().default("{}"),
  studentNumberPattern: text("student_number_pattern").notNull().default("TMS-{seq}"),
  studentNumberDigits: integer("student_number_digits").notNull().default(6),
  studentNumberNext: integer("student_number_next").notNull().default(1),
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organizations.id, { onDelete: "cascade" }),
  tagline: text("tagline"),
  address: text("address"),
  email: text("email"),
  phone: text("phone"),
  website: text("website"),
  timezone: text("timezone").notNull().default("Asia/Karachi"),
  currency: text("currency").notNull().default("PKR"),
  dateInputFormat: text("date_input_format").notNull().default("DD-MM-YYYY"),
  dateDisplayFormat: text("date_display_format")
    .notNull()
    .default("DD-MM-YYYY"),
  admissionBehaviorJson: text("admission_behavior_json")
    .notNull()
    .default("{}"),
  feeControlsJson: text("fee_controls_json").notNull().default("{}"),
  attendanceRulesJson: text("attendance_rules_json").notNull().default("{}"),
  leaveRulesJson: text("leave_rules_json").notNull().default("{}"),
  appControlsJson: text("app_controls_json").notNull().default("{}"),
  ...ts,
});

export const campusSettings = sqliteTable("campus_settings", {
  institutionDetailsJson: text("institution_details_json").notNull().default("{}"),
  studentNumberPattern: text("student_number_pattern"),
  campusId: text("campus_id")
    .primaryKey()
    .references(() => campuses.id, { onDelete: "cascade" }),
  useSchoolAddress: integer("use_school_address", { mode: "boolean" })
    .notNull()
    .default(true),
  address: text("address"),
  useSchoolBankDetails: integer("use_school_bank_details", { mode: "boolean" })
    .notNull()
    .default(true),
  bankName: text("bank_name"),
  accountNumberEncrypted: text("account_number_encrypted"),
  useSchoolLogo1: integer("use_school_logo1", { mode: "boolean" })
    .notNull()
    .default(true),
  useSchoolLogo2: integer("use_school_logo2", { mode: "boolean" })
    .notNull()
    .default(true),
  useSchoolReportHeader: integer("use_school_report_header", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  useSchoolPrincipalSignature: integer("use_school_principal_signature", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  extraFieldsJson: text("extra_fields_json").notNull().default("{}"),
  overridesJson: text("overrides_json").notNull().default("{}"),
  ...ts,
});

export const bankAccounts = sqliteTable(
  "bank_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    bankName: text("bank_name").notNull(),
    accountTitle: text("account_title"),
    accountNumberEncrypted: text("account_number_encrypted").notNull(),
    isDefault: integer("is_default", { mode: "boolean" })
      .notNull()
      .default(false),
    ...ts,
  },
  (t) => [
    index("bank_accounts_org_campus_idx").on(t.organizationId, t.campusId),
  ],
);

export const storageAssets = sqliteTable(
  "storage_assets",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    assetType: text("asset_type").notNull(),
    r2Key: text("r2_key").notNull(),
    originalName: text("original_name").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    uploadedBy: text("uploaded_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("storage_assets_r2_key_uq").on(t.r2Key),
    index("storage_assets_org_type_idx").on(t.organizationId, t.assetType),
    index("storage_assets_campus_idx").on(t.campusId),
  ],
);

export const publicDownloads = sqliteTable(
  "public_downloads",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    assetId: text("asset_id")
      .notNull()
      .references(() => storageAssets.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    category: text("category").notNull().default("School"),
    status: text("status").notNull().default("published"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("public_downloads_org_status_idx").on(
      t.organizationId,
      t.status,
      t.publishedAt,
    ),
    index("public_downloads_campus_idx").on(t.campusId),
  ],
);

export const publicNewsEvents = sqliteTable(
  "public_news_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    kind: text("kind").notNull().default("news"),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    eventStartsAt: integer("event_starts_at", { mode: "timestamp_ms" }),
    eventEndsAt: integer("event_ends_at", { mode: "timestamp_ms" }),
    location: text("location"),
    status: text("status").notNull().default("published"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("public_news_events_org_status_idx").on(
      t.organizationId,
      t.status,
      t.publishedAt,
    ),
    index("public_news_events_campus_idx").on(t.campusId),
    index("public_news_events_start_idx").on(t.eventStartsAt),
  ],
);

export const learningResources = sqliteTable(
  "learning_resources",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    academicYearId: text("academic_year_id").references(
      () => academicYears.id,
      { onDelete: "set null" },
    ),
    classId: text("class_id").references(() => classes.id, {
      onDelete: "set null",
    }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "set null",
    }),
    subjectId: text("subject_id").references(() => subjects.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    description: text("description"),
    resourceType: text("resource_type").notNull().default("link"),
    externalUrl: text("external_url"),
    assetId: text("asset_id").references(() => storageAssets.id, {
      onDelete: "set null",
    }),
    collectionId: text("collection_id"),
    audience: text("audience").notNull().default("teachers"),
    language: text("language").notNull().default("English"),
    authorName: text("author_name"),
    versionNo: integer("version_no").notNull().default(1),
    reviewStatus: text("review_status").notNull().default("draft"),
    approvedBy: text("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    viewCount: integer("view_count").notNull().default(0),
    downloadCount: integer("download_count").notNull().default(0),
    status: text("status").notNull().default("draft"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("learning_resources_org_status_idx").on(
      t.organizationId,
      t.status,
      t.publishedAt,
    ),
    index("learning_resources_target_idx").on(
      t.organizationId,
      t.campusId,
      t.classId,
      t.subjectId,
    ),
  ],
);

export const learningResourceCollections = sqliteTable(
  "learning_resource_collections",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    parentCollectionId: text("parent_collection_id"),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color").notNull().default("#7456ca"),
    sortOrder: integer("sort_order").notNull().default(1),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by").notNull().references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("resource_collection_org_name_uq").on(t.organizationId, t.parentCollectionId, t.name),
    index("resource_collection_org_status_idx").on(t.organizationId, t.status, t.sortOrder),
  ],
);

export const learningResourceTags = sqliteTable(
  "learning_resource_tags",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#a78bfa"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [uniqueIndex("resource_tag_org_name_uq").on(t.organizationId, t.name)],
);

export const learningResourceTagLinks = sqliteTable(
  "learning_resource_tag_links",
  {
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    resourceId: text("resource_id").notNull().references(() => learningResources.id, { onDelete: "cascade" }),
    tagId: text("tag_id").notNull().references(() => learningResourceTags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.resourceId, t.tagId] })],
);

export const learningResourceVersions = sqliteTable(
  "learning_resource_versions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    resourceId: text("resource_id").notNull().references(() => learningResources.id, { onDelete: "cascade" }),
    versionNo: integer("version_no").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    externalUrl: text("external_url"),
    assetId: text("asset_id").references(() => storageAssets.id, { onDelete: "set null" }),
    changeNotes: text("change_notes"),
    createdBy: text("created_by").notNull().references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [uniqueIndex("resource_version_uq").on(t.organizationId, t.resourceId, t.versionNo)],
);

export const learningResourceFavorites = sqliteTable(
  "learning_resource_favorites",
  {
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    resourceId: text("resource_id").notNull().references(() => learningResources.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.resourceId, t.userId] })],
);

export const lmsSettings = sqliteTable(
  "lms_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    defaultLandingTab: text("default_landing_tab").notNull().default("overview"),
    showStudentProgress: integer("show_student_progress").notNull().default(1),
    showParentProgress: integer("show_parent_progress").notNull().default(1),
    teacherCanPublish: integer("teacher_can_publish").notNull().default(1),
    requirePlanReview: integer("require_plan_review").notNull().default(0),
    activityRetentionMonths: integer("activity_retention_months").notNull().default(36),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
    ...ts,
  },
  (t) => [uniqueIndex("lms_settings_org_uq").on(t.organizationId)],
);

export const lmsActivityEvents = sqliteTable(
  "lms_activity_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    academicYearId: text("academic_year_id").references(() => academicYears.id, { onDelete: "set null" }),
    eventType: text("event_type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    title: text("title").notNull(),
    detail: text("detail"),
    actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    occurredAt: integer("occurred_at", { mode: "timestamp_ms" }).notNull(),
    metadataJson: text("metadata_json").notNull().default("{}"),
  },
  (t) => [index("lms_activity_org_time_idx").on(t.organizationId, t.occurredAt), index("lms_activity_campus_time_idx").on(t.organizationId, t.campusId, t.occurredAt)],
);

export const lmsTeacherDashboardPreferences = sqliteTable(
  "lms_teacher_dashboard_preferences",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id").references(() => academicYears.id, { onDelete: "set null" }),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    classId: text("class_id").references(() => classes.id, { onDelete: "set null" }),
    sectionId: text("section_id").references(() => sections.id, { onDelete: "set null" }),
    subjectId: text("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    activeTab: text("active_tab").notNull().default("overview"),
    ...ts,
  },
  (t) => [uniqueIndex("lms_dashboard_preferences_user_uq").on(t.organizationId, t.userId)],
);

export const curriculumFrameworks = sqliteTable("curriculum_frameworks", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(), code: text("code").notNull(), description: text("description"), versionLabel: text("version_label"),
  status: text("status").notNull().default("active"), isDefault: integer("is_default").notNull().default(0),
  createdBy: text("created_by").notNull().references(() => users.id), ...ts,
}, (t) => [uniqueIndex("curriculum_framework_org_code_uq").on(t.organizationId,t.code), index("curriculum_framework_org_status_idx").on(t.organizationId,t.status)]);

export const curriculumDomains = sqliteTable("curriculum_domains", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id,{onDelete:"cascade"}),
  frameworkId: text("framework_id").notNull().references(() => curriculumFrameworks.id,{onDelete:"cascade"}),
  parentDomainId: text("parent_domain_id"), subjectId: text("subject_id").references(() => subjects.id,{onDelete:"set null"}),
  code: text("code").notNull(), name: text("name").notNull(), description: text("description"), sortOrder: integer("sort_order").notNull().default(1), status: text("status").notNull().default("active"),
  createdBy: text("created_by").notNull().references(() => users.id), ...ts,
}, (t) => [uniqueIndex("curriculum_domain_framework_code_uq").on(t.organizationId,t.frameworkId,t.code),index("curriculum_domain_framework_idx").on(t.organizationId,t.frameworkId,t.sortOrder)]);

export const learningObjectives = sqliteTable("learning_objectives", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id,{onDelete:"cascade"}),
  frameworkId: text("framework_id").notNull().references(() => curriculumFrameworks.id,{onDelete:"restrict"}), domainId: text("domain_id").references(() => curriculumDomains.id,{onDelete:"set null"}),
  gradeLevelId: text("grade_level_id").notNull(), subjectId: text("subject_id").notNull().references(() => subjects.id,{onDelete:"restrict"}),
  code: text("code").notNull(), title: text("title").notNull(), description: text("description"), successCriteria: text("success_criteria"), cognitiveLevel: text("cognitive_level").notNull().default("understand"), difficulty: text("difficulty").notNull().default("core"), sequenceNo: integer("sequence_no").notNull().default(1), status: text("status").notNull().default("draft"),
  createdBy: text("created_by").notNull().references(() => users.id), approvedBy: text("approved_by").references(() => users.id,{onDelete:"set null"}), approvedAt: integer("approved_at",{mode:"timestamp_ms"}), ...ts,
}, (t) => [uniqueIndex("learning_objective_org_code_uq").on(t.organizationId,t.code),index("learning_objective_scope_idx").on(t.organizationId,t.gradeLevelId,t.subjectId,t.status),index("learning_objective_framework_idx").on(t.organizationId,t.frameworkId,t.domainId,t.sequenceNo)]);

export const objectiveCurriculumAlignments = sqliteTable("objective_curriculum_alignments", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id,{onDelete:"cascade"}), objectiveId: text("objective_id").notNull().references(() => learningObjectives.id,{onDelete:"cascade"}), curriculumMappingId: text("curriculum_mapping_id").notNull(), termId: text("term_id").references(() => academicTerms.id,{onDelete:"set null"}), priority: text("priority").notNull().default("core"), expectedPeriods: integer("expected_periods").notNull().default(1), createdBy: text("created_by").notNull().references(() => users.id), ...ts,
}, (t) => [uniqueIndex("objective_alignment_scope_uq").on(t.organizationId,t.objectiveId,t.curriculumMappingId,t.termId),index("objective_alignment_mapping_idx").on(t.organizationId,t.curriculumMappingId)]);

export const lmsUnits = sqliteTable("lms_units", {
  isReusable:integer("is_reusable").notNull().default(0), recurringTerm:text("recurring_term"), sourceUnitId:text("source_unit_id").references(():AnySQLiteColumn=>lmsUnits.id,{onDelete:"set null"}),
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), campusId:text("campus_id").notNull().references(()=>campuses.id,{onDelete:"restrict"}), academicYearId:text("academic_year_id").notNull().references(()=>academicYears.id,{onDelete:"restrict"}), termId:text("term_id").references(()=>academicTerms.id,{onDelete:"set null"}), gradeLevelId:text("grade_level_id").notNull(), classId:text("class_id").notNull().references(()=>classes.id,{onDelete:"restrict"}), sectionId:text("section_id"), subjectId:text("subject_id").notNull().references(()=>subjects.id,{onDelete:"restrict"}), code:text("code").notNull(), title:text("title").notNull(), description:text("description"), essentialQuestions:text("essential_questions"), expectedPeriods:integer("expected_periods").notNull().default(1), startsOn:text("starts_on"), endsOn:text("ends_on"), status:text("status").notNull().default("draft"), createdBy:text("created_by").notNull().references(()=>users.id), submittedAt:integer("submitted_at",{mode:"timestamp_ms"}), reviewedBy:text("reviewed_by").references(()=>users.id,{onDelete:"set null"}), reviewedAt:integer("reviewed_at",{mode:"timestamp_ms"}), reviewNotes:text("review_notes"), ...ts,
},t=>[uniqueIndex("lms_unit_scope_code_uq").on(t.organizationId,t.academicYearId,t.campusId,t.classId,t.sectionId,t.subjectId,t.code,t.isReusable),uniqueIndex("lms_reusable_scope_code_uq").on(t.organizationId,t.campusId,t.classId,sql`coalesce(${t.sectionId},'')`,t.subjectId,t.code).where(sql`${t.isReusable}=1`),uniqueIndex("lms_session_source_uq").on(t.organizationId,t.sourceUnitId,t.academicYearId).where(sql`${t.sourceUnitId} IS NOT NULL`),index("lms_unit_scope_status_idx").on(t.organizationId,t.campusId,t.academicYearId,t.status),index("lms_unit_calendar_idx").on(t.organizationId,t.startsOn,t.endsOn)]);

export const lmsUnitObjectives = sqliteTable("lms_unit_objectives", {
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), unitId:text("unit_id").notNull().references(()=>lmsUnits.id,{onDelete:"cascade"}), objectiveId:text("objective_id").notNull().references(()=>learningObjectives.id,{onDelete:"restrict"}), sequenceNo:integer("sequence_no").notNull().default(1), createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`),
},t=>[uniqueIndex("lms_unit_objective_uq").on(t.organizationId,t.unitId,t.objectiveId)]);

export const lmsLessonPlans = sqliteTable("lms_lesson_plans", {
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), unitId:text("unit_id").notNull().references(()=>lmsUnits.id,{onDelete:"cascade"}), teacherStaffId:text("teacher_staff_id").references(()=>staff.id,{onDelete:"set null"}), title:text("title").notNull(), lessonDate:text("lesson_date").notNull(), periodNumber:integer("period_number"), durationMinutes:integer("duration_minutes").notNull().default(40), learningIntention:text("learning_intention").notNull(), successCriteria:text("success_criteria"), starterActivity:text("starter_activity"), directInstruction:text("direct_instruction"), guidedPractice:text("guided_practice"), independentPractice:text("independent_practice"), differentiation:text("differentiation"), assessmentStrategy:text("assessment_strategy"), homework:text("homework"), resourcesRequired:text("resources_required"), reflectionNotes:text("reflection_notes"), status:text("status").notNull().default("draft"), createdBy:text("created_by").notNull().references(()=>users.id), submittedAt:integer("submitted_at",{mode:"timestamp_ms"}), reviewedBy:text("reviewed_by").references(()=>users.id,{onDelete:"set null"}), reviewedAt:integer("reviewed_at",{mode:"timestamp_ms"}), reviewNotes:text("review_notes"), ...ts,
},t=>[index("lms_lesson_unit_date_idx").on(t.organizationId,t.unitId,t.lessonDate),index("lms_lesson_teacher_status_idx").on(t.organizationId,t.teacherStaffId,t.status)]);

export const lmsLessonObjectives = sqliteTable("lms_lesson_objectives", {
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), lessonPlanId:text("lesson_plan_id").notNull().references(()=>lmsLessonPlans.id,{onDelete:"cascade"}), objectiveId:text("objective_id").notNull().references(()=>learningObjectives.id,{onDelete:"restrict"}), createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`),
},t=>[uniqueIndex("lms_lesson_objective_uq").on(t.organizationId,t.lessonPlanId,t.objectiveId)]);

export const syllabusItems = sqliteTable(
  "syllabus_items",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "cascade",
    }),
    subjectId: text("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description"),
    sequenceNo: integer("sequence_no").notNull().default(1),
    plannedStart: text("planned_start"),
    plannedEnd: text("planned_end"),
    coverageStatus: text("coverage_status").notNull().default("not_started"),
    completedOn: text("completed_on"),
    coverageNotes: text("coverage_notes"),
    status: text("status").notNull().default("active"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    updatedBy: text("updated_by").references(() => users.id),
    ...ts,
  },
  (t) => [
    index("syllabus_items_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.academicYearId,
      t.classId,
      t.sectionId,
      t.subjectId,
    ),
    index("syllabus_items_progress_idx").on(
      t.organizationId,
      t.coverageStatus,
      t.plannedEnd,
    ),
  ],
);

export const assignments = sqliteTable(
  "assignments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    academicYearId: text("academic_year_id")
      .notNull()
      .references(() => academicYears.id),
    classId: text("class_id")
      .notNull()
      .references(() => classes.id),
    sectionId: text("section_id").references(() => sections.id, {
      onDelete: "set null",
    }),
    subjectId: text("subject_id")
      .notNull()
      .references(() => subjects.id),
    kind: text("kind").notNull().default("assignment"),
    targetStudentId: text("target_student_id").references(() => students.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    instructions: text("instructions"),
    externalUrl: text("external_url"),
    assignedOn: text("assigned_on").notNull(),
    dueAt: integer("due_at", { mode: "timestamp_ms" }),
    maxPoints: real("max_points").notNull().default(100),
    activityType: text("activity_type").notNull().default("practice"),
    availableFrom: integer("available_from", { mode: "timestamp_ms" }),
    estimatedMinutes: integer("estimated_minutes").notNull().default(30),
    priority: text("priority").notNull().default("normal"),
    allowLateSubmission: integer("allow_late_submission").notNull().default(1),
    isTemplate: integer("is_template").notNull().default(0),
    copiedFromId: text("copied_from_id"),
    status: text("status").notNull().default("draft"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("assignments_org_status_due_idx").on(
      t.organizationId,
      t.status,
      t.dueAt,
    ),
    index("assignments_target_idx").on(
      t.organizationId,
      t.campusId,
      t.classId,
      t.sectionId,
      t.subjectId,
    ),
    index("assignments_org_kind_status_idx").on(
      t.organizationId,
      t.kind,
      t.status,
      t.dueAt,
    ),
    index("assignments_student_idx").on(
      t.organizationId,
      t.targetStudentId,
      t.status,
    ),
  ],
);

export const assignmentTargets = sqliteTable(
  "assignment_targets",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    assignmentId: text("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }),
    campusId: text("campus_id").notNull().references(() => campuses.id, { onDelete: "restrict" }),
    classId: text("class_id").notNull().references(() => classes.id, { onDelete: "restrict" }),
    sectionId: text("section_id").references(() => sections.id, { onDelete: "set null" }),
    studentId: text("student_id").references(() => students.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("assignment_target_unique_idx").on(t.organizationId, t.assignmentId, t.classId, t.sectionId, t.studentId),
    index("assignment_target_delivery_idx").on(t.organizationId, t.campusId, t.classId, t.sectionId, t.studentId),
  ],
);

export const assignmentObjectives = sqliteTable(
  "assignment_objectives",
  {
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    assignmentId: text("assignment_id").notNull().references(() => assignments.id, { onDelete: "cascade" }),
    objectiveId: text("objective_id").notNull().references(() => learningObjectives.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.assignmentId, t.objectiveId] })],
);

export const assignmentSubmissions = sqliteTable("assignment_submissions", {
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), assignmentId:text("assignment_id").notNull().references(()=>assignments.id,{onDelete:"cascade"}), studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}), attemptNo:integer("attempt_no").notNull().default(1), studentNote:text("student_note"), status:text("status").notNull().default("draft"), submittedAt:integer("submitted_at",{mode:"timestamp_ms"}), isLate:integer("is_late").notNull().default(0), score:real("score"), teacherFeedback:text("teacher_feedback"), privateNote:text("private_note"), feedbackBy:text("feedback_by").references(()=>users.id,{onDelete:"set null"}), feedbackAt:integer("feedback_at",{mode:"timestamp_ms"}), returnedAt:integer("returned_at",{mode:"timestamp_ms"}), resubmissionAllowed:integer("resubmission_allowed").notNull().default(0), ...ts,
},t=>[uniqueIndex("assignment_submission_attempt_uq").on(t.organizationId,t.assignmentId,t.studentId,t.attemptNo),index("assignment_submission_inbox_idx").on(t.organizationId,t.status,t.submittedAt),index("assignment_submission_student_idx").on(t.organizationId,t.studentId,t.updatedAt)]);

export const submissionAttachments = sqliteTable("submission_attachments", {
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), submissionId:text("submission_id").notNull().references(()=>assignmentSubmissions.id,{onDelete:"cascade"}), assetId:text("asset_id").notNull().references(()=>storageAssets.id,{onDelete:"cascade"}), createdBy:text("created_by").notNull().references(()=>users.id), createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`),
},t=>[index("submission_attachment_submission_idx").on(t.organizationId,t.submissionId)]);

export const submissionComments = sqliteTable("submission_comments", {
  id:text("id").primaryKey(), organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}), submissionId:text("submission_id").notNull().references(()=>assignmentSubmissions.id,{onDelete:"cascade"}), authorUserId:text("author_user_id").notNull().references(()=>users.id), authorRole:text("author_role").notNull(), body:text("body").notNull(), visibleToStudent:integer("visible_to_student").notNull().default(1), ...ts,
},t=>[index("submission_comment_thread_idx").on(t.organizationId,t.submissionId,t.createdAt)]);

export const lmsRubrics = sqliteTable("lms_rubrics", {id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),title:text("title").notNull(),description:text("description"),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"set null"}),gradeLevelId:text("grade_level_id"),totalPoints:real("total_points").notNull().default(100),status:text("status").notNull().default("active"),createdBy:text("created_by").notNull().references(()=>users.id),...ts},t=>[index("lms_rubric_scope_idx").on(t.organizationId,t.subjectId,t.gradeLevelId,t.status)]);
export const lmsRubricCriteria = sqliteTable("lms_rubric_criteria", {id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),rubricId:text("rubric_id").notNull().references(()=>lmsRubrics.id,{onDelete:"cascade"}),title:text("title").notNull(),description:text("description"),maxPoints:real("max_points").notNull(),weightPercent:real("weight_percent").notNull(),sortOrder:integer("sort_order").notNull().default(1),...ts},t=>[index("lms_rubric_criteria_idx").on(t.organizationId,t.rubricId,t.sortOrder)]);
export const lmsRubricLevels = sqliteTable("lms_rubric_levels", {id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),criterionId:text("criterion_id").notNull().references(()=>lmsRubricCriteria.id,{onDelete:"cascade"}),label:text("label").notNull(),description:text("description"),percentValue:real("percent_value").notNull(),sortOrder:integer("sort_order").notNull().default(1)});
export const assignmentRubrics = sqliteTable("assignment_rubrics", {organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),assignmentId:text("assignment_id").notNull().references(()=>assignments.id,{onDelete:"cascade"}),rubricId:text("rubric_id").notNull().references(()=>lmsRubrics.id,{onDelete:"restrict"}),assignedBy:text("assigned_by").notNull().references(()=>users.id),createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull().default(sql`(unixepoch() * 1000)`)},t=>[primaryKey({columns:[t.organizationId,t.assignmentId]})]);
export const submissionRubricScores = sqliteTable("submission_rubric_scores", {id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),submissionId:text("submission_id").notNull().references(()=>assignmentSubmissions.id,{onDelete:"cascade"}),criterionId:text("criterion_id").notNull().references(()=>lmsRubricCriteria.id,{onDelete:"restrict"}),score:real("score").notNull(),feedback:text("feedback"),scoredBy:text("scored_by").notNull().references(()=>users.id),...ts},t=>[uniqueIndex("submission_criterion_score_uq").on(t.organizationId,t.submissionId,t.criterionId)]);
export const lmsGradebookEntries = sqliteTable("lms_gradebook_entries", {id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),assignmentId:text("assignment_id").notNull().references(()=>assignments.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}),submissionId:text("submission_id").references(()=>assignmentSubmissions.id,{onDelete:"set null"}),rawScore:real("raw_score"),percentage:real("percentage"),letterGrade:text("letter_grade"),status:text("status").notNull().default("draft"),overrideScore:real("override_score"),overrideReason:text("override_reason"),gradedBy:text("graded_by").references(()=>users.id,{onDelete:"set null"}),gradedAt:integer("graded_at",{mode:"timestamp_ms"}),moderatedBy:text("moderated_by").references(()=>users.id,{onDelete:"set null"}),moderatedAt:integer("moderated_at",{mode:"timestamp_ms"}),publishedAt:integer("published_at",{mode:"timestamp_ms"}),...ts},t=>[uniqueIndex("lms_gradebook_entry_uq").on(t.organizationId,t.assignmentId,t.studentId),index("lms_gradebook_status_idx").on(t.organizationId,t.status,t.updatedAt)]);
export const studentPortfolios=sqliteTable("student_portfolios",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}),academicYearId:text("academic_year_id").notNull().references(()=>academicYears.id,{onDelete:"restrict"}),title:text("title").notNull(),introduction:text("introduction"),goals:text("goals"),visibility:text("visibility").notNull().default("teachers"),status:text("status").notNull().default("draft"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),approvedBy:text("approved_by").references(()=>users.id,{onDelete:"set null"}),approvedAt:integer("approved_at",{mode:"timestamp_ms"}),publishedAt:integer("published_at",{mode:"timestamp_ms"}),...ts},t=>[uniqueIndex("student_portfolio_year_uq").on(t.organizationId,t.studentId,t.academicYearId),index("student_portfolio_status_idx").on(t.organizationId,t.status,t.updatedAt)]);
export const portfolioEntries=sqliteTable("portfolio_entries",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),portfolioId:text("portfolio_id").notNull().references(()=>studentPortfolios.id,{onDelete:"cascade"}),entryType:text("entry_type").notNull().default("project"),title:text("title").notNull(),description:text("description"),reflection:text("reflection"),evidenceDate:text("evidence_date"),assignmentId:text("assignment_id").references(()=>assignments.id,{onDelete:"set null"}),submissionId:text("submission_id").references(()=>assignmentSubmissions.id,{onDelete:"set null"}),gradebookEntryId:text("gradebook_entry_id").references(()=>lmsGradebookEntries.id,{onDelete:"set null"}),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"set null"}),assetId:text("asset_id").references(()=>storageAssets.id,{onDelete:"set null"}),externalUrl:text("external_url"),featured:integer("featured").notNull().default(0),sortOrder:integer("sort_order").notNull().default(0),visibility:text("visibility").notNull().default("teachers"),status:text("status").notNull().default("draft"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),reviewedBy:text("reviewed_by").references(()=>users.id,{onDelete:"set null"}),reviewedAt:integer("reviewed_at",{mode:"timestamp_ms"}),reviewNotes:text("review_notes"),...ts},t=>[index("portfolio_entry_portfolio_idx").on(t.organizationId,t.portfolioId,t.status,t.sortOrder)]);
export const portfolioComments=sqliteTable("portfolio_comments",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),portfolioEntryId:text("portfolio_entry_id").notNull().references(()=>portfolioEntries.id,{onDelete:"cascade"}),authorUserId:text("author_user_id").references(()=>users.id,{onDelete:"set null"}),body:text("body").notNull(),visibleToStudent:integer("visible_to_student").notNull().default(1),...ts},t=>[index("portfolio_comment_entry_idx").on(t.portfolioEntryId,t.createdAt)]);
export const portfolioSkills=sqliteTable("portfolio_skills",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),portfolioId:text("portfolio_id").notNull().references(()=>studentPortfolios.id,{onDelete:"cascade"}),skillName:text("skill_name").notNull(),category:text("category"),currentLevel:text("current_level").notNull().default("developing"),targetLevel:text("target_level"),evidenceNote:text("evidence_note"),status:text("status").notNull().default("active"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),...ts},t=>[index("portfolio_skill_portfolio_idx").on(t.organizationId,t.portfolioId,t.status)]);
export const lmsProgressSnapshots=sqliteTable("lms_progress_snapshots",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}),academicYearId:text("academic_year_id").references(()=>academicYears.id,{onDelete:"set null"}),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"set null"}),averagePercentage:real("average_percentage").notNull().default(0),completionPercentage:real("completion_percentage").notNull().default(0),submissionCount:integer("submission_count").notNull().default(0),missingCount:integer("missing_count").notNull().default(0),trend:text("trend").notNull().default("stable"),riskLevel:text("risk_level").notNull().default("on_track"),calculatedAt:integer("calculated_at",{mode:"timestamp_ms"}).notNull(),...ts},t=>[index("lms_progress_student_idx").on(t.organizationId,t.studentId,t.calculatedAt)]);
export const lmsInterventionPlans=sqliteTable("lms_intervention_plans",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}),academicYearId:text("academic_year_id").references(()=>academicYears.id,{onDelete:"set null"}),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"set null"}),title:text("title").notNull(),concern:text("concern").notNull(),baseline:text("baseline"),goal:text("goal").notNull(),strategy:text("strategy").notNull(),ownerUserId:text("owner_user_id").references(()=>users.id,{onDelete:"set null"}),priority:text("priority").notNull().default("medium"),status:text("status").notNull().default("draft"),startDate:text("start_date"),reviewDate:text("review_date"),closedAt:integer("closed_at",{mode:"timestamp_ms"}),outcome:text("outcome"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),...ts},t=>[index("lms_intervention_student_status_idx").on(t.organizationId,t.studentId,t.status,t.reviewDate)]);
export const lmsInterventionUpdates=sqliteTable("lms_intervention_updates",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),interventionId:text("intervention_id").notNull().references(()=>lmsInterventionPlans.id,{onDelete:"cascade"}),updateDate:text("update_date").notNull(),note:text("note").notNull(),progressRating:text("progress_rating").notNull().default("unchanged"),nextAction:text("next_action"),visibleToGuardian:integer("visible_to_guardian").notNull().default(0),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),...ts},t=>[index("lms_intervention_update_idx").on(t.organizationId,t.interventionId,t.updateDate)]);
export const lmsQuestionBanks=sqliteTable("lms_question_banks",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),title:text("title").notNull(),description:text("description"),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"set null"}),gradeLevelId:text("grade_level_id"),status:text("status").notNull().default("active"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),...ts},t=>[index("lms_question_bank_scope_idx").on(t.organizationId,t.subjectId,t.gradeLevelId,t.status)]);
export const lmsQuestions=sqliteTable("lms_questions",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),bankId:text("bank_id").notNull().references(()=>lmsQuestionBanks.id,{onDelete:"cascade"}),questionType:text("question_type").notNull(),prompt:text("prompt").notNull(),explanation:text("explanation"),correctAnswer:text("correct_answer"),points:real("points").notNull().default(1),difficulty:text("difficulty").notNull().default("medium"),bloomLevel:text("bloom_level"),status:text("status").notNull().default("active"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),responseSpecJson:text("response_spec_json").notNull().default("{}"),metadataJson:text("metadata_json").notNull().default("{}"),reviewStatus:text("review_status").notNull().default("published"),versionNo:integer("version_no").notNull().default(1),revisionKey:text("revision_key"),reviewedBy:text("reviewed_by").references(()=>users.id,{onDelete:"set null"}),reviewedAt:integer("reviewed_at"),...ts},t=>[index("lms_question_bank_idx").on(t.organizationId,t.bankId,t.status)]);
export const lmsQuestionOptions=sqliteTable("lms_question_options",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),questionId:text("question_id").notNull().references(()=>lmsQuestions.id,{onDelete:"cascade"}),optionText:text("option_text").notNull(),isCorrect:integer("is_correct").notNull().default(0),sortOrder:integer("sort_order").notNull().default(0),...ts},t=>[index("lms_question_option_idx").on(t.questionId,t.sortOrder)]);
export const lmsAssessments=sqliteTable("lms_assessments",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),campusId:text("campus_id").references(()=>campuses.id,{onDelete:"set null"}),academicYearId:text("academic_year_id").references(()=>academicYears.id,{onDelete:"set null"}),classId:text("class_id").references(()=>classes.id,{onDelete:"set null"}),sectionId:text("section_id").references(()=>sections.id,{onDelete:"set null"}),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"set null"}),title:text("title").notNull(),instructions:text("instructions"),durationMinutes:integer("duration_minutes").notNull().default(30),maxAttempts:integer("max_attempts").notNull().default(1),shuffleQuestions:integer("shuffle_questions").notNull().default(0),showResult:integer("show_result").notNull().default(1),opensAt:integer("opens_at",{mode:"timestamp_ms"}),closesAt:integer("closes_at",{mode:"timestamp_ms"}),status:text("status").notNull().default("draft"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),assessmentType:text("assessment_type").notNull().default("topic_quiz"),timerMode:text("timer_mode").notNull().default("assessment"),passMark:real("pass_mark").notNull().default(60),assignmentMode:text("assignment_mode").notNull().default("class"),selectionMode:text("selection_mode").notNull().default("manual"),blueprintJson:text("blueprint_json").notNull().default("[]"),requiredTopicsJson:text("required_topics_json").notNull().default("[]"),termId:text("term_id").references(()=>academicTerms.id,{onDelete:"set null"}),revisionNo:integer("revision_no").notNull().default(1),revisionKey:text("revision_key"),publishedVersion:integer("published_version"),runnerEnabled:integer("runner_enabled").notNull().default(0),timingJson:text("timing_json").notNull().default("{}"),...ts},t=>[index("lms_assessment_scope_idx").on(t.organizationId,t.campusId,t.classId,t.sectionId,t.status)]);
export const lmsAssessmentQuestions=sqliteTable("lms_assessment_questions",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),assessmentId:text("assessment_id").notNull().references(()=>lmsAssessments.id,{onDelete:"cascade"}),questionId:text("question_id").notNull().references(()=>lmsQuestions.id,{onDelete:"restrict"}),pointsOverride:real("points_override"),sortOrder:integer("sort_order").notNull().default(0),createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull().defaultNow()},t=>[primaryKey({columns:[t.assessmentId,t.questionId]})]);
export const lmsAssessmentAttempts=sqliteTable("lms_assessment_attempts",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),assessmentId:text("assessment_id").notNull().references(()=>lmsAssessments.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}),attemptNo:integer("attempt_no").notNull().default(1),status:text("status").notNull().default("in_progress"),startedAt:integer("started_at",{mode:"timestamp_ms"}).notNull(),submittedAt:integer("submitted_at",{mode:"timestamp_ms"}),autoScore:real("auto_score").notNull().default(0),manualScore:real("manual_score").notNull().default(0),totalScore:real("total_score").notNull().default(0),percentage:real("percentage").notNull().default(0),teacherFeedback:text("teacher_feedback"),reviewedBy:text("reviewed_by").references(()=>users.id,{onDelete:"set null"}),reviewedAt:integer("reviewed_at",{mode:"timestamp_ms"}),snapshotJson:text("snapshot_json"),deadlineAt:integer("deadline_at",{mode:"timestamp_ms"}),submissionKey:text("submission_key"),stateVersion:integer("state_version").notNull().default(0),runnerVersion:integer("runner_version").notNull().default(0),...ts},t=>[uniqueIndex("lms_assessment_attempt_uq").on(t.organizationId,t.assessmentId,t.studentId,t.attemptNo),index("lms_attempt_active_scope_idx").on(t.organizationId,t.assessmentId,t.studentId,t.status)]);
export const lmsAssessmentResponses=sqliteTable("lms_assessment_responses",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),attemptId:text("attempt_id").notNull().references(()=>lmsAssessmentAttempts.id,{onDelete:"cascade"}),questionId:text("question_id").notNull().references(()=>lmsQuestions.id,{onDelete:"restrict"}),answerText:text("answer_text"),selectedOptionIdsJson:text("selected_option_ids_json"),isCorrect:integer("is_correct"),autoScore:real("auto_score").notNull().default(0),manualScore:real("manual_score"),teacherFeedback:text("teacher_feedback"),...ts},t=>[uniqueIndex("lms_assessment_response_uq").on(t.attemptId,t.questionId)]);

export const assignmentResources = sqliteTable(
  "assignment_resources",
  {
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => learningResources.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.assignmentId, t.resourceId] }),
    index("assignment_resources_resource_idx").on(t.resourceId),
  ],
);

export const assignmentAttachments = sqliteTable(
  "assignment_attachments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => assignments.id, { onDelete: "cascade" }),
    assetId: text("asset_id")
      .notNull()
      .references(() => storageAssets.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("assignment_attachments_asset_uq").on(t.assetId),
    index("assignment_attachments_assignment_idx").on(
      t.organizationId,
      t.assignmentId,
      t.createdAt,
    ),
  ],
);

export const studentDocuments = sqliteTable(
  "student_documents",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    assetId: text("asset_id")
      .notNull()
      .references(() => storageAssets.id, { onDelete: "cascade" }),
    documentType: text("document_type").notNull(),
    title: text("title").notNull(),
    notes: text("notes"),
    issuedOn: text("issued_on"),
    expiresOn: text("expires_on"),
    status: text("status").notNull().default("active"),
    verificationStatus: text("verification_status")
      .notNull()
      .default("pending"),
    isRequired: integer("is_required", { mode: "boolean" })
      .notNull()
      .default(false),
    version: integer("version").notNull().default(1),
    verifiedBy: text("verified_by").references(() => users.id, {
      onDelete: "set null",
    }),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    archivedAt: integer("archived_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("student_documents_student_idx").on(
      t.organizationId,
      t.studentId,
      t.documentType,
    ),
    index("student_documents_status_idx").on(
      t.organizationId,
      t.verificationStatus,
      t.expiresOn,
    ),
    uniqueIndex("student_documents_asset_uq").on(t.assetId),
  ],
);

export const admissionDocuments = sqliteTable(
  "admission_documents",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    applicationId: text("application_id")
      .notNull()
      .references(() => admissionApplications.id, { onDelete: "cascade" }),
    assetId: text("asset_id")
      .notNull()
      .references(() => storageAssets.id, { onDelete: "cascade" }),
    documentType: text("document_type").notNull(),
    title: text("title").notNull(),
    verificationStatus: text("verification_status")
      .notNull()
      .default("pending"),
    verificationNotes: text("verification_notes"),
    verifiedBy: text("verified_by").references(() => users.id, {
      onDelete: "set null",
    }),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("admission_documents_app_idx").on(
      t.organizationId,
      t.applicationId,
      t.documentType,
    ),
    index("admission_documents_status_idx").on(
      t.organizationId,
      t.verificationStatus,
    ),
    uniqueIndex("admission_documents_asset_uq").on(t.assetId),
  ],
);

export const numberSequences = sqliteTable(
  "number_sequences",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    sequenceType: text("sequence_type").notNull(),
    prefix: text("prefix").notNull().default(""),
    nextValue: integer("next_value").notNull().default(1),
    padding: integer("padding").notNull().default(4),
    postfix: text("postfix").notNull().default(""),
    ...ts,
  },
  (t) => [
    uniqueIndex("number_sequences_scope_type_uq").on(
      t.organizationId,
      t.campusId,
      t.sequenceType,
    ),
  ],
);

export const notificationPreferences = sqliteTable(
  "notification_preferences",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    eventCode: text("event_code").notNull(),
    channel: text("channel").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    templateJson: text("template_json").notNull().default("{}"),
    ...ts,
  },
  (t) => [
    uniqueIndex("notification_preferences_scope_uq").on(
      t.organizationId,
      t.campusId,
      t.eventCode,
      t.channel,
    ),
    index("notification_preferences_campus_idx").on(t.campusId),
  ],
);

export const communicationAnnouncements = sqliteTable(
  "communication_announcements",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    priority: text("priority").notNull().default("normal"),
    audience: text("audience").notNull().default("all"),
    status: text("status").notNull().default("draft"),
    scheduledAt: integer("scheduled_at", { mode: "timestamp_ms" }),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    index("communication_announcements_org_status_idx").on(
      t.organizationId,
      t.status,
      t.publishedAt,
    ),
    index("communication_announcements_campus_idx").on(
      t.organizationId,
      t.campusId,
    ),
  ],
);

export const operationRecords = sqliteTable(
  "operation_records",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    category: text("category").notNull(),
    title: text("title").notNull(),
    referenceCode: text("reference_code"),
    personName: text("person_name"),
    assignedTo: text("assigned_to"),
    status: text("status").notNull().default("open"),
    priority: text("priority").notNull().default("normal"),
    dueOn: text("due_on"),
    quantity: integer("quantity"),
    amount: real("amount"),
    notes: text("notes"),
    detailsJson: text("details_json").notNull().default("{}"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    closedAt: integer("closed_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("operation_records_org_category_status_idx").on(
      t.organizationId,
      t.category,
      t.status,
    ),
    index("operation_records_org_campus_idx").on(t.organizationId, t.campusId),
    index("operation_records_due_idx").on(t.organizationId, t.dueOn),
  ],
);

export const directMessages = sqliteTable(
  "direct_messages",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    senderUserId: text("sender_user_id")
      .notNull()
      .references(() => users.id),
    recipientUserId: text("recipient_user_id")
      .notNull()
      .references(() => users.id),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    archivedBySender: integer("archived_by_sender", { mode: "boolean" })
      .notNull()
      .default(false),
    archivedByRecipient: integer("archived_by_recipient", { mode: "boolean" })
      .notNull()
      .default(false),
    ...ts,
  },
  (t) => [
    index("direct_messages_inbox_idx").on(
      t.organizationId,
      t.recipientUserId,
      t.readAt,
      t.createdAt,
    ),
    index("direct_messages_sent_idx").on(
      t.organizationId,
      t.senderUserId,
      t.createdAt,
    ),
  ],
);

export const userNotifications = sqliteTable(
  "user_notifications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    eventCode: text("event_code").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    index("user_notifications_user_read_idx").on(
      t.organizationId,
      t.userId,
      t.readAt,
      t.createdAt,
    ),
    index("user_notifications_entity_idx").on(
      t.organizationId,
      t.entityType,
      t.entityId,
    ),
  ],
);

export const settingRevisions = sqliteTable(
  "setting_revisions",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "cascade",
    }),
    settingGroup: text("setting_group").notNull(),
    previousValueJson: text("previous_value_json"),
    newValueJson: text("new_value_json").notNull(),
    changedBy: text("changed_by")
      .notNull()
      .references(() => users.id),
    reason: text("reason"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("setting_revisions_org_group_idx").on(
      t.organizationId,
      t.settingGroup,
      t.createdAt,
    ),
    index("setting_revisions_campus_idx").on(t.campusId),
  ],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    campusId: text("campus_id").references(() => campuses.id, {
      onDelete: "set null",
    }),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    outcome: text("outcome").notNull(),
    ipHash: text("ip_hash"),
    metadataJson: text("metadata_json").notNull().default("{}"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("audit_logs_org_created_idx").on(t.organizationId, t.createdAt),
    index("audit_logs_entity_idx").on(
      t.organizationId,
      t.entityType,
      t.entityId,
    ),
    index("audit_logs_actor_idx").on(t.actorUserId, t.createdAt),
  ],
);

export const rateLimits = sqliteTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    windowStartedAt: integer("window_started_at").notNull(),
    attempts: integer("attempts").notNull().default(1),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("rate_limits_org_action_idx").on(
      t.organizationId,
      t.action,
      t.windowStartedAt,
    ),
  ],
);

export const backupRuns = sqliteTable(
  "backup_runs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    requestedBy: text("requested_by")
      .notNull()
      .references(() => users.id),
    status: text("status").notNull().default("pending"),
    r2Key: text("r2_key"),
    manifestJson: text("manifest_json").notNull().default("{}"),
    sizeBytes: integer("size_bytes"),
    checksumSha256: text("checksum_sha256"),
    integrityStatus: text("integrity_status").notNull().default("pending"),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    errorMessage: text("error_message"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  },
  (t) => [
    index("backup_runs_org_created_idx").on(t.organizationId, t.createdAt),
    index("backup_runs_org_status_idx").on(t.organizationId, t.status),
  ],
);

export const operationalCheckRuns = sqliteTable(
  "operational_check_runs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    applicationStatus: text("application_status").notNull(),
    databaseStatus: text("database_status").notNull(),
    storageStatus: text("storage_status").notNull(),
    databaseLatencyMs: integer("database_latency_ms"),
    storageLatencyMs: integer("storage_latency_ms"),
    triggerType: text("trigger_type").notNull().default("manual"),
    triggeredBy: text("triggered_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    detailsJson: text("details_json").notNull().default("{}"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("operational_check_runs_org_created_idx").on(
      t.organizationId,
      t.createdAt,
    ),
    index("operational_check_runs_org_status_idx").on(
      t.organizationId,
      t.status,
      t.createdAt,
    ),
  ],
);

export const operationalAutomationPolicies = sqliteTable(
  "operational_automation_policies",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    intervalMinutes: integer("interval_minutes").notNull().default(15),
    failureThreshold: integer("failure_threshold").notNull().default(2),
    notifyRecovery: integer("notify_recovery", { mode: "boolean" })
      .notNull()
      .default(true),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    lastEvaluatedAt: integer("last_evaluated_at", { mode: "timestamp_ms" }),
    lastResult: text("last_result"),
    ...ts,
  },
  (t) => [
    uniqueIndex("operational_automation_policies_org_uq").on(t.organizationId),
    index("operational_automation_policies_due_idx").on(
      t.enabled,
      t.lastEvaluatedAt,
    ),
  ],
);

export const operationalMonitoringSettings = sqliteTable(
  "operational_monitoring_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    databaseBudgetBytes: integer("database_budget_bytes")
      .notNull()
      .default(536870912),
    storageBudgetBytes: integer("storage_budget_bytes")
      .notNull()
      .default(5368709120),
    capacityWarningPercent: integer("capacity_warning_percent")
      .notNull()
      .default(80),
    slowRequestThresholdMs: integer("slow_request_threshold_ms")
      .notNull()
      .default(1000),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("operational_monitoring_settings_org_uq").on(t.organizationId),
  ],
);

export const capacitySnapshots = sqliteTable(
  "capacity_snapshots",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    databaseLogicalBytes: integer("database_logical_bytes"),
    storageBytes: integer("storage_bytes").notNull().default(0),
    storageObjectCount: integer("storage_object_count").notNull().default(0),
    databaseBudgetBytes: integer("database_budget_bytes").notNull(),
    storageBudgetBytes: integer("storage_budget_bytes").notNull(),
    warningPercent: integer("warning_percent").notNull(),
    triggeredBy: text("triggered_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("capacity_snapshots_org_created_idx").on(
      t.organizationId,
      t.createdAt,
    ),
  ],
);

export const apiPerformanceSamples = sqliteTable(
  "api_performance_samples",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    route: text("route").notNull(),
    module: text("module").notNull(),
    method: text("method").notNull(),
    statusCode: integer("status_code").notNull(),
    durationMs: integer("duration_ms").notNull(),
    isSlow: integer("is_slow", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("api_performance_samples_org_created_idx").on(
      t.organizationId,
      t.createdAt,
    ),
    index("api_performance_samples_org_module_idx").on(
      t.organizationId,
      t.module,
      t.createdAt,
    ),
    index("api_performance_samples_org_slow_idx").on(
      t.organizationId,
      t.isSlow,
      t.createdAt,
    ),
  ],
);

export const performanceDailyAggregates = sqliteTable(
  "performance_daily_aggregates",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    dayStart: integer("day_start", { mode: "timestamp_ms" }).notNull(),
    sampleCount: integer("sample_count").notNull().default(0),
    responseMsTotal: integer("response_ms_total").notNull().default(0),
    responseMsMax: integer("response_ms_max").notNull().default(0),
    failedCount: integer("failed_count").notNull().default(0),
    slowCount: integer("slow_count").notNull().default(0),
    ...ts,
  },
  (t) => [
    uniqueIndex("performance_daily_aggregates_org_day_uq").on(
      t.organizationId,
      t.dayStart,
    ),
    index("performance_daily_aggregates_org_created_idx").on(
      t.organizationId,
      t.createdAt,
    ),
  ],
);

export const monitoringIncidents = sqliteTable(
  "monitoring_incidents",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    severity: text("severity").notNull(),
    status: text("status").notNull().default("open"),
    title: text("title").notNull(),
    description: text("description"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    acknowledgedBy: text("acknowledged_by").references(() => users.id, {
      onDelete: "set null",
    }),
    acknowledgedAt: integer("acknowledged_at", { mode: "timestamp_ms" }),
    resolvedBy: text("resolved_by").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    resolutionNote: text("resolution_note"),
    ...ts,
  },
  (t) => [
    index("monitoring_incidents_org_status_idx").on(
      t.organizationId,
      t.status,
      t.updatedAt,
    ),
    index("monitoring_incidents_org_source_idx").on(
      t.organizationId,
      t.source,
      t.createdAt,
    ),
  ],
);

export const resilienceDrillPolicies = sqliteTable(
  "resilience_drill_policies",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    frequencyDays: integer("frequency_days").notNull().default(90),
    reminderDays: integer("reminder_days").notNull().default(14),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    lastEvaluatedAt: integer("last_evaluated_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [uniqueIndex("resilience_drill_policies_org_uq").on(t.organizationId)],
);

export const resilienceDrills = sqliteTable(
  "resilience_drills",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    drillType: text("drill_type").notNull(),
    status: text("status").notNull().default("planned"),
    title: text("title").notNull(),
    scenario: text("scenario").notNull(),
    scheduledFor: integer("scheduled_for", { mode: "timestamp_ms" }).notNull(),
    coordinatorUserId: text("coordinator_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    result: text("result"),
    readinessScore: integer("readiness_score"),
    summary: text("summary"),
    lessonsLearned: text("lessons_learned"),
    nextActions: text("next_actions"),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...ts,
  },
  (t) => [
    index("resilience_drills_org_status_scheduled_idx").on(
      t.organizationId,
      t.status,
      t.scheduledFor,
    ),
    index("resilience_drills_org_type_completed_idx").on(
      t.organizationId,
      t.drillType,
      t.completedAt,
    ),
  ],
);

export const resilienceDrillSteps = sqliteTable(
  "resilience_drill_steps",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    drillId: text("drill_id")
      .notNull()
      .references(() => resilienceDrills.id, { onDelete: "cascade" }),
    stepKey: text("step_key").notNull(),
    title: text("title").notNull(),
    instructions: text("instructions").notNull(),
    position: integer("position").notNull(),
    isCritical: integer("is_critical", { mode: "boolean" })
      .notNull()
      .default(false),
    status: text("status").notNull().default("pending"),
    evidenceNote: text("evidence_note"),
    completedBy: text("completed_by").references(() => users.id, {
      onDelete: "set null",
    }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("resilience_drill_steps_drill_key_uq").on(t.drillId, t.stepKey),
    index("resilience_drill_steps_org_drill_idx").on(
      t.organizationId,
      t.drillId,
      t.position,
    ),
  ],
);

export const sloGovernanceSettings = sqliteTable(
  "slo_governance_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    reviewIntervalDays: integer("review_interval_days").notNull().default(90),
    nextReviewAt: integer("next_review_at", { mode: "timestamp_ms" }).notNull(),
    lastEvaluatedAt: integer("last_evaluated_at", { mode: "timestamp_ms" }),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("slo_governance_settings_org_uq").on(t.organizationId),
    index("slo_governance_settings_due_idx").on(t.enabled, t.nextReviewAt),
  ],
);
export const serviceLevelObjectives = sqliteTable(
  "service_level_objectives",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    objectiveKey: text("objective_key").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    indicatorType: text("indicator_type").notNull(),
    targetPercent: real("target_percent").notNull(),
    windowDays: integer("window_days").notNull().default(30),
    thresholdValue: real("threshold_value"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("service_level_objectives_org_key_uq").on(
      t.organizationId,
      t.objectiveKey,
    ),
    index("service_level_objectives_org_enabled_idx").on(
      t.organizationId,
      t.enabled,
    ),
  ],
);
export const sloEvaluations = sqliteTable(
  "slo_evaluations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sloId: text("slo_id")
      .notNull()
      .references(() => serviceLevelObjectives.id, { onDelete: "cascade" }),
    periodStart: integer("period_start", { mode: "timestamp_ms" }).notNull(),
    periodEnd: integer("period_end", { mode: "timestamp_ms" }).notNull(),
    observedPercent: real("observed_percent"),
    sampleCount: integer("sample_count").notNull().default(0),
    goodCount: integer("good_count").notNull().default(0),
    targetMet: integer("target_met", { mode: "boolean" })
      .notNull()
      .default(false),
    errorBudgetRemainingPercent: real("error_budget_remaining_percent"),
    status: text("status").notNull(),
    detailsJson: text("details_json").notNull().default("{}"),
    evaluatedAt: integer("evaluated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("slo_evaluations_org_slo_evaluated_idx").on(
      t.organizationId,
      t.sloId,
      t.evaluatedAt,
    ),
    index("slo_evaluations_org_status_idx").on(
      t.organizationId,
      t.status,
      t.evaluatedAt,
    ),
  ],
);
export const continuityRoleAssignments = sqliteTable(
  "continuity_role_assignments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    roleCode: text("role_code").notNull(),
    primaryUserId: text("primary_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    alternateUserId: text("alternate_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    instructions: text("instructions"),
    reviewedBy: text("reviewed_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    ...ts,
  },
  (t) => [
    uniqueIndex("continuity_role_assignments_org_role_uq").on(
      t.organizationId,
      t.roleCode,
    ),
  ],
);
export const continuityGovernanceReviews = sqliteTable(
  "continuity_governance_reviews",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    periodStart: integer("period_start", { mode: "timestamp_ms" }).notNull(),
    periodEnd: integer("period_end", { mode: "timestamp_ms" }).notNull(),
    outcome: text("outcome").notNull(),
    overallScore: integer("overall_score").notNull(),
    summary: text("summary").notNull(),
    decisions: text("decisions"),
    actionItems: text("action_items"),
    approvedBy: text("approved_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("continuity_governance_reviews_org_approved_idx").on(
      t.organizationId,
      t.approvedAt,
    ),
  ],
);

export const complianceSettings = sqliteTable(
  "compliance_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    collectionIntervalHours: integer("collection_interval_hours")
      .notNull()
      .default(24),
    evidenceFreshnessDays: integer("evidence_freshness_days")
      .notNull()
      .default(30),
    highRiskThreshold: integer("high_risk_threshold").notNull().default(15),
    lastCollectedAt: integer("last_collected_at", { mode: "timestamp_ms" }),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("compliance_settings_org_uq").on(t.organizationId),
    index("compliance_settings_due_idx").on(t.enabled, t.lastCollectedAt),
  ],
);
export const complianceControls = sqliteTable(
  "compliance_controls",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    controlKey: text("control_key").notNull(),
    category: text("category").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull(),
    sourceType: text("source_type").notNull(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    ...ts,
  },
  (t) => [
    uniqueIndex("compliance_controls_org_key_uq").on(
      t.organizationId,
      t.controlKey,
    ),
    index("compliance_controls_org_enabled_idx").on(
      t.organizationId,
      t.enabled,
    ),
  ],
);
export const complianceCollectionRuns = sqliteTable(
  "compliance_collection_runs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    triggerType: text("trigger_type").notNull().default("scheduled"),
    status: text("status").notNull(),
    controlCount: integer("control_count").notNull().default(0),
    completeCount: integer("complete_count").notNull().default(0),
    staleCount: integer("stale_count").notNull().default(0),
    missingCount: integer("missing_count").notNull().default(0),
    completenessPercent: real("completeness_percent").notNull().default(0),
    collectedBy: text("collected_by").references(() => users.id, {
      onDelete: "set null",
    }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("compliance_collection_runs_org_created_idx").on(
      t.organizationId,
      t.createdAt,
    ),
  ],
);
export const complianceEvidenceItems = sqliteTable(
  "compliance_evidence_items",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => complianceCollectionRuns.id, { onDelete: "cascade" }),
    controlId: text("control_id")
      .notNull()
      .references(() => complianceControls.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    recordCount: integer("record_count").notNull().default(0),
    sourceSummary: text("source_summary").notNull(),
    evidenceAsOf: integer("evidence_as_of", { mode: "timestamp_ms" }),
    freshUntil: integer("fresh_until", { mode: "timestamp_ms" }),
    detailsJson: text("details_json").notNull().default("{}"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("compliance_evidence_run_control_uq").on(t.runId, t.controlId),
    index("compliance_evidence_org_status_idx").on(
      t.organizationId,
      t.status,
      t.createdAt,
    ),
  ],
);
export const executiveRisks = sqliteTable(
  "executive_risks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    category: text("category").notNull(),
    description: text("description"),
    likelihood: integer("likelihood").notNull(),
    impact: integer("impact").notNull(),
    riskScore: integer("risk_score").notNull(),
    status: text("status").notNull().default("open"),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    treatment: text("treatment"),
    dueAt: integer("due_at", { mode: "timestamp_ms" }),
    lastReviewedAt: integer("last_reviewed_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...ts,
  },
  (t) => [
    index("executive_risks_org_status_score_idx").on(
      t.organizationId,
      t.status,
      t.riskScore,
    ),
    index("executive_risks_org_due_idx").on(t.organizationId, t.dueAt),
  ],
);
export const executiveRiskSnapshots = sqliteTable(
  "executive_risk_snapshots",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    openCount: integer("open_count").notNull().default(0),
    highCount: integer("high_count").notNull().default(0),
    averageScore: real("average_score").notNull().default(0),
    recordedAt: integer("recorded_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("executive_risk_snapshots_org_recorded_idx").on(
      t.organizationId,
      t.recordedAt,
    ),
  ],
);

export const biometricDevices = sqliteTable(
  "biometric_devices",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    deviceIdentifier: text("device_identifier").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    authorizedBy: text("authorized_by")
      .notNull()
      .references(() => users.id),
    ownerStaffId: text("owner_staff_id").references(() => staff.id),
    ownerUserId: text("owner_user_id").references(() => users.id),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_device_identifier_uq").on(
      t.organizationId,
      t.deviceIdentifier,
    ),
    index("biometric_device_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
    ),
  ],
);

export const biometricFaceTemplates = sqliteTable(
  "biometric_face_templates",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    encryptedDescriptor: text("encrypted_descriptor").notNull(),
    encryptionIv: text("encryption_iv").notNull(),
    modelVersion: text("model_version").notNull().default("face-api-1.7.15"),
    sampleCount: integer("sample_count").notNull().default(3),
    consentRecordedAt: integer("consent_recorded_at", {
      mode: "timestamp_ms",
    }).notNull(),
    consentRecordedBy: text("consent_recorded_by")
      .notNull()
      .references(() => users.id),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_face_staff_uq").on(t.organizationId, t.staffId),
    index("biometric_face_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
    ),
  ],
);

export const biometricScanEvents = sqliteTable(
  "biometric_scan_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => biometricDevices.id, {
      onDelete: "set null",
    }),
    staffId: text("staff_id").references(() => staff.id, {
      onDelete: "set null",
    }),
    outcome: text("outcome").notNull(),
    attendanceAction: text("attendance_action"),
    confidence: real("confidence"),
    distance: real("distance"),
    livenessPassed: integer("liveness_passed", { mode: "boolean" })
      .notNull()
      .default(false),
    reason: text("reason"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("biometric_scan_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.createdAt,
    ),
  ],
);

export const biometricCampusSettings = sqliteTable(
  "biometric_campus_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    shiftStart: text("shift_start").notNull().default("09:00"),
    shiftEnd: text("shift_end").notNull().default("13:00"),
    lateGraceMinutes: integer("late_grace_minutes").notNull().default(0),
    earlyGraceMinutes: integer("early_grace_minutes").notNull().default(0),
    duplicateWindowSeconds: integer("duplicate_window_seconds")
      .notNull()
      .default(120),
    matchThreshold: real("match_threshold").notNull().default(0.52),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_campus_settings_uq").on(
      t.organizationId,
      t.campusId,
    ),
  ],
);

export const biometricStaffShifts = sqliteTable(
  "biometric_staff_shifts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    shiftStart: text("shift_start").notNull(),
    shiftEnd: text("shift_end").notNull(),
    status: text("status").notNull().default("active"),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_staff_shift_uq").on(t.organizationId, t.staffId),
    index("biometric_staff_shift_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
    ),
  ],
);

export const biometricStudentTemplates = sqliteTable(
  "biometric_student_templates",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    guardianId: text("guardian_id")
      .notNull()
      .references(() => guardians.id, { onDelete: "restrict" }),
    encryptedDescriptor: text("encrypted_descriptor").notNull(),
    encryptionIv: text("encryption_iv").notNull(),
    modelVersion: text("model_version").notNull().default("face-api-1.7.15"),
    sampleCount: integer("sample_count").notNull().default(3),
    consentRecordedAt: integer("consent_recorded_at", {
      mode: "timestamp_ms",
    }).notNull(),
    consentRecordedBy: text("consent_recorded_by")
      .notNull()
      .references(() => users.id),
    status: text("status").notNull().default("active"),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_student_face_uq").on(t.organizationId, t.studentId),
    index("biometric_student_face_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
    ),
  ],
);

export const biometricStudentScanEvents = sqliteTable(
  "biometric_student_scan_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => biometricDevices.id, {
      onDelete: "set null",
    }),
    studentId: text("student_id").references(() => students.id, {
      onDelete: "set null",
    }),
    enrollmentId: text("enrollment_id").references(() => enrollments.id, {
      onDelete: "set null",
    }),
    outcome: text("outcome").notNull(),
    attendanceStatus: text("attendance_status"),
    confidence: real("confidence"),
    distance: real("distance"),
    livenessPassed: integer("liveness_passed", { mode: "boolean" })
      .notNull()
      .default(false),
    reason: text("reason"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("biometric_student_scan_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.createdAt,
    ),
  ],
);

export const biometricSecuritySettings = sqliteTable(
  "biometric_security_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    maxFailedAttempts: integer("max_failed_attempts").notNull().default(5),
    lockoutMinutes: integer("lockout_minutes").notNull().default(15),
    challengeTtlSeconds: integer("challenge_ttl_seconds").notNull().default(60),
    templateRetentionDays: integer("template_retention_days")
      .notNull()
      .default(730),
    reviewConfidenceThreshold: real("review_confidence_threshold")
      .notNull()
      .default(0.62),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => users.id),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_security_settings_uq").on(
      t.organizationId,
      t.campusId,
    ),
  ],
);

export const biometricDeviceSecurity = sqliteTable(
  "biometric_device_security",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => biometricDevices.id, { onDelete: "cascade" }),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
    lastFailureAt: integer("last_failure_at", { mode: "timestamp_ms" }),
    ...ts,
  },
  (t) => [
    uniqueIndex("biometric_device_security_uq").on(
      t.organizationId,
      t.deviceId,
    ),
  ],
);

export const biometricSecurityIncidents = sqliteTable(
  "biometric_security_incidents",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id")
      .notNull()
      .references(() => campuses.id, { onDelete: "cascade" }),
    deviceId: text("device_id").references(() => biometricDevices.id, {
      onDelete: "set null",
    }),
    incidentType: text("incident_type").notNull(),
    severity: text("severity").notNull().default("medium"),
    details: text("details").notNull(),
    status: text("status").notNull().default("open"),
    resolvedBy: text("resolved_by").references(() => users.id),
    resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index("biometric_incident_scope_idx").on(
      t.organizationId,
      t.campusId,
      t.status,
      t.createdAt,
    ),
  ],
);

export const biometricLivenessChallenges = sqliteTable(
  "biometric_liveness_challenges",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    deviceId: text("device_id")
      .notNull()
      .references(() => biometricDevices.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("biometric_liveness_token_uq").on(t.tokenHash),
    index("biometric_liveness_device_idx").on(
      t.organizationId,
      t.deviceId,
      t.expiresAt,
    ),
  ],
);

export const migrationBatches = sqliteTable(
  "migration_batches",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").references(() => campuses.id, { onDelete: "set null" }),
    importType: text("import_type").notNull(),
    sourceFileName: text("source_file_name").notNull(),
    status: text("status").notNull().default("validated"),
    totalRows: integer("total_rows").notNull().default(0),
    validRows: integer("valid_rows").notNull().default(0),
    warningRows: integer("warning_rows").notNull().default(0),
    invalidRows: integer("invalid_rows").notNull().default(0),
    createdBy: text("created_by").references(() => users.id),
    postedBy: text("posted_by").references(() => users.id),
    postedAt: integer("posted_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [index("migration_batches_org_created_idx").on(t.organizationId, t.createdAt)],
);

export const studentHistoricalLedgerEntries = sqliteTable(
  "student_historical_ledger_entries",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    campusId: text("campus_id").notNull().references(() => campuses.id, { onDelete: "cascade" }),
    studentId: text("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
    migrationBatchId: text("migration_batch_id").references(() => migrationBatches.id, { onDelete: "set null" }),
    sourceSystem: text("source_system").notNull().default("legacy_sms"),
    sourceReference: text("source_reference").notNull(),
    transactionDate: text("transaction_date").notNull(),
    transactionType: text("transaction_type").notNull(),
    description: text("description").notNull(),
    debit: integer("debit").notNull().default(0),
    credit: integer("credit").notNull().default(0),
    runningBalance: integer("running_balance").notNull().default(0),
    createdBy: text("created_by").references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    deletedBy: text("deleted_by").references(() => users.id, { onDelete: "set null" }),
    deletedReason: text("deleted_reason"),
  },
  (t) => [
    uniqueIndex("student_historical_ledger_source_uq").on(t.organizationId, t.sourceSystem, t.sourceReference),
    index("student_historical_ledger_student_date_idx").on(t.organizationId, t.studentId, t.transactionDate),
    index("student_historical_ledger_active_idx").on(t.organizationId, t.campusId, t.studentId, t.deletedAt, t.transactionDate),
  ],
);

export const migrationStagingRows = sqliteTable(
  "migration_staging_rows",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id").notNull().references(() => migrationBatches.id, { onDelete: "cascade" }),
    rowNumber: integer("row_number").notNull(),
    status: text("status").notNull(),
    sourceKey: text("source_key"),
    dataJson: text("data_json").notNull(),
    issuesJson: text("issues_json").notNull().default("[]"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex("migration_staging_rows_batch_row_uq").on(t.batchId, t.rowNumber),
    index("migration_staging_rows_batch_status_idx").on(t.batchId, t.status),
  ],
);

export const whatsappConnections = sqliteTable("whatsapp_connections",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),businessAccountId:text("business_account_id").notNull(),phoneNumberId:text("phone_number_id").notNull(),displayPhoneNumber:text("display_phone_number"),verifiedName:text("verified_name"),qualityRating:text("quality_rating"),status:text("status").notNull().default("configured"),connectedAt:integer("connected_at",{mode:"timestamp_ms"}),lastCheckedAt:integer("last_checked_at",{mode:"timestamp_ms"}),createdBy:text("created_by").notNull().references(()=>users.id),...ts,
},t=>[uniqueIndex("whatsapp_connections_org_uq").on(t.organizationId),uniqueIndex("whatsapp_connections_phone_uq").on(t.phoneNumberId)]);

export const whatsappTemplates = sqliteTable("whatsapp_templates",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),templateKey:text("template_key").notNull(),metaTemplateName:text("meta_template_name").notNull(),category:text("category").notNull().default("utility"),languageCode:text("language_code").notNull().default("en"),bodyPreview:text("body_preview").notNull(),purpose:text("purpose").notNull(),metaStatus:text("meta_status").notNull().default("draft"),enabled:integer("enabled",{mode:"boolean"}).notNull().default(true),createdBy:text("created_by").notNull().references(()=>users.id),...ts,
},t=>[uniqueIndex("whatsapp_templates_org_key_uq").on(t.organizationId,t.templateKey),uniqueIndex("whatsapp_templates_org_meta_uq").on(t.organizationId,t.metaTemplateName,t.languageCode)]);

export const whatsappConsents = sqliteTable("whatsapp_consents",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),subjectType:text("subject_type").notNull(),subjectId:text("subject_id").notNull(),phoneNumber:text("phone_number").notNull(),status:text("status").notNull().default("opted_in"),source:text("source").notNull(),purposeScope:text("purpose_scope").notNull().default("school_operations"),proofNotes:text("proof_notes"),consentedAt:integer("consented_at",{mode:"timestamp_ms"}),withdrawnAt:integer("withdrawn_at",{mode:"timestamp_ms"}),recordedBy:text("recorded_by").notNull().references(()=>users.id),...ts,
},t=>[uniqueIndex("whatsapp_consents_org_subject_uq").on(t.organizationId,t.subjectType,t.subjectId),index("whatsapp_consents_org_status_idx").on(t.organizationId,t.status,t.subjectType)]);

export const whatsappMessageLogs = sqliteTable("whatsapp_message_logs",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),campusId:text("campus_id").references(()=>campuses.id,{onDelete:"set null"}),direction:text("direction").notNull().default("outbound"),messageType:text("message_type").notNull(),templateId:text("template_id").references(()=>whatsappTemplates.id,{onDelete:"set null"}),recipientType:text("recipient_type"),recipientId:text("recipient_id"),phoneNumber:text("phone_number").notNull(),metaMessageId:text("meta_message_id"),status:text("status").notNull().default("queued"),errorCode:text("error_code"),errorMessage:text("error_message"),payloadJson:text("payload_json").notNull().default("{}"),sentBy:text("sent_by").references(()=>users.id),sentAt:integer("sent_at",{mode:"timestamp_ms"}),deliveredAt:integer("delivered_at",{mode:"timestamp_ms"}),readAt:integer("read_at",{mode:"timestamp_ms"}),failedAt:integer("failed_at",{mode:"timestamp_ms"}),...ts,
},t=>[uniqueIndex("whatsapp_message_meta_uq").on(t.metaMessageId),index("whatsapp_message_org_status_idx").on(t.organizationId,t.status,t.createdAt),index("whatsapp_message_recipient_idx").on(t.organizationId,t.recipientType,t.recipientId,t.createdAt)]);

export const whatsappFinancialRules = sqliteTable("whatsapp_financial_rules",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),campusId:text("campus_id").references(()=>campuses.id,{onDelete:"cascade"}),eventCode:text("event_code").notNull(),templateKey:text("template_key").notNull(),enabled:integer("enabled",{mode:"boolean"}).notNull().default(true),autoQueue:integer("auto_queue",{mode:"boolean"}).notNull().default(false),daysOffset:integer("days_offset").notNull().default(0),createdBy:text("created_by").notNull().references(()=>users.id),...ts,
},t=>[uniqueIndex("whatsapp_financial_rules_scope_uq").on(t.organizationId,t.campusId,t.eventCode)]);

export const whatsappFinancialQueue = sqliteTable("whatsapp_financial_queue",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),campusId:text("campus_id").notNull().references(()=>campuses.id,{onDelete:"cascade"}),eventCode:text("event_code").notNull(),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"cascade"}),guardianId:text("guardian_id").references(()=>guardians.id,{onDelete:"set null"}),invoiceId:text("invoice_id").references(()=>feeInvoices.id,{onDelete:"cascade"}),paymentId:text("payment_id").references(()=>feePayments.id,{onDelete:"cascade"}),templateId:text("template_id").references(()=>whatsappTemplates.id,{onDelete:"set null"}),consentId:text("consent_id").references(()=>whatsappConsents.id,{onDelete:"set null"}),phoneNumber:text("phone_number"),amount:integer("amount").notNull().default(0),dueOn:text("due_on"),referenceNumber:text("reference_number").notNull(),documentPath:text("document_path"),status:text("status").notNull().default("blocked"),blockReason:text("block_reason"),scheduledAt:integer("scheduled_at",{mode:"timestamp_ms"}).notNull(),attemptCount:integer("attempt_count").notNull().default(0),lastAttemptAt:integer("last_attempt_at",{mode:"timestamp_ms"}),messageLogId:text("message_log_id").references(()=>whatsappMessageLogs.id,{onDelete:"set null"}),createdBy:text("created_by").notNull().references(()=>users.id),...ts,
},t=>[uniqueIndex("whatsapp_financial_queue_dedupe_uq").on(t.organizationId,t.eventCode,t.referenceNumber),index("whatsapp_financial_queue_status_idx").on(t.organizationId,t.campusId,t.status,t.scheduledAt)]);

export { publicVisitCounts } from "./public-visits";

export * from "./public-engagement";

export const lmsQuestionVersions=sqliteTable("lms_question_versions",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),questionId:text("question_id").notNull().references(()=>lmsQuestions.id,{onDelete:"restrict"}),versionNo:integer("version_no").notNull(),snapshotJson:text("snapshot_json").notNull(),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),createdAt:integer("created_at").notNull()},t=>[uniqueIndex("lms_question_version_uq").on(t.organizationId,t.questionId,t.versionNo)]);

export const lmsAssessmentAssignments=sqliteTable("lms_assessment_assignments",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),assessmentId:text("assessment_id").notNull().references(()=>lmsAssessments.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"restrict"}),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),createdAt:integer("created_at").notNull()},t=>[primaryKey({columns:[t.assessmentId,t.studentId]}),index("lms_assessment_assignment_scope_idx").on(t.organizationId,t.studentId,t.assessmentId)]);
export const lmsAssessmentVersions=sqliteTable("lms_assessment_versions",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),assessmentId:text("assessment_id").notNull().references(()=>lmsAssessments.id,{onDelete:"restrict"}),versionNo:integer("version_no").notNull(),snapshotJson:text("snapshot_json").notNull(),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),createdAt:integer("created_at").notNull()},t=>[uniqueIndex("lms_assessment_version_uq").on(t.organizationId,t.assessmentId,t.versionNo)]);
export const lmsMasteryFinalizations=sqliteTable("lms_mastery_finalizations",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),attemptId:text("attempt_id").notNull().references(()=>lmsAssessmentAttempts.id,{onDelete:"restrict"}),attemptVersion:integer("attempt_version").notNull(),finalizedBy:text("finalized_by").references(()=>users.id,{onDelete:"set null"}),finalizedAt:integer("finalized_at").notNull()},t=>[primaryKey({columns:[t.organizationId,t.attemptId,t.attemptVersion]}),index("lms_mastery_finalizations_attempt_idx").on(t.organizationId,t.attemptId)]);
export const lmsMasteryVoids=sqliteTable("lms_mastery_voids",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),attemptId:text("attempt_id").notNull().references(()=>lmsAssessmentAttempts.id,{onDelete:"restrict"}),reason:text("reason").notNull(),voidedBy:text("voided_by").references(()=>users.id,{onDelete:"set null"}),voidedAt:integer("voided_at").notNull()},t=>[primaryKey({columns:[t.organizationId,t.attemptId]})]);
export const lmsMasteryPathways=sqliteTable("lms_mastery_pathways",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),campusId:text("campus_id").notNull().references(()=>campuses.id,{onDelete:"restrict"}),academicYearId:text("academic_year_id").notNull().references(()=>academicYears.id,{onDelete:"restrict"}),classId:text("class_id").notNull().references(()=>classes.id,{onDelete:"restrict"}),subjectId:text("subject_id").notNull().references(()=>subjects.id,{onDelete:"restrict"}),policyJson:text("policy_json").notNull(),stateVersion:integer("state_version").notNull().default(0),retiredAt:integer("retired_at"),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),createdAt:integer("created_at").notNull()},t=>[uniqueIndex("lms_mastery_pathway_scope_uq").on(t.organizationId,t.campusId,t.academicYearId,t.classId,t.subjectId).where(sql`${t.retiredAt} IS NULL`)]);
export const lmsMasteryPathwayAssessments=sqliteTable("lms_mastery_pathway_assessments",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),pathwayId:text("pathway_id").notNull().references(()=>lmsMasteryPathways.id,{onDelete:"restrict"}),assessmentId:text("assessment_id").notNull().references(()=>lmsAssessments.id,{onDelete:"restrict"}),level:integer("level").notNull(),publishedVersion:integer("published_version").notNull()},t=>[primaryKey({columns:[t.organizationId,t.pathwayId,t.level]}),uniqueIndex("lms_mastery_pathway_assessment_uq").on(t.organizationId,t.assessmentId)]);

export const lmsAttemptQuestions=sqliteTable("lms_attempt_questions",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),attemptId:text("attempt_id").notNull().references(()=>lmsAssessmentAttempts.id,{onDelete:"cascade"}),questionId:text("question_id").notNull().references(()=>lmsQuestions.id,{onDelete:"restrict"}),position:integer("position").notNull(),sectionNo:integer("section_no").notNull(),status:text("status").notNull().default("not_opened"),startedAt:integer("started_at"),deadlineAt:integer("deadline_at"),sectionDeadlineAt:integer("section_deadline_at"),answerJson:text("answer_json"),answerVersion:integer("answer_version").notNull().default(0),savedAt:integer("saved_at"),finalizedAt:integer("finalized_at"),elapsedMs:integer("elapsed_ms").notNull().default(0)},t=>[primaryKey({columns:[t.attemptId,t.questionId]}),uniqueIndex("lms_attempt_question_position_uq").on(t.attemptId,t.position),uniqueIndex("lms_attempt_one_active_uq").on(t.attemptId).where(sql`${t.status}='active'`)]);
export const lmsTimingProfiles=sqliteTable("lms_timing_profiles",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),gradeLevelId:text("grade_level_id"),subjectId:text("subject_id").references(()=>subjects.id,{onDelete:"restrict"}),settingsJson:text("settings_json").notNull().default("{}"),status:text("status").notNull().default("active"),updatedBy:text("updated_by").references(()=>users.id,{onDelete:"set null"}),updatedAt:integer("updated_at").notNull()},t=>[uniqueIndex("lms_timing_profile_scope_uq").on(t.organizationId,sql`coalesce(${t.gradeLevelId},'')`,sql`coalesce(${t.subjectId},'')`)]);
export const lmsAssessmentAccommodations=sqliteTable("lms_assessment_accommodations",{organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),assessmentId:text("assessment_id").notNull().references(()=>lmsAssessments.id,{onDelete:"cascade"}),studentId:text("student_id").notNull().references(()=>students.id,{onDelete:"restrict"}),timeMultiplier:real("time_multiplier").notNull().default(1),untimed:integer("untimed").notNull().default(0),extraAttempts:integer("extra_attempts").notNull().default(0),reason:text("reason").notNull(),approvedBy:text("approved_by").references(()=>users.id,{onDelete:"set null"}),updatedAt:integer("updated_at").notNull()},t=>[primaryKey({columns:[t.assessmentId,t.studentId]})]);
export const lmsAttemptAdjustments=sqliteTable("lms_attempt_adjustments",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),attemptId:text("attempt_id").notNull().references(()=>lmsAssessmentAttempts.id,{onDelete:"restrict"}),action:text("action").notNull(),reason:text("reason").notNull(),actorUserId:text("actor_user_id").references(()=>users.id,{onDelete:"set null"}),createdAt:integer("created_at").notNull()});
export const whatsappEnquirySettings=sqliteTable('whatsapp_enquiry_settings',{organizationId:text('organization_id').primaryKey().references(()=>organizations.id,{onDelete:'restrict'}),enabled:integer('enabled').notNull().default(0),answersJson:text('answers_json').notNull().default('{}'),version:integer('version').notNull().default(1),updatedBy:text('updated_by').references(()=>users.id,{onDelete:'set null'}),updatedAt:integer('updated_at').notNull()});
export const whatsappEnquiryPreferences=sqliteTable('whatsapp_enquiry_preferences',{organizationId:text('organization_id').notNull().references(()=>organizations.id,{onDelete:'restrict'}),phoneNumber:text('phone_number').notNull(),paused:integer('paused').notNull().default(0),updatedAt:integer('updated_at').notNull()},t=>[primaryKey({columns:[t.organizationId,t.phoneNumber]})]);
export const whatsappEnquiryReplies=sqliteTable('whatsapp_enquiry_replies',{id:text('id').primaryKey(),organizationId:text('organization_id').notNull().references(()=>organizations.id,{onDelete:'restrict'}),inboundMessageId:text('inbound_message_id').notNull(),phoneNumber:text('phone_number').notNull(),body:text('body').notNull(),status:text('status').notNull(),metaMessageId:text('meta_message_id'),errorMessage:text('error_message'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull()},t=>[uniqueIndex('whatsapp_enquiry_reply_message_uq').on(t.organizationId,t.inboundMessageId),index('whatsapp_enquiry_reply_rate_idx').on(t.organizationId,t.phoneNumber,t.createdAt)]);

export const biometricDeviceInvites = sqliteTable("biometric_device_invites", {
 id: text("id").primaryKey(),
 organizationId: text("organization_id").notNull().references(() => organizations.id),
 campusId: text("campus_id").notNull().references(() => campuses.id),
 staffId: text("staff_id").notNull().references(() => staff.id),
 tokenHash: text("token_hash").notNull().unique(),
 createdBy: text("created_by").notNull().references(() => users.id),
 expiresAt: integer("expires_at").notNull(),
 consumedBy: text("consumed_by"), consumedDevice: text("consumed_device"), claimId: text("claim_id"),
 createdAt: integer("created_at").notNull().default(sql`(unixepoch()*1000)`),
});

export const operationalCleanupAuthorizations = sqliteTable("operational_cleanup_authorizations", {
 organizationId: text("organization_id").primaryKey().references(() => organizations.id),
 actorMembershipId: text("actor_membership_id").notNull().references(() => organizationMemberships.id),
 backupId: text("backup_id").notNull().references(() => backupRuns.id),
 expiresAt: integer("expires_at").notNull(),
});

export const personHistoricalRecords = sqliteTable("person_historical_records", {
 id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),campusId:text("campus_id").notNull().references(()=>campuses.id,{onDelete:"restrict"}),studentId:text("student_id").references(()=>students.id,{onDelete:"cascade"}),staffId:text("staff_id").references(()=>staff.id,{onDelete:"cascade"}),recordType:text("record_type").notNull(),recordKey:text("record_key").notNull(),dataJson:text("data_json").notNull(),migrationBatchId:text("migration_batch_id").notNull().references(()=>migrationBatches.id,{onDelete:"restrict"}),postedBy:text("posted_by").notNull().references(()=>users.id),postedAt:integer("posted_at").notNull().default(sql`(unixepoch()*1000)`),
},t=>[uniqueIndex("person_history_source_uq").on(t.organizationId,t.recordType,t.recordKey),index("person_history_student_idx").on(t.organizationId,t.studentId,t.recordType),index("person_history_staff_idx").on(t.organizationId,t.staffId,t.recordType),check("person_history_one_person",sql`(${t.studentId} IS NOT NULL AND ${t.staffId} IS NULL) OR (${t.staffId} IS NOT NULL AND ${t.studentId} IS NULL)`)]);

export const studyWorksheets = sqliteTable("study_worksheets", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  campusId: text("campus_id").references(() => campuses.id),
  gradeId: text("grade_id"),
  title: text("title").notNull(),
  course: text("course").notNull(),
  chapter: text("chapter").notNull(),
  skill: text("skill").notNull(),
  level: text("level").notNull(),
  language: text("language").notNull(),
  audience: text("audience").notNull(),
  pages: integer("pages").notNull(),
  fileKey: text("file_key").notNull(),
  answerKey: text("answer_key"),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: integer("created_at").notNull(),
  archivedAt: integer("archived_at"),
}, t => [index("study_catalog_scope_idx").on(t.organizationId, t.campusId, t.gradeId, t.archivedAt)]);

export const studyTasks = sqliteTable("study_tasks", {
  assignmentId: text("assignment_id").primaryKey().references(() => assignments.id, { onDelete: "restrict" }),
  organizationId: text("organization_id").notNull().references(() => organizations.id),
  worksheetId: text("worksheet_id").notNull(),
  maxPoints: real("max_points"),
  recipientCount: integer("recipient_count").notNull(),
}, t => [index("study_task_sheet_idx").on(t.organizationId, t.worksheetId),
  check("study_task_has_recipients", sql`${t.recipientCount} > 0`)]);

export const studyRecipients = sqliteTable("study_recipients", {
  assignmentId: text("assignment_id").notNull().references(() => studyTasks.assignmentId),
  studentId: text("student_id").notNull().references(() => students.id, { onDelete: "restrict" }),
  revision: integer("revision").notNull().default(0),
  submissionId: text("submission_id").references(() => assignmentSubmissions.id, { onDelete: "restrict" }),
}, t => [primaryKey({ columns: [t.assignmentId, t.studentId] }), index("study_student_tasks_idx").on(t.studentId, t.assignmentId)]);

export const studyWorkEvents = sqliteTable("study_work_events", {
  assignmentId: text("assignment_id").notNull().references(() => studyTasks.assignmentId),
  studentId: text("student_id").notNull().references(() => students.id),
  revision: integer("revision").notNull(),
  actorId: text("actor_id").notNull().references(() => users.id),
  action: text("action").notNull(),
  submissionId: text("submission_id").notNull().references(() => assignmentSubmissions.id),
  fileKey: text("file_key"),
  mime: text("mime"),
  score: real("score"),
  feedback: text("feedback"),
  createdAt: integer("created_at").notNull(),
}, t => [primaryKey({ columns:[t.assignmentId,t.studentId,t.revision] }),index("study_event_file_idx").on(t.submissionId,t.action)]);

// The shared demo is a separate school. Visitor access never grants a school membership.
export const schoolDemoPasses = sqliteTable("school_demo_passes", {
  visitorKey: text("visitor_key").primaryKey(),
  startsAt: integer("starts_at").notNull(),
  endsAt: integer("ends_at").notNull(),
});

export const schoolDemoTransferRows = sqliteTable("school_demo_transfer_rows", {
  run: text("run").notNull(),
  entity: text("entity").notNull(),
  sourceRow: integer("source_row").notNull(),
  recordId: text("record_id"),
  payload: text("payload"),
}, t => [
  primaryKey({columns:[t.run,t.entity,t.sourceRow]}),
  index("school_demo_transfer_ids").on(t.run,t.entity,t.recordId),
  check("school_demo_transfer_verified",sql`${t.sourceRow} >= 0`),
]);

export const documentTemplates = sqliteTable("document_templates", {
  id:text("id").primaryKey(),
  organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),
  campusId:text("campus_id").references(()=>campuses.id,{onDelete:"restrict"}),
  title:text("title").notNull(),category:text("category").notNull(),audience:text("audience").notNull(),
  revision:integer("revision").notNull().default(1),configJson:text("config_json").notNull(),
  archivedAt:integer("archived_at"),updatedBy:text("updated_by").notNull().references(()=>users.id),
  updatedAt:integer("updated_at").notNull().default(sql`(unixepoch()*1000)`),
},t=>[index("document_templates_scope_idx").on(t.organizationId,t.campusId,t.archivedAt,t.title)]);
export const documentTemplateVersions = sqliteTable("document_template_versions", {
  templateId:text("template_id").notNull().references(()=>documentTemplates.id,{onDelete:"cascade"}),
  revision:integer("revision").notNull(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),
  configJson:text("config_json").notNull(),createdBy:text("created_by").notNull().references(()=>users.id),
  createdAt:integer("created_at").notNull().default(sql`(unixepoch()*1000)`),
},t=>[primaryKey({columns:[t.templateId,t.revision]})]);
export const issuedDocuments = sqliteTable("issued_documents", {
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),
  campusId:text("campus_id").notNull().references(()=>campuses.id,{onDelete:"restrict"}),serial:text("serial").notNull(),
  templateId:text("template_id").notNull(),templateRevision:integer("template_revision").notNull(),
  title:text("title").notNull(),category:text("category").notNull(),recipientType:text("recipient_type").notNull(),
  recipientId:text("recipient_id"),recipientName:text("recipient_name").notNull(),issueDate:text("issue_date").notNull(),
  requestKey:text("request_key").notNull(),requestHash:text("request_hash").notNull(),recipientKey:text("recipient_key").notNull(),
  html:text("html").notNull(),snapshotJson:text("snapshot_json").notNull(),issuedBy:text("issued_by").notNull().references(()=>users.id),
  cancelledAt:integer("cancelled_at"),cancelledBy:text("cancelled_by").references(()=>users.id),cancellationReason:text("cancellation_reason"),
  createdAt:integer("created_at").notNull().default(sql`(unixepoch()*1000)`),
},t=>[uniqueIndex("issued_documents_serial_uq").on(t.organizationId,t.serial),uniqueIndex("issued_documents_request_uq").on(t.organizationId,t.requestKey,t.recipientKey),
 index("issued_documents_scope_idx").on(t.organizationId,t.campusId,t.createdAt)]);
