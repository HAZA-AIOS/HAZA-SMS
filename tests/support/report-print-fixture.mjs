import {load,read} from './assessment-fixture.mjs';
export const layout=load(read('lib/report-layout.ts'));
export const identity=load(read('lib/report-identity.ts'),{'./institution-profile':load(read('lib/institution-profile.ts'))});
export const register=load(read('lib/register-report.ts'),{'./report-layout':layout,'./report-identity':identity});
export const printDesign=load(read('lib/report-print-design.ts'),{'./report-layout':layout});
export const printStorage=load(read('lib/report-print-storage.ts'),{'./report-print-design':printDesign});
export const reportDeps=prefix=>({[prefix+'report-print-design']:printDesign,[prefix+'report-print-storage']:printStorage,[prefix+'report-layout']:layout,[prefix+'report-identity']:identity,[prefix+'register-report']:register});
export const sampleIdentity={school:'Example School',campus:'Example Campus',date:'03 Dec 2026',logo:'/api/configuration/branding?fileId=test-logo',address:'',email:'campus@test.invalid',website:'',phone:'',currency:'PKR'};
export const request=new Request('https://school.test/report?format=print');
