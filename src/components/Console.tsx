"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { ClinicState } from "@/lib/state";
import StartDemo from "./StartDemo";
import Book, { dayLabel, first, Lock, OPEN_CASE, t12, useTick, type Case } from "./Book";

type S = ClinicState;
type Phone = S["phones"][number];

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const LANG: Record<string, string> = { en: "English", kn: "Kannada", hi: "Hindi", es: "Spanish", fr: "French", de: "German" };
const PAINFUL = "My tooth is hurting badly since last night, couldn't sleep. Any time tomorrow please";

export default function Console({ id }: { id: string }) {
  const [s, setS] = useState<S | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [before, setBefore] = useState(false);
  const [names, setNames] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const skew = useRef(0);
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const r = await fetch(`/api/clinics/${id}/state`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      skew.current = new Date(j.now).getTime() - Date.now();
      setS(j);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      inflight.current = false;
    }
  }, [id]);

  useEffect(() => {
    const kick = setTimeout(refresh, 0);
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 1200);
    return () => { clearTimeout(kick); clearInterval(t); };
  }, [refresh]);

  const now = useCallback(() => Date.now() + skew.current, []);
  const k = s?.cases[0];
  const [called, setCalled] = useState<number | null>(null);
  const asked = useMemo(() => (s?.phones ?? []).filter((p) => p.ask?.status === "sent" || urgentAsked(k, p)), [s, k]);
  // the phone moves on by itself to the next person who still has to answer, a moment after the last reply
  const nextUp = asked.length && !asked.some((p) => p.id === sel) ? asked[0].id : null;
  useEffect(() => { if (!nextUp) return; const t = setTimeout(() => setSel(nextUp), 1900); return () => clearTimeout(t); }, [nextUp]);

  const winner = k?.status === "done" ? k.patientId : null;
  useEffect(() => { if (!winner) return; const t = setTimeout(() => setSel(winner), 400); return () => clearTimeout(t); }, [winner]);

  if (!s) return <main className="opening">{err ? <span className="err">Couldn&apos;t open the clinic: {err}</span> : "Opening your clinic…"}</main>;

  const act = async (body: object) => { try { await post(`/api/clinics/${id}/actions`, body); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } await refresh(); };
  const openPhone = (pid: string) => { setSel(pid); setSheet(true); setTimeout(() => document.querySelector<HTMLElement>(".ph-chips button")?.focus({ preventScroll: true }), 60); };
  const pain = async () => {
    const p = s.phones.find((x) => x.name.startsWith("Arjun")) ?? s.phones[0];
    setSel(p.id);
    await post(`/api/clinics/${id}/messages`, { patientId: p.id, body: PAINFUL, providerId: crypto.randomUUID() }).catch((e) => setErr(String(e)));
    refresh();
  };
  const turn = k?.status === "approval" ? "clinic" : k?.status === "asking" && asked.length ? "phone" : null;
  const up = asked.find((p) => p.id === sel) ?? asked[0];

  const alarm = alarmIn(s);
  return (
    <div className={`console ${sheet ? "sheet-open" : ""}`}>
      <header className="top">
        <Link href="/" className="wordmark">Refill</Link>
        <p>Finds a slot for urgent patients when the dental clinic is full</p>
      </header>
      <Steps k={k} free={!!s?.kept.length} />
      <Guide s={s} k={k} up={up} onStart={pain} onOpen={openPhone} onPhones={() => setSheet(true)} />
      {err && <p className="err bar">{err}</p>}
      <main className="stage">
        <section className={`zone clinic ${turn === "clinic" ? "turn" : ""}`} aria-label="The clinic's screen">
          <h2 className="zone-h">The clinic&apos;s screen <span>what the front desk and the dentist see</span></h2>
          {alarm && alarm.id !== called && <p className="alarm" role="alert"><b>Call {alarm.patient} now.</b> {ALARM[alarm.sign] ?? "A danger sign"} in a message to the clinic. Refill told {alarm.patient} to go to a hospital and booked nothing. <button onClick={() => setCalled(alarm.id)}>Called</button></p>}
          <div className="clinic-in">
            <Decision s={s} k={k} onOpen={openPhone} onApprove={() => act({ type: "approve_case", caseId: k!.id })} onStop={() => act({ type: "stop_case", caseId: k!.id })} onDesk={(appointmentId, ask) => act({ type: "desk_says", appointmentId, ask })} onAnyway={() => act({ type: "ask_anyway", caseId: k!.id })} />
            <section className="day" aria-label="Tomorrow's appointments">
              <header>
                <h3>{dayLabel(`${s.day}T12:00:00+05:30`, s.clinic.tz)}</h3>
                {k?.status === "done" && !k.gone && <div className="switch" role="group" aria-label="Which day to show">
                  <button aria-pressed={before} onClick={() => setBefore(true)}>Before</button>
                  <button aria-pressed={!before} onClick={() => setBefore(false)}>After</button>
                </div>}
              </header>
              <Book s={s} k={k} names={names} before={before && k?.status === "done"} onFree={names ? (a) => act({ type: "free", appointmentId: a }) : undefined} />
              {k && <label className="names"><input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} /> Show every name</label>}
            </section>
          </div>
        </section>
        <aside className={`zone patients ${turn === "phone" ? "turn" : ""} ${turn === "clinic" ? "resting" : ""}`} aria-label="Patients' phones">
          <h2 className="zone-h">The patients&apos; phones <span>WhatsApp</span></h2>
          <button className="sheet-x" onClick={() => setSheet(false)}>Back to the clinic</button>
          <Phones s={s} k={k} id={id} sel={sel} setSel={setSel} onChange={refresh} />
        </aside>
      </main>
      <div className="below">
        <Log s={s} />
        <details className="more">
          <summary>More of the clinic: what happens when the AI fails, emergency slots, cancelled slots, the waitlist</summary>
          <div className="more-in">
            <Chaos s={s} onSet={(chaos) => act({ type: "settings", chaos, ttlSec: s.clinic.ttlSec })} />
            <section className="block">
              <h2>Slots kept for emergencies</h2>
              <p>One dentist told us their clinic keeps two fixed slots a day for patients with severe pain or swelling who call. Refill uses such a slot first, never moves anyone into it, and asks people to move only when it is taken.</p>
              <StartDemo emergency plain label="Open a day with a free emergency slot" />
            </section>
            <Refills s={s} now={now} />
            <Waitlist s={s} id={id} onChange={refresh} />
          </div>
        </details>
      </div>
    </div>
  );
}

