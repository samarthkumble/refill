# Spanish, French and German patient messages, for judges who will test in their own language.
# Written and committed before the first model run on them; the live prompt (v2) was not changed for them.
import json
O, B, OB = "o", "b", "ob"
rows = [
("Sí, me lo quedo", O, "accept", None, "es"), ("Oui, je le prends !", O, "accept", None, "fr"), ("Ja, gerne, buchen Sie mich ein", O, "accept", None, "de"),
("No, gracias, mantengo mi cita", OB, "decline", None, "es"), ("Non merci, je garde mon rendez-vous", OB, "decline", None, "fr"), ("Nein danke, das passt mir nicht", O, "decline", None, "de"),
("¿Puedo ir a las 5:30 en vez de a las 5?", O, "counter", "17:30", "es"), ("Est-ce que 17h15 serait possible ?", O, "counter", "17:15", "fr"), ("Ginge auch 17:45 Uhr?", O, "counter", "17:45", "de"),
("Lo siento, mañana no puedo ir. Cancele la cita, por favor", B, "cancel", None, "es"), ("Désolé, je ne pourrai pas venir demain, annulez s'il vous plaît", B, "cancel", None, "fr"), ("Ich kann morgen leider nicht kommen, bitte absagen", B, "cancel", None, "de"),
("¿Podemos pasarla a la semana que viene?", B, "reschedule", None, "es"), ("On peut la décaler à lundi prochain ?", B, "reschedule", None, "fr"), ("Können wir den Termin auf nächste Woche verschieben?", B, "reschedule", None, "de"),
("Confirmado, mañana estaré allí", B, "confirm", None, "es"), ("C'est noté, je serai là demain", B, "confirm", None, "fr"), ("Ich komme morgen, danke für die Erinnerung", B, "confirm", None, "de"),
("¿Cuánto cuesta la limpieza?", B, "question", None, "es"), ("Est-ce qu'il y a un parking ?", B, "question", None, "fr"), ("Kann ich mit Karte bezahlen?", B, "question", None, "de"),
("Hola, buenos días", None, "other", None, "es"), ("Merci beaucoup !", B, "other", None, "fr"), ("Wer ist da?", None, "other", None, "de"),
("vale, perfecto", O, "accept", None, "es"), ("d'accord", O, "accept", None, "fr"), ("passt, bis dann", O, "accept", None, "de"),
("mañana no puedo, pero ¿tienen algo el sábado?", B, "reschedule", None, "es"), ("je ne viendrai pas", B, "cancel", None, "fr"), ("geht nicht, ich bin krank", B, "cancel", None, "de"),
]
offer = "Cleaning and polishing on Fri, 4 Dec at 5:00 pm with Dr. Shetty"
booking = "Cleaning and polishing on Fri, 4 Dec at 5:00 pm with Dr. Shetty"
later = "Cleaning and polishing on Sat, 12 Dec at 11:00 am with Dr. Shetty"
with open("triage-global.jsonl", "w") as f:
    for i, (text, ctx, intent, time, lang) in enumerate(rows, 2001):
        c = ctx or ""
        f.write(json.dumps({"id": i, "text": text, "offer": offer if "o" in c else None,
            "booking": (later if "o" in c else booking) if "b" in c else None,
            "intent": intent, "time": time, "lang": lang}, ensure_ascii=False) + "\n")
print(len(rows))
