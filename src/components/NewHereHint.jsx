import { ArrowRight, UserPlus } from "lucide-react";

// Shown when a sign-in fails: maybe the person has no account yet.
export default function NewHereHint({ email, onCreate }) {
  return (
    <div className="new-here-hint">
      <p>
        <strong>New to HOKADA?</strong> Create your account now with{" "}
        {email ? <strong className="new-here-email">{email}</strong> : "this email"}. We’ll keep the password you
        typed.
      </p>
      <button type="button" onClick={onCreate}>
        <UserPlus size={17} /> Create my account <ArrowRight size={16} />
      </button>
    </div>
  );
}
