import type {EnquiryAnswers} from './whatsapp-enquiries';
type Profile={name?:string|null;phone?:string|null;email?:string|null;address?:string|null;website?:string|null};
/** Public-profile suggestions only. Unknown monetary values are never inferred from private bills or old averages. */
export function schoolEnquiryDrafts(profile:Profile):EnquiryAnswers{
 const name=(profile.name||'The school').trim().slice(0,160),mentor=['the mentor school','دی منٹور سکول'].includes(name.toLocaleLowerCase());
 const phone=(profile.phone||(mentor?'0301-0763122':'')).trim().slice(0,100),email=(profile.email||(mentor?'thementorschool.info@gmail.com':'')).trim().slice(0,150),address=(profile.address||(mentor?'1 KM, Chak No. 557/E.B Road, Adda Machiwal, Vehari, Punjab, Pakistan':'')).trim().slice(0,400);
 let website=(profile.website||(mentor?'https://thementorschools.com':'')).trim().slice(0,250);if(website&&!/^[a-z]+:/i.test(website))website='https://'+website;if(website&&!/^https?:\/\//i.test(website))website='';
 const office=phone?`Please contact the admissions office at ${phone}.`:'Please ask the school admissions office here for confirmation.';
 return {
  tuition:`Tuition fees depend on the child's class and the current academic session. Please tell us the required class so the school office can confirm the current fee. ${office}\n\nماہانہ فیس جماعت اور موجودہ تعلیمی سیشن کے مطابق تصدیق کی جائے گی۔ براہِ کرم مطلوبہ جماعت بتائیں۔`,
  admission_fee:`The current admission fee must be confirmed by the admissions office for the child's class and session. We will not quote an unconfirmed amount. ${office}\n\nداخلہ فیس کی موجودہ رقم متعلقہ جماعت اور سیشن کے لیے داخلہ دفتر سے تصدیق کریں۔`,
  annual_funds:`Please confirm the current annual fund and any other applicable annual charges with the school office before making payment. ${office}\n\nسالانہ فنڈ اور دیگر قابلِ اطلاق سالانہ اخراجات کی موجودہ رقم سکول دفتر سے تصدیق کریں۔`,
  courses:mentor?'دی منٹور سکول follows a bag-free learning model. The published school information lists Reception 1–2 and Grades 1–8, with English, Urdu, Mathematics, Science, Islamiat, general knowledge, Computer/ICT, Arabic and daily Nazra Quran. Please confirm class availability with admissions.\n\nدی منٹور سکول میں عملی اور بیگ فری تعلیم دی جاتی ہے۔ مطلوبہ جماعت میں داخلے اور نشستوں کی دستیابی کے لیے دفتر سے رابطہ کریں۔':`Please tell us the class or course you are interested in. ${office}`,
  admissions:`For admission to ${name}, please share the class you are interested in. ${mentor&&website?`You can start an application through the Enroll Now form at ${website}. `:''}The school reviews applications and confirms availability and next steps. ${office}\n\nداخلے کے لیے مطلوبہ جماعت بتائیں۔ سکول درخواست کا جائزہ لے کر نشست کی دستیابی اور اگلے مراحل کی تصدیق کرے گا۔`,
  timings:mentor?`The published general school timing is 9:00 AM–1:00 PM. Seasonal timings and class-specific arrangements may change; please confirm the current schedule with the office. ${office}\n\nعمومی اوقات صبح 9 بجے سے دوپہر 1 بجے تک ہیں۔ موجودہ موسمی اور جماعت کے اوقات دفتر سے تصدیق کریں۔`:`Please confirm the current class and campus timings with the school office. ${office}`,
  contact:[mentor?'دی منٹور سکول':name,phone?`Phone / WhatsApp: ${phone}`:'',email?`Email: ${email}`:'',website?`Website: ${website}`:'',address?`Address: ${address}`:'','For a staff member, send STAFF. / عملے سے بات کرنے کے لیے STAFF لکھیں۔'].filter(Boolean).join('\n')
 };
}
