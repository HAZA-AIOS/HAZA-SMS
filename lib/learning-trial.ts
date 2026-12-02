import type {D1Database} from '@cloudflare/workers-types';
import {derivePassword} from './managed-auth';
import {reconcileBadges} from './badge-achievements';
import {issueCertificate} from './lms-certificates';
export async function trialIds(org:string){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(org));
 const prefix='demo-'+Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,16)+'-';
 return (key:string)=>prefix+key;
}
export async function trialStatus(db:D1Database,org:string){
 const id=await trialIds(org),row=await db.prepare('SELECT id,name FROM classes WHERE organization_id=?1 AND id=?2').bind(org,id('class')).first();
 const accounts=row?(await db.prepare("SELECT username,account_type FROM managed_accounts WHERE organization_id=?1 AND user_id IN (?2,?3,?4)").bind(org,id('teacher-user'),id('student-user'),id('parent-user')).all()).results:[];
 return {active:!!row,academicYearId:id('year'),classId:id('class'),subjectId:id('subject'),studentId:id('student'),pathwayId:id('path'),accounts};
}
/** Only called after organization-wide authorization. Rows are inserted atomically; no existing row is overwritten. */
export async function createLearningTrial(db:D1Database,org:string,actor:string,campus:string,roles:Record<string,string>,includeAccounts=true){
 const expectedSalts=new Map<string,string>();
 const id=await trialIds(org),now=Date.now(),day=new Date(now).toISOString().slice(0,10),year=day.slice(0,4),statements:ReturnType<D1Database['prepare']>[]=[],credentials:{username:string;temporaryPassword:string;role:string}[]=[];
 function add(table:string,key:string,fields:Record<string,unknown>){const row={id:id(key),organization_id:org,...fields},cols=Object.keys(row);statements.push(db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_,i)=>'?'+(i+1)).join(',')})`).bind(...Object.values(row)));}
 function link(table:string,row:Record<string,unknown>){const cols=Object.keys(row);statements.push(db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_,i)=>'?'+(i+1)).join(',')})`).bind(...Object.values(row)));}
 add('academic_years','year',{name:'DEMO · LMS acceptance '+year,starts_on:year+'-01-01',ends_on:year+'-12-31',status:'active',is_current:0});
 add('grade_levels','grade',{name:'DEMO · Grade 6',code:'DEMO-LMS-G6',stage:'middle'});
 add('classes','class',{campus_id:campus,academic_year_id:id('year'),grade_level_id:id('grade'),name:'DEMO · Learning trial',code:'DEMO-LMS-CLASS'});
 add('sections','section',{campus_id:campus,class_id:id('class'),name:'DEMO · A',code:'DEMO-LMS-A'});
 add('subjects','subject',{name:'DEMO · Mathematics',code:'DEMO-LMS-MATH'});
 add('staff','teacher',{campus_id:campus,employee_number:'DEMO-LMS-TEACHER',first_name:'DEMO',last_name:'Teacher',phone:'DEMO-NO-CONTACT',designation:'Fictional learning trial',joined_on:day,created_by:actor,profile_notes:'Fictional acceptance record. No payroll or messaging.'});
 add('students','student',{home_campus_id:campus,admission_number:'DEMO-LMS-STUDENT',first_name:'DEMO',last_name:'Learner',profile_notes:'Fictional learning acceptance record.'});
 add('guardians','parent',{first_name:'DEMO',last_name:'Parent',primary_phone:'DEMO-NO-CONTACT',communication_opt_in:0});
 link('student_guardians',{student_id:id('student'),guardian_id:id('parent'),relationship:'Fictional parent',receives_academic:1,receives_financial:0});
 add('enrollments','enrollment',{student_id:id('student'),academic_year_id:id('year'),campus_id:campus,class_id:id('class'),section_id:id('section')});
 for(const role of includeAccounts?['teacher','student','parent']:[]){
  const user=id(role+'-user'),username='demo-lms-'+role;
  if(!await db.prepare('SELECT id FROM managed_accounts WHERE organization_id=?1 AND user_id=?2').bind(org,user).first()){
   if(await db.prepare('SELECT id FROM managed_accounts WHERE organization_id=?1 AND username=?2').bind(org,username).first())throw Error('A trial username is already in use. No records were changed.');
   const bytes=crypto.getRandomValues(new Uint8Array(18)),temporaryPassword='T!'+Array.from(bytes).map(x=>x.toString(16).padStart(2,'0')).join('');
   const password=await derivePassword(temporaryPassword);
   link('users',{id:user,email:user+'@managed.haza-sms.invalid',display_name:'DEMO · '+role,status:'active'});
   add('organization_memberships',role+'-membership',{user_id:user,status:'active',joined_at:now});
   link('membership_roles',{membership_id:id(role+'-membership'),role_id:roles[role],campus_id:campus,assigned_by:actor});
   link('campus_memberships',{membership_id:id(role+'-membership'),campus_id:campus});
   add('managed_accounts',role+'-account',{user_id:user,username,account_type:role==='teacher'?'staff':role,student_id:role==='student'?id('student'):null,guardian_id:role==='parent'?id('parent'):null,staff_id:role==='teacher'?id('teacher'):null,password_hash:password.hash,password_salt:password.salt,password_iterations:password.iterations,must_change_password:1,created_by:actor});
   expectedSalts.set(username,password.salt);credentials.push({role,username,temporaryPassword});
  }
 }
 add('teacher_subject_assignments','teaching',{academic_year_id:id('year'),campus_id:campus,staff_id:id('teacher'),subject_id:id('subject'),class_id:id('class'),assigned_by:actor});
 add('curriculum_frameworks','framework',{name:'DEMO · Numeracy framework',code:'DEMO-LMS',description:'Fictional acceptance curriculum',created_by:actor});
 add('curriculum_domains','domain',{framework_id:id('framework'),subject_id:id('subject'),code:'DEMO-NUM',name:'DEMO · Number sense',created_by:actor});
 add('learning_objectives','objective',{framework_id:id('framework'),domain_id:id('domain'),grade_level_id:id('grade'),subject_id:id('subject'),code:'DEMO-ADD',title:'DEMO · Explain addition using number models',success_criteria:'Add two whole numbers and explain the method.',status:'approved',created_by:actor,approved_by:actor,approved_at:now});
 add('lms_units','unit',{campus_id:campus,academic_year_id:id('year'),grade_level_id:id('grade'),class_id:id('class'),subject_id:id('subject'),code:'DEMO-U1',title:'DEMO · Building number confidence',description:'Fictional planning example',status:'approved',created_by:actor,reviewed_by:actor,reviewed_at:now});
 add('lms_unit_objectives','unit-objective',{unit_id:id('unit'),objective_id:id('objective')});
 add('lms_lesson_plans','lesson',{unit_id:id('unit'),teacher_staff_id:id('teacher'),title:'DEMO · Addition with counters',lesson_date:day,learning_intention:'Represent and explain 2 + 2.',starter_activity:'Count four counters.',guided_practice:'Pair two groups of two.',independent_practice:'Draw your own addition model.',assessment_strategy:'Explain why the answer is four.',status:'approved',created_by:actor});
 add('lms_lesson_objectives','lesson-objective',{lesson_plan_id:id('lesson'),objective_id:id('objective')});
 add('learning_resources','resource',{campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),title:'DEMO · Addition reading card',description:'Use four counters. Split them into two equal groups. Put them together: 2 + 2 = 4. Explain your model in one sentence.',resource_type:'text',audience:'all',status:'published',review_status:'approved',published_at:now,created_by:actor});
 add('learning_resources','ai-sample',{campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),title:'DEMO · Teaching draft example (manually authored)',description:'Sample AI-editor material, manually authored; no provider call was made. Starter: count counters. Practice: model 2 + 2. Exit question: explain the answer. Review before publication.',resource_type:'text',status:'draft',created_by:actor});
 add('syllabus_items','syllabus',{campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),title:'DEMO · Addition models',coverage_status:'in_progress',coverage_notes:'Fictional trial: counters introduced.',planned_start:day,planned_end:day,created_by:actor});
 for(const [key,status] of [['activity','returned'],['practice','submitted']] as const){
  add('assignments',key,{campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),title:'DEMO · '+(key==='activity'?'Draw an addition model':'Explain a number pattern'),instructions:'Fictional trial: draw two groups of two and explain the total.',assigned_on:day,due_at:now+7*86400000,max_points:10,status:'published',published_at:now,created_by:actor});
  link('assignment_objectives',{organization_id:org,assignment_id:id(key),objective_id:id('objective')});
  add('assignment_submissions',key+'-submission',{assignment_id:id(key),student_id:id('student'),student_note:'DEMO · Two groups of two make four.',status,submitted_at:now,score:status==='returned'?8:null,teacher_feedback:status==='returned'?'DEMO · Correct model. Add a sentence explaining the total.':null,feedback_by:status==='returned'?actor:null,feedback_at:status==='returned'?now:null,returned_at:status==='returned'?now:null});
 }
 add('lms_rubrics','rubric',{title:'DEMO · Model and explain',subject_id:id('subject'),grade_level_id:id('grade'),total_points:10,created_by:actor});
 add('lms_rubric_criteria','criterion',{rubric_id:id('rubric'),title:'DEMO · Model accuracy',max_points:10,weight_percent:100});
 add('lms_rubric_levels','rubric-level',{criterion_id:id('criterion'),label:'DEMO · Secure',percent_value:80});
 link('assignment_rubrics',{organization_id:org,assignment_id:id('activity'),rubric_id:id('rubric'),assigned_by:actor});
 add('submission_rubric_scores','rubric-score',{submission_id:id('activity-submission'),criterion_id:id('criterion'),score:8,feedback:'DEMO · Accurate model',scored_by:actor});
 add('lms_gradebook_entries','gradebook',{assignment_id:id('activity'),student_id:id('student'),submission_id:id('activity-submission'),raw_score:8,percentage:80,letter_grade:'B',status:'published',graded_by:actor,graded_at:now,published_at:now});
 add('student_portfolios','portfolio',{student_id:id('student'),academic_year_id:id('year'),title:'DEMO · My numeracy portfolio',introduction:'Fictional learning evidence',goals:'Explain my mathematical thinking.',visibility:'guardians',status:'published',created_by:actor,approved_by:actor,approved_at:now,published_at:now});
 add('portfolio_entries','portfolio-entry',{portfolio_id:id('portfolio'),title:'DEMO · My addition model',description:'Two groups of two counters.',reflection:'I can explain why 2 + 2 = 4.',subject_id:id('subject'),assignment_id:id('activity'),submission_id:id('activity-submission'),gradebook_entry_id:id('gradebook'),visibility:'guardians',status:'approved',created_by:actor,reviewed_by:actor,reviewed_at:now});
 add('portfolio_skills','skill',{portfolio_id:id('portfolio'),skill_name:'DEMO · Mathematical explanation',current_level:'developing',target_level:'secure',created_by:actor});
 add('lms_intervention_plans','intervention',{student_id:id('student'),academic_year_id:id('year'),subject_id:id('subject'),title:'DEMO · Confidence check-in',concern:'Fictional learner needs practice explaining methods.',goal:'Explain two number models independently.',strategy:'Five-minute counters practice with teacher.',status:'active',start_date:day,review_date:new Date(now+7*86400000).toISOString().slice(0,10),owner_user_id:actor,created_by:actor});
 add('lms_intervention_updates','intervention-update',{intervention_id:id('intervention'),update_date:day,note:'DEMO · Explained one model with a prompt.',progress_rating:'improving',visible_to_guardian:1,created_by:actor});
 add('lms_question_banks','bank',{title:'DEMO · Number challenge bank',subject_id:id('subject'),grade_level_id:id('grade'),created_by:actor});
 add('lms_questions','question',{bank_id:id('bank'),question_type:'short_answer',prompt:'DEMO · What is 2 + 2?',correct_answer:'4',points:2,metadata_json:JSON.stringify({topic:'Addition'}),created_by:actor});
 add('lms_questions','essay',{bank_id:id('bank'),question_type:'essay',prompt:'DEMO · Explain an addition model.',points:3,metadata_json:JSON.stringify({topic:'Addition'}),created_by:actor});
 // An unrestricted fictional practice test remains available even after the seeded mastery levels are completed.
 const practiceConfig={id:id('open-practice'),title:'DEMO · Try a test — Addition',selection_mode:'manual',shuffle_questions:0,runner_enabled:1,timing_json:'{}',timer_mode:'none',duration_minutes:10,pass_mark:60,max_attempts:0,assessment_type:'practice'};
 const practiceQuestion={id:id('question'),bank_id:id('bank'),organization_id:org,question_type:'short_answer',prompt:'🧮 DEMO · What is 2 + 2?',correct_answer:'4',points:2,awarded_points:2,difficulty:'easy',status:'active',review_status:'published',response_spec_json:'{}',metadata_json:JSON.stringify({topic:'Addition',language:'en'}),options:[]};
 add('lms_assessments','open-practice',{...practiceConfig,campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),instructions:'🌟 Choose Start, open the question, enter an answer, then save and submit. Fictional practice only.',status:'published',show_result:1,published_version:1,created_by:actor});
 add('lms_assessment_versions','open-practice-v1',{assessment_id:id('open-practice'),version_no:1,snapshot_json:JSON.stringify({config:practiceConfig,questions:[practiceQuestion],blueprint:[]}),created_by:actor});
 link('lms_assessment_questions',{organization_id:org,assessment_id:id('open-practice'),question_id:id('question'),sort_order:1});
 const policy={version:1,levels:Array.from({length:5},(_,i)=>({level:i+1,label:'DEMO · Level '+(i+1),requiredTopics:['Addition'],minimumTopicPercent:70,minimumQuestionsPerTopic:1,cooldownHours:0}))};
 add('lms_mastery_pathways','path',{campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),policy_json:JSON.stringify(policy),created_by:actor,created_at:now});
 for(let level=1;level<=5;level++){
  add('lms_assessments','level'+level,{campus_id:campus,academic_year_id:id('year'),class_id:id('class'),subject_id:id('subject'),title:'DEMO · Addition level '+level,instructions:'Fictional mastery demonstration.',assessment_type:'level_challenge',timer_mode:'question',runner_enabled:1,max_attempts:3,duration_minutes:10,pass_mark:70,status:'published',show_result:1,published_version:1,created_by:actor});
  const question={id:id('question'),bank_id:id('bank'),organization_id:org,question_type:'short_answer',prompt:'DEMO · What is 2 + 2?',correct_answer:'4',points:2,awarded_points:2,difficulty:'easy',status:'active',review_status:'published',response_spec_json:'{}',metadata_json:JSON.stringify({topic:'Addition'}),options:[]};
  add('lms_assessment_versions','version'+level,{assessment_id:id('level'+level),version_no:1,snapshot_json:JSON.stringify({config:{id:id('level'+level),title:'DEMO · Addition level '+level,selection_mode:'manual',shuffle_questions:0,runner_enabled:1,timing_json:'{}',timer_mode:'question',duration_minutes:10,pass_mark:70,max_attempts:3,assessment_type:'level_challenge'},questions:[question],blueprint:[]}),created_by:actor});
  link('lms_assessment_questions' ,{organization_id:org,assessment_id:id('level'+level),question_id:id('question'),sort_order:1});
  link('lms_mastery_pathway_assessments',{organization_id:org,pathway_id:id('path'),assessment_id:id('level'+level),level,published_version:1});
  const at=now-(6-level)*60000;
  add('lms_assessment_attempts','attempt'+level,{assessment_id:id('level'+level),student_id:id('student'),status:'graded',started_at:at,submitted_at:at+1000,auto_score:2,total_score:2,percentage:100,state_version:1,snapshot_json:JSON.stringify({legacy:false,assessment:{id:id('level'+level),title:'DEMO · Addition level '+level,pass_mark:70},questions:[{id:id('question'),question_type:'short_answer',prompt:'DEMO · What is 2 + 2?',correct_answer:'4',awarded_points:2,metadata_json:JSON.stringify({topic:'Addition'})}]})});
  add('lms_assessment_responses','response'+level,{attempt_id:id('attempt'+level),question_id:id('question'),answer_text:'4',auto_score:2,is_correct:1});
  link('lms_mastery_finalizations',{organization_id:org,attempt_id:id('attempt'+level),attempt_version:1,finalized_by:actor,finalized_at:at+2000});
 }
 add('audit_logs','seed-audit',{campus_id:campus,actor_user_id:actor,action:'learning.trial.create',entity_type:'fictional_learning_trial',entity_id:id('class'),outcome:'success',metadata_json:JSON.stringify({fictional:true,version:1,seededCompletedEvidence:true,externalMessages:false})});
 await db.batch(statements);
 await reconcileBadges(db,org,id('path'),id('student'),actor);
 const certificate=await issueCertificate(db,org,id('path'),id('student'),actor);
 const delivered=[];for(const c of credentials){const saved=await db.prepare('SELECT password_salt FROM managed_accounts WHERE organization_id=?1 AND username=?2').bind(org,c.username).first<{password_salt:string}>();if(saved?.password_salt===expectedSalts.get(c.username))delivered.push(c);}
 return {...await trialStatus(db,org),credentials:delivered,certificate};
}
