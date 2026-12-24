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
  | "handoff" | "confirmed" | "unknown_offer"
  // making room for someone in pain
  | "move_ask" | "move_wait" | "move_why" | "move_done" | "move_keep" | "move_noted"
  | "urgent_ask" | "urgent_free" | "urgent_slot" | "urgent_wait" | "urgent_night" | "urgent_booked" | "urgent_no" | "emergency";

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
  move_ask: "Hi {name}, another patient needs urgent care at {clinic}. Could your {proc} move from {oldDay} {oldTime} to {day}, {time} with {dentist}? Reply YES if that is fine, NO to keep your time, or tell us what would work. Nothing changes until we confirm.",
  move_wait: "Thank you, {name}. Please keep your {oldDay} {oldTime} visit for now. We will confirm the change shortly.",
  move_why: "Another patient needs urgent care and the day is full. It is your choice: your {oldDay} {oldTime} visit stays as it is unless you reply YES to {day}, {time}.",
  move_done: "Confirmed: your {proc} is now on {day} at {time} with {dentist}. Thank you for helping another patient, {name}.",
  move_keep: "No change needed, {name}. Your {day} {time} visit stays as it is. Thank you.",
  move_noted: "Understood, {name}. We will look for a time that fits. Your {oldDay} {oldTime} visit stays as it is for now.",
  urgent_ask: "Sorry you are in pain, {name}. We are fully booked, so we are asking other patients to move. Would {day}, {time} with {dentist} suit you? Reply YES, or tell us what would. We will confirm once everyone agrees.",
  urgent_free: "Sorry you are in pain, {name}. There is a free time: {day}, {time} with {dentist}. Reply YES if it suits you, or tell us what would. The clinic will then confirm.",
  urgent_slot: "Sorry you are in pain, {name}. The clinic keeps a short time for emergencies: {day}, {time} with {dentist}, to ease the pain. Reply YES if it suits you, or tell us what would. Any longer treatment gets its own visit.",
  urgent_wait: "Thank you, {name}. {day}, {time} is not confirmed yet. We will message you as soon as it is.",
  urgent_night: "Sorry you are in pain, {name}. We are fully booked, and it is too late to message other patients now. We will ask them at {time}. If it gets worse, please go to a hospital.",
  urgent_booked: "We made room for you, {name}: {proc} on {day} at {time} with {dentist}.",
  urgent_no: "Sorry {name}, we could not free a time yet. The front desk will call you.",
  emergency: "{name}, this may be an emergency. Please go to the nearest hospital emergency department now, or call 112. The clinic has been told as well.",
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
  move_ask: "ನಮಸ್ಕಾರ {name}, {clinic}ನಲ್ಲಿ ಇನ್ನೊಬ್ಬರನ್ನು ತುರ್ತಾಗಿ ನೋಡಬೇಕಾಗಿದೆ. ನಿಮ್ಮ {proc} ಅನ್ನು {oldDay} {oldTime}ರಿಂದ {day}, {time}ಕ್ಕೆ ({dentist}) ಬದಲಾಯಿಸಬಹುದೇ? ಆಗಬಹುದಾದರೆ YES, ಈಗಿನ ಸಮಯವೇ ಇರಲಿ ಎಂದರೆ NO, ಅಥವಾ ನಿಮಗೆ ಯಾವ ಸಮಯ ಆಗುತ್ತದೆ ಎಂದು ತಿಳಿಸಿ. ನಾವು ಖಚಿತಪಡಿಸುವವರೆಗೆ ಏನೂ ಬದಲಾಗುವುದಿಲ್ಲ.",
  move_wait: "ಧನ್ಯವಾದ {name}. ಸದ್ಯಕ್ಕೆ ನಿಮ್ಮ {oldDay} {oldTime}ರ ಸಮಯ ಹಾಗೆಯೇ ಇರಲಿ. ಬದಲಾವಣೆಯನ್ನು ಶೀಘ್ರದಲ್ಲೇ ಖಚಿತಪಡಿಸುತ್ತೇವೆ.",
  move_why: "ಇನ್ನೊಬ್ಬರನ್ನು ತುರ್ತಾಗಿ ನೋಡಬೇಕಾಗಿದೆ, ಆ ದಿನ ಪೂರ್ತಿ ಬುಕ್ ಆಗಿದೆ. ನಿರ್ಧಾರ ನಿಮ್ಮದು: {day}, {time}ಕ್ಕೆ YES ಎನ್ನದಿದ್ದರೆ ನಿಮ್ಮ {oldDay} {oldTime}ರ ಸಮಯ ಹಾಗೆಯೇ ಇರುತ್ತದೆ.",
  move_done: "ಖಚಿತವಾಗಿದೆ: ನಿಮ್ಮ {proc} ಈಗ {day}, {time}ಕ್ಕೆ {dentist} ಅವರ ಜೊತೆ. ಇನ್ನೊಬ್ಬರಿಗೆ ಸಹಾಯ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದ {name}.",
  move_keep: "{name}, ಬದಲಾವಣೆ ಬೇಕಾಗಿಲ್ಲ. ನಿಮ್ಮ {day} {time}ರ ಸಮಯ ಹಾಗೆಯೇ ಇದೆ. ಧನ್ಯವಾದ.",
  move_noted: "ಸರಿ {name}. ನಿಮಗೆ ಹೊಂದುವ ಸಮಯ ಹುಡುಕುತ್ತೇವೆ. ಸದ್ಯಕ್ಕೆ ನಿಮ್ಮ {oldDay} {oldTime}ರ ಸಮಯ ಹಾಗೆಯೇ ಇರುತ್ತದೆ.",
  urgent_ask: "ನಿಮಗೆ ನೋವಾಗುತ್ತಿರುವುದಕ್ಕೆ ವಿಷಾದ {name}. ಎಲ್ಲಾ ಸಮಯ ಬುಕ್ ಆಗಿದೆ, ಆದ್ದರಿಂದ ಬೇರೆಯವರು ಸಮಯ ಬದಲಾಯಿಸಬಹುದೇ ಎಂದು ಕೇಳುತ್ತಿದ್ದೇವೆ. {day}, {time}ಕ್ಕೆ {dentist} ಅವರ ಜೊತೆ ನಿಮಗೆ ಆಗುತ್ತದೆಯೇ? ಆಗುವುದಾದರೆ YES, ಇಲ್ಲದಿದ್ದರೆ ಯಾವ ಸಮಯ ಆಗುತ್ತದೆ ಎಂದು ತಿಳಿಸಿ. ಎಲ್ಲರೂ ಒಪ್ಪಿದ ಮೇಲೆ ಖಚಿತಪಡಿಸುತ್ತೇವೆ.",
  urgent_free: "ನಿಮಗೆ ನೋವಾಗುತ್ತಿರುವುದಕ್ಕೆ ವಿಷಾದ {name}. ಒಂದು ಸಮಯ ಖಾಲಿ ಇದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ. ಆಗುವುದಾದರೆ YES, ಇಲ್ಲದಿದ್ದರೆ ಯಾವ ಸಮಯ ಆಗುತ್ತದೆ ಎಂದು ತಿಳಿಸಿ. ಕ್ಲಿನಿಕ್ ಖಚಿತಪಡಿಸುತ್ತದೆ.",
  urgent_slot: "ನಿಮಗೆ ನೋವಾಗುತ್ತಿರುವುದಕ್ಕೆ ವಿಷಾದ {name}. ತುರ್ತು ರೋಗಿಗಳಿಗಾಗಿ ಕ್ಲಿನಿಕ್ ಸ್ವಲ್ಪ ಸಮಯ ಇಟ್ಟಿದೆ: {day}, {time}, {dentist} ಅವರ ಜೊತೆ, ನೋವು ಕಡಿಮೆ ಮಾಡಲು. ಆಗುವುದಾದರೆ YES, ಇಲ್ಲದಿದ್ದರೆ ಯಾವ ಸಮಯ ಆಗುತ್ತದೆ ಎಂದು ತಿಳಿಸಿ. ದೀರ್ಘ ಚಿಕಿತ್ಸೆಗೆ ಬೇರೆ ಸಮಯ ಕೊಡುತ್ತೇವೆ.",
  urgent_wait: "ಧನ್ಯವಾದ {name}. {day}, {time} ಇನ್ನೂ ಖಚಿತವಾಗಿಲ್ಲ. ಖಚಿತವಾದ ತಕ್ಷಣ ಮೆಸೇಜ್ ಮಾಡುತ್ತೇವೆ.",
  urgent_night: "ನಿಮಗೆ ನೋವಾಗುತ್ತಿರುವುದಕ್ಕೆ ವಿಷಾದ {name}. ಎಲ್ಲಾ ಸಮಯ ಬುಕ್ ಆಗಿದೆ, ಈಗ ಬೇರೆಯವರಿಗೆ ಮೆಸೇಜ್ ಮಾಡಲು ತಡವಾಗಿದೆ. {time}ಕ್ಕೆ ಕೇಳುತ್ತೇವೆ. ನೋವು ಹೆಚ್ಚಾದರೆ ದಯವಿಟ್ಟು ಆಸ್ಪತ್ರೆಗೆ ಹೋಗಿ.",
  urgent_booked: "{name}, ನಿಮಗಾಗಿ ಸಮಯ ಮಾಡಿದ್ದೇವೆ: {day}, {time}ಕ್ಕೆ {dentist} ಅವರ ಜೊತೆ {proc}.",
  urgent_no: "ಕ್ಷಮಿಸಿ {name}, ಇನ್ನೂ ಸಮಯ ಸಿಕ್ಕಿಲ್ಲ. ಸ್ವಾಗತ ಕೌಂಟರ್‌ನಿಂದ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ.",
  emergency: "{name}, ಇದು ತುರ್ತು ಪರಿಸ್ಥಿತಿ ಇರಬಹುದು. ದಯವಿಟ್ಟು ಈಗಲೇ ಹತ್ತಿರದ ಆಸ್ಪತ್ರೆಯ ತುರ್ತು ವಿಭಾಗಕ್ಕೆ ಹೋಗಿ, ಅಥವಾ 112ಕ್ಕೆ ಕರೆ ಮಾಡಿ. ಕ್ಲಿನಿಕ್‌ಗೂ ತಿಳಿಸಲಾಗಿದೆ.",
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
  move_ask: "नमस्ते {name}, {clinic} में एक और मरीज़ को तुरंत दिखाना ज़रूरी है। क्या आपका {proc} {oldDay} {oldTime} से {day}, {time} पर ({dentist}) किया जा सकता है? ठीक हो तो YES, अपना समय रखना हो तो NO लिखें, या बताएँ कि कौन सा समय ठीक रहेगा। हमारी पुष्टि तक कुछ नहीं बदलेगा।",
  move_wait: "धन्यवाद {name}। अभी अपनी {oldDay} {oldTime} वाली बुकिंग ही मानें। बदलाव की पुष्टि हम जल्द करेंगे।",
  move_why: "एक और मरीज़ को तुरंत दिखाना ज़रूरी है और उस दिन सारे समय भरे हैं। फ़ैसला आपका है: जब तक आप {day}, {time} के लिए YES नहीं लिखते, आपकी {oldDay} {oldTime} वाली बुकिंग वैसी ही रहेगी।",
  move_done: "पक्का हो गया: आपका {proc} अब {day} को {time} पर {dentist} के साथ है। दूसरे मरीज़ की मदद करने के लिए धन्यवाद {name}।",
  move_keep: "{name}, बदलाव की ज़रूरत नहीं पड़ी। आपकी {day} {time} वाली बुकिंग वैसी ही है। धन्यवाद।",
  move_noted: "समझ गए {name}। हम आपके लिए ठीक समय ढूँढेंगे। अभी आपकी {oldDay} {oldTime} वाली बुकिंग वैसी ही है।",
  urgent_ask: "आपको दर्द है, यह जानकर दुख हुआ {name}। अभी सारे समय भरे हैं, इसलिए हम दूसरे मरीज़ों से समय बदलने को पूछ रहे हैं। क्या {day}, {time} पर {dentist} के साथ आपको ठीक रहेगा? ठीक हो तो YES लिखें, नहीं तो बताएँ कि कौन सा समय ठीक रहेगा। सबके मानने पर हम पुष्टि करेंगे।",
  urgent_free: "आपको दर्द है, यह जानकर दुख हुआ {name}। एक समय खाली है: {day}, {time}, {dentist} के साथ। ठीक हो तो YES लिखें, नहीं तो बताएँ कि कौन सा समय ठीक रहेगा। फिर क्लिनिक पुष्टि करेगा।",
  urgent_slot: "आपको दर्द है, यह जानकर दुख हुआ {name}। क्लिनिक इमरजेंसी के लिए थोड़ा समय खाली रखता है: {day}, {time}, {dentist} के साथ, दर्द कम करने के लिए। ठीक हो तो YES लिखें, नहीं तो बताएँ कि कौन सा समय ठीक रहेगा। लंबे इलाज के लिए अलग समय मिलेगा।",
  urgent_wait: "धन्यवाद {name}। {day}, {time} अभी पक्का नहीं है। पक्का होते ही हम मैसेज करेंगे।",
  urgent_night: "आपको दर्द है, यह जानकर दुख हुआ {name}। अभी सारे समय भरे हैं और दूसरे मरीज़ों को मैसेज करने के लिए देर हो चुकी है। हम {time} पर पूछेंगे। दर्द बढ़े तो कृपया अस्पताल जाएँ।",
  urgent_booked: "{name}, आपके लिए समय मिल गया: {day} को {time} पर {dentist} के साथ {proc}।",
  urgent_no: "माफ़ कीजिए {name}, अभी समय नहीं मिल पाया। रिसेप्शन से आपको कॉल आएगा।",
  emergency: "{name}, यह इमरजेंसी हो सकती है। कृपया अभी नज़दीकी अस्पताल की इमरजेंसी में जाएँ, या 112 पर कॉल करें। क्लिनिक को भी बता दिया गया है।",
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
  move_ask: "Hola {name}, en {clinic} otra persona necesita atención urgente. ¿Podría pasar su {proc} del {oldDay} a las {oldTime} al {day} a las {time} con {dentist}? Responda SÍ si le va bien, NO para mantener su hora, o díganos qué le vendría bien. Nada cambia hasta que lo confirmemos.",
  move_wait: "Gracias, {name}. Por ahora mantenga su cita del {oldDay} a las {oldTime}. Le confirmaremos el cambio en breve.",
  move_why: "Otra persona necesita atención urgente y el día está completo. Usted decide: su cita del {oldDay} a las {oldTime} sigue igual salvo que responda SÍ al {day} a las {time}.",
  move_done: "Confirmado: su {proc} pasa al {day} a las {time} con {dentist}. Gracias por ayudar a otro paciente, {name}.",
  move_keep: "No hace falta ningún cambio, {name}. Su cita del {day} a las {time} sigue igual. Gracias.",
  move_noted: "Entendido, {name}. Buscaremos una hora que le venga bien. Su cita del {oldDay} a las {oldTime} sigue igual por ahora.",
  urgent_ask: "Sentimos que tenga dolor, {name}. Estamos completos, así que estamos pidiendo a otros pacientes que cambien. ¿Le vendría bien el {day} a las {time} con {dentist}? Responda SÍ o díganos qué le vendría bien. Se lo confirmaremos cuando todos acepten.",
  urgent_free: "Sentimos que tenga dolor, {name}. Hay una hora libre: {day} a las {time} con {dentist}. Responda SÍ si le va bien o díganos qué le vendría bien. La clínica se lo confirmará.",
  urgent_slot: "Sentimos que tenga dolor, {name}. La clínica reserva un rato para urgencias: {day} a las {time} con {dentist}, para aliviar el dolor. Responda SÍ si le va bien o díganos qué le vendría bien. Un tratamiento más largo tendrá su propia cita.",
  urgent_wait: "Gracias, {name}. El {day} a las {time} todavía no está confirmado. Le escribiremos en cuanto lo esté.",
  urgent_night: "Sentimos que tenga dolor, {name}. Estamos completos y ya es tarde para escribir a otros pacientes. Les preguntaremos a las {time}. Si empeora, vaya a un hospital.",
  urgent_booked: "Le hemos hecho un hueco, {name}: {proc} el {day} a las {time} con {dentist}.",
  urgent_no: "Lo sentimos, {name}: todavía no hemos podido liberar una hora. Recepción le llamará.",
  emergency: "{name}, puede ser una emergencia. Vaya ahora al servicio de urgencias del hospital más cercano o llame al 112. También hemos avisado a la clínica.",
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
  move_ask: "Bonjour {name}, un autre patient a besoin de soins urgents chez {clinic}. Votre {proc} pourrait-il passer du {oldDay} à {oldTime} au {day} à {time} avec {dentist} ? Répondez OUI si cela vous va, NON pour garder votre heure, ou dites-nous ce qui vous conviendrait. Rien ne change sans notre confirmation.",
  move_wait: "Merci {name}. Gardez pour l'instant votre rendez-vous du {oldDay} à {oldTime}. Nous vous confirmons le changement très vite.",
  move_why: "Un autre patient a besoin de soins urgents et la journée est complète. C'est votre choix : votre rendez-vous du {oldDay} à {oldTime} ne change pas, sauf si vous répondez OUI pour le {day} à {time}.",
  move_done: "Confirmé : votre {proc} est maintenant le {day} à {time} avec {dentist}. Merci d'avoir aidé un autre patient, {name}.",
  move_keep: "Aucun changement nécessaire, {name}. Votre rendez-vous du {day} à {time} reste le même. Merci.",
  move_noted: "C'est noté, {name}. Nous cherchons une heure qui vous convienne. Votre rendez-vous du {oldDay} à {oldTime} ne change pas pour l'instant.",
  urgent_ask: "Désolé que vous souffriez, {name}. Nous sommes complets, nous demandons donc à d'autres patients de changer. Le {day} à {time} avec {dentist} vous irait-il ? Répondez OUI ou dites-nous ce qui vous conviendrait. Nous confirmons dès que tous acceptent.",
  urgent_free: "Désolé que vous souffriez, {name}. Un créneau est libre : {day} à {time} avec {dentist}. Répondez OUI s'il vous convient ou dites-nous ce qui vous irait. La clinique confirmera.",
  urgent_slot: "Désolé que vous souffriez, {name}. La clinique garde un court créneau pour les urgences : {day} à {time} avec {dentist}, pour soulager la douleur. Répondez OUI s'il vous convient ou dites-nous ce qui vous irait. Un soin plus long aura son propre rendez-vous.",
  urgent_wait: "Merci {name}. Le {day} à {time} n'est pas encore confirmé. Nous vous écrivons dès que c'est fait.",
  urgent_night: "Désolé que vous souffriez, {name}. Nous sommes complets et il est trop tard pour écrire à d'autres patients. Nous leur demanderons à {time}. Si cela empire, allez à l'hôpital.",
  urgent_booked: "Nous vous avons trouvé une place, {name} : {proc} le {day} à {time} avec {dentist}.",
  urgent_no: "Désolé {name}, nous n'avons pas encore pu libérer de créneau. L'accueil va vous appeler.",
  emergency: "{name}, c'est peut-être une urgence. Allez tout de suite aux urgences de l'hôpital le plus proche ou appelez le 112. La clinique est prévenue aussi.",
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
  move_ask: "Hallo {name}, bei {clinic} braucht ein anderer Patient dringend Hilfe. Könnte Ihr Termin ({proc}) von {oldDay} {oldTime} auf {day} um {time} bei {dentist} wechseln? Antworten Sie JA, wenn das passt, NEIN, um Ihre Zeit zu behalten, oder schreiben Sie, was für Sie ginge. Bis wir es bestätigen, ändert sich nichts.",
  move_wait: "Danke, {name}. Bitte behalten Sie vorerst Ihren Termin am {oldDay} um {oldTime}. Wir bestätigen die Änderung in Kürze.",
  move_why: "Ein anderer Patient braucht dringend Hilfe und der Tag ist voll. Sie entscheiden: Ihr Termin am {oldDay} um {oldTime} bleibt, außer Sie antworten JA für {day} um {time}.",
  move_done: "Bestätigt: Ihr Termin ({proc}) ist jetzt am {day} um {time} bei {dentist}. Danke, dass Sie einem anderen Patienten geholfen haben, {name}.",
  move_keep: "Keine Änderung nötig, {name}. Ihr Termin am {day} um {time} bleibt bestehen. Danke.",
  move_noted: "Verstanden, {name}. Wir suchen eine Zeit, die Ihnen passt. Ihr Termin am {oldDay} um {oldTime} bleibt vorerst bestehen.",
  urgent_ask: "Es tut uns leid, dass Sie Schmerzen haben, {name}. Wir sind voll belegt und fragen andere Patienten, ob sie verschieben. Würde {day} um {time} bei {dentist} passen? Antworten Sie JA oder schreiben Sie, was für Sie ginge. Wir bestätigen, sobald alle zustimmen.",
  urgent_free: "Es tut uns leid, dass Sie Schmerzen haben, {name}. Ein Termin ist frei: {day} um {time} bei {dentist}. Antworten Sie JA, wenn er passt, oder schreiben Sie, was für Sie ginge. Die Praxis bestätigt dann.",
  urgent_slot: "Es tut uns leid, dass Sie Schmerzen haben, {name}. Die Praxis hält kurze Zeiten für Notfälle frei: {day} um {time} bei {dentist}, um die Schmerzen zu lindern. Antworten Sie JA, wenn es passt, oder schreiben Sie, was für Sie ginge. Eine längere Behandlung bekommt einen eigenen Termin.",
  urgent_wait: "Danke, {name}. {day} um {time} ist noch nicht bestätigt. Wir melden uns, sobald es so weit ist.",
  urgent_night: "Es tut uns leid, dass Sie Schmerzen haben, {name}. Wir sind voll belegt, und es ist zu spät, um andere Patienten anzuschreiben. Wir fragen sie um {time}. Wenn es schlimmer wird, gehen Sie bitte ins Krankenhaus.",
  urgent_booked: "Wir haben Platz für Sie gemacht, {name}: {proc} am {day} um {time} bei {dentist}.",
  urgent_no: "Leider konnten wir noch keinen Termin frei machen, {name}. Der Empfang ruft Sie an.",
  emergency: "{name}, das könnte ein Notfall sein. Bitte gehen Sie sofort in die nächste Notaufnahme oder rufen Sie die 112 an. Die Praxis weiß ebenfalls Bescheid.",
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
