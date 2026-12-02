import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const src=readFileSync(new URL("../app/HomeDashboardPanel.tsx",import.meta.url),"utf8");
test("all three student summary cards use the same selected-campus scope",()=>{
 const select=src.slice(src.indexOf("  const selectedCampusId"),src.indexOf("  const activeCampuses"));
 const scope=new Function("studentData",select+"\nreturn {activeStudents,applicants,archivedStudents};");
 const data={summary:{active:241,applicants:4,archived:170},campusSummary:[
  {campus_id:"hadi",active:82,applicants:0,archived:55},
  {campus_id:"main",active:159,applicants:4,archived:115}
 ]};
 assert.deepEqual(scope({...data,activeCampusId:"hadi"}),{activeStudents:82,applicants:0,archivedStudents:55});
 assert.equal(scope({...data,activeCampusId:"main"}).archivedStudents,115);
 assert.equal(scope(data).archivedStudents,170);
 const section=src.slice(src.indexOf('aria-label="Student enrolment by campus"'),src.indexOf('aria-label="Activity and security"'));
 for(const name of ["activeStudents","applicants","archivedStudents"]) assert.ok(section.includes("{"+name+"}</strong>"));
 assert.doesNotMatch(section,/studentData\?\.summary\.(applicants|archived)/);
});
