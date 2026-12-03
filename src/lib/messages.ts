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
  offer: "Hi {name}, an earlier slot for your {proc} is free at {clinic}: {day}, {time} with {dentist}. Reply YES to take it or NO to keep your current booking. The first YES gets it.",
  offer_new: "Hi {name}, a slot for your {proc} is free at {clinic}: {day}, {time} with {dentist}. Reply YES to book it or NO to skip. The first YES gets it.",
  taken: "Sorry {name}, the {time} slot was just taken. You're still on the waitlist and we'll message you if another opens.",
  booked: "Booked: {proc} on {day} at {time} with {dentist}.",
  booked_moved: "Booked: {proc} on {day} at {time} with {dentist}. Your {oldDay} {oldTime} booking is released.",
  expired: "The {time} slot is no longer available. You're still on the waitlist.",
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
  offer: "ನಮಸ್ಕಾರ {name}, {clinic}ನಲ್ಲಿ ನಿಮ್ಮ {proc}ಗೆ ಬೇಗನೆಯ ಸಮಯ ಖಾಲಿ ಇದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ. ಬೇಕಾದರೆ YES, ಈಗಿನ ಬುಕಿಂಗ್ ಇರಲಿ ಎಂದರೆ NO ಎಂದು ಉತ್ತರಿಸಿ. ಮೊದಲು YES ಎಂದವರಿಗೆ ಸಿಗುತ್ತದೆ.",
  offer_new: "ನಮಸ್ಕಾರ {name}, {clinic}ನಲ್ಲಿ ನಿಮ್ಮ {proc}ಗೆ ಸಮಯ ಖಾಲಿ ಇದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ. ಬುಕ್ ಮಾಡಲು YES, ಬೇಡವಾದರೆ NO ಎಂದು ಉತ್ತರಿಸಿ. ಮೊದಲು YES ಎಂದವರಿಗೆ ಸಿಗುತ್ತದೆ.",
  taken: "ಕ್ಷಮಿಸಿ {name}, {time}ರ ಸಮಯ ಈಗಷ್ಟೇ ಬುಕ್ ಆಯಿತು. ನೀವು ಇನ್ನೂ ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲಿದ್ದೀರಿ; ಇನ್ನೊಂದು ಸಮಯ ಖಾಲಿಯಾದರೆ ತಿಳಿಸುತ್ತೇವೆ.",
  booked: "ಬುಕ್ ಆಗಿದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ {proc}.",
  booked_moved: "ಬುಕ್ ಆಗಿದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ {proc}. ನಿಮ್ಮ {oldDay} {oldTime}ರ ಹಳೆಯ ಬುಕಿಂಗ್ ರದ್ದಾಗಿದೆ.",
  expired: "{time}ರ ಸಮಯ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ನೀವು ಇನ್ನೂ ಕಾಯುವ ಪಟ್ಟಿಯಲ್ಲಿದ್ದೀರಿ.",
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
  offer: "नमस्ते {name}, {clinic} में आपके {proc} के लिए पहले का समय खाली है: {day}, {time}, {dentist} के साथ। लेना हो तो YES, अपनी मौजूदा बुकिंग रखनी हो तो NO लिखें। जो पहले YES लिखेगा, उसे मिलेगा।",
  offer_new: "नमस्ते {name}, {clinic} में आपके {proc} के लिए समय खाली है: {day}, {time}, {dentist} के साथ। बुक करना हो तो YES, नहीं तो NO लिखें। जो पहले YES लिखेगा, उसे मिलेगा।",
  taken: "माफ़ कीजिए {name}, {time} वाला समय अभी बुक हो गया। आप अब भी वेटिंग लिस्ट में हैं; दूसरा समय खाली होते ही हम बताएँगे।",
  booked: "बुक हो गया: {day}, {time} पर {dentist} के साथ {proc}।",
  booked_moved: "बुक हो गया: {day}, {time} पर {dentist} के साथ {proc}। आपकी {oldDay} {oldTime} वाली पुरानी बुकिंग हटा दी गई है।",
  expired: "{time} वाला समय अब उपलब्ध नहीं है। आप अब भी वेटिंग लिस्ट में हैं।",
  declined_keep: "कोई बात नहीं, आपकी मौजूदा बुकिंग वैसी ही रहेगी।",
  declined_wait: "कोई बात नहीं, आप वेटिंग लिस्ट में बने रहेंगे।",
  cancelled: "ठीक है, आपका {day} {time} का अपॉइंटमेंट कैंसिल कर दिया गया है। दोबारा बुक करने के लिए कभी भी मैसेज करें।",
  counter_ok: "{time} ठीक है। {day} को {time} पर {proc} बुक करने के लिए YES लिखें।",
  counter_no: "माफ़ कीजिए, {asked} खाली नहीं है। खाली समय {time} है। लेना हो तो YES लिखें।",
  handoff: "धन्यवाद {name}। रिसेप्शन से कोई जल्द ही जवाब देगा।",
  confirmed: "धन्यवाद, {day} को {time} पर मिलते हैं।",
  unknown_offer: "धन्यवाद {name}। अभी आपके लिए कोई खाली समय का ऑफ़र नहीं मिला। रिसेप्शन से कोई जल्द ही जवाब देगा।",
};


