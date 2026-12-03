type Column={key:string;label:string;type?:"money"|"date"|"status"};
type Register={key:string;category:string;title:string;description:string;icon:string;permission:string;snapshot?:boolean;columns:Column[];sql:string};
const col=(key:string,label:string,type?:Column["type"]):Column=>({key,label,type});
const campus=col("campus","Campus"),year=col("year","Academic year"),grade=col("grade","Grade"),course=col("class","Class"),batch=col("section","Section"),student=col("student","Student"),admission=col("admission","Admission no."),status=col("status","Status","status"),amount=col("amount","Amount","money");
const name="trim(s.first_name||' '||coalesce(s.last_name,''))";
const scope=(table:string)=>`${table}.organization_id=?1 AND (?2='' OR ${table}.campus_id=?2)`;
const campusJoin=(alias:string,table:string)=>`JOIN campuses ${alias} ON ${alias}.id=${table}.campus_id AND ${alias}.organization_id=?1`;
const placement=`LEFT JOIN academic_years y ON y.id=e.academic_year_id AND y.organization_id=?1
 LEFT JOIN classes cl ON cl.id=e.class_id AND cl.organization_id=?1 LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=?1
 LEFT JOIN sections sec ON sec.id=e.section_id AND sec.class_id=e.class_id AND sec.organization_id=?1`;
const placementColumns="y.name year,g.name grade,cl.name class,sec.name section";
const forApplication=`FROM admission_applications a ${campusJoin("c","a")}
 LEFT JOIN academic_years y ON y.id=a.academic_year_id AND y.organization_id=a.organization_id
 LEFT JOIN classes cl ON cl.id=a.applying_class_id AND cl.organization_id=a.organization_id`;
const applicationFields=`c.name campus,a.application_number application,trim(a.child_first_name||' '||coalesce(a.child_last_name,'')) student,
 a.guardian_name guardian,a.primary_phone phone,y.name year,cl.name class,a.status`;
const dateOfApplication="coalesce(a.submitted_on,date(a.created_at/1000,'unixepoch'))";
const feePermission="finance.reports";
const studentsWithPlacement=`WITH roster AS (
 SELECT e.*,row_number() OVER(PARTITION BY e.organization_id,e.student_id,e.campus_id ORDER BY e.status='active' DESC,coalesce(e.ended_on,e.enrolled_on,'') DESC,e.updated_at DESC,e.id) rn
 FROM enrollments e WHERE ${scope("e")}), members AS (
 SELECT s.id,s.admission_number admission,${name} student,s.enrollment_status,c.id campus_id,c.name campus,${placementColumns}
 FROM students s JOIN campuses c ON c.organization_id=?1 AND ((c.id=s.home_campus_id AND (s.enrollment_status!='active' OR NOT EXISTS(
   SELECT 1 FROM enrollments x WHERE x.organization_id=s.organization_id AND x.student_id=s.id AND x.status='active')))
   OR (s.enrollment_status='active' AND EXISTS(SELECT 1 FROM roster r WHERE r.student_id=s.id AND r.campus_id=c.id AND r.status='active')))
 LEFT JOIN roster e ON e.student_id=s.id AND e.campus_id=c.id AND e.rn=1 ${placement}
 WHERE s.organization_id=?1 AND (?2='' OR c.id=?2))`;
const documentSql=(type:string,verified:boolean)=>`SELECT c.name campus,s.admission_number admission,${name} student,d.title document,
 d.issued_on issued,d.expires_on expires,d.verification_status verification,date(d.verified_at/1000,'unixepoch') verified
 FROM student_documents d JOIN students s ON s.id=d.student_id AND s.organization_id=d.organization_id
 JOIN storage_assets a ON a.id=d.asset_id AND a.organization_id=d.organization_id
 JOIN campuses c ON c.id=coalesce(a.campus_id,s.home_campus_id) AND c.organization_id=d.organization_id
 WHERE d.organization_id=?1 AND (?2='' OR c.id=?2) AND d.document_type='${type}' AND d.status='active'
 ${verified?"AND d.verification_status='verified'":""} ORDER BY campus,student,admission,d.id`;
