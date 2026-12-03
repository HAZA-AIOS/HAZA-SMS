export const templateCategories = [
  "Student certificates",
  "Awards and appreciation",
  "Results and progress",
  "Employee letters",
  "Parent and student letters",
  "Blank forms",
  "Administrative documents",
  "Custom templates",
];
export type DesignField = {
  id: string;
  key: string;
  label: string;
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  align: "left" | "center" | "right";
  bold: boolean;
};
export type TemplateDesign = {
  title: string;
  category: string;
  audience: "student" | "staff" | "general";
  orientation: "portrait" | "landscape";
  language: "en" | "ur";
  body: string;
  fields: DesignField[];
  header: "school" | "artwork" | "plain";
  signatures: string[];
  background?: string;
  source?: string;
  sourceName?: string;
  sourceType?: string;
  customFields: string[];
  prefix: string;
  margin?: number;
  fontFamily?: string;
  bodyFontSize?: number;
};
export const documentFields = [
  ["school", "School name"],
  ["campus", "Campus"],
  ["address", "Campus address"],
  ["email", "Campus email"],
  ["phone", "Campus phone"],
  ["website", "Campus website"],
  ["name", "Recipient name"],
  ["number", "Admission / employee no."],
  ["guardian", "Guardian name"],
  ["dob", "Date of birth"],
  ["dob_words", "Date of birth in words"],
  ["admitted", "Admission date"],
  ["joined", "Joining date"],
  ["left", "Leaving / completion date"],
  ["class", "Class"],
  ["section", "Section"],
  ["year", "Academic year"],
  ["designation", "Designation"],
  ["department", "Department"],
  ["issue_date", "Issue date"],
  ["serial", "Document serial"],
  ["award", "Award / position"],
  ["reason", "Reason"],
  ["remarks", "Remarks"],
  ["logo", "School logo"],
  ["photo", "Recipient photograph"],
  ["results", "Published marks table"],
  ["maximum_marks", "Overall maximum marks"],
  ["obtained_marks", "Overall obtained marks"],
  ["percentage", "Overall percentage"],
  ["award_first", "First position image"],
  ["award_second", "Second position image"],
  ["award_third", "Third position image"],
  ["administrator_signature", "Administrator signature"],
  ["principal_signature", "Principal signature"],
  ["director_signature", "Director signature"],
  ["accounts_signature", "Accountant signature"],
  ["official_stamp", "Official stamp"],
] as const;
export const signatureFields = [
  "administrator_signature",
  "principal_signature",
  "director_signature",
  "accounts_signature",
  "official_stamp",
  "vice_principal_signature",
  "section_head_signature",
  "exam_controller_signature",
];
const catalog: Array<[string, string, TemplateDesign["audience"], string[]]> = [
  [
    "Student certificates",
    "student",
    "student",
    [
      "School leaving / transfer certificate",
      "Character certificate",
      "Enrollment verification certificate",
      "Course completion certificate",
      "Graduation certificate",
      "Attendance certificate",
    ],
  ],
  [
    "Awards and appreciation",
    "award",
    "student",
    [
      "First position certificate",
      "Second position certificate",
      "Third position certificate",
      "Student of the year",
      "Achievement certificate",
      "Participation certificate",
      "Sports achievement certificate",
    ],
  ],
  [
    "Awards and appreciation",
    "staff-award",
    "staff",
    ["Teacher appreciation certificate", "Employee of the year"],
  ],
  [
    "Results and progress",
    "result",
    "student",
    [
      "Term result card",
      "Annual result card",
      "Progress report",
      "Subject assessment report",
    ],
  ],
  [
    "Employee letters",
    "employee",
    "staff",
    [
      "Appointment letter",
      "Joining confirmation",
      "Employment verification letter",
      "Experience letter",
      "Relieving letter",
      "Recommendation letter",
      "Promotion letter",
      "Salary certificate",
    ],
  ],
  [
    "Parent and student letters",
    "parent",
    "student",
    [
      "Admission offer",
      "Welcome letter",
      "Parent meeting invitation",
      "Attendance concern letter",
      "Academic progress letter",
      "Fee reminder",
      "Scholarship / concession approval",
    ],
  ],
  [
    "Blank forms",
    "form",
    "general",
    [
      "Admission form",
      "Employee application form",
      "Leave application",
      "Withdrawal request",
      "Trip consent form",
      "Medical information form",
      "Emergency contacts form",
      "Pickup authorization",
      "Document checklist",
    ],
  ],
  [
    "Administrative documents",
    "office",
    "general",
    [
      "Official letterhead",
      "General letter",
      "Circular",
      "Notice",
      "No-dues / clearance certificate",
      "Acknowledgment",
    ],
  ],
];
function wording(title: string, kind: string) {
  if (kind === "form")
    return title === "Admission form"
      ? "Student name {{name}}\nDate of birth {{dob}}\nGuardian name {{guardian}}\nClass requested {{class}}\nContact number ____________________\nAddress ____________________\nPrevious school ____________________\nGuardian signature ____________________"
      : "Name ____________________\nDate ____________________\nClass / designation ____________________\nDetails ____________________\n____________________\nSignature ____________________";
  if (kind === "result")
    return "Student {{name}}\nAdmission no. {{number}}\nClass {{class}} · {{section}}\nAcademic year {{year}}\n{{remarks}}";
  if (kind === "award" || kind === "staff-award")
    return "Presented to {{name}}\n{{award}}\n{{remarks}}\nIssued on {{issue_date}}";
  if (title === "Experience letter")
    return "This is to certify that {{name}}, employee no. {{number}}, served as {{designation}} in {{department}} from {{joined}} to {{left}}.\n{{remarks}}";
  if (title === "School leaving / transfer certificate")
    return "This is to certify that {{name}}, admission no. {{number}}, was admitted on {{admitted}}.\nGuardian {{guardian}}\nDate of birth {{dob}} ({{dob_words}})\nLast recorded class {{class}} · {{section}}\nDate of leaving {{left}}\nReason {{reason}}\n{{remarks}}";
  if (title === "Character certificate")
    return "This certificate is issued to {{name}}, admission no. {{number}}, of {{class}}.\nConduct assessment {{remarks}}\nIssued on {{issue_date}}";
  if (kind === "employee")
    return "Employee {{name}}\nEmployee no. {{number}}\nDesignation {{designation}}\nDepartment {{department}}\nJoining date {{joined}}\n{{remarks}}";
  if (kind === "parent")
    return "To the guardian of {{name}}, {{number}}\nClass {{class}} · {{section}}\n{{remarks}}";
  if (kind === "student")
    return "Student {{name}}\nAdmission no. {{number}}\nClass {{class}} · {{section}}\nAcademic year {{year}}\n{{remarks}}";
  return "{{remarks}}";
}
export const starterTemplates = catalog.flatMap(
  ([category, kind, audience, titles]) =>
    titles.map((title, i) => ({
      id: "starter:" + kind + "-" + i,
      revision: 1,
      campus_id: null,
      archived_at: null,
      config: {
        title,
        category,
        audience: title === "Admission form" ? "student" : audience,
        orientation:
          kind === "award" || kind === "staff-award" ? "landscape" : "portrait",
        language: "en",
        body: wording(title, kind),
        fields: [],
        header: "school",
        signatures: [],
        customFields: [],
        prefix: "DOC",
      } as TemplateDesign,
    })),
);
export function validateDesign(raw: unknown): TemplateDesign {
  if (!raw || typeof raw !== "object") throw Error("Enter template details.");
  const d = raw as TemplateDesign;
  const str = (v: unknown, max: number) =>
    typeof v === "string" && v.length <= max ? v.trim() : "";
  const margin = d.margin ?? 16,
    bodyFontSize = d.bodyFontSize ?? 13,
    fontFamily = d.fontFamily || "Arial";
  if (
    !Number.isFinite(margin) ||
    margin < 0 ||
    margin > 40 ||
    !Number.isFinite(bodyFontSize) ||
    bodyFontSize < 8 ||
    bodyFontSize > 28 ||
    !["Arial", "Georgia", "Times New Roman", "Noto Nastaliq Urdu"].includes(
      fontFamily,
    )
  )
    throw Error("Choose valid margins, font and wording size.");
  const title = str(d.title, 180),
    category = str(d.category, 100),
    body = str(d.body, 15000);
  if (
    !title ||
    !category ||
    !["student", "staff", "general"].includes(d.audience) ||
    !["portrait", "landscape"].includes(d.orientation) ||
    !["en", "ur"].includes(d.language) ||
    !["school", "artwork", "plain"].includes(d.header)
  )
    throw Error("Choose valid template details and page settings.");
  if (
    !Array.isArray(d.customFields) ||
    d.customFields.length > 30 ||
    d.customFields.some((k) => !/^custom_[a-z][a-z0-9_]{0,40}$/.test(k))
  )
    throw Error("Use custom_field_name for custom fields (up to 30).");
  if (new Set(d.customFields).size !== d.customFields.length)
    throw Error("Custom field names must be unique.");
  const keys = new Set([
    ...documentFields.map((f) => f[0]),
    ...signatureFields,
    ...d.customFields,
    "text",
  ]);
  const fields = d.fields;
  if (
    !Array.isArray(fields) ||
    fields.length > 60 ||
    new Set(fields.map((f) => f.id)).size !== fields.length
  )
    throw Error("Choose up to 60 unique design fields.");
  for (const f of fields) {
    if (
      !f ||
      !keys.has(f.key) ||
      !str(f.id, 80) ||
      typeof f.text !== "string" ||
      f.text.length > 2000 ||
      typeof f.label !== "string" ||
      f.label.length > 100 ||
      ![f.x, f.y, f.width, f.fontSize].every(Number.isFinite) ||
      f.x < 0 ||
      f.y < 0 ||
      f.width < 1 ||
      f.width > 100 ||
      f.x + f.width > 100.01 ||
      f.y > 98 ||
      f.fontSize < 6 ||
      f.fontSize > 72 ||
      !["left", "center", "right"].includes(f.align) ||
      typeof f.bold !== "boolean"
    )
      throw Error("Check field positions, widths and font sizes.");
  }
  if (
    !Array.isArray(d.signatures) ||
    d.signatures.length > 5 ||
    d.signatures.some((k) => !signatureFields.includes(k))
  )
    throw Error("Choose valid signatures and stamp.");
  const prefix = str(d.prefix, 20);
  if (!/^[a-z0-9_-]+$/i.test(prefix))
    throw Error(
      "Use letters, numbers, hyphens or underscores for the serial prefix.",
    );
  const markers = [...body.matchAll(/{{\s*([^{}]+?)\s*}}/g)].map((m) => m[1]);
  if (markers.some((k) => !keys.has(k)))
    throw Error("The wording contains an unknown field marker.");
  return {
    margin,
    bodyFontSize,
    fontFamily,
    title,
    category,
    audience: d.audience,
    orientation: d.orientation,
    language: d.language,
    body,
    fields,
    header: d.header,
    signatures: d.signatures,
    customFields: d.customFields,
    prefix,
  };
}
export const documentText = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export function dateInWords(iso: unknown) {
  const value = String(iso || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const n = Number(value.slice(8)),
    y = Number(value.slice(0, 4));
  const small = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ];
  const tens = [
    "",
    "",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
  ];
  const words = (n: number): string =>
    n < 20
      ? small[n]
      : n < 100
        ? tens[Math.floor(n / 10)] + (n % 10 ? "-" + small[n % 10] : "")
        : n < 1000
          ? small[Math.floor(n / 100)] +
            " hundred" +
            (n % 100 ? " " + words(n % 100) : "")
          : words(Math.floor(n / 1000)) +
            " thousand" +
            (n % 1000 ? " " + words(n % 1000) : "");
  const month = new Date(value + "T12:00:00Z");
  if (isNaN(+month) || month.toISOString().slice(0, 10) !== value) return "";
  return (
    words(n) +
    " " +
    month.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }) +
    " " +
    words(y)
  );
}
