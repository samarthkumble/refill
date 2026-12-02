import { z } from "zod";
import type { Db } from "./db";
import { callModel } from "./llm";

/** What a patient's WhatsApp message means. Intents are interpreted against what is pending for that patient. */
export const INTENTS = ["accept", "decline", "counter", "cancel", "reschedule", "confirm", "question", "other"] as const;
export type IntentName = (typeof INTENTS)[number];

export type Intent = {
  intent: IntentName;
  time: string | null;      // "HH:MM" 24h, for counter-proposals
  confidence: number;       // 0..1
  language: "en" | "kn" | "hi" | "mixed" | "other";
  gloss: string;            // short English meaning, shown to the front desk
};

export type TriageContext = {
  offer: string | null;     // e.g. "Cleaning on Thu 3 Dec at 5:00 pm with Dr. Shetty"
  booking: string | null;   // their next booking
};

/** Clinic hours run 9:00-20:00, so a bare "5" or "5:30" means the evening. */
export function normaliseTime(h: number, m: number, meridiem?: string): string | null {
  if (!Number.isFinite(h) || !Number.isFinite(m) || m < 0 || m > 59) return null;
  let hh = h;
  const mer = meridiem?.toLowerCase();
  if (mer?.startsWith("p") && hh < 12) hh += 12;
  else if (mer?.startsWith("a") && hh === 12) hh = 0;
  else if (!mer && hh >= 1 && hh <= 8) hh += 12;
  if (hh < 0 || hh > 23) return null;
  return `${String(hh).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- keyword baseline (also the fallback)

const has = (s: string, words: string[]) => words.some((w) => new RegExp(`(^|[^\\p{L}])${w}($|[^\\p{L}])`, "iu").test(s));

const CANCEL = ["cancel", "cancelled", "can't come", "cant come", "cannot come", "can not come", "won't come", "wont come", "not coming",
  "won't be able", "unable to come", "baralla", "baroke agalla", "baralu agalla", "bartilla", "nahi aa", "nahin aa", "nahi aaunga", "nahi aa paunga",
  "nahi aa sakta", "nahi aa sakti", "nahi aa paungi", "ಬರಲ್ಲ", "ಬರಲು ಆಗಲ್ಲ", "ಬರಲಾಗುವುದಿಲ್ಲ", "नहीं आ", "कैंसिल", "रद्द"];
const RESCHEDULE = ["reschedule", "postpone", "another day", "next week", "some other day", "shift", "prepone", "dusre din", "agle hafte",
  "bere dina", "mundina vara", "ಬೇರೆ ದಿನ", "दूसरे दिन"];
const YES = ["yes", "yeah", "yep", "yup", "ok", "okay", "sure", "done", "confirm", "confirmed", "book it", "please book", "haan", "han", "haa", "ha",
  "ji", "theek hai", "thik hai", "chalega", "houdu", "hudu", "sari", "aaytu", "ok sir", "ok madam", "👍", "ಹೌದು", "ಸರಿ", "हाँ", "हां", "ठीक है"];
const NO = ["no", "nope", "nah", "not now", "skip", "keep my", "nahi", "nahin", "na", "beda", "bekilla", "illa", "ಬೇಡ", "ಇಲ್ಲ", "नहीं", "नही"];
const QUESTION = ["\\?", "how much", "cost", "price", "where", "parking", "address", "kitna", "yelli", "eshtu", "कितना", "ಎಷ್ಟು"];

function langOf(s: string): Intent["language"] {
  if (/[ಀ-೿]/.test(s)) return "kn";
  if (/[ऀ-ॿ]/.test(s)) return "hi";
  if (has(s, ["baralla", "houdu", "beda", "illa", "nale", "naale", "sari", "aaytu", "ge"])) return "kn";
  if (has(s, ["haan", "nahi", "nahin", "kal", "theek", "chalega", "aaunga", "ji", "hai"])) return "hi";
  return /^[\x00-\x7F\s]*$/.test(s) ? "en" : "other";
}

function findTime(s: string): string | null {
  const m = s.match(/\b(\d{1,2})(?:[:.](\d{2})|\s+(\d{2})\b)?\s*(am|pm|a\.m\.|p\.m\.)?/i);
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 23) return null;
  // only treat as a time if it looks like one (has minutes, am/pm, or a time word nearby)
  if (!m[2] && !m[3] && !m[4] && !/\b(at|by|around|instead|ge|ke|baje|ಗೆ|बजे|o'?clock)\b/i.test(s)) return null;
  return normaliseTime(h, Number(m[2] ?? m[3] ?? 0), m[4]);
}

/** Keyword rules: the evaluation baseline, and what Refill falls back to when the model is unavailable. */
export function triageRules(text: string, ctx: TriageContext): Intent {
  const s = text.trim().toLowerCase();
  const language = langOf(text);
  const out = (intent: IntentName, confidence: number, gloss: string, time: string | null = null): Intent => ({ intent, time, confidence, language, gloss });
  const time = findTime(s);
  if (ctx.offer && time && (has(s, ["instead", "can i come", "later", "pe", "ge", "baje", "ಗೆ", "बजे"]) || has(s, YES))) return out("counter", 0.6, `asks for ${time} instead`, time);
  if (has(s, CANCEL)) return out("cancel", 0.7, "cancels their booking");
  if (has(s, RESCHEDULE)) return out("reschedule", 0.6, "wants a different day");
  if (has(s, NO)) return out(ctx.offer ? "decline" : "other", 0.6, ctx.offer ? "declines the offer" : "says no");
  if (has(s, YES)) return out(ctx.offer ? "accept" : "confirm", 0.7, ctx.offer ? "accepts the offer" : "confirms their booking");
  if (has(s, QUESTION)) return out("question", 0.5, "asks a question");
  return out("other", 0.3, "unclear");
}

// ---------------------------------------------------------------- model

const Schema = z.object({
  intent: z.enum(INTENTS),
  time: z.string().nullable().describe("If they propose a time, 24-hour HH:MM; otherwise null"),
  confidence: z.number().describe("0 to 1"),
  language: z.enum(["en", "kn", "hi", "mixed", "other"]),
  gloss: z.string().describe("What the message means, in at most 12 English words"),
});

/**
 * v1 was scored on both sets first. Its three mistakes on the main set were all Latin-script Kannada refusals
 * ("baralla", "bartilla", "aagalla") read as rescheduling or confirming, so v2 adds a short glossary of those words.
 * Both versions stay here so the recorded results in eval/ remain reproducible.
 */
export const TRIAGE_PROMPTS = {
  "triage-v1": "",
  "triage-v2": `
Common Kannada written in Latin script: "baralla", "barolla", "bartilla", "barodilla", "aagalla", "aagolla" mean "(I) won't come / not possible";
"bartini", "barteeni", "barthini" mean "I will come"; "houdu" means yes; "beda" means "don't want"; "nale" or "naale" means tomorrow; "ge" means "at".
Saying they won't come (tomorrow) without asking for another day is cancel, not reschedule.`,
} as const;
export const TRIAGE_PROMPT_VERSION: keyof typeof TRIAGE_PROMPTS = "triage-v2";

