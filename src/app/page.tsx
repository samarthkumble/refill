import HeroBook from "@/components/HeroBook";
import StartDemo from "@/components/StartDemo";

const STEPS: [string, string, string][] = [
  ["Read the front desk's notes", "AI", "A note it cannot read protects that patient: they are not asked."],
  ["Search for ways to make room", "Code", "At most three people move, each with two hours' notice, inside clinic hours, with a dentist who does that treatment."],
  ["Choose the kindest way and ask", "AI chooses", "Messages are fixed templates. It may not give up while a plan works, and other patients are never told what is wrong."],
  ["Understand the answers", "AI", "Only a clear yes counts. “Only after 6” becomes a rule for the next plan. Silence is a no."],
  ["Approve", "The dentist", "A person presses the button. Nothing reaches this step until everyone has said yes, the patient in pain included."],
  ["Move everybody", "Code", "One database transaction. If one time was taken meanwhile, nobody moves and it plans again."],
];

export default function Home() {
  return (
    <div className="lp">
      <header className="lp-in hero">
        <div>
          <div className="wordmark">Refill</div>
          <h1><span>Tomorrow is full.</span> <span>Arjun can still be seen.</span></h1>
          <p className="lede">An agent that finds room for someone in pain at a small dental clinic, by asking the right people. Nobody is moved without a yes.</p>
          <div className="cta"><StartDemo label="Play the clinic" /><span>You answer as the patients. No sign-in.</span></div>
        </div>
        <HeroBook />
      </header>

      <main className="lp-in">
        <section className="sec">
          <h2>Nothing moves until everyone has said yes</h2>
          <p>Six steps. The AI reads and chooses. Code searches, checks every rule and makes the change. A person decides.</p>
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
          <h2>And when someone cancels at 9 pm</h2>
          <p>The same agent offers the freed time to the waitlist and reads the answers in English, Kannada, Hindi and mixes of them. The first yes gets it, and the database refuses a second booking. On 59 messages kept aside for testing it did the right thing every time; keyword rules managed 71%.</p>
          <div className="cta" style={{ marginTop: 26 }}><StartDemo label="Play the clinic" /></div>
        </section>
      </main>

      <footer className="lp-in foot">Built for the Zyrelyx Global AI Hackathon 2026. <a href="https://github.com/samarthkumble/refill">Source code on GitHub</a>.</footer>
    </div>
  );
}
