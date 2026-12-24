import StartDemo from "@/components/StartDemo";
import Story from "@/components/Story";

const STEPS: [string, string, string][] = [
  ["Read the front desk's notes", "AI", "A note it cannot read protects that patient: they are not asked."],
  ["Search for ways to make room", "Code", "At most three people move, each with two hours' notice, inside clinic hours, with a dentist who does that treatment."],
  ["Take the way that changes least, and ask", "Code", "Messages are fixed templates, and other patients are never told what is wrong. We let the AI choose first; on 40 test days it made no difference, so we took it out."],
  ["Understand the answers", "AI", "Only a clear yes counts. “Only after 6” becomes a rule for the next plan. Silence is a no."],
  ["Approve", "The dentist", "A person presses the button. Nothing reaches this step until everyone has said yes, the patient in pain included."],
  ["Move everybody", "Code", "One database transaction. If one time was taken meanwhile, nobody moves and it plans again."],
];

const WHO: [string, string][] = [
  ["The patient in pain", "Gets a time by tomorrow when others agree to make room, and can write in English, Kannada or Hindi."],
  ["The patients who are asked", "Get a polite question they can refuse. After a no their visit stays, and they are never told who is ill."],
  ["The front desk", "Does not phone people one by one. The notes it already writes decide who is never asked."],
  ["The dentist", "Sees one plan and one button. Nothing changes without it."],
  ["The clinic", "Treats an urgent patient it had no room for, and cancels nobody to do it."],
];

export default function Home() {
  return (
    <div className="lp">
      <header className="lp-in hero">
        <div className="lp-top"><span className="wordmark">Refill</span><span>For dental clinics</span></div>
        <h1><span>The clinic is full. Someone is in pain.</span> <span>Refill makes room.</span></h1>
        <div className="hero-b">
          <p className="lede">An AI assistant for the front desk. It works out who could move, asks them on WhatsApp, and changes nothing until everyone has said yes.</p>
          <div className="cta"><StartDemo label="Try it on a full clinic" /><span>A two-minute demo, no sign-in. You play the patients and the dentist.</span></div>
        </div>
        <Story />
      </header>

      <main className="lp-in">
        <section className="sec">
          <h2>What each person gets</h2>
          <table className="steps-t who-t"><tbody>{WHO.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
        </section>

        <section className="sec">
          <h2>What the AI does, and what it may not do</h2>
          <p>The AI reads: notes, answers and messages about pain. Code searches, checks every rule and makes the change. A person decides.</p>
          <table className="steps-t">
            <thead><tr><th>Step</th><th>Who does it</th><th>What holds it back</th></tr></thead>
            <tbody>{STEPS.map(([a, b, c]) => <tr key={a}><td>{a}</td><td>{b}</td><td>{c}</td></tr>)}</tbody>
          </table>
        </section>

        <section className="sec">
          <h2>Tested where it can go wrong</h2>
          <dl className="proof">
            <div><dt>1 of 50</dt><dd>Fifty approvals pressed at the same moment on real Postgres: one moved everybody, forty-nine did nothing.</dd></div>
            <div><dt>0 of 20</dt><dd>Half-finished moves, when a walk-in grabbed one of the promised times at the same instant, twenty times.</dd></div>
            <div><dt>2,000</dt><dd>Random clinic days where every plan the search made passed a second check of every rule.</dd></div>
          </dl>
          <p>The tests are in the repository; the first two need a Postgres address, and run on every push. The clinic, the people and WhatsApp are simulated; no real clinic has used this yet.</p>
        </section>

        <section className="sec">
          <h2>It also fills cancelled slots</h2>
          <p>When someone cancels at 9 pm, the same agent offers the freed time to the waitlist and reads the answers in English, Kannada, Hindi and mixes of them. The first yes gets it, and the database refuses a second booking. On 59 messages kept aside for testing it did the right thing every time; keyword rules managed 71%.</p>
          <div className="cta" style={{ marginTop: 26 }}><StartDemo label="Try it on a full clinic" /></div>
        </section>
      </main>

      <footer className="lp-in foot">Built for the Zyrelyx Global AI Hackathon 2026. <a href="https://github.com/samarthkumble/refill">Source code on GitHub</a>.</footer>
    </div>
  );
}
