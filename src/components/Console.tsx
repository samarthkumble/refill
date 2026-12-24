"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ClinicState } from "@/lib/state";

type S = ClinicState;
type Phone = S["phones"][number];

const OPEN = 9 * 60, CLOSE = 20 * 60, PPM = 1.36;

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
}

const minutesOfDay = (iso: string | Date, tz: string) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  return Number(p.find((x) => x.type === "hour")!.value) * 60 + Number(p.find((x) => x.type === "minute")!.value);
};
const t12 = (iso: string | Date, tz: string) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
const dayLabel = (iso: string | Date, tz: string) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
const first = (n: string) => n.split(" ")[0];
const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
const LANG: Record<string, string> = { en: "English", kn: "Kannada", hi: "Hindi", es: "Spanish", fr: "French", de: "German" };
const HUES = [205, 160, 28, 280, 340, 95, 15, 250, 190];
const hue = (name: string) => HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

export default function Console({ id }: { id: string }) {
  const [s, setS] = useState<S | null>(null);
  const [err, setErr] = useState<string | null>(null);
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
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 1300);
    return () => { clearTimeout(kick); clearInterval(t); };
  }, [refresh]);

  const now = () => Date.now() + skew.current;

  if (!s) return <main className="console"><div className="loading">{err ? <span className="err">Couldn&apos;t load the clinic: {err}</span> : "Opening your clinic…"}</div></main>;

  return (
    <>
      <Bar s={s} id={id} onChange={refresh} />
      <main className="console">
        <Steps s={s} />
        <div className="layout">
          <div className="col-main">
            <Room s={s} id={id} onChange={refresh} now={now} />
            <Chairs s={s} id={id} onChange={refresh} now={now} />
            <Refills s={s} now={now} />
          </div>
          <div className="col-phone"><Phones s={s} id={id} onChange={refresh} /></div>
          <div className="col-trace"><Trace s={s} /></div>
        </div>
        <div className="col-wide"><Waitlist s={s} id={id} onChange={refresh} /></div>
        {err && <p className="err">Connection problem: {err}. Retrying…</p>}
      </main>
    </>
  );
}

// ---------------------------------------------------------------- header

function Bar({ s, id, onChange }: { s: S; id: string; onChange: () => void }) {
  const st = s.stats;
  const setChaos = async (chaos: number) => { await post(`/api/clinics/${id}/actions`, { type: "settings", chaos, ttlSec: s.clinic.ttlSec }); onChange(); };
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="brand">
          <Link href="/" className="wordmark" aria-label="Refill home"><Logo /> Refill</Link>
          <span className="clinic">{s.clinic.name}, {s.clinic.city} <span className="tag">demo clinic</span></span>
        </div>
        <dl className="kpis" aria-live="polite">
          <div><dt>Revenue kept</dt><dd className="good">{inr(st.recovered)}</dd></div>
          <div><dt>Slots refilled</dt><dd>{st.filled}<span>/{st.total}</span></dd></div>
          <div><dt>Room made</dt><dd>{s.cases.filter((k) => k.status === "done").length}</dd></div>
          <div><dt>AI reads</dt><dd>{st.model}<span> · {st.fallback} by rules</span></dd></div>
        </dl>
        <div className="chaos">
          <span>Break the AI</span>
          <div className="seg" role="group" aria-label="Injected model failure rate">
            {[0, 0.5, 0.9].map((v) => <button key={v} aria-pressed={Math.abs(s.clinic.chaos - v) < 0.01} onClick={() => setChaos(v)}>{v ? `${v * 100}%` : "Off"}</button>)}
          </div>
        </div>
      </div>
    </header>
  );
}

function Logo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="6" y="10" width="12" height="7.5" rx="2" fill="#3fd0a0" />
      <path d="M6 6.5h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------- guided steps (they light up as the demo progresses)

