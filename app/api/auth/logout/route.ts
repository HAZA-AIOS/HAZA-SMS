import { destroyManagedSession } from "../../../../lib/managed-auth";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  await destroyManagedSession();
  return Response.redirect(new URL("/", request.url), 303);
}
