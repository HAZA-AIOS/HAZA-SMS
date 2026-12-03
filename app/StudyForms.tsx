'use client';

import {useEffect, useId, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {useAppDialogs} from './AppDialogs';
import './styles/study.css';

type Choice = {id: string; name: string};
type Teaching = {campus_id: string; academic_year_id: string; class_id: string; section_id: string | null; subject_id: string};

export type StudyOptions = {
  campuses: Choice[];
  grades: Choice[];
  activeCampusId: string | null;
  schoolWide: boolean;
  teaching: Teaching[];
  classes: (Choice & {campus_id: string | null; academic_year_id: string | null; grade_level_id?: string | null})[];
  sections: (Choice & {class_id: string; campus_id: string})[];
  years: (Choice & {is_current?: number | boolean})[];
  subjects: Choice[];
  teacherScoped: boolean;
};

type FormProps = {
  options: StudyOptions;
  busy?: boolean;
  save: (path: string, init: RequestInit) => Promise<void>;
};
type Worksheet = {id: string; title: string; campus_id?: string | null; grade_id?: string | null};

export function StudyDialog({title, onClose, children, busy = false}: {
  title: string; onClose: () => void; children: ReactNode; busy?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    heading.current?.focus({preventScroll: true});
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll: true});
    };
  }, []);
  return <dialog className="study-dialog" ref={ref} aria-labelledby={titleId} aria-modal="true"
    onCancel={event => {event.preventDefault(); if (!busy) onClose();}}>
    <header className="study-dialog-header">
      <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
      <button type="button" className="study-close" title="Close" aria-label={'Close ' + title}
        disabled={busy} onClick={onClose}>×</button>
    </header>
    <div className="study-dialog-body">{children}</div>
  </dialog>;
}

function useFormSubmission() {
  const locked = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    setError('');
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to save. Please try again.'); }
    finally { locked.current = false; setSaving(false); }
  }
  return {saving, error, run};
}

