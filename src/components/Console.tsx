"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ClinicState } from "@/lib/state";

type S = ClinicState;
type Phone = S["phones"][number];

const OPEN = 9 * 60, CLOSE = 20 * 60, PPM = 1.05;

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
const LANG: Record<string, string> = { en: "English", kn: "Kannada", hi: "Hindi", es: "Spanish", fr: "French", de: "German" };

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
    const first = setTimeout(refresh, 0);
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 1300);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [refresh]);

  const now = () => Date.now() + skew.current;

  if (!s) return <main className="console"><p className="muted">{err ? <span className="err">Couldn&apos;t load the clinic: {err}</span> : "Opening the clinic…"}</p></main>;

  return (
    <main className="console">
      <Bar s={s} id={id} onChange={refresh} />
      <Guide />
      <div className="grid">
        <div className="stack">
          <Chairs s={s} id={id} onChange={refresh} now={now} />
          <Refills s={s} now={now} />
          <Waitlist s={s} id={id} onChange={refresh} />
        </div>
        <div className="stack phones">
          <Phones s={s} id={id} onChange={refresh} />
          <Trace s={s} />
        </div>
      </div>
      {err && <p className="err">Connection problem: {err}. Retrying…</p>}
    </main>
  );
}

function Bar({ s, id, onChange }: { s: S; id: string; onChange: () => void }) {
  const st = s.stats;
  const median = st.medianSec == null ? "–" : st.medianSec < 90 ? `${Math.round(st.medianSec)} s` : `${Math.round(st.medianSec / 60)} min`;
  const setChaos = async (chaos: number) => { await post(`/api/clinics/${id}/actions`, { type: "settings", chaos, ttlSec: s.clinic.ttlSec }); onChange(); };
  return (
    <header className="bar">
      <div>
        <Link href="/" className="wordmark" aria-label="Refill home"><Logo /> Refill</Link>
        <div className="small muted"><span className="clinic">{s.clinic.name}</span>, {s.clinic.city} · fictional demo clinic</div>
      </div>
      <div className="stats" aria-live="polite">
        <div className="stat"><div className="v">{inr(st.recovered)}</div><div className="k">recovered</div></div>
        <div className="stat"><div className="v">{st.filled}/{st.total}</div><div className="k">slots refilled</div></div>
        <div className="stat"><div className="v">{median}</div><div className="k">median time to refill</div></div>
        <div className="stat"><div className="v">{st.model}/{st.fallback}</div><div className="k">model reads / rule fallbacks</div></div>
        <div className="stat"><div className="v">{st.retries}</div><div className="k">queue retries</div></div>
      </div>
      <div className="small">
        <div className="muted">Break the model on purpose</div>
        <div className="seg" role="group" aria-label="Injected model failure rate">
          {[0, 0.5, 0.9].map((v) => <button key={v} aria-pressed={Math.abs(s.clinic.chaos - v) < 0.01} onClick={() => setChaos(v)}>{v * 100}% fail</button>)}
        </div>
      </div>
    </header>
  );
}

function Guide() {
  return (
    <div className="guide small">
      <b>Try it</b>
      <ol>
        <li>On <b>Priya</b>&apos;s phone, tap <i>nale 5 ge baralla, sorry</i> (Kannada: &quot;can&apos;t come tomorrow at 5&quot;).</li>
        <li>Watch the agents free the slot and offer it to the two best fits.</li>
        <li>Reply yes as <b>Rahul</b> and <b>Meena</b>, fast. Only one can win.</li>
        <li>Rahul&apos;s old booking frees up and gets refilled too. Then free Suresh&apos;s 11:30 filling: <b>Lucía</b> gets the offer in Spanish. Write in your own language too.</li>
      </ol>
    </div>
  );
}

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect x="1" y="1" width="20" height="20" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="5" y="9" width="12" height="7" rx="2" fill="var(--filled)" />
      <path d="M5 6h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

// ---------------------------------------------------------------- chairs

