import { env } from "cloudflare:workers";

export type StudentCampusDue = {
  studentId: string;
  admissionNumber: string;
  studentName: string;
  openingBalance: number;
  invoiceBalance: number;
  openInvoices: number;
  totalDue: number;
};

const placeholders = (values: string[]) => values.map(() => "?").join(",");

export async function getStudentCampusDues(
  organizationId: string,
  campusId: string,
  studentIds: string[],
): Promise<StudentCampusDue[]> {
  const ids = Array.from(new Set(studentIds.filter(Boolean)));
  if (!ids.length) return [];
  const rows = await env.DB.prepare(
    `SELECT s.id student_id,s.admission_number,
       trim(s.first_name||' '||coalesce(s.last_name,'')) student_name,
       CASE WHEN s.opening_balance_due>0 THEN s.opening_balance_due ELSE 0 END opening_balance,
       coalesce(sum(CASE
         WHEN i.balance_amount>0 AND lower(i.status) NOT IN ('paid','cancelled','void')
         THEN i.balance_amount ELSE 0 END),0) invoice_balance,
       coalesce(sum(CASE
         WHEN i.balance_amount>0 AND lower(i.status) NOT IN ('paid','cancelled','void')
         THEN 1 ELSE 0 END),0) open_invoices
     FROM students s
     LEFT JOIN fee_invoices i ON i.student_id=s.id
       AND i.organization_id=s.organization_id AND i.campus_id=?
     WHERE s.organization_id=? AND s.home_campus_id=?
       AND s.id IN (${placeholders(ids)})
     GROUP BY s.id,s.admission_number,s.first_name,s.last_name,s.opening_balance_due
     HAVING opening_balance>0 OR invoice_balance>0
     ORDER BY student_name`,
  )
    .bind(campusId, organizationId, campusId, ...ids)
    .all<{
      student_id: string;
      admission_number: string;
      student_name: string;
      opening_balance: number;
      invoice_balance: number;
      open_invoices: number;
    }>();
  return rows.results.map((row) => {
    const openingBalance = Number(row.opening_balance ?? 0),
      invoiceBalance = Number(row.invoice_balance ?? 0);
    return {
      studentId: row.student_id,
      admissionNumber: row.admission_number,
      studentName: row.student_name,
      openingBalance,
      invoiceBalance,
      openInvoices: Number(row.open_invoices ?? 0),
      totalDue: openingBalance + invoiceBalance,
    };
  });
}

export const totalStudentCampusDues = (dues: StudentCampusDue[]) =>
  dues.reduce((total, student) => total + student.totalDue, 0);