/** The newest danger sign: it stays until a person says they have called. */
const ALARM: Record<string, string> = { breathing: "Trouble breathing", swallowing: "Trouble swallowing", spreading_swelling: "Spreading swelling", bleeding: "Bleeding that does not stop", injury: "An injury" };
const alarmIn = (s: S) => {
  const t = s.trace.find((x) => x.kind === "emergency"), d = t?.data as { patient?: string; sign?: string } | undefined;
  return t && d?.patient ? { id: t.id, patient: d.patient, sign: d.sign ?? "" } : null;
};

const urgentAsked = (k: Case | undefined, p: Phone) => !!k && k.patientId === p.id && k.consent === "asked" && ["planning", "asking"].includes(k.status);

// ---------------------------------------------------------------- where we are, in four steps

const STEPS = ["A patient in pain writes in", "Refill finds who could move", "Each of them says yes", "The dentist approves"];
const SLOT_STEPS = ["A patient in pain writes in", "The emergency slot is free", "The patient says yes", "The dentist approves"];

function Steps({ k, free }: { k: Case | undefined; free: boolean }) {
  const steps = k?.code === "emergency" || (!k && free) ? SLOT_STEPS : STEPS;
  const at = !k ? 0 : k.status === "failed" && k.lastResort ? 1 : { planning: 1, asking: 2, approval: 3, done: 4 }[k.status] ?? -1;
  return (
    <ol className={`steps ${at === 4 ? "all" : ""}`} aria-label="Progress">
      {steps.map((x, i) => <li key={x} data-t={`Step ${i + 1} of 4: ${x}`} className={i < at ? "past" : i === at ? "here" : ""} aria-current={i === at ? "step" : undefined}><i>{i < at ? <Tick /> : i + 1}</i>{x}</li>)}
    </ol>
  );
}
const Tick = () => <svg width="13" height="11" viewBox="0 0 13 11" aria-hidden="true"><path d="M1.5 5.8 4.8 9 11.5 1.8" fill="none" stroke="currentColor" strokeWidth="2.4" /></svg>;

// ---------------------------------------------------------------- the demo's own voice: who you are now. Never part of the clinic's screen

function Guide({ s, k, up, onStart, onOpen, onPhones }: { s: S; k: Case | undefined; up: Phone | undefined; onStart: () => void; onOpen: (id: string) => void; onPhones: () => void }) {
  const [busy, setBusy] = useState(false);
  const n = up ? first(up.name) : "", tz = s.clinic.tz;
  const start = up ? up.ask?.start ?? k?.start : null, at = start ? `${dayLabel(start, tz).split(" ")[0]} ${t12(start, tz)}` : "";
  const [who, what, btn, go]: [string, string, string?, (() => void)?] =
    !k ? ["You are Arjun.", s.kept.length ? "Your tooth hurts badly, and only the emergency slot is left." : "Your tooth hurts badly, and tomorrow is full.", "Write to the clinic", onStart]
    : k.status === "asking" && up ? [`You are ${n}.`, up.id === k.patientId ? `The clinic can see you ${at}${k.asks.length ? ", if others agree" : ""}. Does it suit you?` : `The clinic asks if you can come ${at} instead.`, `Answer as ${n}`, () => onOpen(up.id)]
    : k.status === "approval" ? [`You are ${k.dentist ?? "the dentist"}.`, k.asks.length ? "Everyone has said yes. The last word is yours." : `${first(k.patient)} has said yes. The last word is yours.`]
    : k.gone ? ["Finished.", `${first(k.patient)}'s visit was cancelled or changed.`]
    : k.visitAt ? ["Finished.", `${first(k.patient)} got a free time after all.`]
    : k.status === "failed" && k.lastResort ? ["You are the front desk.", "The notes leave no way. You decide."]
    : k.status === "done" ? k.code === "emergency" ? ["Nobody had to move.", "When this slot is taken too, Refill asks people to move."] : ["That is the whole idea.", "Try again, and answer “I can only come after 5” as Arjun."]
    : OPEN_CASE.includes(k.status) ? ["Refill is working.", "Nothing for you to do."] : ["Finished.", "Nobody was moved."];
  return (
    <div className="guide" role="status">
      <p><b>{who}</b> {what}</p>
      {btn && <button className="btn" disabled={busy} onClick={() => { setBusy(true); go!(); setTimeout(() => setBusy(false), 1200); }}>{btn}</button>}
      {k && !OPEN_CASE.includes(k.status) && <Link className="btn" href="/">Start again</Link>}
      {k?.status === "done" && !k.gone && k.code !== "emergency" && <StartDemo emergency plain label="Try an emergency slot" />}
      <button className="to-phones" onClick={onPhones}>Phones</button>
    </div>
  );
}

