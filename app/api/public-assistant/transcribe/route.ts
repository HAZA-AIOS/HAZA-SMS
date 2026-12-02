import { env } from "cloudflare:workers";
import { fail, noStore, publicLimit, publicSchool, sameOrigin } from "../../../../lib/public-forms";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const organizationId = await publicSchool();
    await publicLimit(request, organizationId, "school-assistant-audio", 15);
    if (!env.OPENAI_API_KEY) return Response.json({ error: "Voice transcription will be available after the school activates live AI. Please type your question for now." }, { status: 503, headers: noStore });
    const length = Number(request.headers.get("content-length") || 0);
    if (length > 5_000_000) return Response.json({ error: "The recording is too large. Please keep it under 15 seconds." }, { status: 413, headers: noStore });
    const body = await request.formData();
    const audio = body.get("audio");
    if (!(audio instanceof File) || !audio.type.startsWith("audio/") || audio.size < 100 || audio.size > 5_000_000) {
      return Response.json({ error: "Please provide a short audio recording." }, { status: 400, headers: noStore });
    }
    const form = new FormData();
    form.append("file", audio, audio.name || "question.webm");
    form.append("model", env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe");
    form.append("prompt", "A visitor is asking a school question in English, Urdu, Punjabi or Roman Urdu. The school is دی منٹور سکول, The Mentor School, Adda Machiwal, Vehari.");
    const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: form,
    });
    if (!response.ok) {
      console.error("OpenAI transcription failed", response.status);
      return Response.json({ error: "I could not transcribe that recording. Please try again or type your question." }, { status: 503, headers: noStore });
    }
    const result = await response.json() as { text?: unknown };
    const transcript = typeof result.text === "string" ? result.text.trim().slice(0, 600) : "";
    if (!transcript) return Response.json({ error: "I could not hear a question in that recording." }, { status: 400, headers: noStore });
    return Response.json({ transcript }, { headers: noStore });
  } catch (error) {
    return fail(error);
  }
}
