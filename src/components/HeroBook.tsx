"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Lock } from "./Book";

const ROW = 74;
type Beat = { say: string; small: string; ms: number };
const BEATS: Beat[] = [
  { say: "9 pm. Arjun's tooth hurts, and tomorrow is full.", small: "Every hour in the book is taken.", ms: 1500 },
  { say: "The agent reads the notes and leaves two people alone.", small: "A flight, and two hours on a bus.", ms: 1900 },
  { say: "It asks Kavya and Nisha if they could move.", small: "Nothing in the book moves yet.", ms: 1700 },
  { say: "Nisha: only after 6. So it plans again.", small: "She could take Farhan's time, if he says yes too.", ms: 2200 },
  { say: "Everyone says yes, Arjun included. The dentist approves.", small: "One missing yes, and nothing happens.", ms: 1500 },
  { say: "All of them move at the same moment.", small: "Arjun is seen at 12:30. Nobody was moved against their will.", ms: 0 },
];
type Person = { id: string; time: string; name: string; what: string; c: number; r: number; keep?: string };
const PEOPLE: Person[] = [
  { id: "mohan", time: "10:00", name: "Mohan", what: "Filling", c: 0, r: 0, keep: "Flies to Dubai tomorrow night" },
  { id: "kavya", time: "12:30", name: "Kavya", what: "Cleaning", c: 0, r: 1 }, { id: "nisha", time: "1:00", name: "Nisha", what: "Cleaning", c: 0, r: 2 },
  { id: "geetha", time: "3:30", name: "Geetha", what: "Crown", c: 0, r: 3, keep: "Comes two hours by bus" }, { id: "shreya", time: "5:00", name: "Shreya", what: "Root canal", c: 0, r: 4 },
  { id: "suresh", time: "11:00", name: "Suresh", what: "Filling", c: 1, r: 0 }, { id: "anitha", time: "12:15", name: "Anitha", what: "Filling", c: 1, r: 1 }, { id: "ganesh", time: "1:00", name: "Ganesh", what: "Extraction", c: 1, r: 2 },
  { id: "usha", time: "3:30", name: "Usha", what: "Filling", c: 1, r: 3 }, { id: "farhan", time: "6:00", name: "Farhan", what: "Cleaning", c: 1, r: 4 },
];

/** The idea in eight seconds, played once. It is a preview with made-up people; the live demo runs the real agent. */
export default function HeroBook() {
  const [beat, setBeat] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const play = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { timer.current = setTimeout(() => setBeat(BEATS.length - 1), 0); return; }
    const step = (i: number) => { setBeat(i); if (BEATS[i].ms) timer.current = setTimeout(() => step(i + 1), BEATS[i].ms); };
    timer.current = setTimeout(() => step(0), 0);
  }, []);
  useEffect(() => { play(); return () => { if (timer.current) clearTimeout(timer.current); }; }, [play]);

  const end = beat === 5;
  const asked = (id: string) => (id === "kavya" && beat >= 2) || (id === "nisha" && beat >= 2) || (id === "farhan" && beat >= 3);
  const yes = beat >= 4;
  return (
    <figure className="preview" style={{ margin: 0 }}>
      <div className="book has-tray" style={{ ["--cols" as string]: 2 }} role="img" aria-label="The appointment book for tomorrow is full. Kavya, Nisha and Farhan agree to move, and Arjun gets an hour.">
        <div className="book-head"><span /><b>Dr. Rao</b><b>Dr. Shetty</b></div>
        <div className="book-page">
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="rule" style={{ top: i * ROW - 3 }} />)}
          <div className="strips">
            {beat >= 2 && !end && <div className="gap-mark" style={{ ["--c" as string]: 0, top: ROW, height: ROW * 2 - 4 }}><span>Room for Arjun</span></div>}
            {(beat === 3 || beat === 4) && <div className={`target ${yes ? "agreed" : ""}`} style={{ ["--c" as string]: 1, top: ROW * 4, height: ROW - 6 }}><span>Nisha would come here</span></div>}
            {PEOPLE.map((p) => {
              const a = asked(p.id), off = end && (p.id === "kavya" || p.id === "farhan"), nisha = end && p.id === "nisha";
              const kept = !!p.keep && beat >= 1;
              return (
                <div key={p.id} className={`strip ${kept ? "kept" : ""} ${a ? (end ? "moved" : yes ? "agreed" : "sent") : ""} ${off ? "off" : ""}`} style={{ ["--c" as string]: nisha ? 1 : p.c, top: (nisha ? 4 : p.r) * ROW, height: ROW - 6, ["--d" as string]: "0ms" }}>
                  <p className="l1"><time>{nisha ? "6:00" : p.time}</time><b>{p.name}</b><span>{p.what}</span></p>
                  {kept && <p className="l2"><Lock />{p.keep}</p>}
                  {beat === 3 && p.id === "nisha" && <p className="l2">Only after 6, please</p>}
                  {a && <em>{end ? "Moved" : yes ? "Said yes" : "Asked"}</em>}
                </div>
              );
            })}
            <div className={`strip ${end ? "urgent" : "waiting"}`} style={{ ["--c" as string]: 0, top: end ? ROW : -62, height: end ? ROW * 2 - 6 : 48 }}>
              <p className="l1">{end && <time>12:30</time>}<b>Arjun</b><span>{end ? "Root canal" : "is in pain. No free hour"}</span></p>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="say">
        <p aria-live="polite">{BEATS[beat].say}<small>{BEATS[beat].small}</small></p>
        <button className="btn" onClick={play}>Play again</button>
      </figcaption>
    </figure>
  );
}
