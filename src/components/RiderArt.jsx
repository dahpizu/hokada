// The HOKADA rider on a bike (website hero and the app home screen).
export default function RiderArt() {
  return (
    <svg viewBox="0 0 512 512" aria-hidden="true">
      <g stroke="#fff" strokeWidth="16" strokeLinecap="round" opacity=".85" className="hk-speed">
        <line x1="40" y1="250" x2="92" y2="250" />
        <line x1="26" y1="292" x2="86" y2="292" />
      </g>
      <rect x="102" y="170" width="130" height="118" rx="18" fill="#1d3564" />
      <g fill="#f97316">
        <rect x="138" y="196" width="18" height="66" rx="4" />
        <rect x="178" y="196" width="18" height="66" rx="4" />
        <rect x="150" y="220" width="34" height="16" rx="3" />
      </g>
      <path d="M120 330 Q130 290 200 292 L300 292 Q330 292 350 260 L372 196 L398 196 L376 270 Q360 330 410 338 L410 352 L120 352 Z" fill="#1d3564" />
      <rect x="362" y="176" width="58" height="22" rx="11" fill="#1d3564" />
      <path d="M230 292 L250 196 Q256 170 284 172 L318 176 Q336 180 332 200 L318 262 L280 262 L270 292 Z" fill="#fff" />
      <path d="M300 196 L364 196" stroke="#fff" strokeWidth="22" strokeLinecap="round" />
      <circle cx="292" cy="132" r="40" fill="#fff" />
      <path d="M252 132 A40 40 0 0 1 332 132 Z" fill="#f97316" />
      <circle cx="160" cy="370" r="44" fill="#fff" />
      <circle cx="160" cy="370" r="20" fill="#1d3564" />
      <circle cx="382" cy="370" r="44" fill="#fff" />
      <circle cx="382" cy="370" r="20" fill="#1d3564" />
    </svg>
  );
}
