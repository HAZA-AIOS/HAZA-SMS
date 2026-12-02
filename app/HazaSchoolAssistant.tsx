"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type ChatMessage = { id: string; role: "assistant" | "user"; text: string };

type SpeechRecognitionEventLike = Event & {
  results: ArrayLike<{ 0: { transcript: string } }>;
};

type SpeechRecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const suggestions = [
  "How can I apply for admission?",
  "What classes do you offer?",
  "What are the school timings?",
  "How can I contact the school?",
];

const initialMessage: ChatMessage = {
  id: "welcome",
  role: "assistant",
  text: "Assalam-o-Alaikum! I’m the HAZA School Assistant for دی منٹور سکول. Ask me about admissions, classes, curriculum, timings, campuses or school contact information.",
};

function getSpeechRecognition(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

export default function HazaSchoolAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([initialMessage]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const [notice, setNotice] = useState("");
  const messageEnd = useRef<HTMLDivElement>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const microphoneStream = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (open) messageEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, open, sending]);

  useEffect(() => () => {
    recognition.current?.stop();
    recorder.current?.stop();
    microphoneStream.current?.getTracks().forEach(track => track.stop());
    window.speechSynthesis?.cancel();
  }, []);

  const speak = (text: string) => {
    if (!speechEnabled || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[\u0600-\u06ff]/.test(text) ? "ur-PK" : "en-PK";
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  };

  const sendMessage = async (message = input) => {
    const clean = message.trim().slice(0, 600);
    if (!clean || sending) return;
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", text: clean };
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setInput("");
    setNotice("");
    setSending(true);
    try {
      const response = await fetch("/api/public-assistant/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: clean,
          history: nextMessages.slice(-7).map(({ role, text }) => ({ role, text })),
        }),
      });
      const data = await response.json() as { answer?: string; error?: string; source?: string };
      if (!response.ok || !data.answer) throw new Error(data.error || "The assistant is unavailable right now.");
      const reply: ChatMessage = { id: crypto.randomUUID(), role: "assistant", text: data.answer };
      setMessages(current => [...current, reply]);
      speak(reply.text);
    } catch (error) {
      const text = error instanceof Error ? error.message : "The assistant is unavailable right now.";
      setMessages(current => [...current, { id: crypto.randomUUID(), role: "assistant", text }]);
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage();
  };

  const transcribeRecording = async (blob: Blob) => {
    setNotice("Turning your recording into text…");
    try {
      const form = new FormData();
      form.append("audio", blob, `question.${blob.type.includes("ogg") ? "ogg" : "webm"}`);
      const response = await fetch("/api/public-assistant/transcribe", { method: "POST", body: form });
      const data = await response.json() as { transcript?: string; error?: string };
      if (!response.ok || !data.transcript) throw new Error(data.error || "Voice transcription is unavailable.");
      setInput(data.transcript);
      setNotice("Voice captured. Review it or press send.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Voice transcription is unavailable. Please type your question.");
    }
  };

  const recordForTranscription = async () => {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Voice input is not supported by this browser. You can still type and listen to spoken answers.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      microphoneStream.current = stream;
      const chunks: Blob[] = [];
      const instance = new MediaRecorder(stream);
      recorder.current = instance;
      instance.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      instance.onstop = () => {
        setListening(false);
        stream.getTracks().forEach(track => track.stop());
        microphoneStream.current = null;
        const blob = new Blob(chunks, { type: instance.mimeType || "audio/webm" });
        if (blob.size) void transcribeRecording(blob);
      };
      instance.start();
      setListening(true);
      setNotice("Listening… Tap the microphone again when finished.");
      window.setTimeout(() => { if (instance.state === "recording") instance.stop(); }, 15_000);
    } catch {
      setListening(false);
      setNotice("Microphone permission was not granted. You can type your question instead.");
    }
  };

  const startVoiceInput = () => {
    if (listening) {
      recognition.current?.stop();
      if (recorder.current?.state === "recording") recorder.current.stop();
      return;
    }
    const Recognition = getSpeechRecognition();
    if (!Recognition) {
      void recordForTranscription();
      return;
    }
    const instance = new Recognition();
    instance.continuous = false;
    instance.interimResults = false;
    instance.lang = "en-PK";
    instance.onresult = event => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInput(transcript);
        setNotice("Voice captured. Review it or press send.");
      }
    };
    instance.onerror = () => setNotice("I could not hear that clearly. Please try again or type your question.");
    instance.onend = () => setListening(false);
    recognition.current = instance;
    setNotice("Listening… Speak your question.");
    setListening(true);
    instance.start();
  };

  const toggleSpeech = () => {
    const enabled = !speechEnabled;
    setSpeechEnabled(enabled);
    if (!enabled) window.speechSynthesis?.cancel();
    setNotice(enabled ? "Spoken answers are on." : "Spoken answers are off.");
  };

  return (
    <aside className="fixed bottom-4 right-4 z-[70] flex flex-col items-end sm:bottom-6 sm:right-6" aria-label="HAZA School Assistant">
      {open ? (
        <section className="flex h-[min(620px,calc(100dvh-32px))] w-[min(390px,calc(100vw-32px))] flex-col overflow-hidden rounded-[26px] border border-cyan-400/35 bg-[#050a1d] shadow-[0_28px_90px_rgba(0,0,0,.65),0_0_35px_rgba(6,182,212,.18)]" role="dialog" aria-label="Chat with HAZA School Assistant">
          <header className="flex items-center gap-3 border-b border-cyan-400/20 bg-gradient-to-r from-[#092341] to-[#07313e] px-4 py-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-500 shadow-lg shadow-cyan-950/40">
              <img src="/tms-original-logo-transparent.png" alt="دی منٹور سکول original logo" className="h-9 w-8 object-contain" />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-[14px] font-black text-white">HAZA School Assistant</strong>
              <small className="flex items-center gap-1.5 text-[11px] font-semibold text-cyan-200"><i className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" /> دی منٹور سکول</small>
            </span>
            <button type="button" onClick={toggleSpeech} className={`grid h-10 w-10 place-items-center rounded-xl border text-lg transition ${speechEnabled ? "border-cyan-300/60 bg-cyan-400/20 text-cyan-200" : "border-white/10 text-slate-400 hover:text-white"}`} aria-label={speechEnabled ? "Turn spoken answers off" : "Turn spoken answers on"} title={speechEnabled ? "Spoken answers on" : "Spoken answers off"}>{speechEnabled ? "🔊" : "🔈"}</button>
            <button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 text-2xl text-slate-400 transition hover:text-white" aria-label="Close assistant">×</button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4" aria-live="polite" aria-busy={sending}>
            <div className="grid gap-3">
              {messages.map(message => (
                <div key={message.id} className={`max-w-[88%] rounded-2xl border px-4 py-3 text-[14px] leading-6 ${message.role === "assistant" ? "justify-self-start border-slate-700/80 bg-[#10182c] text-slate-100" : "justify-self-end border-cyan-400/30 bg-cyan-500/15 text-cyan-50"}`}>
                  {message.text}
                </div>
              ))}
              {messages.length === 1 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {suggestions.map(suggestion => <button type="button" key={suggestion} onClick={() => void sendMessage(suggestion)} className="rounded-lg border border-cyan-400/55 bg-cyan-400/10 px-3 py-1.5 text-left text-[12px] font-semibold text-cyan-200 transition hover:bg-cyan-400/20">{suggestion}</button>)}
                </div>
              )}
              {sending && <div className="w-fit rounded-2xl border border-slate-700/80 bg-[#10182c] px-4 py-3 text-sm text-slate-300"><span className="inline-block animate-pulse tracking-[.22em] text-cyan-300" aria-hidden="true">● ● ●</span><span className="sr-only">Preparing an answer</span></div>}
              <div ref={messageEnd} />
            </div>
          </div>

          <footer className="border-t border-slate-700/80 bg-[#071025] p-3">
            {notice && <p className="mb-2 px-1 text-[12px] leading-5 text-cyan-200" role="status">{notice}</p>}
            <form onSubmit={submit} className="flex items-end gap-2">
              <label className="sr-only" htmlFor="haza-assistant-question">Ask about دی منٹور سکول</label>
              <textarea id="haza-assistant-question" rows={1} value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder="Ask about دی منٹور سکول…" maxLength={600} className="max-h-28 min-h-12 flex-1 resize-none rounded-xl border border-slate-700 bg-[#030817] px-4 py-3 text-[14px] leading-6 text-white outline-none placeholder:text-slate-500 focus:border-cyan-400" />
              <button type="button" onClick={startVoiceInput} className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl border text-xl transition ${listening ? "animate-pulse border-red-400 bg-red-500/20" : "border-cyan-400/30 bg-cyan-400/10 hover:bg-cyan-400/20"}`} aria-label={listening ? "Stop listening" : "Ask by voice"} title="Ask by voice">🎙</button>
              <button type="submit" disabled={!input.trim() || sending} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-violet-600 text-xl text-white shadow-lg shadow-cyan-950/40 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45" aria-label="Send question">➤</button>
            </form>
            <p className="mt-2 text-center text-xs text-slate-500">Public school information only · AI answers may require confirmation</p>
          </footer>
        </section>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="group flex min-h-14 items-center gap-3 rounded-2xl border border-cyan-300/40 bg-gradient-to-r from-[#071b35] to-[#07303b] px-3.5 py-2.5 text-white shadow-[0_15px_45px_rgba(0,0,0,.5),0_0_25px_rgba(6,182,212,.24)] transition hover:-translate-y-1" aria-label="Open HAZA School Assistant">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-500"><img src="/tms-original-logo-transparent.png" alt="" className="h-8 w-7 object-contain" /></span>
          <span className="hidden text-left sm:block"><b className="block text-[13px]">Ask HAZA</b><small className="text-[11px] text-cyan-200">School Assistant</small></span>
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.9)]" aria-hidden="true" />
        </button>
      )}
    </aside>
  );
}
