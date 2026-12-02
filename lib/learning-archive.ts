/** Active workspaces omit retained archives; the archive tab consumes the raw, scoped API responses. */
export type ArchiveRow = Record<string, unknown>;
const contentKeys = new Set(['frameworks','domains','objectives','mappings','alignments','units','lessons','resources','collections','activities','rubrics','banks','questions','assessments','portfolios','entries','skills','plans','items']);
export function isArchivedLearningRow(row: ArchiveRow) {
  return ['archived','deleted'].includes(String(row.status)) || row.review_status === 'archived';
}
export function activeLearningData<T extends object>(data: T): T {
  return Object.fromEntries(Object.entries(data).map(([key,value])=>[
    key,contentKeys.has(key)&&Array.isArray(value)?value.filter(row=>!isArchivedLearningRow(row)):value,
  ])) as T;
}
export const LEARNING_ARCHIVE_AREAS = [
  {key:'objectives',label:'Curriculum & objectives',url:'/api/learning/objectives',groups:{frameworks:'Framework',domains:'Domain / strand',objectives:'Learning objective'}},
  {key:'planning',label:'Units & lesson plans',url:'/api/learning/planning',groups:{units:'Teaching unit',lessons:'Lesson plan'}},
  {key:'resources',label:'Resource library',url:'/api/learning/resources',groups:{resources:'Resource',collections:'Collection'}},
  {key:'syllabus',label:'Syllabus coverage',url:'/api/syllabus?view=archived',groups:{items:'Syllabus topic'}},
  {key:'activities',label:'Learning activities',url:'/api/learning/activities',groups:{activities:'Learning activity'}},
  {key:'gradebook',label:'Rubrics & gradebook',url:'/api/learning/gradebook',groups:{rubrics:'Rubric'}},
  {key:'portfolios',label:'Student portfolios',url:'/api/learning/portfolios?view=archived',groups:{portfolios:'Student portfolio',entries:'Portfolio evidence',skills:'Portfolio skill'}},
  {key:'progress',label:'Progress & interventions',url:'/api/learning/progress',groups:{plans:'Intervention plan'}},
  {key:'assessments',label:'Question bank & assessments',url:'/api/learning/assessments',groups:{banks:'Question bank',questions:'Question',assessments:'Assessment'}},
] as const;
export function archivedLearningRows(data:Record<string,unknown>,groups:Record<string,string>) {
  return Object.entries(groups).flatMap(([key,kind])=>{
    const rows=data[key];
    return Array.isArray(rows)?rows.filter(isArchivedLearningRow).map((row:ArchiveRow)=>({...row,archiveKind:kind,archiveKey:`${key}:${row.id}`})):[];
  });
}
