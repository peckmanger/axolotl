import { APP_NAME, Mark } from '../shell/Brand'

/** The short page about the app, linked from the welcome screen. */
export function AboutPage({ onStart, onBack }: { onStart: () => void; onBack: () => void }) {
  return (
    <main className="about">
      <div className="auth-brand">
        <Mark />
        {APP_NAME}
      </div>
      <h1 className="h1">What {APP_NAME} is</h1>
      <p className="about-lead">
        {APP_NAME} is a lab companion. You plan an experiment on your computer, run it step by step at the bench, and the lab book writes itself from what you did.
      </p>
      <dl>
        <dt>Protocols</dt>
        <dd>Built from blocks: steps, timers, reagents, plates, calculators. Every change is a new version, and an experiment keeps the one it used.</dd>
        <dt>Running an experiment</dt>
        <dd>One step at a time on your phone or computer, with timers, notes and counts recorded as you go. It works without a connection and catches up later.</dd>
        <dt>DNA</dt>
        <dd>Plasmid maps, primers, PCR, digests, Gibson assembly and a drawing of the gel to expect.</dd>
        <dt>What is in the lab</dt>
        <dd>Reagents and their lots, recipes, cultures, and the boxes your tubes are in.</dd>
        <dt>Planning</dt>
        <dd>A calendar, to-dos and what needs preparing for next week.</dd>
        <dt>Your lab</dt>
        <dd>A library the whole lab shares. You choose what goes into it. Your notes, to-dos and tubes stay yours.</dd>
      </dl>
      <h2 className="h2">Where your data is</h2>
      <p>
        In a folder on your own computer that you choose, as files you can read without {APP_NAME}. A copy in the cloud lets your phone show it. Signing in always takes a second step, a code from an
        authenticator app.
      </p>
      <h2 className="h2">What you need</h2>
      <p>A Mac or a PC with Chrome or Edge, an authenticator app on your phone, and an invitation. Ask Amith for one.</p>
      <div className="actions">
        <button type="button" className="btn primary" onClick={onStart}>
          Get started
        </button>
        <button type="button" className="linkbtn" onClick={onBack}>
          Back
        </button>
      </div>
    </main>
  )
}