const documentColumns=[campus,admission,student,col("document","Document"),col("issued","Issued on","date"),col("expires","Expires on","date"),col("verification","Verification"),col("verified","Verified on","date")];
const feeStudent=`JOIN students s ON s.id=p.student_id AND s.organization_id=p.organization_id ${campusJoin("c","p")}`;
const assetRows=`WITH asset_records AS (
 SELECT r.id,r.campus_id,c.name campus,r.title asset,r.reference_code reference,r.quantity,r.amount,r.assigned_to,r.status,
 json_extract(r.details_json,'$.assetEvent') event,json_extract(r.details_json,'$.assetId') parent_id,
 json_extract(r.details_json,'$.effectiveOn') effective_on
 FROM operation_records r LEFT JOIN campuses c ON c.id=r.campus_id AND c.organization_id=r.organization_id
 WHERE ${scope("r")} AND r.category='assets' AND r.status!='cancelled' AND json_valid(r.details_json)
 )`;
const assetEventSql=(event:string)=>assetRows+` SELECT a.campus,a.asset,a.reference,e.effective_on date,e.amount,e.status,e.id event_id
 FROM asset_records e JOIN asset_records a ON a.id=e.parent_id AND a.event='register' AND a.campus_id IS e.campus_id
 WHERE e.event='${event}' AND e.effective_on BETWEEN ?3 AND ?4 ORDER BY date,a.reference,e.id`;
