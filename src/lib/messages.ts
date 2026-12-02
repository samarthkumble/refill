import type { Lang } from "./time";

/**
 * Every message Refill sends is one of these fixed templates; code fills in names, days and times.
 * The model never writes text to a patient, so it can never state a wrong time or price.
 * Offers are worded as utility messages about the patient's own appointment (no promotion),
 * which is what WhatsApp requires for business-initiated templates.
 */
export type TemplateName =
  | "offer" | "offer_new" | "taken" | "booked" | "booked_moved" | "expired"
  | "declined_keep" | "declined_wait" | "cancelled" | "counter_ok" | "counter_no"
  | "handoff" | "confirmed" | "unknown_offer";

type T = Record<TemplateName, string>;

const en: T = {
  offer: "Hi {name}, an earlier slot for your {proc} is free at {clinic}: {day}, {time} with {dentist}. Reply YES to take it or NO to keep your current booking. We'll hold it for {ttl} minutes.",
  offer_new: "Hi {name}, a slot for your {proc} is free at {clinic}: {day}, {time} with {dentist}. Reply YES to book it or NO to skip. We'll hold it for {ttl} minutes.",
  taken: "Sorry {name}, the {time} slot was just taken. You're still on the waitlist and we'll message you if another opens.",
  booked: "Booked: {proc} on {day} at {time} with {dentist}.",
  booked_moved: "Booked: {proc} on {day} at {time} with {dentist}. Your {oldDay} {oldTime} booking is released.",
  expired: "The hold on the {time} slot has ended. You're still on the waitlist.",
  declined_keep: "No problem, you keep your current booking.",
  declined_wait: "No problem, you stay on the waitlist.",
  cancelled: "Got it, your {day} {time} appointment is cancelled. Message us anytime to book again.",
  counter_ok: "{time} works. Reply YES to book {proc} on {day} at {time}.",
  counter_no: "Sorry, {asked} isn't free. The free time is {time}. Reply YES to take it.",
  handoff: "Thanks, {name}. Someone from the front desk will reply shortly.",
  confirmed: "Thanks, see you on {day} at {time}.",
  unknown_offer: "Thanks, {name}. We couldn't find an open slot offer for you just now. The front desk will reply shortly.",
};

const kn: T = {
  offer: "ನಮಸ್ಕಾರ {name}, {clinic}ನಲ್ಲಿ ನಿಮ್ಮ {proc}ಗೆ ಬೇಗನೆಯ ಸಮಯ ಖಾಲಿ ಇದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ. ಬೇಕಾದರೆ YES, ಈಗಿನ ಬುಕಿಂಗ್ ಇರಲಿ ಎಂದರೆ NO ಎಂದು ಉತ್ತರಿಸಿ. ಈ ಸಮಯವನ್ನು {ttl} ನಿಮಿಷ ನಿಮಗಾಗಿ ಇಡುತ್ತೇವೆ.",
  offer_new: "ನಮಸ್ಕಾರ {name}, {clinic}ನಲ್ಲಿ ನಿಮ್ಮ {proc}ಗೆ ಸಮಯ ಖಾಲಿ ಇದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ. ಬುಕ್ ಮಾಡಲು YES, ಬೇಡವಾದರೆ NO ಎಂದು ಉತ್ತರಿಸಿ. ಈ ಸಮಯವನ್ನು {ttl} ನಿಮಿಷ ನಿಮಗಾಗಿ ಇಡುತ್ತೇವೆ.",
  taken: "ಕ್ಷಮಿಸಿ {name}, {time}ರ ಸಮಯ ಈಗಷ್ಟೇ ಬುಕ್ ಆಯಿತು. ನೀವು ಇನ್ನೂ ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲಿದ್ದೀರಿ; ಇನ್ನೊಂದು ಸಮಯ ಖಾಲಿಯಾದರೆ ತಿಳಿಸುತ್ತೇವೆ.",
  booked: "ಬುಕ್ ಆಗಿದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ {proc}.",
  booked_moved: "ಬುಕ್ ಆಗಿದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ {proc}. ನಿಮ್ಮ {oldDay} {oldTime}ರ ಹಳೆಯ ಬುಕಿಂಗ್ ರದ್ದಾಗಿದೆ.",
  expired: "{time}ರ ಸಮಯದ ಹಿಡಿತ ಮುಗಿದಿದೆ. ನೀವು ಇನ್ನೂ ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲಿದ್ದೀರಿ.",
  declined_keep: "ಪರವಾಗಿಲ್ಲ, ನಿಮ್ಮ ಈಗಿನ ಬುಕಿಂಗ್ ಹಾಗೆಯೇ ಇರುತ್ತದೆ.",
  declined_wait: "ಪರವಾಗಿಲ್ಲ, ನೀವು ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲೇ ಇರುತ್ತೀರಿ.",
  cancelled: "ಸರಿ, ನಿಮ್ಮ {day} {time}ರ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ರದ್ದು ಮಾಡಲಾಗಿದೆ. ಮತ್ತೆ ಬುಕ್ ಮಾಡಲು ಯಾವಾಗ ಬೇಕಾದರೂ ಮೆಸೇಜ್ ಮಾಡಿ.",
  counter_ok: "{time} ಆಗುತ್ತದೆ. {day}, {time}ಕ್ಕೆ {proc} ಬುಕ್ ಮಾಡಲು YES ಎಂದು ಉತ್ತರಿಸಿ.",
  counter_no: "ಕ್ಷಮಿಸಿ, {asked} ಖಾಲಿ ಇಲ್ಲ. ಖಾಲಿ ಇರುವ ಸಮಯ {time}. ಬೇಕಾದರೆ YES ಎಂದು ಉತ್ತರಿಸಿ.",
  handoff: "ಧನ್ಯವಾದ {name}. ಸ್ವಾಗತ ಕೌಂಟರ್‌ನಿಂದ ಶೀಘ್ರದಲ್ಲೇ ಉತ್ತರಿಸುತ್ತಾರೆ.",
  confirmed: "ಧನ್ಯವಾದ, {day} {time}ಕ್ಕೆ ಸಿಗೋಣ.",
  unknown_offer: "ಧನ್ಯವಾದ {name}. ಈಗ ನಿಮಗಾಗಿ ಯಾವುದೇ ಖಾಲಿ ಸಮಯದ ಆಫರ್ ಕಾಣುತ್ತಿಲ್ಲ. ಸ್ವಾಗತ ಕೌಂಟರ್‌ನಿಂದ ಶೀಘ್ರದಲ್ಲೇ ಉತ್ತರಿಸುತ್ತಾರೆ.",
};

