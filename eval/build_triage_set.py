# Labelled patient messages for the triage evaluation. Written by hand; the answer key is committed before any model run.
# o = an offer is pending (5:00 pm slot), b = the patient has a booking. Times are 24-hour.
import json
O, B, OB = "o", "b", "ob"
rows = [
# ---- accept (offer pending)
("yes", O, "accept", None, "en"), ("Yes please book it", O, "accept", None, "en"), ("ok", O, "accept", None, "en"),
("haan done", O, "accept", None, "hi"), ("haan ji, aa jaunga", O, "accept", None, "hi"), ("theek hai book kar do", O, "accept", None, "hi"),
("houdu barteeni", O, "accept", None, "kn"), ("sari, book maadi", O, "accept", None, "kn"), ("ಹೌದು, ಬರುತ್ತೇನೆ", O, "accept", None, "kn"),
("ಸರಿ ಬುಕ್ ಮಾಡಿ", O, "accept", None, "kn"), ("हाँ, मैं आ जाऊँगी", O, "accept", None, "hi"), ("ठीक है, बुक कर दीजिए", O, "accept", None, "hi"),
("👍", O, "accept", None, "other"), ("yes yes I'll take it!!", O, "accept", None, "en"), ("sure, see you at 5", O, "accept", None, "en"),
("yess", O, "accept", None, "en"), ("Y", O, "accept", None, "en"), ("I'll come, thank you so much", O, "accept", None, "en"),
("great, I'm free then. confirm pls", O, "accept", None, "en"), ("ha ok aaytu", O, "accept", None, "kn"), ("chalega, 5 baje aata hoon", O, "accept", None, "hi"),
("ok madam I will come", O, "accept", None, "en"), ("yes take it, earlier is better for me", OB, "accept", None, "en"), ("haan pehle wala better hai, le lo", OB, "accept", None, "hi"),
("ok nange 5 ge aagutte", O, "accept", None, "kn"), ("bartini sir", O, "accept", None, "kn"), ("Accept", O, "accept", None, "en"),
("yup, thanks for the message", O, "accept", None, "en"), ("ji haan", O, "accept", None, "hi"), ("ಆಗಬಹುದು", O, "accept", None, "kn"),
# ---- decline (offer pending)
("no", O, "decline", None, "en"), ("No thanks, I'll keep my date", OB, "decline", None, "en"), ("nahi, mera purana time theek hai", OB, "decline", None, "hi"),
("beda, nange aagalla", O, "decline", None, "kn"), ("ಬೇಡ, ಧನ್ಯವಾದ", O, "decline", None, "kn"), ("नहीं, धन्यवाद", O, "decline", None, "hi"),
("not tomorrow sorry", O, "decline", None, "en"), ("can't make it at that time, keep me on the list", O, "decline", None, "en"), ("I'm at work then, no", O, "decline", None, "en"),
("nahi ho payega", O, "decline", None, "hi"), ("illa, naale office ide", O, "decline", None, "kn"), ("Skip", O, "decline", None, "en"),
("no I'll stick with the 12th", OB, "decline", None, "en"), ("not possible this week", O, "decline", None, "en"), ("nope", O, "decline", None, "en"),
("kal nahi, sorry", O, "decline", None, "hi"), ("ಆಗೋದಿಲ್ಲ", O, "decline", None, "kn"), ("thanks but no", O, "decline", None, "en"),
("pass this time", O, "decline", None, "en"), ("mujhe nahi chahiye", O, "decline", None, "hi"),
# ---- counter (offer pending, different time same day)
("can I come at 5:30 instead?", O, "counter", "17:30", "en"), ("5.30 possible?", O, "counter", "17:30", "en"), ("will 6pm work?", O, "counter", "18:00", "en"),
("saade paanch baje aa sakta hoon?", O, "counter", "17:30", "hi"), ("6 baje chalega kya", O, "counter", "18:00", "hi"), ("5:15 ge baroke aagutta?", O, "counter", "17:15", "kn"),
("ardha ganta late, 5:30 ge ok na?", O, "counter", "17:30", "kn"), ("ಐದೂವರೆಗೆ ಬರಬಹುದಾ?", O, "counter", "17:30", "kn"), ("क्या मैं 6 बजे आ सकता हूँ?", O, "counter", "18:00", "hi"),
("yes but can it be 5.45", O, "counter", "17:45", "en"), ("half past five instead?", O, "counter", "17:30", "en"), ("could you do 4:30?", O, "counter", "16:30", "en"),
("I finish work at 5, so 5:30 works better", O, "counter", "17:30", "en"), ("5:20 is that ok", O, "counter", "17:20", "en"), ("6 ge aadre ok", O, "counter", "18:00", "kn"),
("can we make it 7pm", O, "counter", "19:00", "en"), ("paune chhe baje?", O, "counter", "17:45", "hi"), ("is 5:40 fine?", O, "counter", "17:40", "en"),
("4 30 ge bartini", O, "counter", "16:30", "kn"), ("530 pm ok?", O, "counter", "17:30", "en"),
# ---- cancel (booking, no new day asked)
("nale 5 ge baralla, sorry", B, "cancel", None, "kn"), ("Sorry I can't come tomorrow, please cancel", B, "cancel", None, "en"), ("kal nahi aa paungi, cancel kar dijiye", B, "cancel", None, "hi"),
("ನಾಳೆ ಬರಲು ಆಗುವುದಿಲ್ಲ", B, "cancel", None, "kn"), ("मैं कल नहीं आ पाऊँगा", B, "cancel", None, "hi"), ("cancel my appointment", B, "cancel", None, "en"),
("Won't be able to make it, fever", B, "cancel", None, "en"), ("please cancel, I'm out of town", B, "cancel", None, "en"), ("naale barokke aagalla, cancel maadi", B, "cancel", None, "kn"),
("tomorrow not coming", B, "cancel", None, "en"), ("kal ka appointment cancel", B, "cancel", None, "hi"), ("sorry doc, something came up. cancel pls", B, "cancel", None, "en"),
("I have exams, cancel tomorrow's visit", B, "cancel", None, "en"), ("baby is sick, can't come", B, "cancel", None, "en"), ("cancel", B, "cancel", None, "en"),
("ನಾನು ಬರಲ್ಲ, ಕ್ಷಮಿಸಿ", B, "cancel", None, "kn"), ("aaj nahi aa sakti, cancel kardo", B, "cancel", None, "hi"), ("I'll skip this one, cancel it please", B, "cancel", None, "en"),
("travel plans changed, won't come", B, "cancel", None, "en"), ("bartilla nale", B, "cancel", None, "kn"), ("नहीं आ पाऊँगी, कैंसिल कर दो", B, "cancel", None, "hi"),
("don't need it anymore, tooth is fine now", B, "cancel", None, "en"), ("can't come, cancel it", B, "cancel", None, "en"), ("sorry, naale aagalla", B, "cancel", None, "kn"),
("plz cancl", B, "cancel", None, "en"),
# ---- reschedule (booking, wants another day)
("can we move it to next week?", B, "reschedule", None, "en"), ("can I come on Saturday instead of tomorrow?", B, "reschedule", None, "en"), ("agle hafte kar sakte hain kya?", B, "reschedule", None, "hi"),
("bere dina sigutta?", B, "reschedule", None, "kn"), ("ಮುಂದಿನ ವಾರ ಬರಬಹುದಾ?", B, "reschedule", None, "kn"), ("क्या हम इसे सोमवार को कर सकते हैं?", B, "reschedule", None, "hi"),
("please postpone to Monday", B, "reschedule", None, "en"), ("shift my appointment to the 10th", B, "reschedule", None, "en"), ("tomorrow doesn't work, any slot next week?", B, "reschedule", None, "en"),
("parso aa sakta hoon? kal nahi", B, "reschedule", None, "hi"), ("mundina vaara ide slot?", B, "reschedule", None, "kn"), ("reschedule please, same time on Friday", B, "reschedule", None, "en"),
("can I change to the weekend", B, "reschedule", None, "en"), ("dusre din mil sakta hai?", B, "reschedule", None, "hi"), ("move to Tuesday evening?", B, "reschedule", None, "en"),
# ---- confirm (booking, no offer)
("ok see you tomorrow", B, "confirm", None, "en"), ("Confirmed, I'll be there", B, "confirm", None, "en"), ("haan kal aa raha hoon", B, "confirm", None, "hi"),
("naale bartini", B, "confirm", None, "kn"), ("ಸರಿ, ನಾಳೆ ಬರುತ್ತೇನೆ", B, "confirm", None, "kn"), ("जी, कल पहुँच जाऊँगा", B, "confirm", None, "hi"),
("yes coming", B, "confirm", None, "en"), ("will be on time 👍", B, "confirm", None, "en"), ("ok", B, "confirm", None, "en"),
("noted, thanks", B, "confirm", None, "en"), ("barteeni sari", B, "confirm", None, "kn"), ("yes I remember, coming at 5", B, "confirm", None, "en"),
# ---- question
("how much does a cleaning cost?", B, "question", None, "en"), ("Is there parking near the clinic?", B, "question", None, "en"), ("kitna time lagega?", B, "question", None, "hi"),
("clinic yelli ide?", B, "question", None, "kn"), ("ಎಷ್ಟು ಖರ್ಚಾಗುತ್ತದೆ?", O, "question", None, "kn"), ("क्या मुझे खाना खाकर आना चाहिए?", B, "question", None, "hi"),
("does it hurt?", B, "question", None, "en"), ("which doctor is it with?", O, "question", None, "en"), ("can I pay by UPI?", B, "question", None, "en"),
("do I need to bring my old x-ray?", B, "question", None, "en"), ("is Dr. Rao available on Sunday?", None, "question", None, "en"), ("kitne paise lagenge root canal ke?", None, "question", None, "hi"),
("what's the address again", B, "question", None, "en"), ("how long is the cleaning?", O, "question", None, "en"), ("insurance accept maadtira?", B, "question", None, "kn"),
# ---- other
("hi", None, "other", None, "en"), ("Thank you doctor", B, "other", None, "en"), ("namaskara", None, "other", None, "kn"),
("ok thanks", None, "other", None, "en"), ("good morning", B, "other", None, "en"), ("who is this?", None, "other", None, "en"),
("wrong number", None, "other", None, "en"), ("🙏", B, "other", None, "other"), ("my tooth is paining a lot", None, "other", None, "en"),
("send me the bill from last time", None, "other", None, "en"), ("dhanyavaad", B, "other", None, "hi"), ("happy diwali!", B, "other", None, "en"),
("call me please", B, "other", None, "en"),
]
offer = "Cleaning and polishing on Fri, 4 Dec at 5:00 pm with Dr. Shetty"
booking = "Cleaning and polishing on Fri, 4 Dec at 5:00 pm with Dr. Shetty"
later = "Cleaning and polishing on Sat, 12 Dec at 11:00 am with Dr. Shetty"
out = []
for i, (text, ctx, intent, time, lang) in enumerate(rows, 1):
    c = ctx or ""
    out.append({"id": i, "text": text, "offer": offer if "o" in c else None,
                "booking": (later if "o" in c else booking) if "b" in c else None,
                "intent": intent, "time": time, "lang": lang})
with open("triage.jsonl", "w") as f:
    for r in out: f.write(json.dumps(r, ensure_ascii=False) + "\n")
from collections import Counter
print(len(out), Counter(r["intent"] for r in out), Counter(r["lang"] for r in out))
