import { Check, X } from "lucide-react";

const RULES = [
  { label: "12+ characters", test: (value) => value.length >= 12 },
  { label: "A capital letter", test: (value) => /[A-Z]/.test(value) },
  { label: "A small letter", test: (value) => /[a-z]/.test(value) },
  { label: "A number", test: (value) => /[0-9]/.test(value) },
  { label: "A symbol, e.g. ! @ #", test: (value) => /[^A-Za-z0-9]/.test(value) },
];

const LEVELS = [
  { min: 0, label: "Too weak", tone: "weak" },
  { min: 3, label: "Almost there", tone: "fair" },
  { min: 5, label: "Strong password ✓", tone: "strong" },
];

// Live strength bar and checklist under a new-password box.
export default function PasswordStrength({ password }) {
  const value = password || "";
  const passed = RULES.filter((rule) => rule.test(value)).length;
  const level = [...LEVELS].reverse().find((item) => passed >= item.min);
  return (
    <div className={`password-strength ${value ? level.tone : "empty"}`} aria-live="polite">
      <div className="password-strength-bar">
        {RULES.map((rule, index) => (
          <span key={rule.label} className={index < passed ? "on" : ""} />
        ))}
      </div>
      <strong>{value ? level.label : "Your password needs:"}</strong>
      {passed < RULES.length && (
        <ul>
          {RULES.map((rule) => {
            const ok = rule.test(value);
            return (
              <li key={rule.label} className={ok ? "ok" : ""}>
                {ok ? <Check size={13} /> : <X size={13} />} {rule.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