function Chairs({ s, id, onChange, now }: { s: S; id: string; onChange: () => void; now: () => number }) {
  useTick();
  const tz = s.clinic.tz;
  const hours = Array.from({ length: (CLOSE - OPEN) / 60 + 1 }, (_, i) => OPEN + i * 60);
  const dayOpenings = s.openings.filter((o) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(o.start)) === s.day);
  const free = async (appointmentId: string) => { await post(`/api/clinics/${id}/actions`, { type: "free", appointmentId }); onChange(); };
  const top = (iso: string | Date) => (minutesOfDay(iso, tz) - OPEN) * PPM;
  const height = (a: string | Date, b: string | Date) => Math.max(18, (minutesOfDay(b, tz) - minutesOfDay(a, tz)) * PPM - 2);
  return (
    <section className="panel" aria-label="Tomorrow's chairs">
      <h2>Tomorrow&apos;s chairs <span className="muted">{dayLabel(`${s.day}T12:00:00+05:30`, tz)} · hover a booking to free it</span></h2>
      <div className="chairs" style={{ ["--cols" as string]: s.dentists.length, ["--mins" as string]: CLOSE - OPEN, ["--ppm" as string]: `${PPM}px` }}>
        <div className="head" />
        {s.dentists.map((d) => <div key={d.id} className="head">{d.name}</div>)}
        <div className="axis">{hours.map((h) => <span key={h} style={{ top: (h - OPEN) * PPM }}>{h > 12 * 60 ? h / 60 - 12 : h / 60}{h >= 12 * 60 ? "p" : "a"}</span>)}</div>
        {s.dentists.map((d) => (
          <div key={d.id} className="col">
            {s.appointments.filter((a) => a.dentistId === d.id && a.status === "cancelled").map((a) => (
              <div key={a.id} className="blk cancelled" style={{ top: top(a.start), height: height(a.start, a.end) }}>{first(a.patient)} · {a.proc}</div>
            ))}
            {dayOpenings.filter((o) => o.dentistId === d.id && (o.status === "offering" || o.status === "unfilled" || o.status === "open")).map((o) => {
              const left = o.nextWaveAt ? Math.max(0, Math.round((new Date(o.nextWaveAt).getTime() - now()) / 1000)) : null;
              return (
                <div key={o.id} className={`blk opening ${o.status}`} style={{ top: top(o.start), height: height(o.start, o.end) }}>
                  {o.status === "unfilled" ? "Not refilled" : `Refilling · wave ${o.wave}${left != null ? ` · next in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : ""}`}
                </div>
              );
            })}
            {s.appointments.filter((a) => a.dentistId === d.id && a.status === "booked").map((a) => (
              <div key={a.id} className={`blk ${a.source === "refill" ? "refill fresh" : ""}`} style={{ top: top(a.start), height: height(a.start, a.end) }}>
                <b>{t12(a.start, tz)}</b> {a.source === "refill" ? "Refilled: " : ""}{first(a.patient)} · {a.proc}
                {a.source !== "refill" && <span className="acts"><button onClick={() => free(a.id)} aria-label={`Free ${a.patient}'s slot`}>Free slot</button></span>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- refills

function Refills({ s, now }: { s: S; now: () => number }) {
  useTick();
  const tz = s.clinic.tz;
  const ranked = (openingId: string) => s.trace.find((t) => t.openingId === openingId && t.kind === "ranked")?.data as
    { ranked: { name: string; score: number; reasons: string[] }[]; rejected: { name: string; why: string }[] } | undefined;
  return (
    <section className="panel" aria-label="Slot refills">
      <h2>Slot refills <span className="muted">{s.clinic.waveSize} per wave · next wave after {s.clinic.ttlSec < 120 ? `${s.clinic.ttlSec} s` : `${Math.round(s.clinic.ttlSec / 60)} min`} without a yes · first yes from any wave wins</span></h2>
      {s.openings.length === 0 && <p className="muted small">No freed slots yet. Cancel as Priya, or free any booking on the chairs above.</p>}
      {s.openings.map((o) => {
        const r = ranked(o.id);
        return (
          <article key={o.id} className="opening-card">
            <div className="top">
              <div><b>{o.dentist}</b>, {dayLabel(o.start, tz)} {t12(o.start, tz)}–{t12(o.end, tz)} <span className="muted small">· {String(o.reason).replace("_", " ")} · {inr(o.value)}</span></div>
              <span className={`status ${o.status}`}>{o.status === "filled" ? `Refilled by ${first(o.filledBy ?? "")}` : o.status === "offering" ? `Offering, wave ${o.wave}` : o.status === "unfilled" ? "Not refilled" : String(o.status)}</span>
            </div>
            {o.offers.length > 0 && (
              <ul className="offers">
                {o.offers.map((f) => {
                  const since = Math.max(0, Math.round((now() - new Date(f.sentAt).getTime()) / 1000));
                  return (
                    <li key={f.id}>
                      <span className="w">wave {f.wave}</span>
                      <span>{f.patient} {f.start !== o.start && <span className="muted small">(moved to {t12(f.start as string, tz)})</span>}</span>
                      <span className={`ostat ${f.status}`}>{f.status === "sent" ? `no reply yet · ${Math.floor(since / 60)}:${String(since % 60).padStart(2, "0")}` : f.status === "accepted" ? "said yes first" : f.status === "withdrawn" ? "told it's taken" : String(f.status)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {r && (
              <details className="why">
                <summary>Why these patients ({r.ranked.length} fit, {r.rejected.length} ruled out)</summary>
                <ul>{r.ranked.map((x) => <li key={x.name}><b>{x.name}</b> {x.score} pts <span className="r">{x.reasons.join(", ")}</span></li>)}</ul>
                {r.rejected.length > 0 && <ul>{r.rejected.map((x) => <li key={x.name} className="muted">{x.name}: {x.why}</li>)}</ul>}
              </details>
            )}
          </article>
        );
      })}
    </section>
  );
}

// ---------------------------------------------------------------- trace

function Trace({ s }: { s: S }) {
  const tz = s.clinic.tz;
  return (
    <section className="panel" aria-label="Agent trace">
      <h2>Agent trace <span className="muted">newest first</span></h2>
      <ul className="trace">
        {s.trace.length === 0 && <li><span /><span /><span className="muted">Agent steps appear here.</span></li>}
        {s.trace.map((t) => (
          <li key={t.id}>
            <span className="at">{new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(t.at))}</span>
            <span className={`actor ${t.actor}`}>{t.actor}</span>
            <span className="sum">{t.summary}{t.ms != null && <span className="ms">{t.ms} ms</span>}</span>
          </li>
        ))}
      </ul>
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
  if (p.offer) {
    const later = new Date(new Date(p.offer.start).getTime() + 15 * 60_000);
    const yes = p.lang === "hi" ? "haan done, aa jaunga" : p.lang === "kn" ? "houdu, barteeni" : "yes please!";
    return [yes, `can I come at ${t12(later, tz)} instead?`, "no thanks, I'll keep my date", "ಹೌದು, ಬರುತ್ತೇನೆ"];
  }
  if (p.booking) {
    const cancel = p.lang === "kn" ? "nale 5 ge baralla, sorry" : p.lang === "hi" ? "kal nahi aa paungi, cancel kar dijiye" : "Sorry, I can't make it, please cancel";
    return [cancel, "Confirmed, I'll be there", "Is there parking near the clinic?"];
  }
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

  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight }); }, [cur?.id, cur?.messages.length]);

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

  return (
    <section className="panel" aria-label="Patient phones">
      <h2>Patient phones <span className="muted">you play the patients</span></h2>
      <div className="tabs" role="tablist">
        {s.phones.map((p) => (
          <button key={p.id} role="tab" aria-selected={p.id === cur.id} className="tab" onClick={() => setSel(p.id)}>
            <span className="av">{p.name[0]}</span>{first(p.name)}{p.offer && <span className="dot" aria-label="has an offer" />}
          </button>
        ))}
      </div>
      <div className="phone">
        <div className="ph-head">
          <b>{cur.name}</b>
          <span className="small muted">{LANG[cur.lang]} · {cur.booking ? `booked ${dayLabel(cur.booking.start as string, s.clinic.tz)}, ${t12(cur.booking.start as string, s.clinic.tz)}` : "on the waitlist"}</span>
        </div>
        <div className="ph-body" ref={body}>
          {cur.messages.length === 0 && <p className="ph-empty">No messages yet. Use a suggestion below or type anything, in any language.</p>}
          {cur.messages.map((m, i) => (
            <div key={i} className={`bubble ${m.dir}`}>{m.body}<span className="meta">{t12(m.at, s.clinic.tz)}{m.dir === "out" ? (m.delivered ? " ✓✓" : " ✓") : ""}</span></div>
          ))}
          {waiting[cur.id] != null && (outCount[cur.id] ?? 0) <= waiting[cur.id] && <div className="typing">Clinic is replying…</div>}
        </div>
        <div className="ph-chips">{suggestions(cur, s.clinic.tz).map((x) => <button key={x} className="chip" onClick={() => sendMsg(x)}>{x}</button>)}</div>
        <form className="ph-input" onSubmit={(e) => { e.preventDefault(); sendMsg(text); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message as ${first(cur.name)}`} aria-label={`Message as ${cur.name}`} maxLength={500} />
          <button className="btn primary" disabled={!text.trim()}>Send</button>
        </form>
      </div>
      {err && <p className="err">{err}</p>}
      <p className="sim-note">Simulated WhatsApp. The same endpoint would receive WhatsApp Cloud API webhooks.</p>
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
      if (!r.ok) setErr(`The intake agent couldn't read it (${r.error}). Fill the fields by hand: choose a procedure below.`);
      else setParsed(r.value);
      if (!r.ok) setParsed({ procedure: "cleaning", dentistId: null, dentistName: null, windows: [], urgency: 1, travelMin: 45, warnings: [] });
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
    <section className="panel" aria-label="Waitlist">
      <h2>Waitlist <span className="muted">who would like an earlier slot</span></h2>
      <div className="wl-wrap">
        <table className="wl">
          <thead><tr><th>Patient</th><th>Treatment</th><th>Can come</th><th>Waiting</th><th className="note">Note</th></tr></thead>
          <tbody>
            {s.waitlist.map((w) => (
              <tr key={w.id} className={w.status}>
                <td>{w.patient}{w.urgency === 3 ? " · urgent" : w.urgency === 2 ? " · soon" : ""}</td>
                <td>{w.proc}{w.dentist ? ` (${w.dentist})` : ""}</td>
                <td>{w.when}</td>
                <td className="num">{w.status === "booked" ? "booked" : `${w.waitingDays} d`}</td>
                <td className="muted note">{w.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="intake">
        <label className="small muted" htmlFor="note">Add someone from a front-desk note. The intake agent reads it; you check it before it&apos;s saved.</label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={800} />
        <div className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Patient name" aria-label="Patient name" />
          <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language for messages">
            <option value="en">English</option><option value="kn">Kannada</option><option value="hi">Hindi</option><option value="es">Spanish</option><option value="fr">French</option><option value="de">German</option>
          </select>
          <button className="btn" onClick={read} disabled={busy}>{busy && !parsed ? "Reading…" : "Read note"}</button>
        </div>
        {parsed && (
          <div className="parsed">
            <div className="row">
              <label>Treatment{" "}
                <select value={parsed.procedure} onChange={(e) => setParsed({ ...parsed, procedure: e.target.value })}>
                  {["consult", "cleaning", "extraction", "filling", "crown_fit", "rct"].map((p) => <option key={p}>{p}</option>)}
                </select>
              </label>
              <span>Dentist: {parsed.dentistName ?? "any"}</span>
              <span>Urgency: {parsed.urgency}</span>
              <span>Notice: {parsed.travelMin ?? 45} min</span>
            </div>
            <div>Can come: {parsed.windows.length ? parsed.windows.map((w) => `${w.days.map((d) => DAYS[d]).join("/")} ${w.from}–${w.to}`).join("; ") : "any time"}</div>
            {parsed.warnings.map((w) => <div key={w} className="warn small">{w}</div>)}
            <div className="row" style={{ marginTop: 8 }}><button className="btn primary" onClick={add} disabled={busy || !name.trim()}>Add to waitlist</button><span className="small muted">They get a phone here so you can play them too.</span></div>
          </div>
        )}
        {err && <p className="err">{err}</p>}
      </div>
    </section>
  );
}
