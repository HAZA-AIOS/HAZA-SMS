'use client';
import {AssessmentDialog} from './QuestionControls';
import LessonPlanPrintPanel from './LessonPlanPrintPanel';
export default function LessonPlanPrintDialog({onClose}:{onClose:()=>void}){return <AssessmentDialog title="Print lesson plans" onClose={onClose}><LessonPlanPrintPanel/></AssessmentDialog>}
