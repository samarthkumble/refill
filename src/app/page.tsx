import StartDemo from "@/components/StartDemo";

export default function Home() {
  return (
    <main className="landing">
      <div className="wordmark">
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
          <rect x="1" y="1" width="20" height="20" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
          <rect x="5" y="9" width="12" height="7" rx="2" fill="var(--filled)" />
          <path d="M5 6h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        Refill
      </div>
      <div className="landing-head">
        <div>
          <h1>When a patient cancels at 9 pm, the chair is refilled before the clinic opens.</h1>
          <p className="lede">
            Refill is a crew of agents for small dental clinics in India. A patient texts &quot;nale 5 ge baralla&quot;; Refill frees the slot, offers it on WhatsApp to the
            waitlisted patients it fits best, and books the first one who says yes. The database makes a double booking impossible.
          </p>
          <div className="cta"><StartDemo /><span className="small muted">Your own fictional clinic. You play the patients.</span></div>
        </div>
        <div className="slotcard" aria-label="Example: a cancelled slot being refilled">
          <div className="small muted" style={{ marginBottom: 6 }}>Dr. Shetty, tomorrow</div>
          <div className="row"><span className="t">4:00 pm</span><span className="pill booked">Nisha · Cleaning</span></div>
          <div className="row"><span className="t">5:00 pm</span><span className="pill freed">Priya · Cleaning</span></div>
          <div className="row"><span className="t" /><span className="pill offer">Offered to Rahul and Meena · 3 min hold</span></div>
          <div className="row"><span className="t" /><span className="pill filled">Refilled by Rahul · ₹1,200 kept</span></div>
          <div className="row"><span className="t">6:00 pm</span><span className="pill booked">Ganesh · Extraction</span></div>
        </div>
      </div>

      <section>
        <h2>The problem</h2>
        <div className="facts">
          <div className="fact"><div className="big">38.6%</div><p className="muted">of booked patients missed their appointment in a study of 2,294 children at an Indian dental department (Tandon et al., <a href="https://doaj.org/article/9361cb4c63ba4fbe8fe6c4073cc24e50">JCDR 2016</a>).</p></div>
          <div className="fact"><div className="big">1 receptionist</div><p className="muted">usually handles the phone, the front desk and the waitlist at a small clinic, so a freed slot is rarely re-offered in time.</p></div>
          <div className="fact"><div className="big">WhatsApp</div><p className="muted">is where patients already reply. Business-initiated messages there must be pre-approved, non-promotional templates (<a href="https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/template-categorization">Meta</a>).</p></div>
        </div>
      </section>

      <section>
        <h2>How it works</h2>
        <ol className="steps">
          <li><b>Triage agent</b>Reads replies in English, Kannada, Hindi or a mix of them, with what&apos;s pending for that patient. Unsure? It hands off to the front desk.</li>
          <li><b>Matcher</b>Deterministic code ranks the waitlist: treatment length, dentist, hours each patient can come, travel time, urgency, no-shows. Every score has reasons.</li>
          <li><b>Outreach and negotiator</b>Offers go out in waves with a hold. &quot;Can I come at 5:30?&quot; is checked against the real chair before it&apos;s accepted.</li>
          <li><b>Supervisor</b>First yes wins under a row lock, everyone else is told it&apos;s taken, and the winner&apos;s old booking is refilled in turn.</li>
        </ol>
        <p className="muted">The model only reads. Times, prices and every message a patient receives come from code and fixed templates.</p>
      </section>

      <footer>
        Built for the Zyrelyx Global AI Hackathon 2026. The demo clinic, patients and numbers are fictional. Source on GitHub.
      </footer>
    </main>
  );
}
