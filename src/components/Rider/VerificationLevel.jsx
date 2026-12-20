import { CheckCircle2, Circle } from "lucide-react";
import { riderVerificationSteps } from "../../lib/riderVerification";


const LEVEL_NAMES = ["", "Getting started", "Almost there", "Fully verified ✓"];

export function VerificationBars({ steps, compact = false }) {
  const done = steps.filter((step) => step.done).length;
  return (
    <span
      className={`verify-bars level-${done}${compact ? " compact" : ""}`}
      role="img"
      aria-label={`Verification level ${done} of ${steps.length}`}
    >
      {steps.map((step, index) => (
        <i key={step.id} className={index < done ? "on" : ""} />
      ))}
    </span>
  );
}

export default function VerificationLevel({ profile, onOpenEarnings, onOpenVerify }) {
  const steps = riderVerificationSteps(profile);
  const done = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done);
  const verifySent = profile?.kyc_status === "submitted";

  return (
    <section className={`rider-panel verify-level level-${done}`}>
      <div className="verify-level-head">
        <div>
          <span>Your verification</span>
          <strong>{LEVEL_NAMES[done]}</strong>
        </div>
        <VerificationBars steps={steps} />
      </div>

      <ul className="verify-level-steps">
        {steps.map((step) => (
          <li key={step.id} className={step.done ? "done" : ""}>
            {step.done ? <CheckCircle2 size={17} /> : <Circle size={17} />}
            {step.label}
          </li>
        ))}
      </ul>

      {next?.id === "bank" && (
        <button type="button" className="rider-primary-button" onClick={onOpenEarnings}>
          Next: add your bank account
        </button>
      )}
      {next?.id === "id" && !verifySent && (
        <button type="button" className="rider-primary-button" onClick={onOpenVerify}>
          Next: add your NIN and ID
        </button>
      )}
      {next?.id === "id" && verifySent && <p className="verify-level-note">HOKADA is checking your NIN and ID.</p>}
      {!next && <p className="verify-level-note">Customers see a “Verified rider ✓” badge on your deliveries.</p>}

      {profile?.rider_level && (
        <div className={`rider-level-box level-${profile.rider_level.level}`}>
          <div>
            <span>Rider level</span>
            <strong>{profile.rider_level.label}</strong>
          </div>
          <p>
            You get first pick of shopping jobs up to <b>₦{Number(profile.rider_level.limit).toLocaleString("en-NG")}</b>. Bigger ones go to higher levels first.
            {profile.rider_level.next ? ` ${profile.rider_level.next}` : ""}
          </p>
        </div>
      )}
    </section>
  );
}
