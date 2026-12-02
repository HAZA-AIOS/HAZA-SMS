"use client";
import {useEffect, useId, useRef, useState} from "react";
type Row = Record<string, unknown> & {id: string};
export default function VoucherStudentSearch({assignments, students, value, onChange}: {assignments: Row[]; students: Row[]; value: string; onChange: (value: string) => void}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rows = [...new Map(assignments.filter(row => row.status === "active").sort((a,b) => String(b.student_created_at || "").localeCompare(String(a.student_created_at || "")) || String(b.admission_number).localeCompare(String(a.admission_number), undefined, {numeric:true})).map(row => [String(row.student_id),row])).values()];
  const selected = rows.find(row => row.student_id === value);
  const label = (row: Row) => `${row.student_name} · ${row.admission_number} · ${students.find(student => student.id === row.student_id)?.placement || "Class not assigned"}`;
  const matches = rows.filter(row => label(row).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  useEffect(() => {input.current?.setCustomValidity(value ? "" : "Choose a student from the search results.");}, [value]);
  const choose = (row: Row) => {onChange(String(row.student_id)); setQuery(""); setOpen(false); input.current?.focus();};
  return <div className="voucher-student-search" onBlur={event => {if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);}}>
    <label htmlFor={id}>Search student</label>
    <input ref={input} id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-results`} aria-activedescendant={open && matches[active] ? `${id}-${active}` : undefined} autoComplete="off" placeholder="Search name or admission number…" value={open ? query : selected ? label(selected) : query} required
      onFocus={() => {setOpen(true); setActive(0);}}
      onClick={() => setOpen(true)}
      onChange={event => {setQuery(event.target.value); onChange(""); setActive(0); setOpen(true);}}
      onKeyDown={event => {
        if(event.key === "ArrowDown" || event.key === "ArrowUp") {event.preventDefault();setOpen(true);setActive(index => Math.max(0,Math.min(matches.length-1,index+(event.key === "ArrowDown" ? 1 : -1))));}
        if(event.key === "Escape") {event.preventDefault();setOpen(false);}
        if(event.key === "Enter" && open) {event.preventDefault();if(matches[active]) choose(matches[active]);}
      }} />
    <input type="hidden" name="studentId" value={value} />
    {open && <ul id={`${id}-results`} role="listbox" aria-label="Students, newest first">
      {matches.map((row,index) => <li key={String(row.student_id)} id={`${id}-${index}`} role="option" aria-selected={row.student_id === value} className={index === active ? "active" : ""} onMouseDown={event => event.preventDefault()} onClick={() => choose(row)}>{label(row)}</li>)}
      {!matches.length && <li role="presentation">No matching students with an active fee package.</li>}
    </ul>}
    <small>Newest students first · Only students with an active fee package</small>
  </div>;
}