const es: T = {
  offer: "Hola {name}, hay un hueco antes para su {proc} en {clinic}: {day}, a las {time}, con {dentist}. Responda SÍ para quedárselo o NO para mantener su cita actual. Se lo queda el primero que responda SÍ.",
  offer_new: "Hola {name}, hay un hueco para su {proc} en {clinic}: {day}, a las {time}, con {dentist}. Responda SÍ para reservarlo o NO para dejarlo pasar. Se lo queda el primero que responda SÍ.",
  taken: "Lo sentimos, {name}: el hueco de las {time} se acaba de ocupar. Sigue en la lista de espera y le avisaremos si se libera otro.",
  booked: "Reservado: {proc} el {day} a las {time} con {dentist}.",
  booked_moved: "Reservado: {proc} el {day} a las {time} con {dentist}. Su cita del {oldDay} a las {oldTime} queda liberada.",
  expired: "El hueco de las {time} ya no está disponible. Sigue en la lista de espera.",
  declined_keep: "Sin problema, mantiene su cita actual.",
  declined_wait: "Sin problema, sigue en la lista de espera.",
  cancelled: "Entendido, su cita del {day} a las {time} queda cancelada. Escríbanos cuando quiera para pedir otra.",
  counter_ok: "Las {time} nos va bien. Responda SÍ para reservar {proc} el {day} a las {time}.",
  counter_no: "Lo sentimos, las {asked} no están libres. El hueco libre es a las {time}. Responda SÍ para quedárselo.",
  handoff: "Gracias, {name}. Alguien de recepción le responderá en breve.",
  confirmed: "Gracias, le esperamos el {day} a las {time}.",
  unknown_offer: "Gracias, {name}. Ahora mismo no encontramos ningún hueco ofrecido para usted. Recepción le responderá en breve.",
};

const fr: T = {
  offer: "Bonjour {name}, un créneau plus tôt s'est libéré pour votre {proc} chez {clinic} : {day} à {time}, avec {dentist}. Répondez OUI pour le prendre ou NON pour garder votre rendez-vous actuel. Le premier OUI l'emporte.",
  offer_new: "Bonjour {name}, un créneau s'est libéré pour votre {proc} chez {clinic} : {day} à {time}, avec {dentist}. Répondez OUI pour le réserver ou NON pour passer. Le premier OUI l'emporte.",
  taken: "Désolé {name}, le créneau de {time} vient d'être pris. Vous restez sur la liste d'attente et nous vous préviendrons si un autre se libère.",
  booked: "Réservé : {proc} le {day} à {time} avec {dentist}.",
  booked_moved: "Réservé : {proc} le {day} à {time} avec {dentist}. Votre rendez-vous du {oldDay} à {oldTime} est libéré.",
  expired: "Le créneau de {time} n'est plus disponible. Vous restez sur la liste d'attente.",
  declined_keep: "Pas de souci, vous gardez votre rendez-vous actuel.",
  declined_wait: "Pas de souci, vous restez sur la liste d'attente.",
  cancelled: "C'est noté, votre rendez-vous du {day} à {time} est annulé. Écrivez-nous quand vous voulez pour en reprendre un.",
  counter_ok: "{time} nous convient. Répondez OUI pour réserver {proc} le {day} à {time}.",
  counter_no: "Désolé, {asked} n'est pas libre. Le créneau libre est à {time}. Répondez OUI pour le prendre.",
  handoff: "Merci {name}. Quelqu'un de l'accueil va vous répondre rapidement.",
  confirmed: "Merci, nous vous attendons le {day} à {time}.",
  unknown_offer: "Merci {name}. Nous ne trouvons pas de créneau proposé pour vous en ce moment. L'accueil va vous répondre rapidement.",
};

const de: T = {
  offer: "Hallo {name}, bei {clinic} ist ein früherer Termin für {proc} frei: {day} um {time} bei {dentist}. Antworten Sie JA, um ihn zu nehmen, oder NEIN, um Ihren bisherigen Termin zu behalten. Wer zuerst JA sagt, bekommt ihn.",
  offer_new: "Hallo {name}, bei {clinic} ist ein Termin für {proc} frei: {day} um {time} bei {dentist}. Antworten Sie JA zum Buchen oder NEIN zum Überspringen. Wer zuerst JA sagt, bekommt ihn.",
  taken: "Leider wurde der Termin um {time} gerade vergeben, {name}. Sie bleiben auf der Warteliste, und wir melden uns, sobald wieder etwas frei wird.",
  booked: "Gebucht: {proc} am {day} um {time} bei {dentist}.",
  booked_moved: "Gebucht: {proc} am {day} um {time} bei {dentist}. Ihr Termin am {oldDay} um {oldTime} ist freigegeben.",
  expired: "Der Termin um {time} ist nicht mehr verfügbar. Sie bleiben auf der Warteliste.",
  declined_keep: "Kein Problem, Ihr bisheriger Termin bleibt bestehen.",
  declined_wait: "Kein Problem, Sie bleiben auf der Warteliste.",
  cancelled: "Alles klar, Ihr Termin am {day} um {time} ist storniert. Schreiben Sie uns jederzeit für einen neuen Termin.",
  counter_ok: "{time} passt. Antworten Sie JA, um {proc} am {day} um {time} zu buchen.",
  counter_no: "Leider ist {asked} nicht frei. Frei ist {time}. Antworten Sie JA, um diesen Termin zu nehmen.",
  handoff: "Danke, {name}. Jemand vom Empfang meldet sich gleich bei Ihnen.",
  confirmed: "Danke, wir sehen uns am {day} um {time}.",
  unknown_offer: "Danke, {name}. Wir finden gerade kein offenes Terminangebot für Sie. Der Empfang meldet sich gleich.",
};

const ALL: Record<Lang, T> = { en, kn, hi, es, fr, de };

export function render(name: TemplateName, lang: Lang, vars: Record<string, string | number>): string {
  const text = ALL[lang][name].replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`template ${name} is missing {${k}}`);
    return String(vars[k]);
  });
  return text;
}

export const TEMPLATE_LANGS = Object.keys(ALL) as Lang[];
export const templateText = (name: TemplateName, lang: Lang) => ALL[lang][name];