export const additionalRegisters:Register[]=[
 {key:"admissions.form",category:"Admissions",title:"Admission Form",description:"Application details for the selected applicant, with their requested class and recorded guardian contact.",permission:"admissions.print",icon:"📄",snapshot:true,
  columns:[col("application","Application no."),student,campus,year,course,col("guardian","Guardian"),col("phone","Contact"),col("birth","Date of birth","date"),col("submitted","Submitted","date"),status],
  sql:`SELECT ${applicationFields},a.date_of_birth birth,a.submitted_on submitted ${forApplication} WHERE ${scope("a")} ORDER BY campus,student,a.id`},
 {key:"admissions.preadmission",category:"Admissions",title:"Pre-Admission List",description:"Applications awaiting an enrollment decision or conversion, by recorded application date.",permission:"admissions.report",icon:"🗂️",
  columns:[campus,year,course,col("application","Application no."),student,col("guardian","Guardian"),col("submitted","Application date","date"),status],
  sql:`SELECT ${applicationFields},${dateOfApplication} submitted ${forApplication} WHERE ${scope("a")} AND a.student_id IS NULL AND a.status NOT IN ('enrolled','rejected','withdrawn','cancelled') AND ${dateOfApplication} BETWEEN ?3 AND ?4 ORDER BY submitted DESC,student,a.id`},
 {key:"admissions.performance",category:"Applications",title:"Applications Performance",description:"Application counts by current decision, campus, requested class and academic year for the selected application dates.",permission:"admissions.report",icon:"📊",
  columns:[campus,year,course,status,col("applications","Applications"),col("enrolled","Converted to students")],
  sql:`SELECT c.name campus,y.name year,cl.name class,a.status,count(*) applications,sum(CASE WHEN a.status='enrolled' AND a.student_id IS NOT NULL THEN 1 ELSE 0 END) enrolled ${forApplication}
 WHERE ${scope("a")} AND ${dateOfApplication} BETWEEN ?3 AND ?4 GROUP BY a.campus_id,a.academic_year_id,a.applying_class_id,a.status ORDER BY campus,year,class,a.status`},
 {key:"academics.graduates",category:"Academics",title:"Graduate List",description:"Students recorded as graduates, with the last recorded graduating class, section and completion date.",permission:"students.view",icon:"🎓",snapshot:true,
  columns:[campus,year,grade,course,batch,admission,student,col("date","Graduated on","date")],
  sql:`WITH completed AS (SELECT e.*,row_number() OVER (PARTITION BY e.student_id,e.campus_id ORDER BY e.ended_on DESC,e.updated_at DESC,e.id) rn FROM enrollments e WHERE ${scope("e")} AND e.status='graduated')
 SELECT c.name campus,${placementColumns},s.admission_number admission,${name} student,e.ended_on date FROM students s
 JOIN campuses c ON c.organization_id=s.organization_id AND (EXISTS(SELECT 1 FROM completed x WHERE x.student_id=s.id AND x.campus_id=c.id)
 OR (c.id=s.home_campus_id AND s.enrollment_status='graduated' AND NOT EXISTS(SELECT 1 FROM enrollments x WHERE x.organization_id=s.organization_id AND x.student_id=s.id AND x.status='graduated')))
 LEFT JOIN completed e ON e.student_id=s.id AND e.campus_id=c.id AND e.rn=1 ${placement} WHERE s.organization_id=?1 AND (?2='' OR c.id=?2) ORDER BY campus,student,s.id`},
 {key:"academics.incharges",category:"Academics",title:"Batch Incharge List",description:"Class and section teachers from recorded class-teacher assignments.",permission:"teacher_assignments.view",icon:"🧑‍🏫",snapshot:true,
  columns:[campus,year,grade,course,batch,col("employee","Employee no."),col("teacher","Class teacher"),status],
  sql:`SELECT c.name campus,${placementColumns},s.employee_number employee,${name} teacher,e.status FROM class_teacher_assignments e ${campusJoin("c","e")} JOIN staff s ON s.id=e.staff_id AND s.organization_id=e.organization_id ${placement} WHERE ${scope("e")} ORDER BY campus,year,class,section,teacher,e.id`},
 {key:"academics.subjectstudents",category:"Academics",title:"Subject Group Students",description:"Currently enrolled students taking a compulsory subject through their class or grade curriculum. Individual elective enrollment is unavailable.",permission:"students.view",icon:"📚",snapshot:true,
  columns:[campus,year,grade,course,batch,col("subject","Subject"),admission,student],
  sql:`SELECT DISTINCT e.student_id,e.campus_id,e.academic_year_id,e.class_id,e.section_id,m.subject_id,c.name campus,${placementColumns},su.name subject,s.admission_number admission,${name} student
 FROM enrollments e ${campusJoin("c","e")} JOIN students s ON s.id=e.student_id AND s.organization_id=e.organization_id ${placement}
 JOIN curriculum_mappings m ON m.organization_id=e.organization_id AND m.academic_year_id=e.academic_year_id AND (m.campus_id IS NULL OR m.campus_id=e.campus_id)
 AND m.grade_level_id=cl.grade_level_id AND (m.class_id IS NULL OR m.class_id=e.class_id) AND m.status='active' AND m.is_compulsory=1
 JOIN subjects su ON su.id=m.subject_id AND su.organization_id=m.organization_id
 WHERE ${scope("e")} AND e.status='active' AND s.enrollment_status='active' ORDER BY campus,year,class,subject,student,admission`},
 {key:"academics.qualificationgrades",category:"Academics",title:"Qualification Grades",description:"Grade boundaries and pass criteria for grading schemes. A campus selection shows schemes used in its assessments.",permission:"examinations.view",icon:"📊",snapshot:true,
  columns:[year,col("scheme","Grading scheme"),col("grade","Grade"),col("minimum","Minimum %"),col("maximum","Maximum %"),col("points","Grade points"),col("passing","Result")],
  sql:`SELECT y.name year,gs.name scheme,b.grade_label grade,b.minimum_percentage minimum,b.maximum_percentage maximum,b.grade_point points,CASE b.is_passing WHEN 1 THEN 'Pass' WHEN 0 THEN 'Fail' END passing
 FROM grade_boundaries b JOIN grading_schemes gs ON gs.id=b.grading_scheme_id AND gs.organization_id=b.organization_id LEFT JOIN academic_years y ON y.id=gs.academic_year_id AND y.organization_id=gs.organization_id
 WHERE b.organization_id=?1 AND (?2='' OR EXISTS(SELECT 1 FROM assessments a WHERE a.organization_id=b.organization_id AND a.campus_id=?2 AND a.grading_scheme_id=gs.id)) ORDER BY year,scheme,b.sort_order,b.id`},
 {key:"academics.disclaimers",category:"Academics",title:"Disclaimer Accepted Report",description:"Signed disclaimer documents verified by authorized staff, with issue and verification dates.",permission:"students.view",icon:"📝",snapshot:true,columns:documentColumns,sql:documentSql("signed_disclaimer",true)},
 {key:"academics.permissionslips",category:"Academics",title:"Permission Slip Register",description:"Permission slips filed against students, including issue, expiry and verification status.",permission:"students.view",icon:"📋",snapshot:true,columns:documentColumns,sql:documentSql("permission_slip",false)},
 {key:"academics.accounts",category:"Academics",title:"Student Account List",description:"Student and linked parent usernames and account status by class and section.",permission:"users.view",icon:"🪪",snapshot:true,
  columns:[campus,year,grade,course,batch,admission,student,col("type","Account type"),col("holder","Account holder"),col("username","Username"),status],
  sql:studentsWithPlacement+` SELECT m.*, 'Student' type,m.student holder,ma.username,CASE WHEN ma.id IS NULL THEN 'No account' ELSE om.status END status FROM members m
 LEFT JOIN managed_accounts ma ON ma.student_id=m.id AND ma.organization_id=?1 AND ma.account_type='student'
 LEFT JOIN organization_memberships om ON om.user_id=ma.user_id AND om.organization_id=ma.organization_id
 UNION ALL SELECT DISTINCT m.*,'Parent' type,trim(h.first_name||' '||coalesce(h.last_name,'')) holder,ma.username,om.status
 FROM members m JOIN student_guardians sg ON sg.student_id=m.id JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=?1 AND g.status='active'
 JOIN guardians h ON h.organization_id=?1 AND h.status='active' AND (g.id=h.id OR (g.family_id IS NOT NULL AND h.family_id=g.family_id))
 JOIN managed_accounts ma ON ma.guardian_id=h.id AND ma.organization_id=?1 AND ma.account_type='parent'
 JOIN organization_memberships om ON om.user_id=ma.user_id AND om.organization_id=ma.organization_id
 WHERE m.enrollment_status='active' AND EXISTS(SELECT 1 FROM enrollments e WHERE e.organization_id=?1 AND e.student_id=m.id AND e.campus_id=m.campus_id AND e.status='active') ORDER BY campus,student,admission,type,username`},
 {key:"staff.registration",category:"Employees",title:"Employee Registration Form",description:"The selected employee’s recorded registration and employment particulars.",permission:"staff.view",icon:"📄",snapshot:true,
  columns:[campus,col("employee","Employee no."),col("name","Employee"),col("joined","Joining date","date"),col("designation","Designation"),col("department","Department"),col("category","Employee category"),col("employment","Employment type"),col("phone","Phone"),col("email","Email"),status],
  sql:`SELECT c.name campus,s.employee_number employee,${name} name,s.joined_on joined,s.designation,s.department,s.staff_category category,s.employment_type employment,s.phone,s.email,s.status FROM staff s ${campusJoin("c","s")} WHERE ${scope("s")} ORDER BY campus,name,employee`},
 {key:"fees.billing",category:"Fee & Finance",title:"Billing Report",description:"Issued invoice line amounts by fee title, billing month and campus, with distinct billed students. Discounts and fines are reported at invoice level in Monthly Billing Summary.",permission:feePermission,icon:"🧾",
  columns:[campus,year,col("month","Billing month"),col("fee_title","Fee title"),col("students","Billed students"),col("invoices","Invoices"),col("amount","Line amount","money")],
  sql:`SELECT c.name campus,y.name year,i.billing_month month,cat.name fee_title,count(DISTINCT i.student_id) students,count(DISTINCT i.id) invoices,sum(li.amount) amount
 FROM fee_invoice_items li JOIN fee_invoices i ON i.id=li.invoice_id AND i.organization_id=li.organization_id ${campusJoin("c","i")}
 LEFT JOIN fee_categories cat ON cat.id=li.fee_category_id AND cat.organization_id=i.organization_id LEFT JOIN academic_years y ON y.id=i.academic_year_id AND y.organization_id=i.organization_id
 WHERE ${scope("i")} AND i.issued_on BETWEEN ?3 AND ?4 AND i.status!='void' AND i.invoice_number NOT LIKE 'LEGACY-BALANCE-%'
 GROUP BY i.campus_id,i.academic_year_id,i.billing_month,li.fee_category_id ORDER BY campus,month,fee_title`},
 {key:"fees.advancecollection",category:"Fee & Finance",title:"Advance Fee Collection",description:"Cash and bank deposits received into student fee credit, shown with their dated reversals. Historical opening credits are excluded.",permission:feePermission,icon:"💵",
  columns:[campus,col("date","Transaction date","date"),admission,student,col("type","Entry type"),col("method","Payment method"),col("reference","Reference"),amount],
  sql:`SELECT c.name campus,p.transaction_date date,s.admission_number admission,${name} student,p.transaction_type type,p.payment_method method,p.reference_number reference,p.amount
 FROM student_fee_credit_transactions p ${feeStudent} WHERE ${scope("p")} AND p.transaction_type IN ('deposit','deposit_reversal') AND p.financial_account_id IS NOT NULL AND p.transaction_date BETWEEN ?3 AND ?4 ORDER BY date,campus,student,p.id`},
 {key:"fees.advancebalances",category:"Fee & Finance",title:"Outstanding Advance Fee Balances",description:"Signed credit ledger balances by student and campus, including opening credit, applications and reversals.",permission:feePermission,icon:"💰",snapshot:true,
  columns:[campus,admission,student,status,col("balance","Available credit","money")],
  sql:`SELECT c.name campus,s.admission_number admission,${name} student,s.enrollment_status status,sum(p.amount) balance FROM student_fee_credit_transactions p ${feeStudent}
 WHERE ${scope("p")} GROUP BY p.campus_id,p.student_id HAVING sum(p.amount)>0 ORDER BY campus,balance DESC,admission`},
 {key:"fees.installmentcollection",category:"Fee & Finance",title:"Fee Installment Revenue Collection",description:"Posted receipts on invoices with installment plans, from the date each plan was created. Amounts are shown at receipt level.",permission:feePermission,icon:"🧾",
  columns:[campus,year,col("date","Payment date","date"),student,admission,col("plan","Installment plan"),col("invoice","Invoice"),col("receipt","Receipt"),col("method","Payment method"),amount],
  sql:`SELECT c.name campus,y.name year,p.payment_date date,${name} student,s.admission_number admission,pl.plan_number plan,i.invoice_number invoice,p.receipt_number receipt,p.payment_method method,p.amount
 FROM fee_payments p ${feeStudent} JOIN fee_invoices i ON i.id=p.invoice_id AND i.organization_id=p.organization_id AND i.campus_id=p.campus_id AND i.student_id=p.student_id
 JOIN fee_installment_plans pl ON pl.invoice_id=i.id AND pl.organization_id=i.organization_id AND pl.campus_id=i.campus_id AND pl.student_id=i.student_id
 LEFT JOIN academic_years y ON y.id=i.academic_year_id AND y.organization_id=i.organization_id
 WHERE ${scope("p")} AND p.status='posted' AND i.status!='void' AND p.payment_date BETWEEN ?3 AND ?4 AND p.created_at>=pl.created_at AND p.payment_date>=date(pl.created_at/1000,'unixepoch')
 AND (pl.status!='cancelled' OR p.created_at<pl.updated_at) ORDER BY date,campus,receipt`},
 {key:"fees.familycollection",category:"Fee & Finance",title:"Family Fee Collection",description:"Collective family receipts with the posted allocations to children and invoices in the receiving campus.",permission:feePermission,icon:"👥",
  columns:[campus,col("date","Payment date","date"),col("receipt","Family receipt"),col("family","Family"),col("method","Payment method"),col("students","Students"),col("invoices","Invoices"),col("amount","Allocated amount","money")],
  sql:`SELECT c.name campus,b.payment_date date,b.receipt_number receipt,f.family_name family,b.payment_method method,count(DISTINCT bi.student_id) students,count(DISTINCT bi.invoice_id) invoices,sum(bi.allocated_amount) amount
 FROM fee_payment_batches b ${campusJoin("c","b")} JOIN fee_payment_batch_items bi ON bi.batch_id=b.id AND bi.organization_id=b.organization_id
 JOIN fee_payments p ON p.id=bi.payment_id AND p.organization_id=b.organization_id AND p.campus_id=b.campus_id AND p.invoice_id=bi.invoice_id AND p.student_id=bi.student_id AND p.status='posted'
 LEFT JOIN families f ON f.id=b.family_id AND f.organization_id=b.organization_id
 WHERE ${scope("b")} AND b.status='posted' AND b.payment_date BETWEEN ?3 AND ?4 GROUP BY b.id ORDER BY date,campus,receipt`},
 {key:"assets.summary",category:"Fixed Assets",title:"Fixed Assets Summary",description:"Registered fixed assets and their recorded cost, depreciation and disposal history, grouped by asset reference.",permission:"operations.view",icon:"🏫",snapshot:true,
  columns:[campus,col("reference","Asset reference"),col("asset","Asset"),col("date","Registration date","date"),col("custodian","Custodian"),col("cost","Recorded total cost","money"),col("depreciation","Recorded depreciation","money"),col("disposed","Disposal date","date")],
  sql:assetRows+` SELECT a.campus,a.reference,a.asset,a.effective_on date,a.assigned_to custodian,a.amount cost,sum(CASE WHEN e.event='depreciation' THEN e.amount END) depreciation,max(CASE WHEN e.event='disposal' THEN e.effective_on END) disposed
 FROM asset_records a LEFT JOIN asset_records e ON e.parent_id=a.id AND e.campus_id IS a.campus_id AND e.event IN ('depreciation','disposal') WHERE a.event='register'
 GROUP BY a.id ORDER BY a.campus,a.asset,a.reference,a.id`},
 {key:"assets.trades",category:"Fixed Assets",title:"Fixed Asset Purchase & Sale List",description:"Posted expenses explicitly categorized as asset purchases and income posted as asset sales. Each source transaction appears once.",permission:feePermission,icon:"🧾",
  columns:[campus,col("date","Transaction date","date"),col("type","Entry type"),col("reference","Reference"),col("party","Counterparty"),col("description","Description"),amount],
  sql:`SELECT c.name campus,e.expense_date date,'Purchase' type,e.reference_number reference,e.payee party,e.description,e.amount,e.id transaction_id
 FROM expenses e ${campusJoin("c","e")} JOIN expense_categories k ON k.id=e.category_id AND k.organization_id=e.organization_id
 WHERE ${scope("e")} AND e.status='posted' AND lower(k.code) IN ('asset_purchase','fixed_asset_purchase','asset-purchase','fixed-asset-purchase') AND e.expense_date BETWEEN ?3 AND ?4
 UNION ALL SELECT c.name campus,i.income_date date,'Sale' type,i.reference_number reference,i.received_from party,i.description,i.amount,i.id transaction_id FROM income_entries i ${campusJoin("c","i")}
 WHERE ${scope("i")} AND i.status='posted' AND lower(i.income_type) IN ('asset_sale','fixed_asset_sale','asset-sale','fixed-asset-sale') AND i.income_date BETWEEN ?3 AND ?4 ORDER BY date,campus,type,transaction_id`},
 {key:"assets.depreciation",category:"Fixed Assets",title:"Depreciation List",description:"Individual depreciation events explicitly recorded in Inventory & Assets, by dated asset reference.",permission:"operations.view",icon:"📉",
  columns:[campus,col("date","Depreciation date","date"),col("reference","Asset reference"),col("asset","Asset"),col("amount","Recorded depreciation","money")],sql:assetEventSql("depreciation")},
 {key:"assets.disposals",category:"Fixed Assets",title:"Disposal List",description:"Dated disposal records linked to registered fixed assets.",permission:"operations.view",icon:"📦",
  columns:[campus,col("date","Disposal date","date"),col("reference","Asset reference"),col("asset","Asset"),col("amount","Recorded disposal amount","money")],sql:assetEventSql("disposal")},
];
