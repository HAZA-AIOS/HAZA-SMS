import type {AuthzContext} from "./authorization";

type CampusScope = Pick<AuthzContext, "activeCampusId" | "organizationWide" | "campuses">;

// A null SQL filter is reserved for an explicitly authorized collective view.
export function dashboardCampusId(auth: CampusScope, requested?: string | null): string | null {
  if (auth.activeCampusId) return auth.activeCampusId;
  if (!auth.organizationWide) return "__no_dashboard_campus__";
  if (!requested || requested === "all") return null;
  return auth.campuses.some(campus => campus.id === requested) ? requested : "__no_dashboard_campus__";
}
