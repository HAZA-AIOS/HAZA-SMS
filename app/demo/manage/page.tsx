import {notFound} from "next/navigation";
import {authorize} from "../../../lib/authorization";
import {demoSourceSchoolId} from "../../../lib/demo-school";
import AuthVisualShell from "../../AuthVisualShell";
import DemoTransferPanel from "../../DemoTransferPanel";
export const dynamic="force-dynamic";
export default async function ManageDemoSchool(){
  const auth=await authorize("backups.create");
  if(!auth?.organizationWide||auth.organizationId!==demoSourceSchoolId||auth.identityProvider!=="chatgpt")notFound();
  return <AuthVisualShell title="HAZA Demo School" subtitle="Manage sample school data" description="Check and transfer generated sample datasets from the school."><DemoTransferPanel/></AuthVisualShell>;
}