// ---------------------------------------------------------------- the one thing to read: who gets which time, and what it needs

const SAID: Record<string, string> = { sent: "Waiting", asked: "Waiting", agreed: "Yes", yes: "Yes", moved: "Moved", booked: "Booked", declined: "No", conditional: "Another time", expired: "No reply", withdrawn: "Not needed", ruled: "Left alone" };

function Decision({ s, k, onOpen, onApprove, onStop, onDesk, onAnyway }: { s: S; k: Case | undefined; onOpen: (id: string) => void; onApprove: () => void; onStop: () => void; onDesk: (appointmentId: string, ask: boolean) => void; onAnyway: () => void }) {
  const [busy, setBusy] = useState(false);
  const tz = s.clinic.tz;
  const press = async (f: () => void) => { setBusy(true); try { await f(); } finally { setTimeout(() => setBusy(false), 1500); } };
  const booked = s.appointments.filter((a) => a.status === "booked").length;
  const clock = (iso: string) => t12(iso, tz).replace(" ", "\u00a0"); // a time never breaks over two lines
  const day = (iso: string) => `${dayLabel(iso, tz).split(" ")[0]}\u00a0${clock(iso)}`;
  if (!k) return (
    <section className="decide" aria-live="polite">
      <h1>{s.kept.length ? "Only the emergency slot is left." : "Tomorrow is full."}</h1>
      <p className="lead">{s.kept.length ? `${booked} visits are booked, and there is no free hour.` : `All ${booked} visits are taken.`} Arjun has been on the waitlist for a root canal, one hour, and tonight his tooth hurts.</p>
      <p className="lead">{s.kept.length ? `This clinic keeps ${clock(s.kept[0].start)} free every day for patients in pain. Refill uses that first, and asks people to move only when it is taken.` : "Refill can ask the right people to move. Nobody is moved without a yes."}</p>
    </section>
  );
  const n = first(k.patient), time = k.start ? clock(k.start) : "";
  const seen = new Set<string>();
  const rows = [...k.asks].reverse().filter((a) => !seen.has(a.appointmentId) && seen.add(a.appointmentId)).sort((a, b) => +new Date(a.was) - +new Date(b.was));
  const inPlan = rows.filter((a) => ["sent", "agreed", "moved"].includes(a.status)), out = rows.filter((a) => !inPlan.includes(a));
  const waiting = inPlan.filter((a) => a.status === "sent").length + (k.consent === "yes" ? 0 : 1);
  const kept = s.appointments.filter((a) => a.leave && a.status === "booked"), byAI = kept.filter((a) => !a.desk);
  const did = s.trace.filter((t) => (t.data as { caseId?: string })?.caseId === k.id);
  const why = (did.find((t) => t.kind === "asked")?.data as { why?: string } | undefined)?.why;
  const said = (pid: string, from: string) => s.phones.find((p) => p.id === pid)?.messages.filter((m) => m.dir === "in" && new Date(m.at) > new Date(from)).at(-1)?.body;
  const and = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
  const names = (st: string) => inPlan.filter((a) => a.status === st).map((a) => first(a.patient));
  const listed = s.waitlist.find((w) => w.patient === k.patient)?.notes;
  const last = k.status === "failed" ? k.lastResort?.filter((x) => !x.free) : null, also = and((k.lastResort ?? []).filter((x) => x.free).map((x) => x.name)), lastNames = last ? and(last.map((x) => x.name)) : "";
  const slot = k.code === "emergency"; // the short time the clinic keeps for pain: nobody has to move
  const total = inPlan.length + 1, long = k.minutes === 60 ? "1 hour" : `${k.minutes} minutes`, treatment = k.proc.replace(/ treatment$/i, "").toLowerCase(), notes = s.appointments.filter((a) => a.note).length;
  const [head, sub] =
    k.status === "planning" ? k.rounds ? ["That time does not work. Looking for another way.", "Nothing has moved."] : [`Looking for a slot for ${n}…`, s.kept.length ? "First the slots kept for emergencies. People are asked only if none is free." : `The AI reads the front desk's ${notes} notes first, so the wrong people are never asked.`]
    : k.status === "asking" ? slot ? [`The emergency slot at ${time} is free.`, `${n} is offered ${long} to ease the pain. Nobody has to move, and the treatment itself stays on the waitlist.`] : names("sent").length ? [`${n} can have ${time} if ${and(names("sent"))} ${names("sent").length === 1 ? "agrees" : "agree"} to move.`, `${k.proc} takes ${long}. Nothing moves until everyone has answered.`] : [`${inPlan.length ? `${and(names("agreed"))} agreed. ` : ""}Does ${time} suit ${n}?`, `${k.proc} takes ${long}. Nothing moves until everyone has answered.`]
    : k.status === "approval" ? [`Give ${n} ${time}?`, slot ? `The emergency slot, ${long}, with ${k.dentist}. Nobody has to move.` : `A ${treatment}, ${long}, with ${k.dentist}. ${inPlan.length ? `${and(names("agreed"))} agreed to move.` : "Nobody has to move."}`]
    : k.gone ? [`${n} no longer has ${time}.`, "The visit was cancelled or changed after it was booked."]
    : k.status === "done" ? [`${n} will be seen at ${time}.`, slot ? "In the slot kept for emergencies. Nobody had to move, and the treatment itself stays on the waitlist." : `One more ${treatment} in a day that was full.`]
    : k.visitAt ? [`${n} has a visit now.`, `${day(k.visitAt)}, in a time that became free. Nobody was asked to move for it.`]
    : last ? [`The notes leave no way. Ask ${lastNames}?`, `${last.some((x) => x.unread) ? `The AI could not read ${last.length > 1 ? "their notes" : "this note"}, so it left ${last.length > 1 ? "them" : "the visit"} alone.` : `The AI left ${last.length > 1 ? "these visits" : "this visit"} alone because of the front desk's ${last.length > 1 ? "notes" : "note"}.`} It is the smallest change left${also ? `, and ${also} would be asked too` : ""}.`]
    : k.status === "failed" ? [`No slot found for ${n}.`, "The front desk has been asked to call. Nobody's visit changed."]
    : ["The day stays as it was.", `Nobody's visit changed. The front desk has been asked to call ${n}.`];
  const open = OPEN_CASE.includes(k.status);
  const row = (key: string, pid: string, name: string, what: ReactNode, status: string, quote?: string, apt?: string) => (
    <li key={key} className={`ask ${status}`}><button onClick={() => onOpen(pid)}><b>{name}</b><span>{what}</span><em>{["agreed", "yes", "moved", "booked"].includes(status) && <Tick />}{SAID[status]}</em>{quote && <q>{quote}</q>}</button>{apt && <button className="fix" onClick={() => press(() => onDesk(apt, false))} disabled={busy}>{k.status === "approval" ? "Don't move" : "Don't ask"} {name}</button>}</li>
  );
  return (
    <section className={`decide d-${k.gone ? "gone" : k.status}`} aria-live="polite">
      <h1>{head}</h1>
      <p className="lead">{sub}</p>
      {k.status === "asking" && byAI.length > 0 && <p className="lead left"><Lock />{byAI.some((a) => !a.noteRead)
        ? <>The AI could not read the front desk&apos;s notes, so {byAI.length === 1 ? "the one person" : `all ${byAI.length} people`} with a note {byAI.length === 1 ? "is" : "are"} left alone.</>
        : <>The AI read the front desk&apos;s notes and left {byAI.length} {byAI.length === 1 ? "person" : "people"} alone. {first(byAI[0].patient)}, for example: {byAI[0].leave}.</>}</p>}
      {last && <>
        <dl className="facts">{k.wroteAfter && <div><dt>{n} wrote since</dt><dd>{k.wroteAfter}</dd></div>}{last.map((x) => <div key={x.id}><dt>{x.name}&apos;s note</dt><dd>{x.note || "none"}</dd></div>)}</dl>
        <div className="act"><button className="btn ink big" disabled={busy} onClick={() => press(onAnyway)}>Ask {lastNames} anyway</button></div>
        <p className="hint">{k.wroteAfter ? `Read what ${n} wrote first, or call.` : `Or call ${n}.`} Nobody&apos;s visit has changed, and everyone can still say no.</p>
      </>}
      {k.status === "approval" && <dl className="facts"><div><dt>{n} wrote</dt><dd>{k.words}</dd></div>{listed && <div><dt>On the waitlist</dt><dd>{listed}</dd></div>}</dl>}
      {k.status === "approval" && <>
        <div className="act">
          <button className="btn ink big" disabled={busy} onClick={() => press(onApprove)}>Yes, give {n} {time}</button>
          <button className="btn big" disabled={busy} onClick={() => press(onStop)}>No, keep the day as it is</button>
        </div>
        <p className="hint">If you say no, everyone keeps their visit and the front desk is asked to call {n}.</p>
      </>}
      {k.start && !k.gone && (open || k.status === "done") && <ul className="asks">
        {row("u", k.patientId, n, <>{k.status === "done" ? "gets" : "offered"} <strong>{day(k.start)}</strong></>, k.status === "done" ? "booked" : k.consent === "yes" ? "yes" : "asked")}
        {inPlan.map((a) => row(a.id, a.patientId, first(a.patient), <>{day(a.was)} <i aria-label="to">→</i> <strong>{day(a.start)}</strong></>, a.status, undefined, k.status === "asking" || k.status === "approval" ? a.appointmentId : undefined))}
        {out.map((a) => row(a.id, a.patientId, first(a.patient), <>keeps {day(a.was)}</>, a.status === "withdrawn" && kept.some((v) => v.desk && v.id === a.appointmentId) ? "ruled" : a.status, said(a.patientId, a.sentAt)))}
      </ul>}
      {k.status === "done" && !k.gone && <dl className="result">{slot ? <div><dt>{k.minutes} min</dt><dd>to ease the pain</dd></div> : <div><dt>{inr(k.price)}</dt><dd>of treatment added, at demo prices</dd></div>}<div><dt>{inPlan.length}</dt><dd>{inPlan.length === 1 ? "visit" : "visits"} moved{inPlan.length ? ", each with a yes" : ""}</dd></div><div><dt>0</dt><dd>visits cancelled, 0 phone calls</dd></div></dl>}
      {k.status === "asking" && <div className="act"><span>{total - waiting} of {total} answered</span><button className="btn quiet" disabled={busy} onClick={() => press(onStop)}>Stop asking</button></div>}
      {k.status === "asking" && why && <p className="reason"><b>Why them?</b> {why}</p>}
      {kept.length > 0 && <details className="alone" key={k.status === "asking" ? "open" : "shut"} open={k.status === "asking"}>
        <summary>{byAI.length < kept.length ? "Left alone by the notes or the front desk" : "Left alone because of the front desk's notes"}: {kept.length}</summary>
        {k.status === "asking" && <p>The AI only suggests. The front desk can change it.</p>}
        <ul>{kept.map((a) => <li key={a.id}><Lock /><b>{first(a.patient)}</b> <span>{a.leave}</span>{k.status === "asking" && <button className="fix" disabled={busy} onClick={() => press(() => onDesk(a.id, true))}>Fine to ask</button>}</li>)}</ul>
      </details>}
    </section>
  );
}

// ---------------------------------------------------------------- what the agent did, and who did it

const VERB: Record<string, string> = { case: "Start", notes: "Read", search: "Search", tool: "Choose", asked: "Ask", reply: "Hear", pain: "Hear", intent: "Hear", approval: "Ready", done: "Move", refused: "Refuse", rolled_back: "Undo",
  desk: "Correct", no_reply: "Wait", quiet_hours: "Wait", wake: "Notice", failed: "Hand over", handoff: "Hand over", declined: "Stop", emergency: "Alert", opening: "Free", ranked: "Rank", wave: "Offer", next_wave: "Offer", filled: "Book", unfilled: "Close" };

function Log({ s }: { s: S }) {
  const tz = s.clinic.tz;
  if (!s.trace.length) return null;
  return (
    <details className="log">
      <summary>Every step so far: what the AI did, and what code did</summary>
      <ol>
        {s.trace.map((t) => {
          const src = (t.data as { source?: string })?.source;
          return (
            <li key={t.id} className={["refused", "rolled_back", "emergency", "failed"].includes(t.kind) ? "hard" : ""}>
              <time>{new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(t.at))}</time>
              <div><b>{VERB[t.kind] ?? t.actor}</b> <span className="by">{src === "model" ? "AI" : t.kind === "desk" ? "Front desk" : "Code"}{t.ms != null && t.ms > 0 ? `, ${t.ms < 950 ? `${t.ms} ms` : `${(t.ms / 1000).toFixed(1)} s`}` : ""}</span><p>{t.summary}</p></div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

function Chaos({ s, onSet }: { s: S; onSet: (v: number) => void }) {
  return (
    <section className="block">
      <h2>When the AI fails</h2>
      <p>Make AI calls fail on purpose. Notes nobody could read protect their patients, only a plain yes counts, and nothing is booked twice.</p>
      <div className="switch" role="group" aria-label="Share of AI calls that fail">
        {[0, 0.5, 0.9].map((v) => <button key={v} aria-pressed={Math.abs(s.clinic.chaos - v) < 0.01} onClick={() => onSet(v)}>{v ? `${v * 100}% fail` : "Working"}</button>)}
      </div>
      <p className="tally">{s.stats.model} read by AI, {s.stats.fallback} by rules, {s.stats.retries} retried. {s.stats.filled} of {s.stats.total} freed slots refilled, {inr(s.stats.recovered)} kept.</p>
    </section>
  );
}

// ---------------------------------------------------------------- refills

const OFFER_LABEL: Record<string, string> = { sent: "no reply yet", accepted: "said yes first", withdrawn: "told it's taken", declined: "said no", expired: "too late", lost: "too late" };

function Refills({ s, now }: { s: S; now: () => number }) {
  useTick();
  const tz = s.clinic.tz;
  const ranked = (openingId: string) => s.trace.find((t) => t.openingId === openingId && t.kind === "ranked")?.data as
    { ranked: { name: string; score: number; reasons: string[] }[]; rejected: { name: string; why: string }[] } | undefined;
  return (
    <section className="block" aria-label="Slot refills">
      <header>
        <h2>Freed slots</h2>
        <span className="sub">{s.clinic.waveSize} per wave · next wave after {s.clinic.ttlSec < 120 ? `${s.clinic.ttlSec}s` : `${Math.round(s.clinic.ttlSec / 60)} min`} · first yes from any wave wins</span>
      </header>
      {s.openings.length === 0 && <p className="empty">No freed slots yet. Cancel as Priya on her phone, or point at a strip in the book and cancel the visit.</p>}
      <div className="refills">
        {s.openings.map((o) => {
          const r = ranked(o.id);
          return (
            <article key={o.id} className={`refill-card st-${o.status}`}>
              <div className="rc-top">
                <div>
                  <b>{t12(o.start, tz)}–{t12(o.end, tz)}</b> <span className="muted">{dayLabel(o.start, tz)} · {o.dentist}</span>
                  <div className="small muted">{o.reason === "moved_up" ? "freed when the winner moved up" : o.reason.replace("_", " ")} · {inr(o.value)}</div>
                </div>
                <span className={`status ${o.status}`}>{o.status === "filled" ? `Refilled by ${first(o.filledBy ?? "")}` : o.status === "offering" ? `Offering · wave ${o.wave}` : o.status === "unfilled" ? "Not refilled" : o.status}</span>
              </div>
              {o.offers.length > 0 && (
                <ul className="lane">
                  {o.offers.map((f) => {
                    const since = Math.max(0, Math.round((now() - new Date(f.sentAt).getTime()) / 1000));
                    return (
                      <li key={f.id} className={`chip-o ${f.status}`}>
                        <span className="av">{f.patient[0]}</span>
                        <span><b>{first(f.patient)}</b><small>wave {f.wave} · {f.status === "sent" ? `${OFFER_LABEL.sent} ${mmss(since)}` : OFFER_LABEL[f.status] ?? f.status}{f.start !== o.start ? ` · at ${t12(f.start, tz)}` : ""}</small></span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {r && (
                <details className="why">
                  <summary>Why these patients · {r.ranked.length} fit, {r.rejected.length} ruled out</summary>
                  <ul>{r.ranked.map((x) => <li key={x.name}><b>{x.name}</b> <span className="score">{x.score} pts</span> <span className="muted">{x.reasons.join(" · ")}</span></li>)}</ul>
                  {r.rejected.length > 0 && <ul className="out">{r.rejected.map((x) => <li key={x.name}><b>{x.name}</b> <span className="muted">{x.why}</span></li>)}</ul>}
                </details>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- phones

/** For a judge who does not read Kannada or Hindi: what a message says, in a few English words. */
const GLOSS: Record<string, string> = {
  move_ask: "Asks if this visit can move to the new time, because another patient needs urgent care", move_wait: "Thanks. Keep your visit for now, we will confirm", move_why: "It is your choice; your visit stays unless you say yes",
  move_done: "Confirmed: your visit is at the new time", move_keep: "No change needed, your visit stays", move_noted: "Understood, we will look for a time that fits", declined_keep: "No problem, your visit stays", handoff: "The front desk will reply shortly",
  offer: "An earlier slot is free. Reply yes to take it", offer_new: "A slot is free. Reply yes to book it", taken: "Sorry, that slot was just taken", booked: "Booked", booked_moved: "Booked at the earlier time", expired: "That slot is no longer free", cancelled: "Your visit is cancelled",
};
const MEANS: Record<string, string> = {
  "hallu novu tumba ide, naale yavaga adru banni antira?": "Kannada: my tooth hurts a lot, can you see me any time tomorrow?", "sari, aagutte": "Kannada: fine, that works", "beda, nanage aagalla": "Kannada: no, I can't",
  "haan theek hai": "Hindi: yes, fine", "kal hi chahiye, 6 baje ke baad": "Hindi: I need it tomorrow itself, after 6", "nahi, mera time mat badlo": "Hindi: no, don't change my time", "nale 5 ge baralla, sorry": "Kannada: can't come at 5 tomorrow, sorry",
  "kal nahi aa paungi, cancel kar dijiye": "Hindi: I can't come tomorrow, please cancel", "haan done, aa jaunga": "Hindi: yes, I'll come", "houdu, barteeni": "Kannada: yes, I'll come",
};

function suggestions(p: Phone, tz: string, urgentAsked: boolean): string[] {
  const local: Record<string, { yes: string; no: string; cancel: string; ask: string }> = {
    es: { yes: "Sí, me lo quedo", no: "No, gracias", cancel: "Lo siento, mañana no puedo ir. Cancele la cita, por favor", ask: "Hola, ¿tienen algo libre antes? Gracias" },
    fr: { yes: "Oui, je le prends !", no: "Non merci", cancel: "Désolé, je ne pourrai pas venir demain, annulez s'il vous plaît", ask: "Bonjour, vous auriez un créneau plus tôt ?" },
    de: { yes: "Ja, gerne!", no: "Nein danke", cancel: "Ich kann morgen leider nicht kommen, bitte absagen", ask: "Hallo, haben Sie früher einen Termin frei?" },
  };
  if (urgentAsked) return ["Yes, please book it", "I can only come after 5", "Is it going to hurt?"];
  const L = local[p.lang];
  if (L) return p.offer ? [L.yes, L.no] : p.booking ? [L.cancel] : [L.ask];
  if (p.ask?.status === "sent") return p.lang === "kn" ? ["sari, aagutte", "ok but only tomorrow itself, after 6", "beda, nanage aagalla"] : p.lang === "hi" ? ["haan theek hai", "kal hi chahiye, 6 baje ke baad", "nahi, mera time mat badlo"] : ["Yes, that's fine", "ok but only tomorrow itself, after 6", "Why me? What happened?", "No, please keep my time"];
  if (p.ask?.status === "agreed") return ["Sorry, I can't after all", "ok thanks"];
  if (p.offer) {
    const later = new Date(new Date(p.offer.start).getTime() + 15 * 60_000);
    const yes = p.lang === "hi" ? "haan done, aa jaunga" : p.lang === "kn" ? "houdu, barteeni" : "yes please!";
    return [yes, `can I come at ${t12(later, tz)} instead?`, "no thanks, I'll keep my date"];
  }
  if (p.booking) {
    const cancel = p.lang === "kn" ? "nale 5 ge baralla, sorry" : p.lang === "hi" ? "kal nahi aa paungi, cancel kar dijiye" : "Sorry, I can't make it, please cancel";
    return [cancel, "Confirmed, I'll be there", "Is there parking near the clinic?"];
  }
  if (p.name.startsWith("Arjun")) return ["My tooth is hurting badly since last night, couldn't sleep. Any time tomorrow please", "hallu novu tumba ide, naale yavaga adru banni antira?"];
  return ["Any earlier slot free?", "hi"];
}

function Phones({ s, k, id, sel, setSel, onChange }: { s: S; k: Case | undefined; id: string; sel: string | null; setSel: (id: string) => void; onChange: () => void }) {
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const part = new Set(k ? [k.patientId, ...k.asks.map((a) => a.patientId)] : []); // only the people in this story, until you ask for more
  const cur = s.phones.find((p) => p.id === sel) ?? s.phones[0];
  const outCount = useMemo(() => Object.fromEntries(s.phones.map((p) => [p.id, p.messages.filter((m) => m.dir === "out").length])), [s.phones]);

  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight, behavior: "smooth" }); }, [cur?.id, cur?.messages.length]);

  if (!cur) return null;
  const sendMsg = async (msg: string) => {
    const m = msg.trim();
    if (!m) return;
    setErr(null); setText("");
    setWaiting((w) => ({ ...w, [cur.id]: outCount[cur.id] ?? 0 }));
    try { await post(`/api/clinics/${id}/messages`, { patientId: cur.id, body: m, providerId: crypto.randomUUID() }); onChange(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const movedTo = s.cases.flatMap((c) => c.asks).find((a) => a.patientId === cur.id && a.status === "moved")?.start;
  const status = cur.booking ? `Visit: ${dayLabel(cur.booking.start, s.clinic.tz)}, ${t12(cur.booking.start, s.clinic.tz)}` : movedTo ? `Visit: ${dayLabel(movedTo, s.clinic.tz)}, ${t12(movedTo, s.clinic.tz)}` : s.waitlist.some((w) => w.patient === cur.name && w.status === "active") ? "On the waitlist" : "No visit booked";
  return (
    <div className="phones">
      <div className="who" role="tablist" aria-label="Whose phone">
        {s.phones.filter((p) => all || p.id === cur.id || part.has(p.id)).map((p) => {
          const ping = p.ask?.status === "sent" || p.offer || urgentAsked(k, p);
          return <button key={p.id} role="tab" aria-selected={p.id === cur.id} className={ping ? "ping" : ""} onClick={() => setSel(p.id)}>{first(p.name)}{ping && <i>waiting for an answer</i>}</button>;
        })}
        {!all && k && <button className="others" onClick={() => setAll(true)}>Other patients</button>}
      </div>
      <div className="phone">
        <div className="ph-head"><b>{cur.name}</b><span>Writes in {LANG[cur.lang]}. {status}</span></div>
        <div className="ph-body" ref={body}>
          {cur.messages.length === 0 && <p className="ph-empty">No messages yet. Tap one below, or type anything in any language.</p>}
          {cur.messages.map((m, i) => <div key={i} className={`bubble ${m.dir}`}>{m.body}{cur.lang !== "en" && m.dir === "out" && m.template && GLOSS[m.template] && <small>{GLOSS[m.template]}</small>}<time>{t12(m.at, s.clinic.tz)}</time></div>)}
          {waiting[cur.id] != null && (outCount[cur.id] ?? 0) <= waiting[cur.id] && <p className="typing">The clinic is reading…</p>}
        </div>
        <div className={`ph-chips ${k?.status === "approval" ? "hush" : ""}`}>{suggestions(cur, s.clinic.tz, urgentAsked(k, cur)).map((x) => <button key={x} onClick={() => sendMsg(x)}>{x}{x in MEANS && <small>{MEANS[x]}</small>}</button>)}</div>
        <form className="ph-input" onSubmit={(e) => { e.preventDefault(); sendMsg(text); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Write as ${first(cur.name)}`} aria-label={`Write as ${cur.name}`} maxLength={500} />
          <button disabled={!text.trim()}>Send</button>
        </form>
      </div>
      {err && <p className="err">{err}</p>}
      <p className="fine">WhatsApp is simulated here. All people and visits are made up.</p>
    </div>
  );
}

// ---------------------------------------------------------------- waitlist and intake

type Parsed = { procedure: string; dentistId: string | null; dentistName: string | null; windows: { days: number[]; from: string; to: string }[]; urgency: number; travelMin: number | null; warnings: string[] };
const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Waitlist({ s, id, onChange }: { s: S; id: string; onChange: () => void }) {
  const [note, setNote] = useState("Ananya Bhat, filling, only weekday evenings after 6 but not Thursdays, prefers Dr. Rao, lives 10 minutes away");
  const [name, setName] = useState("Ananya Bhat");
  const [lang, setLang] = useState("en");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const read = async () => {
    setBusy(true); setErr(null); setParsed(null);
    try {
      const r = await post(`/api/clinics/${id}/intake`, { step: "read", note });
      if (!r.ok) {
        setErr(`The intake agent couldn't read it (${r.error}). Check the fields by hand.`);
        setParsed({ procedure: "cleaning", dentistId: null, dentistName: null, windows: [], urgency: 1, travelMin: 45, warnings: [] });
      } else setParsed(r.value);
      onChange();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (!parsed) return;
    setBusy(true); setErr(null);
    try {
      await post(`/api/clinics/${id}/intake`, { step: "add", note, name, lang, fields: parsed });
      setParsed(null); onChange();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return (
    <section className="block" aria-label="Waitlist">
      <header><h2>Waitlist</h2><span className="sub">patients who would like an earlier slot</span></header>
      <div className="wl-grid">
        <div className="wl-wrap">
          <table className="wl">
            <thead><tr><th>Patient</th><th>Treatment</th><th>Can come</th><th className="num">Waiting</th></tr></thead>
            <tbody>
              {s.waitlist.map((w) => (
                <tr key={w.id} className={w.status}>
                  <td>{w.patient}{w.urgency === 3 ? <span className="pill-u hi">urgent</span> : w.urgency === 2 ? <span className="pill-u">soon</span> : null}<div className="note-s">{w.notes}</div></td>
                  <td>{w.proc}{w.dentist ? <div className="note-s">{w.dentist} only</div> : null}</td>
                  <td>{w.when}</td>
                  <td className="num">{w.status === "booked" ? <span className="pill-b">booked</span> : `${w.waitingDays} d`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="intake">
          <h3>Add from a front-desk note</h3>
          <p className="small muted">The intake agent turns the note into checked fields; you confirm before anything is saved.</p>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={800} aria-label="Front-desk note" />
          <div className="row">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Patient name" aria-label="Patient name" />
            <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language for messages">
              {Object.entries(LANG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <button className="btn" onClick={read} disabled={busy}>{busy && !parsed ? "Reading…" : "Read note"}</button>
          {parsed && (
            <div className="parsed">
              <label>Treatment{" "}
                <select value={parsed.procedure} onChange={(e) => setParsed({ ...parsed, procedure: e.target.value })}>
                  {["consult", "cleaning", "extraction", "filling", "crown_fit", "rct"].map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <div>Dentist: <b>{parsed.dentistName ?? "any"}</b> · urgency <b>{parsed.urgency}</b> · notice <b>{parsed.travelMin ?? 45} min</b></div>
              <div>Can come: <b>{parsed.windows.length ? parsed.windows.map((w) => `${w.days.map((d) => DAYS[d]).join("/")} ${w.from}–${w.to}`).join("; ") : "any time"}</b></div>
              {parsed.warnings.map((w) => <div key={w} className="warn">{w}</div>)}
              <button className="btn primary" onClick={add} disabled={busy || !name.trim()}>Add to waitlist</button>
            </div>
          )}
          {err && <p className="err">{err}</p>}
        </div>
      </div>
    </section>
  );
}
