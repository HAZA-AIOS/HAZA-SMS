import type {D1Database} from '@cloudflare/workers-types';

export const ENQUIRY_TOPICS=[['tuition','Monthly tuition fees'],['admission_fee','Admission fee'],['annual_funds','Annual funds'],['courses','Courses and classes'],['admissions','Admission process'],['timings','School timings'],['contact','Office contact and location']] as const;
export type EnquiryAnswers=Partial<Record<(typeof ENQUIRY_TOPICS)[number][0],string>>;
type EnquiryResult={body:string;pause?:boolean;resume?:boolean;complaint?:{category:string;priority:'high'|'urgent'}};
const normalize=(text:string)=>text.toLocaleLowerCase().replace(/[^a-z0-9\u0600-\u06ff\s]/g,' ').replace(/\s+/g,' ').trim();
/** Rules classify text/captions only; allegations remain unverified for human review. */
function parentConcern(q:string,messageType:string):EnquiryResult|null{
 const urgent=/\b(hit|hitting|beaten|beating|beat|slap|slapped|abuse|abused|harass|harassment|bully|bullied|bullying|threat|threatened|unsafe|bleeding|injured|injury|maar|mara|maara|peeta|dhamki|zakhmi|lapata)\b|مارا|تشدد|دھمکی|ہراساں|لاپتہ|زخمی/.test(q)||/\b(child|son|daughter|bacha|bachay|beta|beti)\b.{0,30}\b(missing|gum)\b/.test(q);
 const concern=/\b(complain|complaint|concern|problem|issue|unhappy|worried|rude|misbehav|ignored|neglect|dirty|overcharg|incorrect|wrong|shikayat|shikayt|masla|maslay|pareshan|pareshani|badtameezi|bad behaviour)\w*\b|شکایت|مسئلہ|پریشان|بدتمیزی|توجہ نہیں/.test(q)||/\b(nahi|nahin|nhi|not)\b.{0,35}\b(samajh|understand|tawaj|attention|parha|teach|pick|arriv|saaf)\w*|\b(samajh|tawaj|attention)\w*.{0,25}\b(nahi|nahin|nhi|not)\b/.test(q);
 if(!urgent&&!concern&&!/\b(bus|van|transport)\b.{0,30}\b(late|delay|delayed)\b/.test(q))return null;
 const category=urgent?'child_safety':/fee|payment|charge|فیس/.test(q)?'fees':/bus|van|transport|driver|ٹرانسپورٹ/.test(q)?'transport':/homework|assignment|lesson|samajh|study|پڑھ|ہوم ورک/.test(q)?'learning':/teacher|staff|توجہ|استاد/.test(q)?'staff_conduct':/clean|dirty|toilet|صفائی/.test(q)?'facilities':'general';
 const urdu=/[\u0600-\u06ff]/.test(q),roman=/\b(mera|meri|mere|bachay|bache|bacha|beta|beti|shikayat|shikayt|masla|pareshan|nahi|nahin|nhi|mara|maara|dhamki)\b/.test(q);
 const body=urdu?'آپ کی شکایت موصول ہو گئی ہے۔ آپ کی پریشانی کا احساس ہے۔ اگر پہلے نہیں بتایا تو بچے کا نام، جماعت اور واقعے کی مختصر تفصیل لکھ دیں۔ مزید گفتگو کے لیے سکول کے عملے کا انتظار کریں۔':roman?'Aap ki shikayat mil gayi hai. Aap ki pareshani ka ehsaas hai. Agar pehle nahi bataya to bachay ka naam, class aur waqia ki mukhtasar tafseel likh dein. Mazeed guftagu ke liye school staff ka intezar karein.':'We have received your concern and understand this is upsetting. If not already included, please share your child’s name, class and a brief description of what happened. Please wait for school staff to continue this conversation.';
 const attachment=messageType!=='text'?(urdu?' آپ کی منسلک فائل بھی موصول ہو گئی ہے۔':roman?' Aap ki attachment bhi mil gayi hai.':' We have also received your attachment.'):'';
 const safety=urgent?(urdu?' اگر بچہ فوری خطرے میں ہے تو فوراً سکول دفتر اور مناسب مقامی ہنگامی مدد سے رابطہ کریں۔':roman?' Agar bacha foran khatray mein hai to school office aur munasib local emergency madad se foran rabta karein.':' If your child is in immediate danger, contact the school office and appropriate local emergency help now.'):'';
 return {body:body+attachment+safety,pause:true,complaint:{category,priority:urgent?'urgent':'high'}};
}
function homeworkApp(q:string):string{
 if(/[\u0600-\u06ff]/.test(q))return 'ہوم ورک اور اسائنمنٹ دیکھنے کے لیے براہِ کرم سکول کی وہ موبائل ایپ کھولیں جو آپ پہلے سے استعمال کر رہے ہیں۔ اپنے بچے کی جماعت منتخب کر کے ہوم ورک/اسائنمنٹ سیکشن دیکھیں۔ ایپ کھل نہ رہی ہو یا ہوم ورک نظر نہ آئے تو یہاں بتائیں یا STAFF لکھیں۔';
 if(/\b(mera|meri|mere|ka|ki|kya|bhej|bhejein|bata|aaj|kal|chahiye)\b/.test(q))return 'Homework aur assignments ke liye school ki woh mobile app check karein jo aap pehle se istemal kar rahe hain. Apne bachay ki class ka Homework/Assignments section kholein. App na khulay ya homework nazar na aaye to yahan batayein ya STAFF likhein.';
 return 'Please check homework and assignments in the school mobile app you already use. Open your child’s class and the Homework/Assignments section. If you cannot access the app or find the homework, tell us here or send STAFF.';
}
/** Append the menu once to every automatic response, including receipts and pause confirmations. */
export function enquiryAnswer(question:string,answers:EnquiryAnswers,messageType='text'):EnquiryResult{
 const result=answerContent(question,answers,messageType),navigation=menu();
 return {...result,body:result.body.includes(navigation)?result.body:`${result.body}\n\n${navigation}`};
}
function answerContent(question:string,answers:EnquiryAnswers,messageType='text'):EnquiryResult{
 const q=normalize(question);
 const handoff='A member of the school team needs to answer this enquiry. Please leave your question here or contact the school office.';
 if(/^(stop|unsubscribe|band|بند)$/.test(q))return {body:'Automatic enquiry replies are paused for this number. Send START to resume.',pause:true};
 const concern=parentConcern(q,messageType);if(concern)return concern;
 if(/\b(agent|human|staff|person|representative)\b|نمائندہ|عملے/.test(q))return {body:handoff,pause:true};
 const resume=/^(start|شروع)$/.test(q);
 if(q==='9')return {body:'Please describe your concern, including your child’s name and class if relevant. School staff will review the message. Do not share passwords or payment card details.'};
 if(/\b(app|login|password|sign in)\b|ایپ|پاس ورڈ/.test(q)&&/\b(not working|cannot|can t|forgot|unable|nahi|nahin|nhi|error|problem)\b|نہیں|بھول/.test(q))return {body:'Please do not share your password here. Describe the problem with the school mobile app you currently use and share your child’s name and class if not already included. Please wait for school staff to help.',pause:true};
 if(/\b(leave|absent|sick|ill|fever|chutti|chhutti|bukhar|bimar)\b|چھٹی|بخار|بیمار/.test(q))return {body:'Your message has been received. If not already included, please share your child’s name, class and the dates concerned. School staff will review it; leave or attendance changes are not confirmed by this automatic reply.',pause:true};
 if(/^(thanks|thank you|shukriya|شکریہ)$/.test(q))return {body:'You are welcome. Please use the menu below if you need school information.'};
 // Submission receipts do not select FAQ topics or pause subsequent enquiries.
 const academic=/\b(homework|assignment|assignments|home work)\b|ہوم ورک|اسائنمنٹ/.test(q);
 const isQuestion=/\b(what|when|where|how|which|why|can|could|please send|send me|tell|need|want|kya|kab|kaise|bhejein)\b|کیا|کب|کیسے|بتائیں|بھیجیں/.test(q)||question.includes('?')||question.includes('؟');
 const submission=/\b(submit|submitted|submitting|attached|attaching|completed|done|here is|here s|sending|sent)\b|جمع|منسلک|مکمل/.test(q);
 const media=['image','document','video','audio','sticker'].includes(messageType);
 if(q==='8'||(academic&&!submission&&!(media&&!isQuestion)))return {body:homeworkApp(q)};
 if((academic&&submission)||(media&&!isQuestion))return {body:academic?'Thank you. We have received your homework/assignment.':messageType==='image'?'Thank you. We have received your photo.':'Thank you. We have received your attachment.'};
 // Personal records never enter the public FAQ reply path.
 if(/\b(my|mera|meri|receipt|balance|result|attendance|homework|voucher|roll number)\b|میری|میرا|نتیجہ|حاضری|رسید/.test(q))return {body:handoff,pause:true};
 const selected=new Set<keyof EnquiryAnswers>();
 if(q==='1')selected.add('tuition');if(q==='2')selected.add('admission_fee');if(q==='3')selected.add('annual_funds');if(q==='4')selected.add('courses');if(q==='5')selected.add('admissions');if(q==='6')selected.add('timings');if(q==='7')selected.add('contact');
 if(/annual|yearly fund|سالانہ/.test(q))selected.add('annual_funds');
 if(/admission fee|admission charges|داخلہ فیس|داخلہ کی فیس/.test(q))selected.add('admission_fee');
 if(/tuition|monthly|ماہانہ/.test(q)||(/\bfees?\b|فیس/.test(q)&&!selected.size))selected.add('tuition');
 if(/course|class|grade|subject|curriculum|کورس|جماعت|کلاس|نصاب/.test(q))selected.add('courses');
 if(/admission|enrol|apply|داخلہ|ایڈمیشن/.test(q)&&!selected.has('admission_fee'))selected.add('admissions');
 if(/timing|school time|opening|وقت|اوقات/.test(q))selected.add('timings');
 if(/contact|address|location|map|directions|phone|office|رابطہ|پتہ|لوکیشن|نقشہ/.test(q))selected.add('contact');
 if(selected.size){const parts=[...selected].map(key=>answers[key]?.trim()?`${ENQUIRY_TOPICS.find(t=>t[0]===key)![1]}\n${answers[key]!.trim()}`:`${ENQUIRY_TOPICS.find(t=>t[0]===key)![1]}: Please ask the school office for the current approved information.`);const body=parts.join('\n\n');return {body:body.length<=3500?body:`Please ask about one topic at a time.\n\n${menu()}`};}
 if(resume||/^(hi|hello|salam|assalam.*|السلام.*|a o a|aoa|menu|help|info|information)$/.test(q))return {body:menu(),resume};
 return {body:handoff,pause:true};
}
function menu(){return 'School information menu — reply with a number or ask about:\n1. Monthly tuition fees\n2. Admission fee\n3. Annual funds\n4. Courses and classes\n5. Admission process\n6. School timings\n7. Office contact and location\n8. Homework — current school mobile app\n9. Share a concern or complaint\n\nSend STAFF for a person, STOP to pause replies, or START to resume. If replies are paused or staff handover is active, send START before selecting a menu option.';}