const SYSTEM_BASE = `You read WhatsApp messages that patients send to a small dental clinic in Karnataka, India.
Messages may be English, Kannada, Hindi, or a mix written in Latin script (Kanglish, Hinglish), with typos.
Classify the message using what is pending for this patient:
- accept: says yes to the open slot offer (only if an offer is pending)
- decline: says no to the open offer
- counter: wants the offered slot but at a different time on the same day; put that time in "time" (24-hour HH:MM; the clinic is open 09:00-20:00, so "5" or "saade paanch" means 17:00 or 17:30)
- cancel: will not come to their existing booking and does not ask for a new day
- reschedule: wants to move their existing booking to another day
- confirm: confirms they will come to their existing booking (no offer pending)
- question: asks something (price, address, parking, procedure)
- other: anything else, greetings, or unclear
Never guess an intent the message does not support; use "other" with low confidence instead.`;
const SYSTEM = SYSTEM_BASE + TRIAGE_PROMPTS[TRIAGE_PROMPT_VERSION];

export async function triage(db: Db, text: string, ctx: TriageContext, chaosFailRate = 0) {
  const prompt = `Pending offer: ${ctx.offer ?? "none"}\nNext booking: ${ctx.booking ?? "none"}\nMessage: """${text.slice(0, 600)}"""`;
  const r = await callModel({ db, schema: Schema, system: SYSTEM, prompt, promptVersion: TRIAGE_PROMPT_VERSION, chaosFailRate });
  if (r.ok) {
    const v = r.value;
    const t = v.time && /^\d{1,2}:\d{2}$/.test(v.time) ? normaliseTime(Number(v.time.split(":")[0]), Number(v.time.split(":")[1]), Number(v.time.split(":")[0]) >= 12 ? "pm" : undefined) : null;
    let intent = v.intent;
    // the model can't accept or decline an offer that does not exist, or counter without a time
    if ((intent === "accept" || intent === "decline") && !ctx.offer) intent = intent === "accept" ? "confirm" : "other";
    if (intent === "counter" && (!t || !ctx.offer)) intent = "other";
    return { intent: { ...v, intent, time: t, confidence: Math.max(0, Math.min(1, v.confidence)) } as Intent, source: "model" as const, meta: r };
  }
  return { intent: triageRules(text, ctx), source: "rules" as const, meta: r };
}
