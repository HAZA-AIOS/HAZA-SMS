"use client";
import { useEffect, useRef } from "react";

export default function ResourcePreviewDialog({ title, content, close }: { title: string; content: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog ref={ref} className="resource-reader" aria-labelledby="resource-reader-title" onCancel={close} onClose={close}>
    <header><div><small>TEACHING RESOURCE</small><h2 id="resource-reader-title">{title}</h2></div><button type="button" onClick={close} aria-label="Close resource">Close ✕</button></header>
    <div className="resource-reader-content" dir="auto">{content || "No resource content has been added."}</div>
  </dialog>;
}
