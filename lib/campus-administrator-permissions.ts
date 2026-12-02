export function campusAdministratorPermissions(
  permissions: Set<string>,
  roles: { role_key:string; campus_id:string|null }[],
  context: {activeCampusId:string|null; organizationWide:boolean; personal:boolean},
) {
  const result = new Set(permissions);
  if(!context.organizationWide && !context.personal && context.activeCampusId &&
     roles.some(role=>["school_administrator","principal","campus_administrator"].includes(role.role_key) && role.campus_id===context.activeCampusId)){
    result.add("communications.view");
    result.add("campus.communications.manage");
  }
  if (!context.organizationWide && !context.personal && context.activeCampusId &&
      roles.some(role=>role.role_key==="school_administrator" && role.campus_id===context.activeCampusId)) {
    if (result.has("fees.view")) result.add("fees.financial");
    // Salary profiles have individual campus ownership. Other Payroll write permissions are broader.
    if (result.has("payroll.view") && result.has("payroll.configure")) result.add("payroll.salary_profiles.manage");
    // Existing Payroll write permissions cover school-wide configuration and periods.
    for (const code of ["payroll.configure","payroll.generate","payroll.approve"]) result.delete(code);
  }
  return result;
}