type Row=Record<string,any>;
type Context={DB:D1Database;WHATSAPP_ACCESS_TOKEN?:string;WHATSAPP_GRAPH_VERSION?:string};
/** At most one outbound attempt per authenticated inbound message. Uncertain sends are not retried automatically. */
export async function replyToGeneralEnquiry(env:Context,input:{organizationId:string;phoneNumberId:string;from:string;messageId:string;text:string;timestamp:number;messageType?:string},send:typeof fetch=fetch){
 const now=Date.now();if((!input.text.trim()&&!['image','document','video','audio','sticker'].includes(input.messageType||''))||input.text.length>2000||!/^[0-9]{7,20}$/.test(input.from)||!Number.isFinite(input.timestamp)||input.timestamp>now+60000||now-input.timestamp>=86400000)return;
 const settings=await env.DB.prepare('SELECT * FROM whatsapp_enquiry_settings WHERE organization_id=?1 AND enabled=1').bind(input.organizationId).first<Row>();
 const connection=await env.DB.prepare("SELECT id FROM whatsapp_connections WHERE organization_id=?1 AND phone_number_id=?2 AND status='connected'").bind(input.organizationId,input.phoneNumberId).first();
 if(!settings||!connection||!env.WHATSAPP_ACCESS_TOKEN||input.timestamp<Number(settings.updated_at))return;
 let answers:EnquiryAnswers;try{answers=JSON.parse(settings.answers_json);}catch{return;}
 const result=enquiryAnswer(input.text,answers,input.messageType),preference=await env.DB.prepare('SELECT paused,updated_at FROM whatsapp_enquiry_preferences WHERE organization_id=?1 AND phone_number=?2').bind(input.organizationId,input.from).first<Row>();
 // Flag concerns even during an existing pause or sender rate limit; never send extra notifications.
 if(result.complaint)await env.DB.batch([
  env.DB.prepare("UPDATE whatsapp_conversations SET status='open',priority=CASE WHEN priority='urgent' OR ?1='urgent' THEN 'urgent' ELSE 'high' END,updated_at=max(updated_at,?2) WHERE organization_id=?3 AND phone_number=?4").bind(result.complaint.priority,now,input.organizationId,input.from),
  env.DB.prepare("INSERT OR IGNORE INTO whatsapp_conversation_entries(id,organization_id,conversation_id,entry_type,body,created_at) SELECT ?1,?2,id,'system',?3,?4 FROM whatsapp_conversations WHERE organization_id=?2 AND phone_number=?5").bind(`complaint:${input.messageId}`,input.organizationId,`Unverified parent concern: ${result.complaint.category}; ${result.complaint.priority} priority. Staff review required.`,now,input.from)
 ]);
 if(preference?.paused&&!result.resume)return;
 if(result.resume&&preference&&input.timestamp<=Number(preference.updated_at))return;
 if(result.pause||result.resume)await env.DB.prepare('INSERT INTO whatsapp_enquiry_preferences(organization_id,phone_number,paused,updated_at) VALUES(?1,?2,?3,?4) ON CONFLICT(organization_id,phone_number) DO UPDATE SET paused=excluded.paused,updated_at=excluded.updated_at WHERE excluded.updated_at>updated_at OR (excluded.updated_at=updated_at AND excluded.paused=1)').bind(input.organizationId,input.from,result.pause?1:0,input.timestamp).run();
 const id=crypto.randomUUID(),claimed=await env.DB.prepare(`INSERT OR IGNORE INTO whatsapp_enquiry_replies(id,organization_id,inbound_message_id,phone_number,body,status,created_at,updated_at)
  SELECT ?1,?2,?3,?4,?5,'sending',?6,?6 WHERE (SELECT count(*) FROM whatsapp_enquiry_replies WHERE organization_id=?2 AND phone_number=?4 AND created_at>?7)<5`).bind(id,input.organizationId,input.messageId,input.from,result.body,now,now-300000).run();
 if(!claimed.meta.changes)return;
 let status='uncertain',metaId:string|null=null,error:string|null=null;
 try{const response=await send(`https://graph.facebook.com/${env.WHATSAPP_GRAPH_VERSION||'v23.0'}/${input.phoneNumberId}/messages`,{method:'POST',headers:{authorization:`Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,'content-type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:input.from,type:'text',context:{message_id:input.messageId},text:{preview_url:false,body:result.body}}),signal:AbortSignal.timeout(10000)});const body=await response.json() as Row;metaId=typeof body.messages?.[0]?.id==='string'?body.messages[0].id:null;status=response.ok&&metaId?'sent':'failed';error=status==='failed'?'Meta did not accept the enquiry reply. Check connection and delivery logs.':null;}catch{error='Delivery outcome is uncertain; review in Meta before retrying.';}
 const logId=crypto.randomUUID();await env.DB.batch([
  env.DB.prepare('UPDATE whatsapp_enquiry_replies SET status=?1,meta_message_id=?2,error_message=?3,updated_at=?4 WHERE id=?5').bind(status,metaId,error,Date.now(),id),
  env.DB.prepare("INSERT INTO whatsapp_message_logs(id,organization_id,direction,message_type,recipient_type,phone_number,meta_message_id,status,error_message,payload_json,sent_at,failed_at) VALUES(?1,?2,'outbound','general_enquiry','public',?3,?4,?5,?6,?7,?8,?9)").bind(logId,input.organizationId,input.from,metaId,status,error,JSON.stringify({inboundMessageId:input.messageId,source:'approved_faq'}),status==='sent'?now:null,status==='failed'?now:null),
  env.DB.prepare("INSERT INTO whatsapp_conversation_entries(id,organization_id,conversation_id,message_log_id,entry_type,body,meta_message_id,delivery_status) SELECT ?1,?2,id,?3,'outbound',?4,?5,?6 FROM whatsapp_conversations WHERE organization_id=?2 AND phone_number=?7").bind(crypto.randomUUID(),input.organizationId,logId,result.body,metaId,status,input.from)
 ]);
}
