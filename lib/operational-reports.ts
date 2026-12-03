type Column = {key: string; label: string; type?: "money" | "date" | "status"};
type Definition = {
  key: string; category: string; title: string; description: string; icon: string; permission: string;
  snapshot?: boolean; columns: Column[]; sql: string;
};
const col = (key:string,label:string,type?:Column["type"]): Column => ({key,label,type});

// Choose one household per student, so two linked guardians never duplicate the child or their balance.
const currentFamilies = `WITH roster AS (
  SELECT e.student_id,e.campus_id,e.class_id,e.section_id,
    row_number() OVER (PARTITION BY e.student_id,e.campus_id ORDER BY coalesce(e.enrolled_on,'') DESC,e.updated_at DESC,e.id) rn
  FROM enrollments e WHERE e.organization_id=?1 AND e.status='active' AND (?2='' OR e.campus_id=?2)
), members AS (
  SELECT s.id,s.admission_number,trim(s.first_name||' '||coalesce(s.last_name,'')) student,
    s.home_campus_id,s.opening_balance_due,r.campus_id,r.class_id,r.section_id,
    (SELECT f.id FROM student_guardians sg JOIN guardians g ON g.id=sg.guardian_id AND g.organization_id=s.organization_id
     JOIN families f ON f.id=g.family_id AND f.organization_id=s.organization_id
     WHERE sg.student_id=s.id AND g.status='active' AND f.status='active'
     ORDER BY sg.is_primary DESC,sg.receives_financial DESC,g.id LIMIT 1) AS family_id
  FROM students s JOIN roster r ON r.student_id=s.id AND r.rn=1
  WHERE s.organization_id=?1 AND s.enrollment_status='active'
)`;
const familyNames = `LEFT JOIN families f ON f.id=m.family_id AND f.organization_id=?1
  JOIN campuses c ON c.id=m.campus_id AND c.organization_id=?1`;

