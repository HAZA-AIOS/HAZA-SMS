import sqlite3,json,sys,pathlib
root=pathlib.Path(__file__).resolve().parents[2]
db=sqlite3.connect(':memory:');db.row_factory=sqlite3.Row
for migration in sorted((root/'drizzle').glob('[0-9][0-9][0-9][0-9]_*.sql')):
    try: db.executescript(migration.read_text())
    except Exception as e: raise RuntimeError(f'{migration.name}: {e}')
db.execute('PRAGMA foreign_keys=OFF')
def put(table,**fields):
    info=db.execute(f'PRAGMA table_info({table})').fetchall()
    for col in info:
        name,kind,required,default=col['name'],col['type'],col['notnull'],col['dflt_value']
        if name not in fields and required and default is None:
            fields[name]=0 if kind in ['integer','real'] else fields.get('id',table)+'_'+name
    db.execute(f'INSERT INTO {table} ({",".join(fields)}) VALUES ({",".join("?" for _ in fields)})',list(fields.values()))
for org in ['org-a','org-b']:put('organizations',id=org,name=org)
for campus,org in [('c1','org-a'),('c2','org-a'),('c3','org-b')]:put('campuses',id=campus,organization_id=org,name=campus)
for year in ['y1','y2']:put('academic_years',id=year,organization_id='org-a',name=year,starts_on='2026-01-01' if year=='y1' else '2025-01-01',ends_on='2026-12-31')
put('grade_levels',id='g1',organization_id='org-a',name='Grade 6')
for cl,cp,org in [('cl1','c1','org-a'),('cl2','c2','org-a'),('cl3','c3','org-b')]:put('classes',id=cl,campus_id=cp,organization_id=org,academic_year_id='y1',grade_level_id='g1',name=cl)
for se in ['s1','s2']:put('sections',id=se,organization_id='org-a',campus_id='c1',class_id='cl1',name=se)
for sub in ['science','math']:put('subjects',id=sub,organization_id='org-a',name=sub)
for st,sec,cp,cl,org in [('stu1','s1','c1','cl1','org-a'),('stu2','s2','c1','cl1','org-a'),('stu3',None,'c2','cl2','org-a'),('stu4',None,'c3','cl3','org-b'),('stu5',None,'c1','cl1','org-a')]:
    put('students',id=st,organization_id=org,home_campus_id=cp,first_name=st,admission_number=st)
    put('enrollments',id='en-'+st,organization_id=org,student_id=st,campus_id=cp,class_id=cl,section_id=sec,academic_year_id='y1')
put('teacher_subject_assignments',id='teach1',organization_id='org-a',staff_id='teacher',campus_id='c1',academic_year_id='y1',class_id='cl1',section_id='s1',subject_id='science')
# Class-wide activities: section scope must still restrict student rows.
for aid,sub,cp,cl,org,status,assigned in [('a1','science','c1','cl1','org-a','published','2026-10-01'),('a2','science','c1','cl1','org-a','published','2026-10-02'),('math','math','c1','cl1','org-a','published','2026-10-01'),('other-campus','science','c2','cl2','org-a','published','2026-10-01'),('other-org','science','c3','cl3','org-b','published','2026-10-01'),('future','science','c1','cl1','org-a','published','2027-01-01'),('draft','science','c1','cl1','org-a','draft','2026-10-01')]:
    put('assignments',id=aid,organization_id=org,campus_id=cp,class_id=cl,academic_year_id='y1',subject_id=sub,title=aid,assigned_on=assigned,status=status,due_at=1790899200000)
for attempt in [1,2]:put('assignment_submissions',id=f'sub-{attempt}',organization_id='org-a',assignment_id='a1',student_id='stu1',attempt_no=attempt,status='submitted',submitted_at=1790985600000)
put('assignment_submissions',id='draft-sub',organization_id='org-a',assignment_id='a2',student_id='stu1',status='draft',attempt_no=1)
put('lms_gradebook_entries',id='grade1',organization_id='org-a',assignment_id='a1',student_id='stu1',status='published',percentage=80,published_at=1790985600000)
put('lms_gradebook_entries',id='grade2',organization_id='org-a',assignment_id='a2',student_id='stu1',status='draft',percentage=20)
put('learning_objectives',id='obj1',organization_id='org-a',grade_level_id='g1',subject_id='science',title='Cell objective',code='CELL')
for aid in ['a1','a2']:put('assignment_objectives',organization_id='org-a',assignment_id=aid,objective_id='obj1')
put('lms_units',id='u1',organization_id='org-a',campus_id='c1',academic_year_id='y1',grade_level_id='g1',class_id='cl1',subject_id='science',code='U1',title='Unit')
for lid,status in [('l1','completed'),('l2','draft')]:put('lms_lesson_plans',id=lid,organization_id='org-a',unit_id='u1',title=lid,lesson_date='2026-10-01',learning_intention='Learn cells',status=status)
for sid,status in [('sy1','completed'),('sy2','in_progress')]:put('syllabus_items',id=sid,organization_id='org-a',campus_id='c1',academic_year_id='y1',class_id='cl1',subject_id='science',title=sid,coverage_status=status,planned_start='2026-10-01',planned_end='2026-10-02')
put('student_portfolios',id='pf1',organization_id='org-a',student_id='stu1',academic_year_id='y1',title='Portfolio')
for eid,sub,owner in [('ev1','science','teacher-user'),('ev2','math','another-user'),('ev3',None,'another-user'),('ev4',None,'teacher-user')]:put('portfolio_entries',id=eid,organization_id='org-a',portfolio_id='pf1',title=eid,subject_id=sub,created_by=owner,status='published',evidence_date='2026-10-02',reviewed_at=1790985600000)
for pid,sub in [('plan1','science'),('plan2','math')]:put('lms_intervention_plans',id=pid,organization_id='org-a',student_id='stu1',academic_year_id='y1',subject_id=sub,title=pid,concern='Example',goal='Example goal',strategy='Example strategy',review_date='2026-10-01',start_date='2026-10-01',status='active')
put('lms_intervention_updates',id='update1',organization_id='org-a',intervention_id='plan1',update_date='2026-10-02',note='Example progress')
output={}
for name,q in json.load(sys.stdin).items():
    try:output[name]=[dict(row) for row in db.execute(q['sql'],q['values'])]
    except Exception as e:raise RuntimeError(f'{name}: {e}')
print(json.dumps(output))