export function StudyUploadForm({options, save, busy = false}: FormProps) {
  const id = useId();
  const {confirm} = useAppDialogs();
  const [audience, setAudience] = useState('students');
  const {saving, error, run} = useFormSubmission();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    if (!(data.get('key') as File | null)?.size) data.delete('key');
    void run(async () => {
      for(const field of ["file","key"]){const file=data.get(field);if(file instanceof File&&file.size>25*1024*1024)throw Error("Choose files of up to 25 MB each.");}
      const campus = options.campuses.find(c => c.id === data.get('campusId'))?.name || 'all campuses';
      const readers = audience === 'teachers' ? 'teachers' : 'teachers and students';
      if (await confirm(`Make “${data.get('title')}” available to ${readers} in ${campus}?`, {title: 'Add worksheet', confirmLabel: 'Add worksheet'})) {
        await save('/api/study', {method: 'POST', body: data});
      }
    });
  }
  return <form className="study-form" onSubmit={submit}>
    <fieldset className="study-fields" disabled={busy || saving}>
      <legend>Worksheet details</legend>
      <label className="study-span">Worksheet title<input name="title" required maxLength={160}/></label>
      <label>Subject or course<input name="course" required maxLength={100}/></label>
      <label>Chapter<input name="chapter" required maxLength={120}/></label>
      <label className="study-span">Skill or learning objective<input name="skill" required maxLength={160}/></label>
      <label>Practice level<select name="level" defaultValue="Independent">
        <option>Supported</option><option>Independent</option><option>Challenge</option><option>Revision</option>
      </select></label>
      <label>Language<input name="language" required maxLength={50} list={id+'-langs'} placeholder="Choose or enter a language"/>
        <datalist id={id+'-langs'}><option>English</option><option>Urdu</option><option>Arabic</option></datalist>
      </label>
      <label>Grade<select name="gradeId" defaultValue=""><option value="">All grades</option>
        {options.grades.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>
      <label>Campus<select name="campusId" required={!options.schoolWide}
        defaultValue={options.activeCampusId || (options.schoolWide ? '' : options.campuses[0]?.id || '')}>
        {options.schoolWide && <option value="">All campuses</option>}
        {options.campuses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
    </fieldset>
    <fieldset className="study-fields" disabled={busy || saving}>
      <legend>Files and access</legend>
      <label>Available to<select name="audience" value={audience} onChange={e => setAudience(e.target.value)}>
        <option value="students">Teachers and students</option><option value="teachers">Teachers only</option>
      </select></label>
      <label>Number of pages<input name="pageCount" type="number" min={1} max={1000} step={1} required/></label>
      <label className="study-span">{audience === 'teachers' ? 'Teacher material' : 'Student worksheet'}
        <input name="file" type="file" required/>
        <small className="study-hint">Any file type, including PDF, images, Word, PowerPoint and Excel. Up to 25 MB per file.</small>
      </label>
      {audience === 'students' && <label className="study-span">Teacher answer key (optional file)
        <input name="key" type="file"/>
      </label>}
    </fieldset>
    {error && <p role="alert" className="study-message">{error}</p>}
    <div className="study-actions"><button type="submit" className="study-primary" disabled={busy || saving}>
      {busy || saving ? 'Saving…' : 'Add worksheet'}
    </button></div>
  </form>;
}

function StudentPicker({scope, selected, onChange}: {
  scope: URLSearchParams; selected: Choice[]; onChange: (next: Choice[]) => void;
}) {
  const id = useId();
  const [opened, setOpened] = useState(false);
  const [q, setQ] = useState('');
  const [pages, setPages] = useState([0]);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{key: string; students: Choice[]; hasMore: boolean; error?: string} | null>(null);
  const offset = pages[pages.length - 1];
  const params = new URLSearchParams(scope);
  params.set('mode', 'roster');
  params.set('q', q.trim());
  params.set('offset', String(offset));
  const query = params.toString();
  const key = query + ':' + reload;
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    async function search() {
      try {
        const response = await fetch('/api/study?'+query, {signal: controller.signal, cache: 'no-store'});
        const body = await response.json() as {students: Choice[]; hasMore: boolean; error?: string};
        if (!response.ok) throw new Error(body.error || 'Student search is unavailable.');
        if (!controller.signal.aborted) setResult({key, students: body.students, hasMore: body.hasMore});
      } catch (err) {
        if (!controller.signal.aborted) setResult({key, students: [], hasMore: false,
          error: err instanceof Error ? err.message : 'Unable to load students.'});
      }
    }
    void search();
    return () => controller.abort();
  }, [opened, key, query]);
  const current = result?.key === key ? result : null;
  return <div className="study-picker study-span">
    <label htmlFor={id}>Find students</label>
    <input type="search" id={id} autoComplete="off" placeholder="Search by name or admission number"
      value={q} onFocus={() => setOpened(true)} onClick={() => setOpened(true)}
      onChange={e => {setOpened(true); setQ(e.target.value); setPages([0]);}}/>
    {selected.length > 0 && <div className="study-selected" aria-label="Selected students">
      {selected.map(student => <button key={student.id} type="button" aria-label={'Remove '+student.name}
        onClick={() => onChange(selected.filter(s => s.id !== student.id))}>{student.name} ×</button>)}
    </div>}
    {opened && <div className="study-picker-results" aria-busy={!current}>
      {!current ? <p role="status">Loading students…</p> : current.error ?
        <div><p role="alert">{current.error}</p><button type="button" onClick={() => setReload(v => v+1)}>Try again</button></div>
        : <>
          {current.students.length === 0 && <p role="status">No students match this search.</p>}
          {current.students.map(student => <label className="study-check" key={student.id}>
            <input type="checkbox" checked={selected.some(s => s.id === student.id)}
              onChange={e => onChange(e.target.checked ? [...selected, student] : selected.filter(s => s.id !== student.id))}/>
            {student.name}
          </label>)}
          {(pages.length > 1 || current.hasMore) && <div className="study-pages">
            <button type="button" disabled={pages.length < 2} onClick={() => setPages(p => p.slice(0,-1))}>Previous</button>
            <span>Page {pages.length}</span>
            <button type="button" disabled={!current.hasMore || !current.students.length}
              onClick={() => setPages(p => [...p, offset+current.students.length])}>Next</button>
          </div>}
        </>}
    </div>}
  </div>;
}