export const operationalReports: Definition[] = [
  {key:"academics.families",category:"Academics",title:"Enrollment by Family",icon:"👥",permission:"students.view",snapshot:true,
   description:"Currently enrolled siblings grouped by campus and household, with class, section and admission number.",
   columns:[col("campus","Campus"),col("family","Family"),col("code","Family code"),col("student","Student"),col("admission","Admission no."),col("placement","Class / section")],
   sql:currentFamilies+` SELECT c.name campus,coalesce(f.family_name,'Family not linked') family,f.family_code code,m.student,m.admission_number admission,
    trim(coalesce(g.name||' · ','')||coalesce(cl.name,'')||coalesce(' · '||sec.name,'')) placement
    FROM members m `+familyNames+` LEFT JOIN classes cl ON cl.id=m.class_id AND cl.organization_id=?1
    LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=?1 LEFT JOIN sections sec ON sec.id=m.section_id AND sec.organization_id=?1
    ORDER BY campus,family,family_id,m.student,m.id`},
  {key:"academics.withdrawn",category:"Academics",title:"Withdrawn Student Register",icon:"📋",permission:"students.view",snapshot:true,
   description:"Recorded withdrawals by date, class and reason. Archived profiles can also be reviewed with their recorded status and withdrawal evidence.",
   columns:[col("campus","Campus"),col("admission","Admission no."),col("student","Student"),col("placement","Last class"),col("withdrawn","Withdrawal date","date"),col("reason","Recorded reason")],
   sql:`WITH exits AS (
     SELECT ev.*,row_number() OVER (PARTITION BY ev.student_id,ev.from_campus_id ORDER BY ev.effective_on DESC,ev.created_at DESC,ev.id) rn
     FROM enrollment_events ev WHERE ev.organization_id=?1 AND ev.event_type='withdraw' AND (?2='' OR ev.from_campus_id=?2)
   ), placements AS (
     SELECT e.*,row_number() OVER (PARTITION BY e.student_id,e.campus_id ORDER BY coalesce(e.ended_on,e.enrolled_on,'') DESC,e.updated_at DESC,e.id) rn
     FROM enrollments e WHERE e.organization_id=?1 AND (?2='' OR e.campus_id=?2)
   ) SELECT c.name campus,s.admission_number admission,trim(s.first_name||' '||coalesce(s.last_name,'')) student,
     trim(coalesce(g.name||' · ','')||coalesce(cl.name,'')) placement,
     coalesce(ex.effective_on,CASE WHEN e.status='withdrawn' THEN e.ended_on END) withdrawn,ex.reason
     FROM students s JOIN campuses c ON c.id=s.home_campus_id AND c.organization_id=?1
     LEFT JOIN exits ex ON ex.student_id=s.id AND ex.from_campus_id=c.id AND ex.rn=1
     LEFT JOIN placements e ON e.student_id=s.id AND e.campus_id=c.id AND e.rn=1
     LEFT JOIN classes cl ON cl.id=coalesce(ex.from_class_id,e.class_id) AND cl.organization_id=?1
     LEFT JOIN grade_levels g ON g.id=cl.grade_level_id AND g.organization_id=?1
     WHERE s.organization_id=?1 AND s.enrollment_status='withdrawn' AND (?2='' OR c.id=?2)
     ORDER BY campus,withdrawn DESC,student,s.id`},
  {key:"attendance.studentleave",category:"Student Attendance",title:"Student Leave Register",icon:"📅",permission:"student_attendance.report",
   description:"Days recorded as leave in submitted attendance, with class, section and remarks.",
   columns:[col("date","Leave date","date"),col("campus","Campus"),col("student","Student"),col("admission","Admission no."),col("class","Class"),col("section","Section"),col("remarks","Remarks")],
   sql:`SELECT a.attendance_date date,c.name campus,trim(s.first_name||' '||coalesce(s.last_name,'')) student,
     s.admission_number admission,cl.name class,se.name section,a.remarks
     FROM student_attendance_records a JOIN student_attendance_sessions ss ON ss.id=a.session_id AND ss.organization_id=?1
     JOIN campuses c ON c.id=ss.campus_id AND c.organization_id=?1 JOIN students s ON s.id=a.student_id AND s.organization_id=?1
     JOIN classes cl ON cl.id=ss.class_id AND cl.organization_id=?1 LEFT JOIN sections se ON se.id=ss.section_id AND se.organization_id=?1
     WHERE a.organization_id=?1 AND (?2='' OR ss.campus_id=?2) AND a.attendance_date BETWEEN ?3 AND ?4
       AND a.status='leave' AND ss.status='submitted' ORDER BY date DESC,campus,class,student,a.id`},
  {key:"fees.concessions",category:"Fee & Finance",title:"Applied Fee Concessions",icon:"🧾",permission:"finance.reports",
   description:"Scholarships and concessions applied to issued invoices in the selected period, showing the amount actually credited.",
   columns:[col("date","Issue date","date"),col("campus","Campus"),col("student","Student"),col("admission","Admission no."),col("invoice","Invoice"),col("award","Concession"),col("category","Fee category"),col("amount","Applied amount","money")],
   sql:`SELECT i.issued_on date,c.name campus,trim(s.first_name||' '||coalesce(s.last_name,'')) student,
    s.admission_number admission,i.invoice_number invoice,k.name award,coalesce(cat.name,'All categories') category,x.applied_amount amount
    FROM fee_invoice_concessions x JOIN fee_invoices i ON i.id=x.invoice_id AND i.organization_id=?1
    JOIN fee_concessions k ON k.id=x.concession_id AND k.organization_id=?1 AND k.student_id=i.student_id AND k.campus_id=i.campus_id
    JOIN campuses c ON c.id=i.campus_id AND c.organization_id=?1 JOIN students s ON s.id=i.student_id AND s.organization_id=?1
    LEFT JOIN fee_categories cat ON cat.id=k.fee_category_id AND cat.organization_id=?1
    WHERE x.organization_id=?1 AND (?2='' OR i.campus_id=?2) AND i.issued_on BETWEEN ?3 AND ?4 AND i.status!='void'
    ORDER BY date DESC,campus,student,invoice,x.id`},
  {key:"fees.monthlybilling",category:"Fee & Finance",title:"Monthly Billing Summary",icon:"🗓️",permission:"finance.reports",
   description:"Invoices issued in the selected period, grouped by campus and billing month. Shows current paid and unpaid amounts and excludes opening-balance vouchers.",
   columns:[col("campus","Campus"),col("month","Billing month"),col("invoices","Invoices"),col("gross","Subtotal","money"),col("discount","Discount","money"),col("fine","Late fee","money"),col("net","Net billed","money"),col("paid","Paid to date","money"),col("balance","Balance now","money")],
   sql:`SELECT c.name campus,i.billing_month month,count(*) invoices,sum(i.subtotal) gross,sum(i.discount_amount) discount,
    sum(i.late_fee) fine,sum(i.total_amount) net,sum(i.paid_amount) paid,sum(i.balance_amount) balance
    FROM fee_invoices i JOIN campuses c ON c.id=i.campus_id AND c.organization_id=?1
    WHERE i.organization_id=?1 AND (?2='' OR i.campus_id=?2) AND i.issued_on BETWEEN ?3 AND ?4
      AND i.status!='void' AND i.invoice_number NOT LIKE 'LEGACY-BALANCE-%'
    GROUP BY c.id,i.billing_month ORDER BY month DESC,campus,c.id`},
  {key:"fees.familydues",category:"Fee & Finance",title:"Family Fee Receivables",icon:"💰",permission:"finance.reports",snapshot:true,
   description:"Current positive balances of enrolled students, grouped by campus and family. Includes imported dues and accounts for carry-forward vouchers.",
   columns:[col("campus","Campus"),col("family","Family / unlinked student"),col("code","Family code / admission no."),col("students","Students owing"),col("balance","Amount due","money")],
   sql:currentFamilies+`, ledger AS (
     SELECT campus_id,student_id,sum(debit-credit) net FROM student_historical_ledger_entries
     WHERE organization_id=?1 AND (?2='' OR campus_id=?2) AND deleted_at IS NULL GROUP BY campus_id,student_id
   ), bills AS (
     SELECT campus_id,student_id,sum(balance_amount) net,max(invoice_number LIKE 'LEGACY-BALANCE-%') carried
     FROM fee_invoices WHERE organization_id=?1 AND (?2='' OR campus_id=?2) AND status!='void' GROUP BY campus_id,student_id
   ), balances AS (
     SELECT m.*,coalesce(b.net,0) + max(CASE WHEN m.home_campus_id=m.campus_id THEN m.opening_balance_due ELSE 0 END,
       CASE WHEN coalesce(b.carried,0)=1 THEN 0 ELSE coalesce(h.net,0) END) due
     FROM members m LEFT JOIN bills b ON b.campus_id=m.campus_id AND b.student_id=m.id
     LEFT JOIN ledger h ON h.campus_id=m.campus_id AND h.student_id=m.id
   ) SELECT c.name campus,coalesce(f.family_name,m.student) family,coalesce(f.family_code,m.admission_number) code,
     count(*) students,sum(m.due) balance FROM balances m `+familyNames+` WHERE m.due>0
     GROUP BY m.campus_id,m.family_id,CASE WHEN m.family_id IS NULL THEN m.id END
     ORDER BY campus,balance DESC,code`},
];