function Steps({ s }: { s: S }) {
  const k = s.cases[s.cases.length - 1];
  const replied = !!k?.asks.some((a) => !["sent", "withdrawn"].includes(a.status));
  const done = [!!k, !!k?.asks.length || !!k?.closedAt, replied && ["approval", "done"].includes(k.status), k?.status === "done"];
  const active = done.indexOf(false);
  const steps: [string, React.ReactNode][] = [
    ["Someone is in pain", <>On <b>Arjun</b>&apos;s phone, tap the first message. Tomorrow is full.</>],
    ["The agent plans", <>It reads the front desk&apos;s notes and asks the people who can best move.</>],
    ["You answer", <>Say yes as one, and <i>only after 6</i> as another. Watch it plan again.</>],
    ["The dentist approves", <>One tap, and everyone moves at the same moment, or nobody does.</>],
  ];
  return (
    <ol className="steps" aria-label="Try it">
      {steps.map(([t, d], i) => (
        <li key={t} className={done[i] ? "done" : i === active ? "now" : ""}>
          <span className="n" aria-hidden="true">{done[i] ? "✓" : i + 1}</span>
          <div><b>{t}</b><p>{d}</p></div>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- making room

const ASK_LABEL: Record<string, string> = { sent: "asked", agreed: "said yes", declined: "said no", conditional: "yes, but at another time", expired: "did not answer", withdrawn: "not needed", moved: "moved" };
const CASE_LABEL: Record<string, string> = { planning: "Planning", asking: "Waiting for answers", approval: "Ready for the dentist", done: "Room made", failed: "Front desk to call", cancelled: "Stopped" };

function Room({ s, id, onChange, now }: { s: S; id: string; onChange: () => void; now: () => number }) {
  useTick();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const tz = s.clinic.tz;
  if (!s.cases.length) return null;
  const act = async (type: string, caseId: string) => {
    setBusy(true); setMsg(null);
    try {
      const r = await post(`/api/clinics/${id}/actions`, { type, caseId });
      if (r.result === "replanning") setMsg(`Nothing moved: ${r.why}. Planning again.`);
      onChange();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const at = (iso: string) => `${dayLabel(iso, tz)}, ${t12(iso, tz)}`;
  return (
    <section className="card room" aria-label="Making room" aria-live="polite">
      <header className="card-h"><h2>Making room</h2><span className="sub">nobody moves until everyone agrees and the dentist approves</span></header>
      {s.cases.map((k) => {
        const live = k.asks.filter((a) => ["sent", "agreed", "moved"].includes(a.status)), past = k.asks.filter((a) => !["sent", "agreed", "moved"].includes(a.status));
        const why = s.trace.find((t) => (t.data as { caseId?: string; why?: string })?.caseId === k.id && t.kind === "asked")?.data as { why?: string } | undefined;
        const left = (s.trace.find((t) => { const d = t.data as { caseId?: string; leftAlone?: string[] }; return d?.caseId === k.id && !!d.leftAlone?.length; })?.data as { leftAlone?: string[] } | undefined)?.leftAlone?.join(", ");
        const end = k.status === "failed" ? s.trace.find((t) => (t.data as { caseId?: string })?.caseId === k.id && t.kind === "failed")?.summary : null;
        const open = ["planning", "asking", "approval"].includes(k.status);
        return (
          <article key={k.id} className={`case c-${k.status}`}>
            <div className="case-top">
              <span className="av" style={{ ["--h" as string]: hue(k.patient) }}>{k.patient[0]}</span>
              <div className="grow"><b>{k.patient}</b> <span className="muted">{k.proc}, {k.minutes} min</span><p className="quote">&ldquo;{k.words}&rdquo;</p></div>
              <span className={`status cs-${k.status}`}>{CASE_LABEL[k.status]}</span>
            </div>
            {k.start && k.status !== "failed" && k.status !== "cancelled" && (
              <ol className="moves">
                <li className="mv urgent"><span className="who"><b>{first(k.patient)}</b> <small>{k.status === "done" ? "booked" : "would be seen"}</small></span><span className="to"><b>{at(k.start)}</b> <small>{k.dentist}</small></span></li>
                {live.map((a) => {
                  const sec = Math.max(0, Math.round((new Date(a.expiresAt).getTime() - now()) / 1000));
                  return (
                    <li key={a.id} className={`mv ${a.status}`}>
                      <span className="who"><b>{first(a.patient)}</b> <small>{ASK_LABEL[a.status]}{a.status === "sent" ? ` · ${mmss(sec)} left` : ""}</small>{a.note && <em>{a.note}</em>}</span>
                      <span className="to"><s>{at(a.was)}</s> <b>{at(a.start)}</b> <small>{a.dentist}</small></span>
                    </li>
                  );
                })}
              </ol>
            )}
            {(why?.why || left || end || past.length > 0) && (
              <div className="case-why">
                {end && <p><b>{end}</b></p>}
                {why?.why && open && <p><b>Why this plan</b> {why.why}</p>}
                {left && <p><b>Left alone</b> {left}</p>}
                {past.length > 0 && <p><b>Earlier answers</b> {past.map((a) => `${first(a.patient)} ${ASK_LABEL[a.status]}`).join(", ")}</p>}
              </div>
            )}
            {open && (
              <div className="case-act">
                <button className="btn go" disabled={busy || k.status !== "approval"} onClick={() => act("approve_case", k.id)}>{k.status === "approval" ? "Approve as the dentist" : "Approve (waiting for answers)"}</button>
                <button className="btn" disabled={busy} onClick={() => act("stop_case", k.id)}>Stop</button>
              </div>
            )}
          </article>
        );
      })}
      {msg && <p className="err">{msg}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- day board

function Chairs({ s, id, onChange, now }: { s: S; id: string; onChange: () => void; now: () => number }) {
  useTick();
  const tz = s.clinic.tz;
  const hours = Array.from({ length: (CLOSE - OPEN) / 60 + 1 }, (_, i) => OPEN + i * 60);
  const dayOpenings = s.openings.filter((o) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(o.start)) === s.day);
  const free = async (appointmentId: string) => { await post(`/api/clinics/${id}/actions`, { type: "free", appointmentId }); onChange(); };
  const active = s.cases.find((k) => ["asking", "approval"].includes(k.status));
  const asking = new Map((active?.asks ?? []).filter((a) => a.status === "sent" || a.status === "agreed").map((a) => [a.appointmentId, a.status]));
  const planned = active?.start && new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(active.start)) === s.day ? active : null;
  const top = (iso: string | Date) => (minutesOfDay(iso, tz) - OPEN) * PPM;
  const height = (a: string | Date, b: string | Date) => Math.max(17, (minutesOfDay(b, tz) - minutesOfDay(a, tz)) * PPM - 3);
  return (
    <section className="card board" aria-label="Tomorrow's chairs">
      <header className="card-h">
        <h2>Tomorrow&apos;s chairs</h2>
        <span className="sub">{dayLabel(`${s.day}T12:00:00+05:30`, tz)} · the small lines are front-desk notes</span>
        <span className="legend"><i className="lg booked" />Booked <i className="lg offer" />Refilling <i className="lg filled" />Refilled <i className="lg freed" />Freed</span>
      </header>
      <div className="chairs" style={{ ["--cols" as string]: s.dentists.length, ["--h" as string]: `${(CLOSE - OPEN) * PPM}px`, ["--hour" as string]: `${60 * PPM}px` }}>
        <div />
        {s.dentists.map((d) => <div key={d.id} className="chair-h"><span className="dot" />{d.name}</div>)}
        <div className="axis">{hours.map((h) => <span key={h} style={{ top: (h - OPEN) * PPM }}>{h % 720 === 0 ? 12 : (h / 60) % 12}{h >= 720 ? " pm" : " am"}</span>)}</div>
        {s.dentists.map((d) => (
          <div key={d.id} className="col">
            {s.appointments.filter((a) => a.dentistId === d.id && a.status === "cancelled").map((a) => {
              const covered = dayOpenings.some((o) => o.dentistId === d.id && o.start <= a.start && o.end >= a.end && o.status !== "closed") || s.appointments.some((b) => b.dentistId === d.id && b.status === "booked" && b.start === a.start);
              return <div key={a.id} className="blk freed" style={{ top: top(a.start), height: height(a.start, a.end) }}>{!covered && <>{first(a.patient)} cancelled</>}</div>;
            })}
            {dayOpenings.filter((o) => o.dentistId === d.id && ["offering", "open", "unfilled"].includes(o.status)).map((o) => {
              const left = o.nextWaveAt ? Math.max(0, Math.round((new Date(o.nextWaveAt).getTime() - now()) / 1000)) : null;
              return (
                <div key={o.id} className={`blk opening ${o.status}`} style={{ top: top(o.start), height: height(o.start, o.end) }}>
                  {o.status === "unfilled" ? <b>Not refilled</b> : <><b>Refilling</b><span>wave {o.wave}{left != null ? ` · next ${mmss(left)}` : ""}</span></>}
                </div>
              );
            })}
            {planned && planned.dentistId === d.id && <div className="plan-box" style={{ top: top(planned.start!), height: height(planned.start!, planned.end!) + 3 }}><span>Room for {first(planned.patient)}</span></div>}
            {s.appointments.filter((a) => a.dentistId === d.id && a.status === "booked").map((a) => (
              <div key={a.id} className={`blk p-${a.code} ${a.source === "refill" ? "refill" : ""} ${a.moved ? "moved" : ""} ${asking.has(a.id) ? `ask-${asking.get(a.id)}` : ""} ${height(a.start, a.end) < 34 ? "short" : ""}`} title={a.note || undefined} style={{ top: top(a.start), height: height(a.start, a.end) }}>
                <span className="t">{t12(a.start, tz)}</span> <b>{first(a.patient)}</b> <span className="pr">{a.proc}</span>
                {a.note && a.source !== "refill" && <span className="nt">{a.note}</span>}
                {a.source === "refill" && <span className="badge">{a.note ? "Room made" : "Refilled"}</span>}
                {asking.has(a.id) && <span className="badge q">{asking.get(a.id) === "agreed" ? "Said yes" : "Asked"}</span>}
                {a.source !== "refill" && !asking.has(a.id) && <button className="free" onClick={() => free(a.id)} aria-label={`Free ${a.patient}'s slot`}>Free slot</button>}
              </div>
            ))}
          </div>
        ))}
      </div>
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
    <section className="card" aria-label="Slot refills">
      <header className="card-h">
        <h2>Slot refills</h2>
        <span className="sub">{s.clinic.waveSize} per wave · next wave after {s.clinic.ttlSec < 120 ? `${s.clinic.ttlSec}s` : `${Math.round(s.clinic.ttlSec / 60)} min`} · first yes from any wave wins</span>
      </header>
      {s.openings.length === 0 && <p className="empty">No freed slots yet. Cancel as Priya, or free any booking on the board.</p>}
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
                        <span className="av" style={{ ["--h" as string]: hue(f.patient) }}>{f.patient[0]}</span>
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

// ---------------------------------------------------------------- agent trace

const ACTOR_LABEL: Record<string, string> = { triage: "Triage", matcher: "Matcher", outreach: "Outreach", negotiator: "Negotiator", supervisor: "Supervisor", queue: "Queue", intake: "Intake", receptionist: "Front desk", planner: "Planner", guard: "Rule check" };

function Trace({ s }: { s: S }) {
  const tz = s.clinic.tz;
  return (
    <section className="card trace-card" aria-label="Agent trace">
      <header className="card-h"><h2>Agent trace</h2><span className="sub">live · newest first</span></header>
      {s.trace.length === 0 && <p className="empty">Every agent step appears here, with how long it took.</p>}
      <ol className="trace">
        {s.trace.map((t) => (
          <li key={t.id} className={`a-${t.actor}`}>
            <span className="node" aria-hidden="true" />
            <div>
              <div className="th"><b>{ACTOR_LABEL[t.actor] ?? t.actor}</b><time>{new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(t.at))}</time>{t.ms != null && <span className="ms">{t.ms} ms</span>}</div>
              <p>{t.summary}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- phones

function suggestions(p: Phone, tz: string): string[] {
  const local: Record<string, { yes: string; no: string; cancel: string; ask: string }> = {
    es: { yes: "Sí, me lo quedo", no: "No, gracias", cancel: "Lo siento, mañana no puedo ir. Cancele la cita, por favor", ask: "Hola, ¿tienen algo libre antes? Gracias" },
    fr: { yes: "Oui, je le prends !", no: "Non merci", cancel: "Désolé, je ne pourrai pas venir demain, annulez s'il vous plaît", ask: "Bonjour, vous auriez un créneau plus tôt ?" },
    de: { yes: "Ja, gerne!", no: "Nein danke", cancel: "Ich kann morgen leider nicht kommen, bitte absagen", ask: "Hallo, haben Sie früher einen Termin frei?" },
  };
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

function Phones({ s, id, onChange }: { s: S; id: string; onChange: () => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const cur = s.phones.find((p) => p.id === sel) ?? s.phones[0];
  const outCount = useMemo(() => Object.fromEntries(s.phones.map((p) => [p.id, p.messages.filter((m) => m.dir === "out").length])), [s.phones]);

  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight, behavior: "smooth" }); }, [cur?.id, cur?.messages.length]);

  if (!cur) return null;
  const sendMsg = async (msg: string) => {
    const m = msg.trim();
    if (!m) return;
    setErr(null);
    setText("");
    setWaiting((w) => ({ ...w, [cur.id]: outCount[cur.id] ?? 0 }));
    try {
      await post(`/api/clinics/${id}/messages`, { patientId: cur.id, body: m, providerId: crypto.randomUUID() });
      onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const status = cur.ask ? (cur.ask.status === "agreed" ? "said yes to moving" : "asked to move") : cur.offer ? "has a slot offer waiting" : cur.booking ? `booked ${dayLabel(cur.booking.start, s.clinic.tz)}, ${t12(cur.booking.start, s.clinic.tz)}` : "on the waitlist";

  return (
    <section className="card phones" aria-label="Patient phones">
      <header className="card-h"><h2>Patient phones</h2><span className="sub">you play the patients</span></header>
      <div className="people" role="tablist">
        {s.phones.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === cur.id} className="person" onClick={() => setSel(p.id)} title={`${p.name}, writes in ${LANG[p.lang]}`}>
            <span className="av" style={{ ["--h" as string]: hue(p.name) }}>{p.name[0]}{(p.offer || p.ask?.status === "sent") && <i className="ping" aria-label="has a question waiting" />}</span>
            <span className="pn">{first(p.name)}</span>
          </button>
        ))}
      </div>
      <div className="phone">
        <div className="ph-head">
          <span className="av" style={{ ["--h" as string]: hue(cur.name) }}>{cur.name[0]}</span>
          <div><b>{cur.name}</b><small>{LANG[cur.lang]} · {status}</small></div>
        </div>
        <div className="ph-body" ref={body}>
          {cur.messages.length === 0 && <p className="ph-empty">No messages yet.<br />Tap a suggestion below, or type anything in any language.</p>}
          {cur.messages.map((m, i) => (
            <div key={i} className={`bubble ${m.dir}`}>{m.body}<span className="meta">{t12(m.at, s.clinic.tz)}{m.dir === "out" ? (m.delivered ? " ✓✓" : " ✓") : ""}</span></div>
          ))}
          {waiting[cur.id] != null && (outCount[cur.id] ?? 0) <= waiting[cur.id] && <div className="typing"><i /><i /><i /></div>}
        </div>
        <div className="ph-chips">{suggestions(cur, s.clinic.tz).map((x) => <button key={x} className="chip" onClick={() => sendMsg(x)}>{x}</button>)}</div>
        <form className="ph-input" onSubmit={(e) => { e.preventDefault(); sendMsg(text); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message as ${first(cur.name)}`} aria-label={`Message as ${cur.name}`} maxLength={500} />
          <button className="send" disabled={!text.trim()} aria-label="Send">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 20 4l-6.5 17-2.5-7-8-2.5Z" fill="currentColor" /></svg>
          </button>
        </form>
      </div>
      {err && <p className="err">{err}</p>}
      <p className="note">Simulated WhatsApp: the same endpoint would receive WhatsApp Cloud API webhooks.</p>
    </section>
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
    <section className="card" aria-label="Waitlist">
      <header className="card-h"><h2>Waitlist</h2><span className="sub">patients who would like an earlier slot</span></header>
      <div className="wl-grid">
        <div className="wl-wrap">
          <table className="wl">
            <thead><tr><th>Patient</th><th>Treatment</th><th>Can come</th><th className="num">Waiting</th></tr></thead>
            <tbody>
              {s.waitlist.map((w) => (
                <tr key={w.id} className={w.status}>
                  <td><span className="av sm" style={{ ["--h" as string]: hue(w.patient) }}>{w.patient[0]}</span>{w.patient}{w.urgency === 3 ? <span className="pill-u hi">urgent</span> : w.urgency === 2 ? <span className="pill-u">soon</span> : null}<div className="note-s">{w.notes}</div></td>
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
