import { env } from "cloudflare:workers";
import { authorize } from "../../../../lib/authorization";
import { enforceRateLimit, requireSameOrigin, safeMetadata } from "../../../../lib/security";
import { boundedBody, PublicFormError } from "../../../../lib/public-forms";
import { academicAiTasks, academicAiPrompt, responseText, type AcademicAiTask } from "../../../../lib/academic-ai";

export const dynamic = "force-dynamic";
const headers = { "cache-control": "private, no-store" };
const reply = (error: string, status: number) => Response.json({ error }, { status, headers });
const clean = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function GET() {
  const auth = await authorize("lms.plan");
  if (!auth || auth.linkedStudentId || auth.linkedGuardianId) return reply("Teacher planning permission is required.", 403);
  return Response.json({ configured: Boolean(env.OPENAI_API_KEY), tasks: academicAiTasks }, { headers });
}

export async function POST(request: Request) {
  const origin = requireSameOrigin(request); if (origin) return origin;
  const auth = await authorize("lms.plan");
  if (!auth || auth.linkedStudentId || auth.linkedGuardianId) return reply("Teacher planning permission is required.", 403);
  if (!env.OPENAI_API_KEY) return reply("Academic AI is not configured. Contact your administrator.", 503);
  if (!await enforceRateLimit(auth, "lms.ai.generate", 10, 3600)) return reply("AI limit reached. Please try again later.", 429);
  try {
    const body = JSON.parse(new TextDecoder().decode(await boundedBody(request, 14000))) as Record<string, unknown>;
    const task = clean(body.task, 30) as AcademicAiTask;
    if (!Object.hasOwn(academicAiTasks, task)) return reply("Select a supported academic task.", 400);
    const topic = clean(body.topic, 200), grade = clean(body.grade, 80), subject = clean(body.subject, 100);
    if (!topic || !grade || !subject || body.privacyConfirmed !== true) return reply("Topic, grade, subject and privacy confirmation are required.", 400);
    const input = JSON.stringify({ topic, grade, subject, language: clean(body.language, 40) || "English", context: clean(body.context, 3000) });
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST", headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ model: env.OPENAI_MODEL || "gpt-5-mini", instructions: academicAiPrompt(task), input, store: false,
        reasoning: { effort: "minimal" }, max_output_tokens: 1500 }),
    });
    if (!response.ok) return reply(response.status === 429 ? "AI service quota or rate limit reached. Contact your administrator." : "AI service is temporarily unavailable. Please try again.", 503);
    const draft = responseText(await response.json());
    if (!draft) return reply("No draft was returned. Please revise the teaching context and retry.", 502);
    await env.DB.prepare("INSERT INTO audit_logs (id,organization_id,campus_id,actor_user_id,action,entity_type,outcome,metadata_json) VALUES (?1,?2,?3,?4,'learning.ai.generate','academic_ai','success',?5)")
      .bind(crypto.randomUUID(), auth.organizationId, auth.activeCampusId, auth.userId, safeMetadata({ task, model: env.OPENAI_MODEL || "gpt-5-mini", characters: draft.length })).run();
    return Response.json({ draft, task, requiresReview: true }, { headers });
  } catch (error) {
    if (error instanceof PublicFormError) return reply(error.message, error.status);
    if (error instanceof SyntaxError || error instanceof TypeError && /null/.test(error.message)) return reply("Invalid request data.", 400);
    return reply("AI generation could not finish. Please try again.", 503);
  }
}
