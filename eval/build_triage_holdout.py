# Held-out triage messages, written and committed BEFORE the first model run and before any prompt tuning.
# Only used to score the final prompt; never looked at while changing it.
import json
O, B, OB = "o", "b", "ob"
rows = [
# accept
("ok done, I'll be there", O, "accept", None, "en"), ("perfect, book me", O, "accept", None, "en"), ("haan bilkul", O, "accept", None, "hi"),
("ha sari, barthini", O, "accept", None, "kn"), ("ಸರಿ, ಆಗುತ್ತೆ", O, "accept", None, "kn"), ("जी हाँ, ठीक है", O, "accept", None, "hi"),
("yes!! earlier is better", OB, "accept", None, "en"), ("ok I'll take the 5 o'clock", O, "accept", None, "en"), ("done 👍", O, "accept", None, "en"),
# decline
("no, too short notice for me", O, "decline", None, "en"), ("nahi ho paayega kal", O, "decline", None, "hi"), ("aagalla, thanks", O, "decline", None, "kn"),
("ಇಲ್ಲ, ಬೇಡ", O, "decline", None, "kn"), ("I'll stay with my current date", OB, "decline", None, "en"), ("not interested", O, "decline", None, "en"),
("no ji", O, "decline", None, "hi"),
# counter
("can I come at quarter past five?", O, "counter", "17:15", "en"), ("5:45 aadre bartini", O, "counter", "17:45", "kn"), ("6 baje ho sakta hai?", O, "counter", "18:00", "hi"),
("any chance of 4:45?", O, "counter", "16:45", "en"), ("ಆರು ಗಂಟೆಗೆ ಬರಬಹುದಾ?", O, "counter", "18:00", "kn"), ("साढ़े पाँच बजे चलेगा?", O, "counter", "17:30", "hi"),
("yes but 5:30 pls", O, "counter", "17:30", "en"), ("can make it by 6:15", O, "counter", "18:15", "en"),
# cancel
("nale barakke aagolla, sorry madam", B, "cancel", None, "kn"), ("please cancel tomorrow's appointment", B, "cancel", None, "en"), ("kal nahi aa sakunga", B, "cancel", None, "hi"),
("cancel it, I got the treatment done elsewhere", B, "cancel", None, "en"), ("ನಾಳೆಯ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ರದ್ದು ಮಾಡಿ", B, "cancel", None, "kn"), ("मेरा अपॉइंटमेंट रद्द कर दीजिए", B, "cancel", None, "hi"),
("can't make it tomorrow, sorry", B, "cancel", None, "en"), ("I won't come, cancel please", B, "cancel", None, "en"), ("nale ge barolla", B, "cancel", None, "kn"),
("sick, cannot come", B, "cancel", None, "en"),
# reschedule
("can we do it next Monday instead?", B, "reschedule", None, "en"), ("kal nahi, parso ka time milega?", B, "reschedule", None, "hi"), ("nale beda, nadiddu bartini?", B, "reschedule", None, "kn"),
("please shift me to next week", B, "reschedule", None, "en"), ("ಬೇರೆ ದಿನ ಕೊಡಿ", B, "reschedule", None, "kn"), ("अगले हफ़्ते का टाइम दे दीजिए", B, "reschedule", None, "hi"),
("any slot on Saturday instead?", B, "reschedule", None, "en"),
# confirm
("yes, coming tomorrow", B, "confirm", None, "en"), ("confirmed 👍", B, "confirm", None, "en"), ("haan kal aaungi", B, "confirm", None, "hi"),
("naale bartini sir", B, "confirm", None, "kn"), ("ಸರಿ ನಾಳೆ ಸಿಗೋಣ", B, "confirm", None, "kn"), ("I'll be there on time", B, "confirm", None, "en"),
# question
("how long will the cleaning take?", B, "question", None, "en"), ("parking ide na?", B, "question", None, "kn"), ("kitne baje tak khula hai clinic?", B, "question", None, "hi"),
("do you take card payment?", B, "question", None, "en"), ("ಎಷ್ಟು ಹೊತ್ತು ಆಗುತ್ತದೆ?", B, "question", None, "kn"), ("is the 5pm with Dr. Shetty or Dr. Rao?", O, "question", None, "en"),
# other
("hello", None, "other", None, "en"), ("thanks a lot", B, "other", None, "en"), ("namaste", None, "other", None, "hi"),
("who gave you my number", None, "other", None, "en"), ("🙂", None, "other", None, "other"), ("my gums are bleeding", None, "other", None, "en"),
]
offer = "Cleaning and polishing on Fri, 4 Dec at 5:00 pm with Dr. Shetty"
booking = "Cleaning and polishing on Fri, 4 Dec at 5:00 pm with Dr. Shetty"
later = "Cleaning and polishing on Sat, 12 Dec at 11:00 am with Dr. Shetty"
with open("triage-holdout.jsonl", "w") as f:
    for i, (text, ctx, intent, time, lang) in enumerate(rows, 1001):
        c = ctx or ""
        f.write(json.dumps({"id": i, "text": text, "offer": offer if "o" in c else None,
            "booking": (later if "o" in c else booking) if "b" in c else None,
            "intent": intent, "time": time, "lang": lang}, ensure_ascii=False) + "\n")
print(len(rows))
