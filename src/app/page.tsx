import StartDemo from "@/components/StartDemo";
import Story from "@/components/Story";

const STEPS: [string, string, string][] = [
  ["Use a slot kept for emergencies, if one is free", "Code", "Then nobody has to move. No other patient is booked or moved into it."],
  ["Read the front desk's notes", "AI", "A note it cannot read protects that patient: they are not asked. The front desk can correct any reading."],
  ["Search for ways to make room", "Code", "At most three people move, each with two hours' notice, inside clinic hours, with a dentist who does that treatment."],
  ["Take the way that changes least, and ask", "Code", "Messages are fixed templates, and other patients are never told what is wrong. An AI chose here until our own test showed it did not help."],
  ["Understand the answers", "AI", "Only a clear yes counts. “Only after 6” becomes a rule for the next plan. Silence is a no."],
  ["Approve", "The dentist", "A person presses the button. Nothing reaches this step until everyone has said yes, the patient in pain included."],
  ["Move everybody", "Code", "One database transaction. If one time was taken meanwhile, nobody moves and it plans again."],
];

const WHO: [string, string][] = [
  ["The patient in pain", "Gets a time by tomorrow when others agree to make room, and can write in English, Kannada or Hindi."],
  ["The patients who are asked", "Get a polite question they can refuse. After a no their visit stays, and they are never told who is ill."],
  ["The front desk", "Does not phone people one by one. Its notes suggest who to leave alone, and it can overrule the AI."],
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
          <h2>What three dentists changed</h2>
          <dl className="proof">
            <div><dt>1 of 5</dt><dd>Two dentists were given the same five patients and asked who may be moved. They agreed on one. So the front desk has the last word on who is asked.</dd></div>
            <div><dt>2 a day</dt><dd>Fixed slots one clinic keeps for patients with severe pain or swelling who call. Refill now uses such a slot first.</dd></div>
          </dl>
          <p>Three answers to a short survey, not a study. None of the three has used Refill.</p>
        </section>

        <section className="sec">
          <h2>Tested where it can go wrong</h2>
          <dl className="proof">
            <div><dt>28 of 30</dt><dd>On 40 made-up full days a fair way to make room existed 30 times. After one round of fixes, Refill found 28 of them.</dd></div>
            <div><dt>0, not 14</dt><dd>People asked who should have been left alone. The same search without reading the notes also seated 28, but bothered 14 of them.</dd></div>
            <div><dt>13, not 5</dt><dd>Patients seen on 20 of those days, after that round of fixes. In one run, the same small AI model working alone with the calendar managed 5, and moved or booked people without a yes six times. Refill: never.</dd></div>
            <div><dt>1 of 50</dt><dd>Fifty approvals pressed at the same moment on real Postgres: one moved everybody, forty-nine did nothing.</dd></div>
            <div><dt>0 of 20</dt><dd>Half-finished moves, when a walk-in grabbed one of the promised times at the same instant, twenty times.</dd></div>
          </dl>
          <p>All of this is simulated: the clinic, the people, the test days and WhatsApp. No real clinic has used this yet. The tests, the raw runs and what failed are in the repository.</p>
        </section>

        <section className="sec">
          <h2>It also fills cancelled slots</h2>
          <p>When someone cancels at 9 pm, the same assistant offers the freed time to the waitlist and reads the answers in English, Kannada, Hindi and mixes of them. The first yes gets it, and the database refuses a second booking. On 59 messages kept aside for testing it did the right thing every time; keyword rules managed 71%.</p>
          <div className="cta" style={{ marginTop: 26 }}><StartDemo label="Try it on a full clinic" /></div>
        </section>
      </main>

      <footer className="lp-in foot">Built for the Zyrelyx Global AI Hackathon 2026. <a href="https://github.com/samarthkumble/refill">Source code on GitHub</a>.</footer>
    </div>
  );
}
