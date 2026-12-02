# Phase 16A — Public AI School Assistant

## Delivered experience

The public landing page includes a floating HAZA School Assistant branded with the original The Mentor School logo. It supports:

- typed questions and suggested prompts;
- English, Urdu and Roman Urdu responses;
- browser voice recognition where available;
- recorded-audio transcription fallback on browsers without speech recognition;
- optional spoken answers using browser speech synthesis;
- school-grounded answers about admissions, classes, curriculum, timings, campuses, public downloads, news and contact details;
- a useful deterministic school-information fallback whenever the OpenAI service is not configured or temporarily unavailable.

## Grounding and data boundaries

Each request builds its context only from the active public school profile, active campuses, published news/events and published downloads. The approved learning model and curriculum facts shown on the landing page are included in the same context.

The assistant does not query students, guardians, staff, attendance, fees, payments, users, memberships or dashboard data. The model is instructed to avoid guessing and refer unconfirmed questions to the school’s public WhatsApp number.

## Runtime configuration

Configure these as hosted runtime environment variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | For live AI and recorded-audio transcription | Server-only OpenAI Platform API credential |
| `OPENAI_MODEL` | Optional | Responses API model; defaults to `gpt-5-mini` |
| `OPENAI_TRANSCRIBE_MODEL` | Optional | Audio transcription model; defaults to `gpt-4o-mini-transcribe` |

Never expose `OPENAI_API_KEY` through browser code, public configuration, Git, screenshots or support messages.

Without an API key, the widget remains available and answers common questions from its verified school-information fallback. Browser-supported voice recognition and spoken answers remain client-side features.

## Security and operations

- Same-origin enforcement on chat and recorded-audio requests.
- Per-IP, per-school hourly request limits.
- 600-character question and history-entry limits.
- Six-message model context window.
- 24 KB chat body limit and 5 MB/15-second recorded-audio limit.
- No model or upstream error details returned to visitors.
- OpenAI failure automatically falls back to verified school answers.
- Microphone access allowed only for the site’s own origin.

## Verification

`tests/public-assistant.test.mjs` verifies grounding, Urdu/English fallback behavior, Responses API parsing, private-table exclusion, rate limits, request bounds, server-only credential use, branding and audio controls.
