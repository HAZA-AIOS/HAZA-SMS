type Column = {key:string; label:string; type?:"money"|"date"|"status"};
type Source = {sql:string; columns:Column[]; extraFilters:Column[]};
const col=(key:string,label:string,type?:Column["type"]):Column=>({key,label,type});
const year=col("academic_year","Academic year"),stage=col("stage","Course category / stage"),
  grade=col("grade","Grade"),course=col("class","Class / course"),batch=col("section","Section / batch"),
  person=col("student_record","Student"),studentCategory=col("student_category","Admission category"),
  studentStatus=col("student_status","Student status"),feeTitle=col("fee_title","Fee title"),
  campus=col("campus","Campus"),name=col("student","Student"),number=col("admission","Admission no."),
  status=col("status","Status","status"),month=col("month","Billing month");
const nameSql="trim(s.first_name||' '||coalesce(s.last_name,''))";
const recordSql=nameSql+"||' · '||s.admission_number";
const common="y.name academic_year,g.stage,g.name grade,cl.name class,se.name section";
const courseJoins=(classId:string,sectionId:string)=>`
  LEFT JOIN classes cl ON cl.organization_id=?1 AND cl.id=${classId}
  LEFT JOIN grade_levels g ON g.organization_id=?1 AND g.id=cl.grade_level_id
  LEFT JOIN sections se ON se.organization_id=?1 AND se.id=${sectionId} AND se.class_id=cl.id`;
const studentFields=`${nameSql} student,s.admission_number admission,${recordSql} student_record,
  s.enrollment_status student_status,s.admission_category student_category`;
const titleColumns=[year,stage,grade,course,batch,studentCategory,studentStatus,person,feeTitle];
const dateWhere=(all:boolean,expression:string)=>all?"":" AND "+expression+" BETWEEN ?3 AND ?4";
const guardians=`SELECT g.id FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=s.organization_id
      WHERE sg.student_id=s.id ORDER BY sg.is_primary DESC,g.id LIMIT 1`;

function admissions(params:URLSearchParams):Source {
  const mode=params.get("mode")||"admission";
  if(mode==="admission"){
    return {columns:[number,name,col("guardian","Guardian"),col("phone","Phone"),campus,year,course,batch,studentStatus,col("admitted","Admission date","date")],
      extraFilters:[stage,grade,studentCategory,person],
      sql:`SELECT ${studentFields},c.name campus,${common},s.admitted_on admitted,
        trim(gu.first_name||' '||coalesce(gu.last_name,'')) guardian,gu.primary_phone phone
        FROM students s JOIN campuses c ON c.organization_id=?1 AND c.id=s.home_campus_id
        LEFT JOIN guardians gu ON gu.organization_id=?1 AND gu.id=(${guardians})
        LEFT JOIN enrollments e ON e.organization_id=?1 AND e.id=(
          SELECT x.id FROM enrollments x WHERE x.organization_id=?1 AND x.campus_id=c.id AND x.student_id=s.id
          ORDER BY coalesce(x.enrolled_on,date(x.created_at/1000,'unixepoch')),x.id LIMIT 1)
        LEFT JOIN academic_years y ON y.organization_id=?1 AND y.id=e.academic_year_id
        ${courseJoins("e.class_id","e.section_id")}
        WHERE s.organization_id=?1 AND (?2='' OR c.id=?2) AND s.admitted_on BETWEEN ?3 AND ?4
        ORDER BY student,s.admission_number`};
  }
  return {columns:[col("application","Application"),name,col("guardian","Guardian"),col("phone","Phone"),campus,year,course,status,col("submitted","Submitted","date")],
    extraFilters:[stage,grade],
    sql:`SELECT a.application_number application,trim(a.child_first_name||' '||coalesce(a.child_last_name,'')) student,
      a.guardian_name guardian,a.primary_phone phone,c.name campus,y.name academic_year,g.stage,g.name grade,cl.name class,
      a.status,a.submitted_on submitted
      FROM admission_applications a JOIN campuses c ON c.organization_id=?1 AND c.id=a.campus_id
      LEFT JOIN academic_years y ON y.organization_id=?1 AND y.id=a.academic_year_id
      LEFT JOIN classes cl ON cl.organization_id=?1 AND cl.id=a.applying_class_id
      LEFT JOIN grade_levels g ON g.organization_id=?1 AND g.id=cl.grade_level_id
      WHERE a.organization_id=?1 AND (?2='' OR a.campus_id=?2)${dateWhere(mode==="all","a.submitted_on")}
      ORDER BY student,a.application_number`};
}

