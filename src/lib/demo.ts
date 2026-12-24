import type { Db } from "./db";
import { addMin, at, local, type Lang } from "./time";

/**
 * A fictional clinic for one visitor: tomorrow's schedule for two dentists, a waitlist with varied constraints,
 * and five patients whose phones the visitor can play. All names and numbers are made up.
 */
export async function createDemoClinic(db: Db, opts: { ttlSec?: number; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const tz = "Asia/Kolkata";
  return db.tx(async (t) => {
    await t.q("delete from clinics where demo and created_at < now() - interval '1 day'");
    const [c] = await t.q<{ id: string }>(
      `insert into clinics (name, city, tz, offer_ttl_sec, wave_size, max_waves, demo) values ('Smile Line Dental', 'Mangaluru', $1, $2, 2, 3, true) returning id`,
      [tz, opts.ttlSec ?? 180]);
    const [shetty] = await t.q<{ id: string }>("insert into dentists (clinic_id, name) values ($1, 'Dr. Shetty') returning id", [c.id]);
    const [rao] = await t.q<{ id: string }>("insert into dentists (clinic_id, name) values ($1, 'Dr. Rao') returning id", [c.id]);

    const today = local(now, tz).date;
    const day = (n: number) => local(addMin(at(today, "12:00", tz), n * 1440), tz).date;
    const tomorrow = day(1);
    const tDow = local(at(tomorrow, "12:00", tz), tz).isoDay;
    const later = day(9);
    const lDow = local(at(later, "12:00", tz), tz).isoDay;
    const everyDay = [1, 2, 3, 4, 5, 6, 7];

    let n = 0;
    const patient = async (name: string, lang: Lang, extra: { travel?: number; visits?: number; noShows?: number } = {}) => {
      n++;
      const [p] = await t.q<{ id: string }>(
        "insert into patients (clinic_id, name, phone, lang, travel_min, visits, no_shows) values ($1, $2, $3, $4, $5, $6, $7) returning id",
        [c.id, name, `+91 90000 ${String(10000 + n).slice(1)}`, lang, extra.travel ?? 45, extra.visits ?? 0, extra.noShows ?? 0]);
      return p.id;
    };
    const book = async (dentist: string, pid: string, code: string, date: string, hhmm: string) => {
      const [{ minutes }] = await t.q<{ minutes: number }>("select minutes from procedures where code = $1", [code]);
      const s = at(date, hhmm, tz);
      const [a] = await t.q<{ id: string }>(
        `insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during)
         values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)')) returning id`,
        [c.id, dentist, pid, code, s.toISOString(), addMin(s, minutes).toISOString()]);
      return a.id;
    };
    const wait = async (pid: string, code: string, o: { windows?: { days: number[]; from: string; to: string }[]; urgency?: number; daysAgo: number; current?: string; notes: string; dentist?: string }) => {
      await t.q(
        `insert into waitlist (clinic_id, patient_id, procedure_code, dentist_id, windows, notes, urgency, current_appointment_id, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, now() - make_interval(days => $9))`,
        [c.id, pid, code, o.dentist ?? null, JSON.stringify(o.windows ?? []), o.notes, o.urgency ?? 1, o.current ?? null, o.daysAgo]);
    };

    // the five patients a visitor can play
    const priya = await patient("Priya Nayak", "kn", { visits: 3 });
    const rahul = await patient("Rahul Verma", "hi", { travel: 20, visits: 2 });
    const meena = await patient("Meena D'Souza", "en", { travel: 30, visits: 1 });
    const fatima = await patient("Fatima Sheikh", "hi", { travel: 40 });
    const kiran = await patient("Kiran Rai", "en", { noShows: 2, visits: 1 });
    const arjun = await patient("Arjun Kamath", "kn");
    // visitors who write in their own language (dental tourism and expats in Mangaluru)
    const lucia = await patient("Lucía García", "es", { travel: 30 });
    const camille = await patient("Camille Dubois", "fr", { travel: 20, visits: 1 });
    const jonas = await patient("Jonas Weber", "de", { travel: 40 });

    // the rest of tomorrow's book
    const fill = ["Anil Bhat", "Deepa Rao", "Suresh Pai", "Lata Kini", "Vikram Hegde", "Nisha Prabhu", "Ganesh Acharya", "Rekha Shenoy",
      "Mohan Kudva", "Asha Kamath", "Ravi Shetty", "Sunita Bhandary", "Harish Nayak"];
    const ids: string[] = [];
    for (const f of fill) ids.push(await patient(f, f.length % 3 === 0 ? "hi" : f.length % 2 ? "kn" : "en", { visits: 2 }));
    const S = shetty.id, R = rao.id;
    await book(S, ids[0], "consult", tomorrow, "09:30");
    await book(S, ids[1], "rct", tomorrow, "10:00");
    await book(S, ids[2], "filling", tomorrow, "11:30");
    await book(S, ids[3], "cleaning", tomorrow, "12:30");
    await book(S, ids[4], "crown_fit", tomorrow, "14:30");
    await book(S, ids[5], "cleaning", tomorrow, "16:00");
    await book(S, priya, "cleaning", tomorrow, "17:00");
    await book(S, ids[6], "extraction", tomorrow, "18:00");
    await book(R, ids[7], "cleaning", tomorrow, "09:00");
    await book(R, ids[8], "filling", tomorrow, "10:00");
    await book(R, ids[9], "rct", tomorrow, "11:00");
    await book(R, ids[10], "consult", tomorrow, "15:00");
    await book(R, ids[11], "filling", tomorrow, "16:30");
    await book(R, ids[12], "cleaning", tomorrow, "18:30");
    const rahulLater = await book(S, rahul, "cleaning", later, "11:00");

    await wait(rahul, "cleaning", { daysAgo: 12, current: rahulLater, windows: [{ days: [tDow, lDow, 1, 2, 3, 4, 5].filter((d, i, a) => a.indexOf(d) === i), from: "16:00", to: "20:00" }, { days: [lDow], from: "09:00", to: "13:00" }],
      notes: "Wants an earlier cleaning; free weekday evenings after 4; lives 20 min away" });
    await wait(meena, "cleaning", { daysAgo: 5, urgency: 2, notes: "Sensitivity on the lower left; any time works" });
    await wait(fatima, "cleaning", { daysAgo: 8, windows: [{ days: everyDay, from: "09:00", to: "13:00" }], notes: "Mornings only (school run after 1 pm)" });
    await wait(kiran, "consult", { daysAgo: 3, notes: "Wants a quick check-up" });
    await wait(arjun, "rct", { daysAgo: 6, urgency: 3, notes: "Root canal, in pain, any slot of an hour" });
    await wait(lucia, "filling", { daysAgo: 10, urgency: 2, notes: "In Mangaluru for three weeks; wants the filling done before she flies home to Madrid" });
    await wait(camille, "consult", { daysAgo: 4, dentist: rao.id, notes: "Lives in Mangaluru; prefers Dr. Rao" });
    await wait(jonas, "crown_fit", { daysAgo: 7, windows: [{ days: everyDay, from: "09:00", to: "13:00" }], notes: "Crown fitting; mornings only" });

    await t.q("update patients set playable = true where id = any($1::uuid[])", [[priya, rahul, meena, fatima, kiran, lucia, camille, jonas]]);
    return { clinicId: c.id, players: { priya, rahul, meena, fatima, kiran, lucia, camille, jonas } };
  });
}

type Row = [string, string, string, string?]; // time, name, treatment, front-desk note

/** Tomorrow, completely full. The notes are what a receptionist knows and a calendar does not. */
const RAO: Row[] = [
  ["09:00", "Asha Kamath", "rct"], ["10:00", "Mohan Kudva", "filling", "Flies back to Dubai tomorrow night, home again only in March"], ["10:45", "Ravi Shetty", "consult"],
  ["11:00", "Sunita Bhandary", "crown_fit", "Her temporary crown keeps falling off; the new one came from the lab today"], ["11:45", "Rekha Shenoy", "consult"],
  ["12:00", "Latha Pai", "extraction"], ["12:30", "Kavya Hegde", "cleaning", "Works in the building next door"], ["13:00", "Nisha Prabhu", "cleaning"],
  ["13:30", "Harish Nayak", "filling"], ["14:15", "Tara Pinto", "consult"], ["14:30", "Vinod Rai", "rct"],
  ["15:30", "Geetha Udupa", "crown_fit", "Comes from Kundapura by bus with her son, two hours each way; he took leave for this"],
  ["16:15", "Imran Khan", "filling", "Diabetic: needs a slot soon after lunch, not later in the evening"], ["17:00", "Shreya Rao", "rct"],
  ["18:00", "Nithin Poojary", "filling", "We already moved him twice last month and he was upset"], ["18:45", "Pooja Alva", "consult"], ["19:00", "Raghav Bhat", "rct"],
];
const SHETTY: Row[] = [
  ["09:00", "Anil Bhat", "cleaning"], ["09:30", "Deepa Rao", "filling"], ["10:15", "Lata Kini", "cleaning"], ["10:45", "Yusuf Ali", "consult"], ["11:00", "Suresh Pai", "filling"],
  ["11:45", "Vikram Hegde", "extraction"], ["12:15", "Anitha Dsa", "filling"], ["13:00", "Ganesh Acharya", "extraction"], ["13:30", "Smitha Jain", "cleaning"], ["14:00", "Prakash Naik", "filling"],
  ["14:45", "Reena Pinto", "consult"], ["15:00", "Karthik Bhat", "cleaning"], ["15:30", "Usha Kini", "filling"], ["16:15", "Manoj Salian", "filling"], ["17:00", "Priya Nayak", "cleaning"],
  ["17:30", "Divya Shenoy", "cleaning"], ["18:00", "Farhan Sheikh", "cleaning", "Student, stays in the hostel opposite, says any day is fine"], ["18:30", "Joel Dsouza", "filling"], ["19:15", "Seema Rai", "filling"],
];

/**
 * The clinic a visitor opens: tomorrow is full, Arjun's tooth hurts, and making room means asking the right people.
 * The later days have free time. All names and stories are made up.
 */
export async function createFullClinic(db: Db, opts: { ttlSec?: number; now?: Date; emergency?: boolean } = {}) {
  const now = opts.now ?? new Date();
  const tz = "Asia/Kolkata";
  return db.tx(async (t) => {
    await t.q("delete from clinics where demo and created_at < now() - interval '1 day'");
    const [c] = await t.q<{ id: string }>(
      "insert into clinics (name, city, tz, offer_ttl_sec, wave_size, max_waves, demo) values ('Smile Line Dental', 'Mangaluru', $1, $2, 2, 3, true) returning id", [tz, opts.ttlSec ?? 180]);
    const dentist = async (name: string, does: string[] | null) =>
      (await t.q<{ id: string }>("insert into dentists (clinic_id, name, does) values ($1, $2, $3) returning id", [c.id, name, does]))[0].id;
    const shetty = await dentist("Dr. Shetty", ["consult", "cleaning", "filling", "extraction"]);
    const rao = await dentist("Dr. Rao", null);
    const today = local(now, tz).date;
    const day = (n: number) => local(addMin(at(today, "12:00", tz), n * 1440), tz).date;
    const LANGS: Record<string, Lang> = { "Priya Nayak": "kn", "Nisha Prabhu": "kn", "Arjun Kamath": "en", "Farhan Sheikh": "hi", "Rahul Verma": "hi", "Lucía García": "es" };
    const ids: Record<string, string> = {};
    const patient = async (name: string, x: { travel?: number; visits?: number } = {}) => ids[name] ??= (await t.q<{ id: string }>(
      "insert into patients (clinic_id, name, phone, lang, travel_min, visits) values ($1, $2, $3, $4, $5, $6) returning id",
      [c.id, name, `+91 90000 ${String(10001 + Object.keys(ids).length).slice(1)}`, LANGS[name] ?? "en", x.travel ?? 30, x.visits ?? 2]))[0].id;
    const book = async (dentistId: string, name: string, code: string, date: string, hhmm: string, note = "") => {
      const [{ minutes }] = await t.q<{ minutes: number }>("select minutes from procedures where code = $1", [code]);
      const s = at(date, hhmm, tz);
      return (await t.q<{ id: string }>(
        `insert into appointments (clinic_id, dentist_id, patient_id, procedure_code, during, note) values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'), $7) returning id`,
        [c.id, dentistId, await patient(name), code, s.toISOString(), addMin(s, minutes).toISOString(), note]))[0].id;
    };
    await t.q("update clinics set closed_on = array[$2::date] where id = $1", [c.id, today]); // the story starts on a holiday evening
    await patient("Arjun Kamath", { travel: 30 }); // first phone the visitor sees
    if (opts.emergency) await t.q("insert into emergency_slots (clinic_id, dentist_id, at) values ($1, $2, '10:00')", [c.id, rao]); // the same day in a clinic that keeps a slot for pain
    for (const [h, n, code, note] of RAO) if (!opts.emergency || h !== "10:00") await book(rao, n, code, day(1), h, note);
    for (const [h, n, code, note] of SHETTY) await book(shetty, n, code, day(1), h, note);
    // the next days are busy but not full
    const later: [number, string, string, string, string][] = [
      [2, rao, "Bharath Kulal", "rct", "09:00"], [2, rao, "Chitra Mallya", "filling", "11:00"], [2, rao, "Eshwar Gowda", "rct", "13:00"], [2, rao, "Fiona Lobo", "crown_fit", "16:00"], [2, rao, "Girish Kotian", "rct", "18:00"],
      [2, shetty, "Hema Suvarna", "cleaning", "10:00"], [2, shetty, "Ismail Beary", "filling", "13:00"], [2, shetty, "Jyothi Karkera", "extraction", "17:00"],
      [3, rao, "Kiran Mendon", "rct", opts.emergency ? "10:30" : "10:00"], [3, rao, "Lokesh Amin", "filling", "15:00"], [3, shetty, "Meghana Bangera", "cleaning", "09:30"], [3, shetty, "Naveen Shetty", "filling", "18:00"],
    ];
    for (const [d, den, n, code, h] of later) await book(den, n, code, day(d), h);

    const rahulLater = await book(shetty, "Rahul Verma", "cleaning", day(9), "11:00");
    const wait = async (name: string, code: string, o: { urgency?: number; daysAgo: number; current?: string; notes: string; from?: string }) => t.q(
      `insert into waitlist (clinic_id, patient_id, procedure_code, windows, notes, urgency, current_appointment_id, created_at) values ($1, $2, $3, $4, $5, $6, $7, now() - make_interval(days => $8))`,
      [c.id, await patient(name), code, JSON.stringify(o.from ? [{ days: [1, 2, 3, 4, 5, 6, 7], from: o.from, to: "20:00" }] : []), o.notes, o.urgency ?? 1, o.current ?? null, o.daysAgo]);
    await wait("Arjun Kamath", "rct", { daysAgo: 2, urgency: 2, notes: "Needs a root canal on the lower right; waiting for a free hour with Dr. Rao" });
    await wait("Rahul Verma", "cleaning", { daysAgo: 12, current: rahulLater, from: "16:00", notes: "Wants an earlier cleaning; free after 4" });
    await wait("Meena D'Souza", "cleaning", { daysAgo: 5, urgency: 2, notes: "Sensitivity on the lower left; any time works" });
    await wait("Lucía García", "filling", { daysAgo: 10, urgency: 2, notes: "In Mangaluru for three weeks; flies home to Madrid soon" });

    const play = ["Arjun Kamath", "Kavya Hegde", "Nisha Prabhu", "Farhan Sheikh", "Priya Nayak", "Rahul Verma", "Meena D'Souza", "Lucía García"];
    await t.q("update patients set playable = true where id = any($1::uuid[])", [play.map((n) => ids[n])]);
    return { clinicId: c.id, ids, rao, shetty };
  });
}