const hi: T = {
  offer: "नमस्ते {name}, {clinic} में आपके {proc} के लिए पहले का समय खाली है: {day}, {time}, {dentist} के साथ। लेना हो तो YES, अपनी मौजूदा बुकिंग रखनी हो तो NO लिखें। यह समय {ttl} मिनट तक आपके लिए रखा है।",
  offer_new: "नमस्ते {name}, {clinic} में आपके {proc} के लिए समय खाली है: {day}, {time}, {dentist} के साथ। बुक करना हो तो YES, नहीं तो NO लिखें। यह समय {ttl} मिनट तक आपके लिए रखा है।",
  taken: "माफ़ कीजिए {name}, {time} वाला समय अभी बुक हो गया। आप अब भी वेटिंग लिस्ट में हैं; दूसरा समय खाली होते ही हम बताएँगे।",
  booked: "बुक हो गया: {day}, {time} पर {dentist} के साथ {proc}।",
  booked_moved: "बुक हो गया: {day}, {time} पर {dentist} के साथ {proc}। आपकी {oldDay} {oldTime} वाली पुरानी बुकिंग हटा दी गई है।",
  expired: "{time} वाले समय की होल्ड ख़त्म हो गई। आप अब भी वेटिंग लिस्ट में हैं।",
  declined_keep: "कोई बात नहीं, आपकी मौजूदा बुकिंग वैसी ही रहेगी।",
  declined_wait: "कोई बात नहीं, आप वेटिंग लिस्ट में बने रहेंगे।",
  cancelled: "ठीक है, आपका {day} {time} का अपॉइंटमेंट कैंसिल कर दिया गया है। दोबारा बुक करने के लिए कभी भी मैसेज करें।",
  counter_ok: "{time} ठीक है। {day} को {time} पर {proc} बुक करने के लिए YES लिखें।",
  counter_no: "माफ़ कीजिए, {asked} खाली नहीं है। खाली समय {time} है। लेना हो तो YES लिखें।",
  handoff: "धन्यवाद {name}। रिसेप्शन से कोई जल्द ही जवाब देगा।",
  confirmed: "धन्यवाद, {day} को {time} पर मिलते हैं।",
  unknown_offer: "धन्यवाद {name}। अभी आपके लिए कोई खाली समय का ऑफ़र नहीं मिला। रिसेप्शन से कोई जल्द ही जवाब देगा।",
};

const ALL: Record<Lang, T> = { en, kn, hi };

export function render(name: TemplateName, lang: Lang, vars: Record<string, string | number>): string {
  const text = ALL[lang][name].replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`template ${name} is missing {${k}}`);
    return String(vars[k]);
  });
  return text;
}

export const TEMPLATE_LANGS = Object.keys(ALL) as Lang[];
export const templateText = (name: TemplateName, lang: Lang) => ALL[lang][name];
