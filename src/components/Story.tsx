import { Lock } from "./Book";

/** What the product does, in three pictures. Made-up people; the demo runs the real agent. */
const DAY: [number, number, number][] = [ // column, from, minutes: a full book
  [0, 0, 60], [0, 60, 45], [0, 105, 30], [0, 195, 60], [0, 255, 45], [0, 300, 60], [1, 0, 30], [1, 30, 45], [1, 75, 30], [1, 105, 60], [1, 165, 30], [1, 195, 45], [1, 240, 60], [1, 300, 60],
];
export default function Story() {
  return (
    <ol className="story">
      <li>
        <h2>A patient in pain writes to the clinic</h2>
        <div className="st-pic st-chat"><p className="st-in">My tooth is hurting badly since last night. Any time tomorrow please</p><p className="st-out">Sorry you are in pain, Arjun. We are fully booked, so we are asking other patients to move.</p><p className="st-note">Arjun, 9 pm. Every slot tomorrow, Friday, is taken.</p></div>
      </li>
      <li>
        <h2>Refill asks the people who could move</h2>
        <div className="st-pic st-chat">
          <p className="st-out">Hi Kavya, another patient needs urgent care. Could your cleaning move from Friday 12:30 pm to Saturday?</p>
          <p className="st-in">yes, no problem</p>
          <p className="st-note st-lock"><Lock /><span><b>Not asked: Mohan.</b> The front desk noted that he flies home that night.</span></p>
        </div>
      </li>
      <li>
        <h2>The dentist says yes, and Arjun is in</h2>
        <div className="st-pic st-day" role="img" aria-label="Tomorrow's appointment book, still full, now with Arjun at 12:30 pm">
          {DAY.map(([c, f, m]) => <i key={`${c}-${f}`} style={{ gridColumn: c + 1, gridRow: `${f / 15 + 1} / span ${m / 15}` }} />)}
          <b style={{ gridColumn: 1, gridRow: "10 / span 4" }}>Fri 12:30 pm, Arjun</b>
        </div>
      </li>
    </ol>
  );
}
