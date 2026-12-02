export type SchoolAssistantContext = {
  name: string;
  abbreviation: string;
  tagline: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  campuses: Array<{ name: string; address?: string | null }>;
  news: Array<{ title: string; summary: string; location?: string | null; startsAt?: number | null }>;
  downloads: Array<{ title: string; description?: string | null; category?: string | null }>;
};

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ");
const includesAny = (value: string, terms: string[]) => terms.some(term => value.includes(term));

export function schoolKnowledge(context: SchoolAssistantContext): string {
  const campusText = context.campuses.map(campus => `${campus.name}${campus.address ? ` — ${campus.address}` : ""}`).join("\n") || "No campus details published.";
  const newsText = context.news.map(item => `${item.title}: ${item.summary}${item.location ? ` Location: ${item.location}.` : ""}${item.startsAt ? ` Date: ${new Date(item.startsAt).toISOString()}.` : ""}`).join("\n") || "No current news or events published.";
  const downloadsText = context.downloads.map(item => `${item.title}${item.category ? ` (${item.category})` : ""}: ${item.description || "Available in Public Downloads."}`).join("\n") || "No public downloads currently published.";
  return `
SCHOOL PROFILE
Name: ${context.name}
Urdu name: دی منٹور سکول
Abbreviation: ${context.abbreviation}
Motto/tagline: ${context.tagline}
Website: ${context.website}
Email: ${context.email}
Phone and WhatsApp: ${context.phone}
Main address: ${context.address}

SCHOOL MODEL
- Bag-free education; students carry only a light folder.
- Minimal homework, normally twice per week, with research-based learning.
- Classes: Reception 1 and Reception 2, then Grades 1 through 8.
- Subjects include English, Urdu, Mathematics, Science, Islamiyat, Waqfiyat Amma, Computer, Arabic and General Knowledge. Nazra Quran is taught daily.
- Curriculum includes UK English resources, California Mathematics, UK KS1–KS3 Science, Code Studio and responsible AI-supported learning.
- General timing is 9:00 AM–1:00 PM. Seasonal timings may apply; families should confirm current timings with the school.
- Friday and Saturday include revision, sports, reading and writing activities; Reception 1–2 are normally off on Saturday.
- Admissions can be started using the Enroll Now form on this website. The school reviews applications before enrollment.

CAMPUSES
${campusText}

LATEST PUBLISHED NEWS AND EVENTS
${newsText}

PUBLISHED DOWNLOADS
${downloadsText}`.trim();
}

export function fallbackSchoolAnswer(question: string, context: SchoolAssistantContext): string {
  const value = normalize(question);
  if (includesAny(value, ["admission", "admit", "apply", "enroll", "داخلہ", "ایڈمیشن"])) {
    return "You can apply through the ‘Enroll Now’ form on this page. Complete the child and guardian information and submit it for school review. For help, contact the school on WhatsApp at 0301 0763122.";
  }
  if (includesAny(value, ["class", "grade", "reception", "کلاس", "جماعت"])) {
    return "دی منٹور سکول offers Reception 1–2 and Grades 1–8. The programme builds strong foundations in languages, mathematics, science, faith, computing and responsible technology use.";
  }
  if (includesAny(value, ["time", "timing", "open", "hour", "وقت", "ٹائم"])) {
    return "General school timing is 9:00 AM–1:00 PM. Seasonal timings may apply, so please confirm the current schedule with the school on WhatsApp at 0301 0763122.";
  }
  if (includesAny(value, ["contact", "phone", "whatsapp", "email", "call", "رابطہ", "فون"])) {
    return `You can contact دی منٹور سکول at ${context.phone || "0301 0763122"}, email ${context.email || "thementorschool.info@gmail.com"}, or use the contact section on this page.`;
  }
  if (includesAny(value, ["address", "location", "campus", "where", "پتہ", "کیمپس"])) {
    const campuses = context.campuses.map(item => `${item.name}${item.address ? `: ${item.address}` : ""}`).join("; ");
    return campuses ? `Our campuses are: ${campuses}. You can also open the campus map in the Contact section.` : `The Main Campus is at ${context.address}. See the Contact section for the map.`;
  }
  if (includesAny(value, ["curriculum", "subject", "study", "course", "نصاب", "مضمون"])) {
    return "The curriculum includes UK English, California Mathematics, UK KS1–KS3 Science, Code Studio and core Pakistani and Islamic subjects. Nazra Quran is taught daily, with visual, practical and responsible AI-supported learning.";
  }
  if (includesAny(value, ["bag", "homework", "ai", "بستہ", "ہوم ورک"])) {
    return "The school follows a bag-free model: students carry only a light folder. Most learning is completed at school, while homework is normally limited to twice per week and focuses on purposeful research and practice.";
  }
  if (includesAny(value, ["news", "event", "latest", "announcement", "تقریب", "خبر"]) && context.news.length) {
    return `Latest published update: ${context.news[0].title} — ${context.news[0].summary}`;
  }
  if (includesAny(value, ["download", "form", "book", "notice", "ڈاؤن لوڈ"]) && context.downloads.length) {
    return `The Public Downloads section currently includes: ${context.downloads.slice(0, 5).map(item => item.title).join(", ")}.`;
  }
  if (includesAny(value, ["fee", "fees", "price", "cost", "فیس"])) {
    return "School tuition and admission charges can vary by class and session. Please contact admissions on WhatsApp at 0301 0763122 for the current fee information.";
  }
  return "I can help with public information about admissions, classes, curriculum, school timings, campuses, downloads and contact details. For a question requiring confirmation, please WhatsApp the school at 0301 0763122.";
}

export function extractResponseText(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const response = payload as { output_text?: unknown; output?: unknown };
  if (typeof response.output_text === "string" && response.output_text.trim()) return response.output_text.trim();
  if (!Array.isArray(response.output)) return null;
  const parts: string[] = [];
  for (const item of response.output) {
    if (!item || typeof item !== "object" || !Array.isArray((item as { content?: unknown }).content)) continue;
    for (const content of (item as { content: unknown[] }).content) {
      if (!content || typeof content !== "object") continue;
      const text = (content as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) parts.push(text.trim());
    }
  }
  return parts.length ? parts.join("\n") : null;
}