function enrollments(params:URLSearchParams):Source{
  return {columns:[number,name,campus,year,grade,course,batch,col("roll_number","Roll no."),col("enrolled","Enrollment date","date"),status],
    extraFilters:[stage,studentCategory,studentStatus,person],
    sql:`SELECT ${studentFields},c.name campus,${common},e.roll_number,e.enrolled_on enrolled,e.status
      FROM enrollments e JOIN campuses c ON c.organization_id=?1 AND c.id=e.campus_id
      JOIN students s ON s.organization_id=?1 AND s.id=e.student_id
      LEFT JOIN academic_years y ON y.organization_id=?1 AND y.id=e.academic_year_id ${courseJoins("e.class_id","e.section_id")}
      WHERE e.organization_id=?1 AND (?2='' OR e.campus_id=?2)${dateWhere(params.get("mode")!=="enrolled","e.enrolled_on")}
      ORDER BY c.name,cl.sort_order,cl.name,se.name,student,s.admission_number,e.id`};
}

function withdrawals(params:URLSearchParams):Source{
  const archiveScope=params.get("historyScope")||"confirmed";
  const dated=params.get("mode")==="withdrawn";
  const eligible=archiveScope==="review"?"withdrawal_record IS NULL":archiveScope==="both"?"1=1":"withdrawal_record IS NOT NULL";
  return {columns:[number,name,campus,year,grade,course,batch,studentStatus,col("record_basis","Withdrawal evidence"),col("withdrawn","Withdrawal date","date"),col("reason","Withdrawal reason")],
    extraFilters:[stage,studentCategory,person],
    sql:`WITH local_events AS (
        SELECT ev.*,row_number() OVER (PARTITION BY ev.student_id,coalesce(ev.from_campus_id,ev.to_campus_id)
          ORDER BY ev.effective_on DESC,ev.created_at DESC,ev.id) rn FROM enrollment_events ev
        WHERE ev.organization_id=?1 AND (?2='' OR ev.from_campus_id=?2 OR ev.to_campus_id=?2)
      ), imported AS (
        SELECT h.student_id,h.campus_id,h.data_json,row_number() OVER (PARTITION BY h.student_id,h.campus_id
          ORDER BY coalesce(nullif(json_extract(h.data_json,'$.ended_on'),''),json_extract(h.data_json,'$.enrolled_on')) DESC,h.posted_at DESC,h.id) rn
        FROM person_historical_records h WHERE h.organization_id=?1 AND h.record_type='enrollments'
          AND (?2='' OR h.campus_id=?2) AND json_valid(h.data_json)
      ), people AS (
        SELECT ${studentFields},c.name campus,${common},
          CASE WHEN e.status='withdrawn' THEN 'Enrollment'
               WHEN ex.event_type='withdraw' THEN 'Withdrawal event'
               WHEN lower(trim(json_extract(h.data_json,'$.status'))) IN ('withdraw','withdrawn') THEN 'Imported enrollment'
               WHEN s.enrollment_status='withdrawn' THEN 'Student profile' END withdrawal_record,
          coalesce(CASE WHEN ex.event_type='withdraw' THEN ex.effective_on END,CASE WHEN e.status='withdrawn' THEN e.ended_on END,
            CASE WHEN lower(trim(json_extract(h.data_json,'$.status'))) IN ('withdraw','withdrawn') THEN nullif(json_extract(h.data_json,'$.ended_on'),'') END) withdrawn,
          CASE WHEN ex.event_type='withdraw' THEN ex.reason END reason
        FROM students s JOIN campuses c ON c.organization_id=?1 AND c.id=s.home_campus_id
        LEFT JOIN local_events ex ON ex.student_id=s.id AND coalesce(ex.from_campus_id,ex.to_campus_id)=c.id AND ex.rn=1
        LEFT JOIN imported h ON h.student_id=s.id AND h.campus_id=c.id AND h.rn=1
        LEFT JOIN enrollments e ON e.organization_id=?1 AND e.campus_id=c.id AND e.student_id=s.id AND e.id=(
          SELECT ep.id FROM enrollments ep WHERE ep.organization_id=?1 AND ep.student_id=s.id AND ep.campus_id=c.id
          ORDER BY coalesce(nullif(ep.ended_on,''),ep.enrolled_on,'') DESC,ep.updated_at DESC,ep.id LIMIT 1)
        LEFT JOIN academic_years y ON y.organization_id=?1 AND y.id=e.academic_year_id
        ${courseJoins("coalesce(CASE WHEN ex.event_type='withdraw' THEN ex.from_class_id END,e.class_id)","e.section_id")}
        WHERE s.organization_id=?1 AND s.enrollment_status IN ('archived','withdrawn') AND (?2='' OR c.id=?2)
      ) SELECT people.*,coalesce(withdrawal_record,'Archive only') record_basis FROM people WHERE ${eligible}
      ${dateWhere(!dated,"withdrawn")} ORDER BY campus,withdrawn DESC,student,admission`};
}

// One row per invoice or receipt. Payments are applied to the whole voucher.
// Each fee title is a membership filter on that voucher, never a payment allocation.
const items=`WITH services AS (
    SELECT ii.invoice_id,ii.id,coalesce(nullif(trim(ii.description),''),fc.name) title,ii.amount
    FROM fee_invoice_items ii JOIN fee_invoices vi ON vi.id=ii.invoice_id AND vi.organization_id=?1
    LEFT JOIN fee_categories fc ON fc.id=ii.fee_category_id AND fc.organization_id=?1
    WHERE ii.organization_id=?1 AND (?2='' OR vi.campus_id=?2)
  ),service_titles AS (SELECT DISTINCT invoice_id,title FROM services WHERE title IS NOT NULL ORDER BY invoice_id,title),
  title_sets AS (SELECT invoice_id,json_group_array(title) fee_title FROM service_titles GROUP BY invoice_id)`;
