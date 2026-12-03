import StartDemo from "@/components/StartDemo";

const Mark = () => (
  <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
    <rect x="1" y="1" width="20" height="20" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
    <rect x="5" y="9" width="12" height="7" rx="2" fill="#36c493" />
    <path d="M5 6h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export default function Home() {
  return (
    <div className="lp">
      <header className="lp-hero">
        <div className="lp-in">
          <div className="wordmark"><Mark />Refill</div>
          <div className="lp-grid">
            <div>
              <h1>A patient cancels at 9&nbsp;pm. The chair is refilled before the clinic opens.</h1>
              <p className="lp-lede">
                Refill is a crew of agents for small dental clinics. A patient texts &ldquo;nale 5 ge baralla&rdquo;; Refill frees the slot, offers it on WhatsApp
                to the waitlisted patients it fits best, and books the first one who says yes. The database makes a double booking impossible.
              </p>
              <div className="lp-cta"><StartDemo /><span>Your own fictional clinic. You play the patients. No sign-in.</span></div>
            </div>
            <figure className="demo-board" aria-label="Animation: a cancelled 5 pm cleaning is offered to two patients and refilled by Rahul">
              <figcaption>Dr. Shetty, tomorrow</figcaption>
              <div className="db-row"><time>16:00</time><div className="db-blk p-cleaning">Nisha Prabhu · Cleaning</div></div>
              <div className="db-row db-live">
                <time>17:00</time>
                <div className="db-stack">
                  <div className="db-blk p-cleaning s1">Priya Nayak · Cleaning</div>
                  <div className="db-blk s2">Freed by Priya&rsquo;s message</div>
                  <div className="db-blk s3">Offered to Rahul and Meena</div>
                  <div className="db-blk s4">Rahul Verma · Cleaning <b>Refilled</b></div>
                </div>
              </div>
              <div className="db-row"><time>18:00</time><div className="db-blk p-extraction">Ganesh Acharya · Extraction</div></div>
              <div className="db-msg m1">Priya: nale 5 ge baralla, sorry</div>
              <div className="db-msg m2 out">Rahul: haan, done</div>
            </figure>
          </div>
        </div>
      </header>

      <section className="lp-results">
        <div className="lp-in">
          <h2>Measured, not claimed</h2>
          <dl>
            <div><dt>Right action on 59 held-out WhatsApp messages in English, Kannada, Hindi and mixes. Keyword rules: 71%.</dt><dd>100%</dd></div>
            <div><dt>Bookings when 200 patients say yes to the same slot at once, on real Postgres.</dt><dd>1</dd></div>
            <div><dt>Median time to refill a freed slot in a simulated month. A receptionist phoning the waitlist: 3.9 hours.</dt><dd>22 min</dd></div>
            <div><dt>Spanish, French and German messages handled right, with replies in the patient&rsquo;s language.</dt><dd>30/30</dd></div>
          </dl>
          <p className="lp-src">Every number is reproducible from the repository (<code>npm test</code>, <code>npm run eval:triage</code>, <code>eval:sim</code>, <code>eval:load</code>).</p>
        </div>
      </section>

      <section className="lp-in lp-sec">
        <h2>Why slots stay empty</h2>
        <div className="lp-facts">
          <p><b>38.6% of booked patients</b> missed their appointment in a study of 2,294 children at an Indian dental department (Tandon et al., <a href="https://doaj.org/article/9361cb4c63ba4fbe8fe6c4073cc24e50">JCDR 2016</a>). Cancellations come on top.</p>
          <p><b>One receptionist</b> usually answers the phone, runs the desk and keeps the waitlist, so a slot freed at night or in a busy hour is rarely re-offered in time.</p>
          <p><b>Patients reply on WhatsApp</b>Often in a mix of languages. Business-initiated messages there must be pre-approved templates (<a href="https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization">Meta</a>), so Refill writes every message from fixed templates.</p>
        </div>
      </section>

      <section className="lp-in lp-sec">
        <h2>What happens after a cancellation</h2>
        <ol className="lp-flow">
          <li className="a-triage"><b>Triage reads the message</b><span>In English, Kannada, Hindi, mixes of them, Spanish, French or German, with what is pending for that patient. Unsure messages go to the front desk.</span></li>
          <li className="a-matcher"><b>The matcher ranks the waitlist</b><span>In code: treatment length, dentist, hours each patient can come, travel time, urgency and past no-shows, with a reason for every score.</span></li>
          <li className="a-outreach"><b>Outreach offers the slot in waves</b><span>Offers stay open while the patient can still reach the clinic. &ldquo;Can I come at 5:15?&rdquo; is checked against the real chair.</span></li>
          <li className="a-supervisor"><b>The first yes wins</b><span>Under a row lock, backed by Postgres exclusion constraints. Everyone else is told it&rsquo;s taken, and the winner&rsquo;s old booking is refilled in turn.</span></li>
        </ol>
        <p className="lp-src">The model only reads. Times, slot choices and every message a patient receives come from code.</p>
        <div className="lp-cta lp-cta2"><StartDemo label="Try it on your own clinic" /></div>
      </section>

      <footer className="lp-in lp-foot">
        Built for the Zyrelyx Global AI Hackathon 2026. The demo clinic, patients and numbers are fictional. <a href="https://github.com/samarthkumble/refill">Source on GitHub</a>.
      </footer>
    </div>
  );
}