export function StudyAssignForm({options, save, busy = false, worksheet, initialKind = 'homework'}:
  FormProps & {worksheet: Worksheet; initialKind?: 'homework' | 'assignment'}) {
  const {saving, error, run} = useFormSubmission();
  const {confirm} = useAppDialogs();
  const restricted = options.teacherScoped;
  const campuses = options.campuses.filter(c => (!worksheet.campus_id || c.id === worksheet.campus_id) &&
    (!restricted || options.teaching.some(t => t.campus_id === c.id)));
  const [campusId, setCampus] = useState(() => campuses.find(c => c.id === options.activeCampusId)?.id || campuses[0]?.id || '');
  const years = options.years.filter(y => !restricted || options.teaching.some(t => t.campus_id === campusId && t.academic_year_id === y.id));
  const [academicYearId, setYear] = useState(() => years.find(y => y.is_current)?.id || years[0]?.id || '');
  const [classId, setClass] = useState('');
  const [subjectId, setSubject] = useState('');
  const [sectionId, setSection] = useState('');
  const [target, setTarget] = useState('class');
  const [graded, setGraded] = useState(false);
  const [students, setStudents] = useState<Choice[]>([]);
  const request = useRef<{body: string; id: string} | null>(null);
  const scopes = options.teaching.filter(t => t.campus_id === campusId && t.academic_year_id === academicYearId);
  const classes = options.classes.filter(c => (!c.campus_id || c.campus_id === campusId) &&
    (!c.academic_year_id || c.academic_year_id === academicYearId) &&
    (!worksheet.grade_id || c.grade_level_id === worksheet.grade_id) &&
    (!restricted || scopes.some(t => t.class_id === c.id)));
  const classScopes = scopes.filter(t => t.class_id === classId);
  const subjects = options.subjects.filter(s => !restricted || classScopes.some(t => t.subject_id === s.id));
  const subjectScopes = classScopes.filter(t => t.subject_id === subjectId);
  const wholeClass = !restricted || subjectScopes.some(t => !t.section_id);
  const sections = options.sections.filter(s => s.campus_id === campusId && s.class_id === classId &&
    (wholeClass || subjectScopes.some(t => t.section_id === s.id)));
  const scopeReady = Boolean(campusId && academicYearId && classId && subjectId && (sectionId || wholeClass));
  const scope = new URLSearchParams({campusId, academicYearId, classId, subjectId, sectionId});
  function changeCampus(value: string) {
    const eligible = options.years.filter(y => !restricted || options.teaching.some(t => t.campus_id === value && t.academic_year_id === y.id));
    setCampus(value); setYear(eligible.find(y => y.is_current)?.id || eligible[0]?.id || '');
    setClass(''); setSubject(''); setSection(''); setStudents([]);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !scopeReady || (target === 'students' && !students.length)) return;
    const data = new FormData(event.currentTarget);
    const due = String(data.get('dueAt') || '');
    const payload = {worksheetId: worksheet.id, campusId, academicYearId, classId, sectionId, subjectId, target,
      studentIds: target === 'students' ? students.map(s => s.id) : [],
      kind: data.get('kind'), instructions: String(data.get('instructions') || '').trim(),
      dueAt: due ? new Date(due).toISOString() : null, maxPoints: graded ? Number(data.get('maxPoints')) : null};
    const body = JSON.stringify(payload);
    if (request.current?.body !== body) request.current = {body, id: crypto.randomUUID()};
    const requestId = request.current.id;
    void run(async () => {
      const group = sections.find(s => s.id === sectionId)?.name || classes.find(c => c.id === classId)?.name || 'this class';
      const recipients = target === 'class' ? group : students.length === 1 ? students[0].name : `${students.length} selected students`;
      if (await confirm(`Assign “${worksheet.title}” as ${payload.kind} to ${recipients}?`, {title: 'Assign worksheet', confirmLabel: 'Assign worksheet'})) {
        await save('/api/study/assign', {method: 'POST', headers: {'content-type': 'application/json'},
          body: JSON.stringify({...payload, requestId})});
      }
    });
  }
  return <form className="study-form" onSubmit={submit}>
    <fieldset className="study-fields" disabled={busy || saving}>
      <legend>Class and recipients</legend>
      <label>Campus<select required value={campusId} onChange={e => changeCampus(e.target.value)}>
        <option value="" disabled>Select campus</option>{campuses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label>Academic year<select required value={academicYearId} onChange={e => {
        setYear(e.target.value); setClass(''); setSubject(''); setSection(''); setStudents([]);
      }}><option value="" disabled>Select year</option>{years.map(y => <option key={y.id} value={y.id}>{y.name}</option>)}</select></label>
      <label>Class<select required value={classId} disabled={!academicYearId} onChange={e => {
        setClass(e.target.value); setSubject(''); setSection(''); setStudents([]);
      }}><option value="" disabled>Select class</option>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Subject<select required value={subjectId} disabled={!classId} onChange={e => {
        setSubject(e.target.value); setSection(''); setStudents([]);
      }}><option value="" disabled>Select subject</option>{subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label>Section<select value={sectionId} disabled={!subjectId} required={!wholeClass} onChange={e => {
        setSection(e.target.value); setStudents([]);
      }}><option value="" disabled={!wholeClass}>{wholeClass ? 'All sections' : 'Select assigned section'}</option>
        {sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <label>Assign to<select value={target} onChange={e => {setTarget(e.target.value); setStudents([]);}}>
        <option value="class">{sectionId ? 'Whole section' : 'Whole class'}</option>
        <option value="students">Selected students</option>
      </select></label>
      {target === 'students' && (scopeReady ? <StudentPicker key={scope.toString()} scope={scope} selected={students} onChange={setStudents}/> :
        <p className="study-hint study-span">Choose a class, subject and eligible section to find students.</p>)}
    </fieldset>
    <fieldset className="study-fields" disabled={busy || saving}>
      <legend>Assignment details</legend>
      <label>Type of work<select name="kind" defaultValue={initialKind}>
        <option value="homework">Homework</option><option value="assignment">Assignment</option>
      </select></label>
      <label>Due date and time (optional)<input type="datetime-local" name="dueAt"/></label>
      <label className="study-span">Instructions<textarea name="instructions" rows={3} maxLength={4000}/></label>
      <label className="study-check"><input type="checkbox" checked={graded} onChange={e => setGraded(e.target.checked)}/>Assign marks</label>
      {graded && <label>Maximum marks<input type="number" name="maxPoints" required min="0.5" max="10000" step="0.5"/></label>}
    </fieldset>
    {error && <p role="alert" className="study-message">{error}</p>}
    <div className="study-actions"><button type="submit" className="study-primary"
      disabled={busy || saving || !scopeReady || (target === 'students' && !students.length)}>
      {busy || saving ? 'Assigning…' : 'Assign worksheet'}
    </button></div>
  </form>;
}
