import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const root = new URL("../", import.meta.url);
const source = path => readFileSync(new URL(path, root), "utf8");
const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(code, { mode: "transform" })).toString("base64")}`;

const context = {
  name: "The Mentor School",
  abbreviation: "TMS",
  tagline: "Education for life",
  address: "Adda Machiwal, Vehari",
  email: "thementorschool.info@gmail.com",
  phone: "0301 0763122",
  website: "www.thementorschools.com",
  campuses: [{ name: "Main Campus", address: "Adda Machiwal" }],
  news: [{ title: "Sports Day", summary: "Sports Day is on Friday." }],
  downloads: [{ title: "Admission Form", category: "School" }],
};

test("assistant fallback answers remain grounded in approved public school information", async () => {
  const assistant = await import(moduleUrl(source("lib/public-assistant.ts")));
  assert.match(assistant.fallbackSchoolAnswer("How can I apply for admission?", context), /Enroll Now/);
  assert.match(assistant.fallbackSchoolAnswer("What classes do you offer?", context), /Grades 1–8/);
  assert.match(assistant.fallbackSchoolAnswer("فون نمبر کیا ہے؟", context), /0301 0763122/);
  assert.match(assistant.fallbackSchoolAnswer("latest event", context), /Sports Day/);
  assert.match(assistant.schoolKnowledge(context), /دی منٹور سکول/);
});

test("assistant extracts text from Responses API payloads", async () => {
  const assistant = await import(moduleUrl(source("lib/public-assistant.ts")));
  assert.equal(assistant.extractResponseText({ output_text: "Direct answer" }), "Direct answer");
  assert.equal(assistant.extractResponseText({ output: [{ content: [{ type: "output_text", text: "Nested answer" }] }] }), "Nested answer");
  assert.equal(assistant.extractResponseText({ output: [] }), null);
});

test("public assistant routes protect credentials, inputs and private school records", () => {
  const chat = source("app/api/public-assistant/chat/route.ts");
  const transcription = source("app/api/public-assistant/transcribe/route.ts");
  const widget = source("app/HazaSchoolAssistant.tsx");
  assert.match(chat, /sameOrigin\(request\)/);
  assert.match(chat, /publicLimit\(request, organizationId, "school-assistant", 40\)/);
  assert.match(chat, /boundedBody\(request, 24_000\)/);
  assert.match(chat, /env\.OPENAI_API_KEY/);
  assert.doesNotMatch(widget, /OPENAI_API_KEY/);
  assert.doesNotMatch(chat, /FROM (students|users|staff_profiles|fee_invoices)/i);
  assert.match(transcription, /audio\.size > 5_000_000/);
  assert.match(transcription, /publicLimit\(request, organizationId, "school-assistant-audio", 15\)/);
});

test("landing page exposes branded text and audio assistant controls", () => {
  const page = source("app/PublicLandingPage.tsx");
  const widget = source("app/HazaSchoolAssistant.tsx");
  const worker = source("worker/index.ts");
  assert.match(page, /<HazaSchoolAssistant \/>/);
  assert.match(widget, /tms-original-logo-transparent\.png/);
  assert.match(widget, /Ask by voice/);
  assert.match(widget, /Spoken answers/);
  assert.match(worker, /microphone=\(self\)/);
});
