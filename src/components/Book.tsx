"use client";

import { useEffect, useMemo, useState } from "react";
import type { ClinicState } from "@/lib/state";

export type S = ClinicState;
export type Case = S["cases"][number];
export const OPEN = 9 * 60, CLOSE = 20 * 60;
const px = (min: number) => `calc(${min} * var(--ppm) * 1px)`; // the page fits the screen: --ppm is set in the stylesheet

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
  kind: "" | "sent" | "agreed" | "moved" | "urgent" | "freed" | "refill"; off: string | null; reading: boolean; id: string | null;
};

/**
 * The appointment book. Every strip is keyed by its visit, so when the clinic changes the browser slides each strip
 * from where it was to where it is, all in the same frame. A visit that has no part in the story is a plain grey block:
 * the day looks full, and only the people who matter have names. `names` shows everybody.
 */
export default function Book({ s, k, names = false, before = false, onFree }: { s: S; k: Case | undefined; names?: boolean; before?: boolean; onFree?: (id: string) => void }) {
  const tz = s.clinic.tz;
  const col = useMemo(() => new Map(s.dentists.map((d, i) => [d.id, i])), [s.dentists]);
  const reading = k?.status === "planning";
  const strips: Strip[] = [];
  const m = (x: string) => minutesOfDay(x, tz);
  const asks = k?.asks ?? [];
  const done = k?.status === "done" && !k.gone && !before;
  const was = new Map(before ? asks.filter((a) => a.status === "moved").map((a) => [a.appointmentId, a]) : []);
  const live = new Map(asks.filter((a) => ["sent", "agreed"].includes(a.status)).map((a) => [a.appointmentId, a]));

  for (const a of s.appointments) {
    if (a.urgent && k && a.patientId === k.patientId) continue; // drawn once, as the urgent strip
    if (a.status === "cancelled" ? !s.openings.some((o) => o.start <= a.start && o.end >= a.end && o.status !== "filled" && o.dentistId === a.dentistId) : a.status !== "booked") continue;
    const q = live.get(a.id), old = was.get(a.id);
    const base = old ? { d: old.wasDentistId, a: old.was, b: old.wasEnd } : { d: a.dentistId, a: a.start, b: a.end };
    strips.push({
      key: a.id, id: a.id, col: col.get(base.d) ?? 0, from: m(base.a), to: m(base.b), time: t12(base.a, tz), name: first(a.patient), proc: a.proc, note: a.note, leave: a.leave,
      kind: a.status === "cancelled" ? "freed" : q ? (q.status as "sent" | "agreed") : a.moved && !old ? "moved" : a.source === "refill" ? "refill" : "", off: null, reading: reading && !!a.note && !a.noteRead,
    });
  }
  // people who moved to another day leave the page instead of vanishing from it
  const moved = asks.filter((x) => x.status === "moved" && dayOf(x.start, tz) !== s.day);
  if (done || before) for (const a of moved) strips.push({
    key: a.appointmentId, id: null, col: col.get(a.wasDentistId) ?? 0, from: m(a.was), to: m(a.wasEnd), time: t12(a.was, tz), name: first(a.patient), proc: a.proc, note: a.note, leave: null, kind: before ? "sent" : "moved", off: before ? null : dayLabel(a.start, tz), reading: false,
  });
  if (k?.start && done) strips.push({
    key: `urgent-${k.id}`, id: null, col: col.get(k.dentistId!) ?? 0, from: m(k.start), to: m(k.end!), time: t12(k.start, tz), name: first(k.patient), proc: k.proc, note: "", leave: null, kind: "urgent", off: null, reading: false,
  });
  strips.sort((a, b) => a.key.localeCompare(b.key)); // a stable order in the page, so moving a strip never re-creates it

  const plan = k?.start && !done && !before && OPEN_CASE.includes(k.status) ? k : null;
  const targets = plan ? asks.filter((a) => ["sent", "agreed"].includes(a.status) && dayOf(a.start, tz) === s.day) : [];
  const hours = Array.from({ length: (CLOSE - OPEN) / 60 + 1 }, (_, i) => OPEN + i * 60);
  const box = (from: string, to: string) => ({ top: px(m(from) - OPEN), height: px(m(to) - m(from)) });

  return (
    <div className={`book ${names ? "all-names" : "quiet"} ${reading ? "is-reading" : ""}`} style={{ ["--cols" as string]: s.dentists.length }}>
      <div className="book-head"><span />{s.dentists.map((d) => <b key={d.id}>{d.name}</b>)}</div>
      <div className="book-page" style={{ height: px(CLOSE - OPEN) }}>
        {hours.map((h) => <div key={h} className="rule" style={{ top: px(h - OPEN) }}><span>{h % 720 === 0 ? 12 : (h / 60) % 12}{h >= 720 ? " pm" : " am"}</span></div>)}
        <div className="strips">
          {plan && <div className="gap-mark" style={{ ["--c" as string]: col.get(plan.dentistId!) ?? 0, ...box(plan.start!, plan.end!) }}><span>{first(plan.patient)}, {t12(plan.start!, tz)}</span></div>}
          {!before && s.kept.filter((x) => !(k?.status === "done" && !k.gone && k.start === x.start && k.dentistId === x.dentistId)).map((x) => <div key={`e-${x.dentistId}${x.start}`} className={`saved ${k && !k.gone && k.start === x.start && k.dentistId === x.dentistId ? "on" : ""}`} style={{ ["--c" as string]: col.get(x.dentistId) ?? 0, ...box(x.start, x.end) }}><span>For emergencies</span></div>)}
          {targets.map((a) => <div key={`t-${a.id}`} className={`target ${a.status}`} style={{ ["--c" as string]: col.get(a.dentistId) ?? 0, ...box(a.start, a.end) }}><span>{first(a.patient)} would come here</span></div>)}
          {strips.map((x) => {
            const size = x.to - x.from < 25 ? "one" : "";
            const word = x.kind === "sent" ? (before ? "Before" : "Asked") : x.kind === "agreed" ? "Yes" : x.kind === "moved" ? "Moved" : x.kind === "refill" ? "Refilled" : x.kind === "freed" ? "Free" : null;
            const plain = !names && !x.kind && !x.leave && !x.reading;
            return (
              <div key={x.key} className={`strip ${x.kind} ${size} ${x.off ? "off" : ""} ${x.reading ? "reading" : ""} ${x.leave ? "kept" : ""} ${plain ? "plain" : ""}`}
                title={`${x.time} ${x.name}, ${x.proc}${x.note ? `. Note: ${x.note}` : ""}`} style={{ ["--c" as string]: x.col, top: px(x.from - OPEN), height: `calc(${x.to - x.from} * var(--ppm) * 1px - 2px)`, ["--d" as string]: `${Math.max(0, x.from - OPEN) * 1.6}ms` }}>
                <p>{x.leave && <Lock />}{(names || x.kind === "urgent") && <time>{x.time}</time>}<b>{x.name}</b>{names && <span>{x.proc}</span>}</p>
                {word && <em>{word}</em>}
                {onFree && x.id && x.kind === "" && <button className="free" onClick={() => onFree(x.id!)} aria-label={`Cancel ${x.name}'s visit`}>Cancel visit</button>}
              </div>
            );
          })}
        </div>
      </div>
      {k && <p className="key"><span className="k-plain">Booked</span>{strips.some((x) => x.leave) && <span className="k-kept"><Lock />Left alone</span>}{strips.some((x) => x.kind === "sent") && !before && <span className="k-ask">Asked</span>}{strips.some((x) => x.kind === "agreed") && <span className="k-yes">Said yes</span>}</p>}
    </div>
  );
}

export function useTick(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
}
