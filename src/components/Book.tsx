"use client";

import { useEffect, useMemo, useState } from "react";
import type { ClinicState } from "@/lib/state";

export type S = ClinicState;
export type Case = S["cases"][number];
export const OPEN = 9 * 60, CLOSE = 20 * 60;
const PPM = 1.28; // pixels per minute: a 15-minute visit is one line, a 30-minute visit has room for its note

export const minutesOfDay = (iso: string | Date, tz: string) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  return Number(p.find((x) => x.type === "hour")!.value) * 60 + Number(p.find((x) => x.type === "minute")!.value);
};
export const t12 = (iso: string | Date, tz: string) => new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).toLowerCase();
export const dayOf = (iso: string | Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
export const dayLabel = (iso: string | Date, tz: string) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
export const first = (n: string) => n.split(" ")[0];
export const OPEN_CASE = ["planning", "asking", "approval"];

export const Lock = () => (
  <svg className="lock" width="11" height="13" viewBox="0 0 11 13" aria-hidden="true"><path d="M2.5 5.5V3.6a3 3 0 0 1 6 0v1.9" fill="none" stroke="currentColor" strokeWidth="1.5" /><rect x="1" y="5.5" width="9" height="6.8" rx="1" fill="currentColor" /></svg>
);

type Strip = {
  key: string; col: number; from: number; to: number; time: string; name: string; proc: string; note: string; leave: string | null;
  kind: "" | "sent" | "agreed" | "moved" | "urgent" | "waiting" | "freed" | "refill"; off: string | null; reading: boolean; id: string | null;
};

/**
 * The appointment book. Every strip is keyed by its visit, so when the clinic changes the browser slides each strip
 * from where it was to where it is, all in the same frame. `ahead` shows the day as it would be with the plan.
 */
export default function Book({ s, k, ahead, before = false, onFree }: { s: S; k: Case | undefined; ahead: boolean; before?: boolean; onFree?: (id: string) => void }) {
  const tz = s.clinic.tz;
  const col = useMemo(() => new Map(s.dentists.map((d, i) => [d.id, i])), [s.dentists]);
  const reading = k?.status === "planning";
  const strips: Strip[] = [];
  const m = (x: string) => minutesOfDay(x, tz);
  const asks = k?.asks ?? [];
  const done = k?.status === "done" && !before;
  const was = new Map(before ? asks.filter((a) => a.status === "moved").map((a) => [a.appointmentId, a]) : []);
  const live = new Map(asks.filter((a) => ["sent", "agreed"].includes(a.status)).map((a) => [a.appointmentId, a]));

  for (const a of s.appointments) {
    if (a.urgent && k && a.patientId === k.patientId) continue; // drawn once, as the urgent strip
    if (a.status === "cancelled" ? !s.openings.some((o) => o.start <= a.start && o.end >= a.end && o.status !== "filled" && o.dentistId === a.dentistId) : a.status !== "booked") continue;
    const q = live.get(a.id), shift = q && ahead && k?.start;
    const off = shift && dayOf(q.start, tz) !== s.day ? dayLabel(q.start, tz) : null;
    const old = was.get(a.id);
    const base = old ? { d: old.wasDentistId, a: old.was, b: old.wasEnd } : shift && !off ? { d: q.dentistId, a: q.start, b: q.end } : { d: a.dentistId, a: a.start, b: a.end };
    strips.push({
      key: a.id, id: a.id, col: col.get(base.d) ?? 0, from: m(base.a), to: m(base.b), time: t12(base.a, tz), name: first(a.patient), proc: a.proc, note: a.note, leave: a.leave,
      kind: a.status === "cancelled" ? "freed" : q ? (q.status as "sent" | "agreed") : a.moved && !old ? "moved" : a.source === "refill" ? "refill" : "", off, reading: reading && !!a.note && !a.noteRead,
    });
  }
  // people who moved to another day leave the page instead of vanishing from it
  if (done || before) for (const a of asks.filter((x) => x.status === "moved" && dayOf(x.start, tz) !== s.day)) strips.push({
    key: a.appointmentId, id: null, col: col.get(a.wasDentistId) ?? 0, from: m(a.was), to: m(a.wasEnd), time: t12(a.was, tz), name: first(a.patient), proc: a.proc, note: a.note, leave: null, kind: before ? "" : "moved", off: before ? null : dayLabel(a.start, tz), reading: false,
  });
  const inBook = !!k?.start && (done || ahead);
  if (k && k.status !== "failed" && k.status !== "cancelled") strips.push({
    key: `urgent-${k.id}`, id: null, col: inBook ? col.get(k.dentistId!) ?? 0 : 0, from: inBook ? m(k.start!) : -1, to: inBook ? m(k.end!) : -1,
    time: inBook ? t12(k.start!, tz) : "", name: first(k.patient), proc: inBook ? k.proc : `${k.proc}, ${k.minutes} min`, note: "", leave: null, kind: inBook ? "urgent" : "waiting", off: null, reading: false,
  });
  strips.sort((a, b) => a.key.localeCompare(b.key)); // a stable order in the page, so moving a strip never re-creates it

  const plan = k?.start && !done && !ahead && OPEN_CASE.includes(k.status) ? k : null;
  const targets = !ahead && !done && k ? asks.filter((a) => ["sent", "agreed"].includes(a.status) && dayOf(a.start, tz) === s.day) : [];
  const y = (min: number) => (min - OPEN) * PPM;
  const hours = Array.from({ length: (CLOSE - OPEN) / 60 + 1 }, (_, i) => OPEN + i * 60);
  const tray = !!k && k.status !== "failed" && k.status !== "cancelled" && !inBook;

  return (
    <div className={`book ${reading ? "is-reading" : ""} ${tray ? "has-tray" : ""}`} style={{ ["--cols" as string]: s.dentists.length }}>
      <div className="book-head"><span />{s.dentists.map((d) => <b key={d.id}>{d.name}</b>)}</div>
      {done && strips.some((x) => x.off) && <p className="elsewhere">Now on another day: {strips.filter((x) => x.off).map((x) => `${x.name}, ${x.off}`).join("; ")}</p>}
      <div className="book-page" style={{ height: y(CLOSE) + 8 }}>
        {hours.map((h) => <div key={h} className="rule" style={{ top: y(h) }}><span>{h % 720 === 0 ? 12 : (h / 60) % 12}{h >= 720 ? " pm" : " am"}</span></div>)}
        <div className="strips">
          {plan && <div className="gap-mark" style={{ ["--c" as string]: col.get(plan.dentistId!) ?? 0, top: y(m(plan.start!)), height: (m(plan.end!) - m(plan.start!)) * PPM }}><span>Room for {first(plan.patient)}</span></div>}
          {targets.map((a) => <div key={`t-${a.id}`} className={`target ${a.status}`} style={{ ["--c" as string]: col.get(a.dentistId) ?? 0, top: y(m(a.start)), height: (m(a.end) - m(a.start)) * PPM }}><span>{first(a.patient)} would come here</span></div>)}
          {strips.map((x) => {
            const h = x.kind === "waiting" ? 44 : (x.to - x.from) * PPM;
            const size = h < 30 ? "one" : h < 50 ? "two" : "";
            const word = x.kind === "sent" ? "Asked" : x.kind === "agreed" ? "Said yes" : x.kind === "moved" ? "Moved" : x.kind === "refill" ? "Refilled" : x.kind === "freed" ? "Freed" : null;
            return (
              <div key={x.key} className={`strip ${x.kind} ${size} ${x.off ? "off" : ""} ${x.reading ? "reading" : ""} ${x.leave ? "kept" : ""}`}
                title={x.note || undefined} style={{ ["--c" as string]: x.col, top: x.kind === "waiting" ? -58 : y(x.from), height: h - 2, ["--d" as string]: `${Math.max(0, x.from - OPEN) * 1.6}ms` }}>
                <p className="l1">{x.time && <time>{x.time}</time>}<b>{x.name}</b><span>{x.kind === "waiting" ? `needs a ${x.proc.toLowerCase()}. No room yet` : x.proc}</span></p>
                {(x.leave || x.note) && <p className="l2">{x.leave ? <><Lock />{x.leave}</> : x.note}</p>}
                {x.leave && size === "one" && <Lock />}
                {word && <em>{x.off ? `To ${x.off}` : word}</em>}
                {onFree && x.id && x.kind === "" && <button className="free" onClick={() => onFree(x.id!)} aria-label={`Cancel ${x.name}'s visit`}>Cancel visit</button>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
}
