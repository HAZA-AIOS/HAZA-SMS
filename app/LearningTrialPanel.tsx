"use client";
import Link from "next/link";
import DemoTransferPanel from "./DemoTransferPanel";
export default function LearningTrialPanel({canTransfer}:{canTransfer:boolean}) {
  return <section className="lms-panel" aria-label="Demo school"><h2>HAZA Demo School</h2><p>Explore sample classes, learners and practice assessments in the seven-day demo school.</p>
    <Link href="/demo">Open demo school</Link>
    {canTransfer&&<DemoTransferPanel/>}
  </section>;
}