const feeFields=`${studentFields},c.name campus,${common},i.invoice_number invoice,
  i.billing_month month,i.status voucher_status,coalesce(t.fee_title,'[]') fee_title`;
const feeJoins=`JOIN students s ON s.organization_id=?1 AND s.id=i.student_id
  JOIN campuses c ON c.organization_id=?1 AND c.id=i.campus_id
  LEFT JOIN academic_years y ON y.organization_id=?1 AND y.id=i.academic_year_id
  LEFT JOIN enrollments e ON e.organization_id=?1 AND e.id=(
    SELECT x.id FROM enrollments x WHERE x.organization_id=?1 AND x.student_id=i.student_id
      AND x.campus_id=i.campus_id AND x.academic_year_id=i.academic_year_id
      AND (nullif(x.enrolled_on,'') IS NULL OR x.enrolled_on<=i.issued_on)
      AND (nullif(x.ended_on,'') IS NULL OR x.ended_on>=i.issued_on)
    ORDER BY nullif(x.enrolled_on,'') IS NULL,x.enrolled_on DESC,x.updated_at DESC,x.id LIMIT 1)
  ${courseJoins("e.class_id","e.section_id")} LEFT JOIN title_sets t ON t.invoice_id=i.id`;

function receipts(params:URLSearchParams):Source{
  const detailed=params.get("detail")==="services";
  return {columns:[col("date","Payment date","date"),col("receipt","Receipt"),number,name,campus,col("invoice","Voucher"),month,
      ...(detailed?[col("services","Voucher services and billed amounts")]:[]),col("method","Method"),col("amount","Receipt amount","money"),col("voucher_status","Voucher status","status")],
    extraFilters:[...titleColumns,col("notice","Receipt notice status")],
    sql:items+` SELECT ${feeFields},p.payment_date date,p.receipt_number receipt,p.payment_method method,p.amount,
      coalesce((SELECT q.status FROM whatsapp_financial_queue q WHERE q.organization_id=?1 AND q.campus_id=p.campus_id
        AND q.payment_id=p.id AND q.event_code='payment_receipt' ORDER BY q.created_at DESC,q.id LIMIT 1),'No receipt notice') notice
      ${detailed?",(SELECT group_concat(item, '; ') FROM (SELECT title||' ('||amount||')' item FROM services WHERE invoice_id=i.id ORDER BY title,id)) services":""}
      FROM fee_payments p JOIN fee_invoices i ON i.organization_id=p.organization_id AND i.campus_id=p.campus_id
        AND i.student_id=p.student_id AND i.id=p.invoice_id ${feeJoins}
      WHERE p.organization_id=?1 AND (?2='' OR p.campus_id=?2) AND p.status='posted'
      ${dateWhere(params.get("mode")==="all","p.payment_date")} ORDER BY p.payment_date DESC,p.receipt_number,p.id`};
}

function receivables(params:URLSearchParams):Source{
  const includeFine=params.get("fine")!=="exclude";
  const amount=includeFine?"i.balance_amount":"max(0,i.balance_amount-i.late_fee)";
  const payment=params.get("payment")||"dues";
  // Payment status reflects the actual voucher even if the display excludes fines.
  const paymentWhere=payment==="all"?"":payment==="paid"?" AND i.balance_amount=0":" AND i.balance_amount>0";
  return {columns:[col("invoice","Voucher"),number,name,campus,month,col("due","Due date","date"),
      col("total",includeFine?"Billed incl. fine":"Billed before fine","money"),
      ...(includeFine?[col("fine_amount","Fine","money")]:[]),col("paid","Paid / credited","money"),
      col("balance",includeFine?"Balance":"Balance less fine (calculated)","money"),col("voucher_status","Voucher status","status")],
    extraFilters:titleColumns,
    sql:items+` SELECT ${feeFields},i.due_on due,${includeFine?"i.total_amount":"i.total_amount-i.late_fee"} total,
      i.late_fee fine_amount,i.paid_amount paid,${amount} balance
      FROM fee_invoices i ${feeJoins}
      WHERE i.organization_id=?1 AND (?2='' OR i.campus_id=?2) AND i.status!='void'${paymentWhere}
      ${dateWhere(params.get("mode")==="all","i.due_on")} ORDER BY i.due_on,student,i.invoice_number,i.id`};
}

export function criteriaReportSource(key:string,params:URLSearchParams):Source|undefined{
  switch(key){
    case "admissions.list":return admissions(params);
    case "academics.enrollments":return enrollments(params);
    case "academics.withdrawn":return withdrawals(params);
    case "fees.receipts":return receipts(params);
    case "fees.receivables":return receivables(params);
  }
}
