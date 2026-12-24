"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ClinicState } from "@/lib/state";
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
  const [ahead, setAhead] = useState(false);
  const [before, setBefore] = useState(false);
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
  if (!s) return <main className="opening">{err ? <span className="err">Couldn&apos;t open the clinic: {err}</span> : "Opening your clinic…"}</main>;

  const k = s.cases[0];
  const act = async (body: object) => { try { await post(`/api/clinics/${id}/actions`, body); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } await refresh(); };
  const openPhone = (pid: string) => { setSel(pid); setSheet(true); };
  const pending = s.phones.filter((p) => p.ask?.status === "sent" || (k?.consent === "asked" && OPEN_CASE.includes(k.status) && p.id === k.patientId)).length;
  const canPreview = !!k?.start && ["asking", "approval"].includes(k.status);
  const pain = async () => {
    const p = s.phones.find((x) => x.name.startsWith("Arjun")) ?? s.phones[0];
    openPhone(p.id);
    await post(`/api/clinics/${id}/messages`, { patientId: p.id, body: PAINFUL, providerId: crypto.randomUUID() }).catch((e) => setErr(String(e)));
    refresh();
  };

  return (
    <div className={`console ${sheet ? "sheet-open" : ""}`}>
      <Answer s={s} k={k} onApprove={() => { setAhead(false); act({ type: "approve_case", caseId: k!.id }); }} onStop={() => act({ type: "stop_case", caseId: k!.id })} onStart={pain} />
      {err && <p className="err bar">{err}</p>}
      <main className="desk">
        <section className="pane-book" aria-label="Appointment book">
          <header className="pane-h">
            <h2>{dayLabel(`${s.day}T12:00:00+05:30`, s.clinic.tz)}</h2>
            <div className="switch" role="group" aria-label="Which day to show">
              {k?.status === "done" ? <>
                <button aria-pressed={before} onClick={() => setBefore(true)}>Before</button>
                <button aria-pressed={!before} onClick={() => setBefore(false)}>After</button>
              </> : <>
                <button aria-pressed={!ahead || !canPreview} onClick={() => setAhead(false)}>Now</button>
                <button aria-pressed={ahead && canPreview} disabled={!canPreview} onClick={() => setAhead(true)}>With the plan</button>
              </>}
            </div>
          </header>
          <Book s={s} k={k} ahead={ahead && canPreview} before={before && k?.status === "done"} onFree={(a) => act({ type: "free", appointmentId: a })} />
        </section>
        <div className={`pane-people ${k ? "" : "idle"}`}>
          <section className="pp" aria-label="Who was asked"><People s={s} k={k} now={now} onOpen={openPhone} /></section>
          <section className="pl" aria-label="What happened"><Log s={s} /></section>
        </div>
        <aside className="pane-phone" aria-label="Patients' phones">
          <button className="sheet-x" onClick={() => setSheet(false)}>Close the phones</button>
          <Phones s={s} k={k} id={id} sel={sel} setSel={setSel} onChange={refresh} />
        </aside>
      </main>
      <button className="phone-tab" onClick={() => setSheet(true)}>Patients&apos; phones{pending > 0 && <b>{pending} waiting for you</b>}</button>
      <details className="more">
        <summary>More of the clinic: freed slots, the waitlist, and breaking the AI on purpose</summary>
        <div className="more-in">
          <Chaos s={s} onSet={(chaos) => act({ type: "settings", chaos, ttlSec: s.clinic.ttlSec })} />
          <Refills s={s} now={now} />
          <Waitlist s={s} id={id} onChange={refresh} />
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- the answer, first

function Answer({ s, k, onApprove, onStop, onStart }: { s: S; k: Case | undefined; onApprove: () => void; onStop: () => void; onStart: () => void }) {
  const [busy, setBusy] = useState(false);
  const tz = s.clinic.tz;
  const live = k?.asks.filter((a) => ["sent", "agreed", "moved"].includes(a.status)) ?? [];
  const missing = live.filter((a) => a.status === "sent").length + (k?.consent === "yes" ? 0 : 1);
  const kept = s.appointments.filter((a) => a.leave).length;
  const n = k ? first(k.patient) : "Arjun";
  const time = k?.start ? t12(k.start, tz) : "";
  const notes = s.appointments.filter((a) => a.note).length;
  const [head, sub] =
    !k ? ["Tomorrow is full.", `${n}'s tooth hurts and there is no free hour. Can anyone move?`]
    : k.status === "planning" ? k.rounds ? ["Planning again.", "Someone's answer changed what is possible. Nothing has moved."] : [`Looking for room for ${n}.`, `Reading the front desk's ${notes} notes before asking anyone.`]
    : k.status === "asking" ? [`${n} could be seen at ${time}.`, `${missing} answer${missing === 1 ? "" : "s"} still needed. ${kept} people were left alone because of their notes. Nothing has moved.`]
    : k.status === "approval" ? [`${n} can be seen at ${time}.`, live.length ? "Everyone has said yes. The dentist decides." : `Nobody has to move, and ${n} said yes. The dentist decides.`]
    : k.status === "done" ? [`Room made for ${n} at ${time}.`, live.length ? `${live.length} visit${live.length > 1 ? "s" : ""} moved at the same moment, each with a yes.` : "Nobody had to move."]
    : k.status === "failed" ? [`No room without upsetting someone.`, "The front desk has been asked to call. Nobody's visit changed."]
    : ["Stopped.", "Nobody's visit changed."];
  const press = async (f: () => void) => { setBusy(true); try { await f(); } finally { setTimeout(() => setBusy(false), 1500); } };
  return (
    <header className={`answer a-${k?.status ?? "idle"}`}>
      <Link href="/" className="wordmark">Refill</Link>
      <div className="answer-t" aria-live="polite"><h1>{head}</h1><p>{sub}</p></div>
      <div className="answer-b">
        {!k && <button className="btn ink" disabled={busy} onClick={() => press(onStart)}>Send Arjun&apos;s message</button>}
        {k && OPEN_CASE.includes(k.status) && <>
          <button className="btn ink" disabled={busy || k.status !== "approval"} onClick={() => press(onApprove)}>{k.status === "approval" ? "Approve as the dentist" : k.status === "planning" ? "Nothing to approve yet" : missing === 1 ? "1 answer missing" : `${missing} answers missing`}</button>
          <button className="btn" disabled={busy} onClick={() => press(onStop)}>Stop</button>
        </>}
        {k && !OPEN_CASE.includes(k.status) && <Link className="btn" href="/">Start again</Link>}
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- who was asked, and who was left alone

const SAID: Record<string, string> = { sent: "Asked", agreed: "Said yes", moved: "Moved", declined: "Said no", conditional: "Yes, but at another time", expired: "Did not answer", withdrawn: "Not needed any more" };

function People({ s, k, now, onOpen }: { s: S; k: Case | undefined; now: () => number; onOpen: (id: string) => void }) {
  useTick();
  const tz = s.clinic.tz;
  const kept = s.appointments.filter((a) => a.leave && a.status === "booked");
  const day = (iso: string) => `${dayLabel(iso, tz).split(" ").slice(0, 1)} ${t12(iso, tz)}`;
  const words = (pid: string, after: string, before?: string) => s.phones.find((p) => p.id === pid)?.messages.filter((m) => m.dir === "in" && new Date(m.at) > new Date(after) && (!before || new Date(m.at) < new Date(before))).at(-1)?.body;
  if (!k) return (
    <div className="people-empty">
      <h2>How this works</h2>
      <p>You play the patients. Send Arjun&apos;s message and watch the agent read the notes on the strips, leave some people alone, and ask others.</p>
      <p>Answer as them. Try <i>only after 6</i>: it has to plan again.</p>
      <p>Nothing in the book moves until everyone has said yes and you approve as the dentist.</p>
    </div>
  );
  const why = s.trace.find((t) => { const d = t.data as { caseId?: string; why?: string; by?: string }; return d?.caseId === k.id && t.kind === "asked" && d.by === "planner"; })?.data as { why?: string } | undefined;
  const seen = new Set<string>();
  const rows = [...k.asks].reverse().filter((a) => !seen.has(a.appointmentId) && seen.add(a.appointmentId)).reverse();
  const waited = (iso: string) => mmss(Math.max(0, Math.round((now() - new Date(iso).getTime()) / 1000)));
  return (
    <div className="people">
      <h2>Who has to say yes</h2>
      <ol>
        <li className={`p-row urgent ${k.status === "done" ? "moved" : k.consent}`}>
          <button onClick={() => onOpen(k.patientId)}><b>{first(k.patient)}</b></button>
          <span className="p-move">{k.start && k.consent !== "none" ? <strong>{day(k.start)}</strong> : "no time yet"}</span>
          <span className="p-said">{k.status === "done" ? "Booked" : k.consent === "yes" ? "Said yes" : k.consent === "asked" && OPEN_CASE.includes(k.status) ? <>Asked <time>{waited(k.consentAt!)}</time></> : "Needs urgent care"}</span>
          <q>{(k.consentAt && words(k.patientId, k.consentAt)) || k.words}</q>
        </li>
        {rows.map((a) => {
          const earlier = k.asks.filter((x) => x.appointmentId === a.appointmentId && x.id !== a.id && x.status === "conditional").at(-1);
          const said = words(a.patientId, a.sentAt) ?? (earlier && words(a.patientId, earlier.sentAt, a.sentAt));
          return (
            <li key={a.id} className={`p-row ${a.status}`}>
              <button onClick={() => onOpen(a.patientId)}><b>{first(a.patient)}</b></button>
              <span className="p-move">{["sent", "agreed", "moved"].includes(a.status) ? <><s>{day(a.was)}</s> <strong>{day(a.start)}</strong></> : <>stays at {day(a.was)}</>}</span>
              <span className="p-said">{SAID[a.status]}{a.status === "sent" && <> <time>{waited(a.sentAt)}</time></>}</span>
              {said && <q>{said}</q>}
            </li>
          );
        })}
      </ol>
      {why?.why && OPEN_CASE.includes(k.status) && <p className="p-why"><b>Why them</b> {why.why}</p>}
      {kept.length > 0 && <>
        <h2>Left alone</h2>
        <ul className="kept">{kept.map((a) => <li key={a.id}><Lock /><b>{first(a.patient)}</b> <span>{a.leave}</span></li>)}</ul>
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- what the agent did, and who did it

const VERB: Record<string, string> = { case: "Start", notes: "Read", search: "Search", tool: "Choose", asked: "Ask", reply: "Hear", pain: "Hear", intent: "Hear", approval: "Ready", done: "Move", refused: "Refuse", rolled_back: "Undo",
  no_reply: "Wait", quiet_hours: "Wait", wake: "Notice", failed: "Hand over", handoff: "Hand over", declined: "Stop", emergency: "Alert", opening: "Free", ranked: "Rank", wave: "Offer", next_wave: "Offer", filled: "Book", unfilled: "Close" };

function Log({ s }: { s: S }) {
  const tz = s.clinic.tz;
  if (!s.trace.length) return null;
  return (
    <details className="log" open>
      <summary><h2>What happened</h2></summary>
      <ol>
        {s.trace.map((t) => {
          const src = (t.data as { source?: string })?.source;
          return (
            <li key={t.id} className={["refused", "rolled_back", "emergency", "failed"].includes(t.kind) ? "hard" : ""}>
              <time>{new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(t.at))}</time>
              <div><b>{VERB[t.kind] ?? t.actor}</b> <span className="by">{src === "model" ? "AI" : "Code"}{t.ms != null && t.ms > 0 ? `, ${t.ms < 950 ? `${t.ms} ms` : `${(t.ms / 1000).toFixed(1)} s`}` : ""}</span><p>{t.summary}</p></div>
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
      <h2>Break the AI</h2>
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
  const body = useRef<HTMLDivElement>(null);
  const cur = s.phones.find((p) => p.id === sel) ?? s.phones[0];
  const outCount = useMemo(() => Object.fromEntries(s.phones.map((p) => [p.id, p.messages.filter((m) => m.dir === "out").length])), [s.phones]);
  const urgentAsked = (p: Phone) => !!k && k.patientId === p.id && k.consent === "asked" && ["planning", "asking"].includes(k.status);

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
  const status = urgentAsked(cur) ? "is asked if the time suits" : cur.ask ? (cur.ask.status === "agreed" ? "said yes to moving" : "is asked to move") : cur.offer ? "has a slot offer" : cur.booking ? `${dayLabel(cur.booking.start, s.clinic.tz)}, ${t12(cur.booking.start, s.clinic.tz)}` : movedTo ? `moved to ${dayLabel(movedTo, s.clinic.tz)}, ${t12(movedTo, s.clinic.tz)}` : "on the waitlist";
  return (
    <div className="phones">
      <h2>Patients&apos; phones <span>you play them</span></h2>
      <div className="who" role="tablist" aria-label="Whose phone">
        {s.phones.map((p) => {
          const ping = p.offer || p.ask?.status === "sent" || urgentAsked(p);
          return <button key={p.id} role="tab" aria-selected={p.id === cur.id} className={ping ? "ping" : ""} onClick={() => setSel(p.id)}>{first(p.name)}{ping && <i>waiting for an answer</i>}</button>;
        })}
      </div>
      <div className="phone">
        <div className="ph-head"><b>{cur.name}</b><span>{LANG[cur.lang]}, {status}</span></div>
        <div className="ph-body" ref={body}>
          {cur.messages.length === 0 && <p className="ph-empty">No messages yet. Tap one below, or type anything in any language.</p>}
          {cur.messages.map((m, i) => <div key={i} className={`bubble ${m.dir}`}>{m.body}<time>{t12(m.at, s.clinic.tz)}</time></div>)}
          {waiting[cur.id] != null && (outCount[cur.id] ?? 0) <= waiting[cur.id] && <p className="typing">The clinic is reading…</p>}
        </div>
        <div className="ph-chips">{suggestions(cur, s.clinic.tz, urgentAsked(cur)).map((x) => <button key={x} onClick={() => sendMsg(x)}>{x}</button>)}</div>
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
