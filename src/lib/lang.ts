import type { Lang } from "./time";

export const LANG_NAME: Record<Lang, string> = { en: "English", kn: "Kannada", hi: "Hindi", es: "Spanish", fr: "French", de: "German" };

/** Words common in short patient messages that are unlikely in the other languages. */
// JavaScript's \b is ASCII-only, so words are delimited by "not a letter" with Unicode property escapes.
const words = (list: string[]) => new RegExp(`(?<!\\p{L})(${list.join("|")})(?!\\p{L})`, "giu");

/** Words common in short patient messages that are unlikely in the other languages. */
const MARKERS: Record<"es" | "fr" | "de" | "kn" | "hi", RegExp> = {
  es: words(["s[ií]", "gracias", "ma[nñ]ana", "puedo", "cita", "vale", "por favor", "hola", "lo siento", "quiero", "semana", "tengo", "estar[eé]", "podemos", "cu[aá]nto", "mantengo", "me lo quedo", "perfecto", "cancele", "buenos", "d[ií]as", "cuesta", "las", "en vez", "limpieza", "puede"]),
  fr: words(["oui", "merci", "demain", "je", "rendez-vous", "d'accord", "annulez", "pourrai", "bonjour", "semaine", "est-ce", "serait", "viendrai", "parking", "s'il vous pla[iî]t", "garde", "prends", "beaucoup", "peut", "lundi", "prochain", "possible", "venir"]),
  de: words(["ja", "nein", "danke", "morgen", "ich", "termin", "bitte", "kann", "kommen", "leider", "passt", "gerne", "n[aä]chste", "woche", "geht", "absagen", "verschieben", "buchen", "uhr", "auch", "ist", "dann", "bis", "wer", "ginge", "nicht"]),
  kn: /[\u0C80-\u0CFF]/gu,
  hi: /[\u0900-\u097F]/gu,
};

/**
 * The language a patient wrote in, if it is one we have reply templates for and the evidence is clear.
 * Deterministic and cheap, so the triage prompt that was evaluated stays unchanged. English and Latin-script
 * Kannada/Hindi are not switched to: a "yes" or "ok" says nothing about which language someone prefers.
 */
export function detectLang(text: string): "es" | "fr" | "de" | "kn" | "hi" | null {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if ((text.match(MARKERS.kn) ?? []).length >= 3) return "kn";
  if ((text.match(MARKERS.hi) ?? []).length >= 3) return "hi";
  if (words < 2) return null;
  // Spelling that only one of the three uses counts as a clear word too: ¿ ¡ ñ (es), ç œ (fr), ß ä ö ü (de).
  const extra = { es: /[¿¡ñ]/u.test(text) ? 1 : 0, fr: /[çœ]/u.test(text) ? 1 : 0, de: /[ßäöü]/iu.test(text) ? 1 : 0 };
  const hits = (["es", "fr", "de"] as const).map((l) => [l, new Set((text.toLowerCase().match(MARKERS[l]) ?? [])).size + extra[l]] as const);
  hits.sort((a, b) => b[1] - a[1]);
  const [best, second] = hits;
  return best[1] >= 2 && best[1] > second[1] ? best[0] : null;
}
